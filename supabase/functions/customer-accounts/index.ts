// Online-shop customer accounts. Runs on the server with the service-role key, which never reaches the browser.
// - signup: anyone. Creates a confirmed login for the phone number (no email is sent, so no mail service is needed)
//   and registers the customer account in the database. The browser then signs in with phone + password.
// - reset_password: staff with the customers.manage permission set a new password for a customer who forgot theirs.
// Customers sign in as <phone>@<CUSTOMER_LOGIN_DOMAIN>; the same rule lives in src/lib/customer.tsx.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const DOMAIN = Deno.env.get("CUSTOMER_LOGIN_DOMAIN") ?? "customers.bisma.app";

/** Same rule as public.phone_key() in the database. */
export function phoneKey(p: unknown): string | null {
  let d = String(p ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10 && d.startsWith("0")) d = "233" + d.slice(1);
  else if (d.length === 9) d = "233" + d;
  else if (d.length === 13 && d.startsWith("0233")) d = d.slice(1);
  else if (d.length === 13 && d.startsWith("2330")) d = "233" + d.slice(4);
  return d.length >= 10 && d.length <= 15 ? d : null;
}
function checkPassword(p: unknown) {
  if (typeof p !== "string" || p.length < 8) throw new Error("Password must be at least 8 characters.");
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) throw new Error("Password must contain letters and numbers.");
  if (p.length > 72) throw new Error("Password is too long.");
  return p;
}
const clip = (v: unknown, n: number) => (v == null ? null : String(v).trim().slice(0, n) || null);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
  const action = String(body.action ?? "");

  try {
    if (action === "signup") {
      const key = phoneKey(body.phone);
      if (!key) throw new Error("Enter a valid phone number, e.g. 024 123 4567.");
      const full_name = String(body.full_name ?? "").trim().replace(/\s+/g, " ");
      if (full_name.length < 2 || full_name.length > 80) throw new Error("Enter your name.");
      const password = checkPassword(body.password);
      const email = clip(body.email, 120);
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Enter a valid email address or leave it empty.");
      const { data: taken } = await admin.from("customer_accounts").select("id").eq("phone_key", key).maybeSingle();
      if (taken) return json({ error: "An account with this phone number already exists. Please sign in." }, 409);
      const { data, error } = await admin.auth.admin.createUser({
        email: `${key}@${DOMAIN}`, password, email_confirm: true, user_metadata: { kind: "customer", full_name },
      });
      if (error) {
        if (/already/i.test(error.message)) return json({ error: "An account with this phone number already exists. Please sign in." }, 409);
        throw error;
      }
      const { error: rErr } = await admin.rpc("register_customer_account", {
        p_user: data.user.id,
        p: { full_name, phone: clip(body.phone, 30), email, address: clip(body.address, 300), landmark: clip(body.landmark, 120) },
      });
      if (rErr) { await admin.auth.admin.deleteUser(data.user.id); throw new Error(rErr.message); }
      return json({ ok: true });
    }

    if (action === "reset_password") {
      const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
      const { data: who } = await admin.auth.getUser(jwt);
      if (!who?.user) return json({ error: "Please sign in again." }, 401);
      const asCaller = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${jwt}` } } });
      const { data: ok } = await asCaller.rpc("has_perm", { p_key: "customers.manage" });
      if (ok !== true) return json({ error: "You are not allowed to manage customer accounts." }, 403);
      const id = String(body.account_id ?? "");
      const password = checkPassword(body.password);
      const { data: acc } = await admin.from("customer_accounts").select("id, full_name, phone").eq("id", id).maybeSingle();
      if (!acc) throw new Error("Customer account not found.");
      const { error } = await admin.auth.admin.updateUserById(id, { password });
      if (error) throw error;
      const { data: me } = await admin.from("users").select("full_name").eq("id", who.user.id).single();
      await admin.from("audit_logs").insert({ user_id: who.user.id, user_name: me?.full_name, action: "customer_account.reset_password", table_name: "customer_accounts",
        record_id: id, summary: `${me?.full_name ?? "Staff"} reset the online-shop password for ${acc.full_name} (${acc.phone})` });
      return json({ ok: true });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});
