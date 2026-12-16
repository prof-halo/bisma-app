import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase, errMsg } from "../lib/supabase";
import { imageUrl } from "../lib/images";
import { dateTime, money } from "../lib/format";
import { Alert, Field, Spinner } from "../components/ui";
import { useStore, waLink } from "./data";
import { shop, useCustomer } from "../lib/customer";

export function Cart() {
  const { cat, lines, setQty, subtotal } = useStore();
  if (!cat) return <div className="py-24"><Spinner /></div>;
  const maxq = cat.business.max_order_qty ?? 20;
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="font-serif text-3xl text-ink">Your cart</h1>
      {!lines.length ? <p className="mt-10 text-center text-ink-soft">Your cart is empty. <Link to="/shop" className="font-medium text-blush-700 underline">Start shopping</Link></p> : <>
        <ul className="mt-6 divide-y divide-cream-300 rounded-2xl border border-cream-300 bg-white">
          {lines.map(({ line, product, variant }) => {
            const over = line.qty > Number(variant.available);
            return (
              <li key={line.variant_id} className="flex gap-3 p-3">
                <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-cream-100">{product.images[0] ? <img src={imageUrl(product.images[0].path, 200) ?? ""} alt="" className="h-full w-full object-cover" /> : null}</div>
                <div className="min-w-0 flex-1">
                  <Link to={`/p/${product.id}`} className="font-medium text-ink">{product.name}</Link>
                  {product.variants.length > 1 ? <div className="text-sm text-ink-soft">{variant.name}</div> : null}
                  <div className="text-sm text-ink-soft">{money(variant.price)} each</div>
                  {over ? <div className="text-sm font-semibold text-red-700">{Number(variant.available) > 0 ? `Only ${Number(variant.available)} left. Reduce the quantity.` : "Now out of stock. Remove it to continue."}</div> : null}
                  <div className="mt-2 flex items-center gap-3">
                    <div className="flex items-center rounded-full border border-cream-300"><button className="px-3 py-1" onClick={() => setQty(line.variant_id, line.qty - 1)} aria-label="Less">−</button><span className="w-7 text-center">{line.qty}</span><button className="px-3 py-1" disabled={line.qty >= Math.min(maxq, Number(variant.available))} onClick={() => setQty(line.variant_id, line.qty + 1)} aria-label="More">+</button></div>
                    <button className="text-sm text-ink-soft underline" onClick={() => setQty(line.variant_id, 0)}>Remove</button>
                  </div>
                </div>
                <div className="font-semibold">{money(line.qty * Number(variant.price))}</div>
              </li>
            );
          })}
        </ul>
        <div className="mt-4 flex items-center justify-between text-lg"><span>Subtotal</span><span className="font-semibold">{money(subtotal)}</span></div>
        <p className="text-sm text-ink-soft">Delivery fee, if any, is added at checkout.</p>
        <Link to="/checkout" className={`btn-primary mt-5 w-full py-3 text-base ${lines.some((l) => l.line.qty > Number(l.variant.available)) ? "pointer-events-none opacity-50" : ""}`}>Checkout</Link>
      </>}
    </div>
  );
}

