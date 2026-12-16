// BISMA account management. Runs on the server with the service-role key, which never reaches the browser.
// - bootstrap_status / bootstrap_ceo: one-time creation of the first Administrator account, protected by a setup code.
// - create_employee (Employee or CEO), reset_password, set_active: need the users.manage permission (checked in the database).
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
const STAFF_DOMAIN = Deno.env.get("STAFF_LOGIN_DOMAIN") ?? "staff.bisma.app";
const codeRe = /^[A-Z0-9_-]{2,20}$/;

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function checkPassword(p: unknown) {
  if (typeof p !== "string" || p.length < 8) throw new Error("Password must be at least 8 characters.");
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) throw new Error("Password must contain letters and numbers.");
  return p;
}
function cleanName(n: unknown) {
  const s = String(n ?? "").trim().replace(/\s+/g, " ");
  if (s.length < 2 || s.length > 80) throw new Error("Enter a name (2-80 characters).");
  return s;
}
/** Ask the database, as the caller, whether they hold a permission. */
async function callerHas(token: string, perm: string) {
  const c = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await c.rpc("has_perm", { p_key: perm });
  return !error && data === true;
}
async function audit(userId: string, userName: string, action: string, recordId: string, summary: string) {
  await admin.from("audit_logs").insert({ user_id: userId, user_name: userName, action, table_name: "users", record_id: recordId, summary });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
  const action = String(body.action ?? "");

  try {
    if (action === "bootstrap_status") {
      const { count } = await admin.from("users").select("id", { count: "exact", head: true }).eq("role_id", "admin");
      return json({ needsCeo: (count ?? 0) === 0 });
    }
    if (action === "bootstrap_ceo") {
      const { count } = await admin.from("users").select("id", { count: "exact", head: true }).eq("role_id", "admin");
      if ((count ?? 0) > 0) return json({ error: "The Administrator account already exists." }, 403);
      const { data: s } = await admin.from("business_settings").select("setup_code_hash").eq("id", 1).single();
      const given = String(body.setup_code ?? "").trim().toUpperCase();
      if (!s?.setup_code_hash || (await sha256(given)) !== s.setup_code_hash) return json({ error: "The setup code is not correct." }, 403);
      const email = String(body.email ?? "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Enter a valid email address.");
      const password = checkPassword(body.password);
      const full_name = cleanName(body.full_name);
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) throw error;
      const { error: pErr } = await admin.from("users").insert({ id: data.user.id, login_code: "ADMIN", full_name, email, role_id: "admin" });
      if (pErr) { await admin.auth.admin.deleteUser(data.user.id); throw pErr; }
      await admin.from("business_settings").update({ setup_code_hash: null }).eq("id", 1);
      await audit(data.user.id, full_name, "user.bootstrap_admin", data.user.id, `Administrator account created for ${full_name}`);
      return json({ ok: true });
    }

    // ---- everything below needs a signed-in user with users.manage
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: who } = await admin.auth.getUser(jwt);
    if (!who?.user) return json({ error: "Please sign in again." }, 401);
    if (!(await callerHas(jwt, "users.manage"))) return json({ error: "Only the Administrator can manage user accounts." }, 403);
    const { data: me } = await admin.from("users").select("id, full_name").eq("id", who.user.id).single();
    const myName = me?.full_name ?? "Administrator";

    if (action === "create_employee") {
      const code = String(body.login_code ?? "").trim().toUpperCase();
      if (!codeRe.test(code)) throw new Error("Login ID must be 2-20 letters or numbers, e.g. EMP01.");
      const full_name = cleanName(body.full_name);
      const password = checkPassword(body.password);
      const role_id = String(body.role_id ?? "employee");
      if (role_id !== "employee" && role_id !== "ceo") throw new Error("New accounts are Employee or CEO.");
      const email = `${code.toLowerCase()}@${STAFF_DOMAIN}`;
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { login_code: code } });
      if (error) throw new Error(/already/i.test(error.message) ? "That Login ID is already used." : error.message);
      const { error: pErr } = await admin.from("users").insert({
        id: data.user.id, login_code: code, full_name, role_id, phone: body.phone ? String(body.phone).slice(0, 30) : null, created_by: who.user.id,
      });
      if (pErr) { await admin.auth.admin.deleteUser(data.user.id); throw pErr; }
      await audit(who.user.id, myName, "user.create", data.user.id, `${myName} created ${role_id === "ceo" ? "CEO" : "employee"} account ${code} (${full_name})`);
      return json({ ok: true, id: data.user.id });
    }

    if (action === "reset_password") {
      const id = String(body.user_id ?? "");
      const password = checkPassword(body.password);
      const { data: u } = await admin.from("users").select("id, full_name, role_id").eq("id", id).single();
      if (!u) throw new Error("User not found.");
      const { error } = await admin.auth.admin.updateUserById(id, { password });
      if (error) throw error;
      await audit(who.user.id, myName, "user.reset_password", id, `${myName} reset the password for ${u.full_name}`);
      return json({ ok: true });
    }

    if (action === "set_active") {
      const id = String(body.user_id ?? "");
      if (id === who.user.id) throw new Error("You cannot deactivate your own account.");
      const active = !!body.active;
      const { data: u } = await admin.from("users").select("id, full_name").eq("id", id).single();
      if (!u) throw new Error("User not found.");
      const { error } = await admin.from("users").update({ active }).eq("id", id);
      if (error) throw error;
      const { error: bErr } = await admin.auth.admin.updateUserById(id, { ban_duration: active ? "none" : "876000h" });
      if (bErr) throw bErr;
      await audit(who.user.id, myName, active ? "user.activate" : "user.deactivate", id, `${myName} ${active ? "activated" : "deactivated"} ${u.full_name}`);
      return json({ ok: true });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message ?? String(e) }, 400);
  }
});
