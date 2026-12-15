// Paystack webhook: NOT CONFIGURED OR TESTED YET.
// It needs PAYSTACK_SECRET_KEY set as a Supabase secret and the webhook URL added in the Paystack dashboard.
// Until then the shop takes Mobile Money / bank payments manually: the customer sends the transaction ID
// and the CEO confirms it in Payments. Reaching a "success" page never marks an order paid.
//
// Flow: verify the HMAC signature -> re-check the transaction with Paystack's verify API ->
// record_gateway_payment (service role only; duplicate events are ignored by external_ref).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SECRET = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

async function hmac512(key: string, body: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!SECRET) return new Response("Paystack is not configured", { status: 503 });
  const body = await req.text();
  const sig = req.headers.get("x-paystack-signature") ?? "";
  if (sig !== (await hmac512(SECRET, body))) return new Response("Bad signature", { status: 401 });

  const event = JSON.parse(body);
  if (event?.event !== "charge.success") return new Response("ignored", { status: 200 });
  const reference: string = event.data?.reference;
  // never trust the webhook body alone: ask Paystack for the transaction
  const v = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, { headers: { Authorization: `Bearer ${SECRET}` } }).then((r) => r.json());
  const t = v?.data;
  if (!v?.status || t?.status !== "success" || t?.currency !== "GHS") return new Response("not verified", { status: 200 });
  const orderNo: string | undefined = t.metadata?.order_no;
  if (!orderNo) return new Response("no order", { status: 200 });

  const method = t.channel === "mobile_money" ? "momo" : t.channel === "bank" || t.channel === "bank_transfer" ? "bank" : "card";
  const { error } = await admin.rpc("record_gateway_payment", { p_order_no: orderNo, p_amount: t.amount / 100, p_external_ref: `paystack:${t.reference}`, p_method: method });
  if (error) { console.error(error); return new Response("error", { status: 500 }); }
  return new Response("ok", { status: 200 });
});