const REF_KEY = "bisma_checkout_ref";
export function Checkout() {
  const { cat, lines, subtotal, clear, reload } = useStore();
  const nav = useNavigate();
  const [f, setF] = useState({ customer_name: "", phone: "", email: "", fulfilment: "delivery", delivery_address: "", landmark: "", payment_option: "momo", customer_note: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  const { account } = useCustomer();
  // signed-in customers start with their saved details
  useEffect(() => {
    if (account) setF((x) => ({ ...x, customer_name: x.customer_name || account.full_name, phone: x.phone || account.phone, email: x.email || (account.email ?? ""),
      delivery_address: x.delivery_address || (account.address ?? ""), landmark: x.landmark || (account.landmark ?? "") }));
  }, [account?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cat) return <div className="py-24"><Spinner /></div>;
  if (!lines.length) return <div className="py-24 text-center text-ink-soft">Your cart is empty. <Link to="/shop" className="underline">Shop</Link></div>;
  const b = cat.business;
  const fee = f.fulfilment === "delivery" ? Number(b.default_delivery_fee || 0) : 0;
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  const options: [string, string][] = [["momo", "Mobile Money"], ["bank", "Bank transfer"]];
  if (b.allow_pay_on_delivery) options.push([f.fulfilment === "delivery" ? "pay_on_delivery" : "pay_on_pickup", f.fulfilment === "delivery" ? "Pay on delivery" : "Pay when I pick up"]);
  const payOpt = options.some((o) => o[0] === f.payment_option) ? f.payment_option : "momo";

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null);
    if (!agree) { setErr("Please agree to the use of your details for this order."); return; }
    setBusy(true);
    // the same reference is reused if the customer taps twice or the network drops, so only one order is created
    let ref = sessionStorage.getItem(REF_KEY); if (!ref) { ref = crypto.randomUUID(); sessionStorage.setItem(REF_KEY, ref); }
    const { data, error } = await supabase.rpc("place_order", { p: { ...f, payment_option: payOpt, client_ref: ref, items: lines.map((l) => ({ variant_id: l.line.variant_id, qty: l.line.qty })) } });
    setBusy(false);
    if (error) { setErr(errMsg(error)); void reload(); if (!/connection|fetch/i.test(error.message)) sessionStorage.removeItem(REF_KEY); return; }
    sessionStorage.removeItem(REF_KEY);
    const r = data as { order_no: string; token: string };
    localStorage.setItem("bisma_last_order", JSON.stringify(r));
    // keep it in the customer's account (needs the order's tracking code, which only this browser has)
    if (account) await shop.rpc("claim_order", { p_order_no: r.order_no, p_token: r.token });
    clear(); void reload();
    nav(`/order/${r.order_no}?t=${r.token}&new=1`, { replace: true });
  }

  return (
    <form onSubmit={submit} className="mx-auto grid max-w-5xl gap-8 px-4 py-8 md:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        <h1 className="font-serif text-3xl text-ink">Checkout</h1>
        {account ? <p className="text-sm text-ink-soft">Signed in as {account.full_name}. This order will be saved in <Link to="/account" className="underline">your account</Link>.</p>
          : <div className="rounded-2xl border border-blush-200 bg-blush-50 p-3 text-sm text-blush-900"><Link to="/account/sign-in?next=/checkout" className="font-semibold underline">Sign in</Link> or <Link to="/account/sign-up?next=/checkout" className="font-semibold underline">create an account</Link> to keep all your orders in one place. You can also order without an account.</div>}
        <section className="card space-y-3 p-4">
          <h2 className="font-semibold">Your details</h2>
          <Field label="Full name"><input className="input" required minLength={2} autoComplete="name" value={f.customer_name} onChange={(e) => set("customer_name", e.target.value)} /></Field>
          <Field label="Phone number" hint="We'll call or WhatsApp you on this number about the order."><input className="input" required type="tel" autoComplete="tel" placeholder="024 000 0000" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
          <Field label="Email (optional)"><input className="input" type="email" autoComplete="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></Field>
        </section>
        <section className="card space-y-3 p-4">
          <h2 className="font-semibold">Delivery or pickup</h2>
          <div className="grid grid-cols-2 gap-2">{[["delivery", "Deliver to me"], ["pickup", "I'll pick up"]].map(([k, l]) => <label key={k} className={`cursor-pointer rounded-xl border p-3 text-center font-medium ${f.fulfilment === k ? "border-blush-600 bg-blush-50 text-blush-800" : "border-cream-300"}`}><input type="radio" className="sr-only" checked={f.fulfilment === k} onChange={() => set("fulfilment", k)} />{l}</label>)}</div>
          {f.fulfilment === "delivery" ? <>
            <Field label="Delivery address / area"><textarea className="input" required rows={2} value={f.delivery_address} onChange={(e) => set("delivery_address", e.target.value)} /></Field>
            <Field label="Nearest landmark (optional)"><input className="input" value={f.landmark} onChange={(e) => set("landmark", e.target.value)} /></Field>
            <p className="text-sm text-ink-soft">Delivery fee: {money(fee)}. For far locations we may call you about the fee before dispatch.</p>
          </> : <p className="text-sm text-ink-soft">Pick up from: {b.address || "the shop"}. We'll tell you when it's ready.</p>}
        </section>
        <section className="card space-y-3 p-4">
          <h2 className="font-semibold">Payment</h2>
          <div className="space-y-2">{options.map(([k, l]) => <label key={k} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${payOpt === k ? "border-blush-600 bg-blush-50" : "border-cream-300"}`}><input type="radio" className="h-5 w-5 accent-blush-600" checked={payOpt === k} onChange={() => set("payment_option", k)} /><span className="font-medium">{l}</span></label>)}</div>
          {payOpt === "momo" || payOpt === "bank" ? <p className="text-sm text-ink-soft">After you place the order we show you where to send the money. Your order is confirmed once we see the payment.</p> : null}
          <Field label="Note for the shop (optional)"><textarea className="input" rows={2} value={f.customer_note} onChange={(e) => set("customer_note", e.target.value)} /></Field>
        </section>
      </div>
      <aside className="h-fit space-y-3 md:sticky md:top-20">
        <div className="card p-4">
          <h2 className="font-semibold">Order summary</h2>
          <ul className="mt-3 space-y-2 text-sm">{lines.map(({ line, product, variant }) => <li key={line.variant_id} className="flex justify-between gap-2"><span>{line.qty} × {product.name}{product.variants.length > 1 ? ` (${variant.name})` : ""}</span><span>{money(line.qty * Number(variant.price))}</span></li>)}</ul>
          <div className="mt-3 space-y-1 border-t border-cream-300 pt-3 text-sm">
            <div className="flex justify-between"><span>Subtotal</span><span>{money(subtotal)}</span></div>
            <div className="flex justify-between"><span>Delivery</span><span>{money(fee)}</span></div>
            <div className="flex justify-between text-lg font-semibold"><span>Total</span><span>{money(subtotal + fee)}</span></div>
          </div>
        </div>
        <label className="flex gap-2 text-xs text-ink-soft"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-blush-600" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I agree that {b.short_name || "the shop"} may use my name, phone and address to process and deliver this order.</label>
        {err ? <Alert kind="error">{err}</Alert> : null}
        <button className="btn-primary w-full py-3 text-base" disabled={busy}>{busy ? "Placing order…" : "Place order"}</button>
        <p className="text-center text-xs text-ink-faint">Prices and stock are checked again when you place the order.</p>
      </aside>
    </form>
  );
}

interface Tracked { order_no: string; status: string; created_at: string; total: number; paid: number; pending: number; fulfilment: string; payment_option: string; delivery_fee: number; delivery_status: string | null;
  items: { name: string; variant: string; qty: number; unit_price: number; line_total: number }[]; history: { status: string; at: string }[] }
const STATUS: Record<string, string> = { new: "Received, waiting for payment or confirmation", awaiting_confirmation: "Payment details received, we're checking", confirmed: "Confirmed", processing: "Being prepared",
  ready_for_pickup: "Ready for pickup", dispatched: "On the way", delivered: "Completed", cancelled: "Cancelled", returned: "Returned" };
export const statusText = (s: string) => STATUS[s] ?? s.replace(/_/g, " ");

export function TrackForm() {
  const nav = useNavigate();
  const last = (() => { try { return JSON.parse(localStorage.getItem("bisma_last_order") || "null") as { order_no: string; token: string } | null; } catch { return null; } })();
  const [no, setNo] = useState(""); const [tok, setTok] = useState("");
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="font-serif text-3xl text-ink">Track your order</h1>
      {last ? <Link to={`/order/${last.order_no}?t=${last.token}`} className="btn-primary mt-5 w-full">See my last order ({last.order_no})</Link> : null}
      <form className="card mt-5 space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); nav(`/order/${no.trim().toUpperCase()}?t=${tok.trim()}`); }}>
        <Field label="Order number"><input className="input" required placeholder="ORD-1001" value={no} onChange={(e) => setNo(e.target.value)} /></Field>
        <Field label="Tracking code" hint="It is in the link we gave you when you ordered."><input className="input" required value={tok} onChange={(e) => setTok(e.target.value)} /></Field>
        <button className="btn-secondary w-full">Track</button>
      </form>
    </div>
  );
}

export function OrderStatus() {
  const { no = "" } = useParams(); const [sp] = useSearchParams(); const token = sp.get("t") ?? ""; const isNew = sp.get("new") === "1";
  const { cat } = useStore();
  const { account } = useCustomer();
  const [saved, setSaved] = useState(false);
  const [o, setO] = useState<Tracked | null | undefined>(undefined);
  const [ref, setRef] = useState(""); const [amt, setAmt] = useState(""); const [method, setMethod] = useState("momo");
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ k: "ok" | "error"; t: string } | null>(null);
  const load = async () => { const { data } = await supabase.rpc("track_order", { p_order_no: no, p_token: token }); setO((data as Tracked) ?? null); };
  useEffect(() => { void load(); }, [no, token]); // eslint-disable-line react-hooks/exhaustive-deps
  if (o === undefined) return <div className="py-24"><Spinner /></div>;
  if (!o) return <div className="mx-auto max-w-md px-4 py-20 text-center text-ink-soft">We couldn't find that order. Check the order number and tracking code. <Link to="/track" className="underline">Try again</Link></div>;
  const b = cat?.business;
  const due = Math.round((Number(o.total) - Number(o.paid) - Number(o.pending)) * 100) / 100;
  const open = !["cancelled", "returned", "delivered"].includes(o.status);
  const link = `${location.origin}/order/${o.order_no}?t=${token}`;
  const wa = waLink(b?.whatsapp, `Hello, about my order ${o.order_no}.`);
  async function sendRef(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    const { error } = await supabase.rpc("submit_payment_reference", { p_order_no: o!.order_no, p_token: token, p_method: method, p_reference: ref, p_amount: Number(amt || due) });
    setBusy(false);
    if (error) setMsg({ k: "error", t: errMsg(error) }); else { setMsg({ k: "ok", t: "Thank you. We'll confirm your payment shortly." }); setRef(""); setAmt(""); void load(); }
  }
  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 py-8">
      {isNew ? <div className="rounded-2xl bg-emerald-50 p-4 text-emerald-900"><div className="text-lg font-semibold">Thank you! Your order {o.order_no} has been received.</div><p className="mt-1 text-sm">Save this page link to check your order later: <button className="underline" onClick={() => void navigator.clipboard?.writeText(link)}>copy link</button>.</p></div> : null}
      <div className="card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h1 className="font-serif text-2xl">Order {o.order_no}</h1><span className="text-sm text-ink-soft">{dateTime(o.created_at)}</span></div>
        <div className="mt-2 inline-block rounded-full bg-blush-100 px-3 py-1 text-sm font-semibold text-blush-800">{statusText(o.status)}</div>
        {o.delivery_status && o.status !== "delivered" ? <div className="mt-1 text-sm text-ink-soft">Delivery: {o.delivery_status.replace(/_/g, " ")}</div> : null}
        <ul className="mt-4 space-y-1 text-sm">{o.items?.map((i, k) => <li key={k} className="flex justify-between"><span>{Number(i.qty)} × {i.name}{i.variant && i.variant !== "Standard" ? ` (${i.variant})` : ""}</span><span>{money(i.line_total)}</span></li>)}</ul>
        <div className="mt-3 space-y-1 border-t border-cream-300 pt-3 text-sm">
          {Number(o.delivery_fee) > 0 ? <div className="flex justify-between"><span>Delivery</span><span>{money(o.delivery_fee)}</span></div> : null}
          <div className="flex justify-between font-semibold"><span>Total</span><span>{money(o.total)}</span></div>
          <div className="flex justify-between text-emerald-700"><span>Paid (confirmed)</span><span>{money(o.paid)}</span></div>
          {Number(o.pending) > 0 ? <div className="flex justify-between text-amber-700"><span>Being checked</span><span>{money(o.pending)}</span></div> : null}
        </div>
      </div>
      {open && due > 0 && (o.payment_option === "momo" || o.payment_option === "bank") ? <div className="card space-y-3 p-4">
        <h2 className="font-semibold">How to pay {money(due)}</h2>
        {b?.momo_number ? <div className="rounded-xl bg-cream-100 p-3 text-sm"><div className="font-semibold">Mobile Money</div><div>Number: <span className="font-mono text-base">{b.momo_number}</span></div>{b.momo_name ? <div>Name: {b.momo_name}</div> : null}<div>Reference: <span className="font-mono">{o.order_no}</span></div></div> : null}
        {b?.bank_details ? <div className="whitespace-pre-line rounded-xl bg-cream-100 p-3 text-sm"><div className="font-semibold">Bank transfer</div>{b.bank_details}<div>Reference: <span className="font-mono">{o.order_no}</span></div></div> : null}
        {!b?.momo_number && !b?.bank_details ? <p className="text-sm text-ink-soft">The shop will contact you with payment details.</p> : null}
        <form onSubmit={sendRef} className="space-y-2 border-t border-cream-300 pt-3">
          <div className="text-sm font-medium">Already paid? Send us the transaction ID</div>
          <div className="flex flex-wrap gap-2">
            <select className="input w-auto" value={method} onChange={(e) => setMethod(e.target.value)}><option value="momo">Mobile Money</option><option value="bank">Bank transfer</option></select>
            <input className="input flex-1" required minLength={4} placeholder="Transaction ID" value={ref} onChange={(e) => setRef(e.target.value)} />
            <input className="input w-32" type="number" step="0.01" min="0.01" max={due} placeholder={String(due)} value={amt} onChange={(e) => setAmt(e.target.value)} aria-label="Amount paid" />
          </div>
          <button className="btn-primary w-full" disabled={busy}>{busy ? "Sending…" : "Send payment details"}</button>
          <p className="text-xs text-ink-faint">We confirm every payment against our records before preparing your order.</p>
        </form>
      </div> : null}
      {msg ? <Alert kind={msg.k}>{msg.t}</Alert> : null}
      {o.history?.length ? <div className="card p-4"><h2 className="font-semibold">Progress</h2><ol className="mt-2 space-y-1 text-sm">{o.history.map((h, i) => <li key={i} className="flex justify-between gap-3"><span>{statusText(h.status)}</span><span className="text-ink-soft">{dateTime(h.at)}</span></li>)}</ol></div> : null}
      {account && !isNew ? (saved ? <Alert kind="ok">This order is in <Link to="/account" className="underline">your account</Link>.</Alert>
        : <button className="btn-secondary w-full" onClick={async () => { const { error } = await shop.rpc("claim_order", { p_order_no: o.order_no, p_token: token }); if (error) setMsg({ k: "error", t: errMsg(error) }); else setSaved(true); }}>Save this order to my account</button>) : null}
      {!account && isNew ? <p className="text-center text-sm text-ink-soft"><Link to={`/account/sign-up?next=${encodeURIComponent(`/order/${o.order_no}?t=${token}`)}`} className="font-medium text-blush-700 underline">Create an account</Link> to keep all your orders in one place.</p> : null}
      {wa ? <a href={wa} target="_blank" rel="noreferrer" className="btn-secondary w-full">Questions? WhatsApp us</a> : null}
    </div>
  );
}
