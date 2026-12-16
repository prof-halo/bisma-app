import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase, errMsg } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import { dateTime, money } from "../../lib/format";
import { loadImage, cropToBlob } from "../../lib/images";
import type { InventoryItem } from "../../lib/types";
import { Alert, Empty, Field, Modal, PageHeader, Spinner, useToast } from "../../components/ui";
import { CustomerPicker, type CustomerLite } from "../../components/CustomerPicker";
import { PaymentRows, methodLabel, type PayRow } from "../../components/Payments";
import { statusText } from "../../store/Checkout";

export interface OrderRow {
  id: string; order_no: string; tracking_token: string; source: string; customer_id: string; customer_name: string; phone: string; email: string | null; fulfilment: "delivery" | "pickup";
  delivery_address: string | null; landmark: string | null; delivery_fee: number; subtotal: number; discount: number; total: number; payment_option: string; status: string;
  customer_note: string | null; staff_note: string | null; sale_id: string | null; hold_until: string | null; created_at: string; account_id?: string | null; order_paid?: number; order_pending?: number; order_balance?: number;
}
const TABS: [string, string, string[]][] = [
  ["open", "Needs action", ["new", "awaiting_confirmation", "confirmed", "processing"]],
  ["ready", "Ready / on the way", ["ready_for_pickup", "dispatched"]],
  ["done", "Completed", ["delivered"]],
  ["closed", "Cancelled / returned", ["cancelled", "returned"]],
];
const SOURCES = ["website", "whatsapp", "facebook", "instagram", "phone", "other"];
const badge = (s: string) => ({ new: "bg-blush-600 text-white", awaiting_confirmation: "bg-amber-100 text-amber-900", confirmed: "bg-sky-100 text-sky-900", processing: "bg-sky-100 text-sky-900",
  ready_for_pickup: "bg-violet-100 text-violet-900", dispatched: "bg-violet-100 text-violet-900", delivered: "bg-emerald-100 text-emerald-900" } as Record<string, string>)[s] ?? "bg-cream-200 text-ink-soft";
export const OrderBadge = ({ s }: { s: string }) => <span className={`badge ${badge(s)}`}>{s.replace(/_/g, " ")}</span>;
const SELECT = "*, order_paid, order_pending, order_balance";

export function OrdersList() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") ?? "open"; const q = sp.get("q") ?? ""; const src = sp.get("src") ?? "";
  const statuses = TABS.find((t) => t[0] === tab)?.[2] ?? TABS[0][2];
  const counts = useQuery(() => supabase.rpc("order_counts"), []);
  const list = useQuery(() => {
    let r = supabase.from("online_orders").select(SELECT).in("status", statuses).order("created_at", { ascending: tab === "open" }).limit(200);
    if (src) r = r.eq("source", src);
    if (q.trim()) r = r.or(`order_no.ilike.%${q.trim()}%,customer_name.ilike.%${q.trim()}%,phone.ilike.%${q.trim()}%`);
    return r;
  }, [tab, q, src]);
  const c = (counts.data ?? {}) as Record<string, number>;
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const rows = (list.data ?? []) as OrderRow[];
  return (
    <div>
      <PageHeader title="Orders" subtitle="Website, WhatsApp, Facebook, Instagram and phone orders" actions={<><Link to="/manage/requests" className="btn-secondary">Item requests</Link>{can("orders.enter") ? <Link to="/manage/orders/new" className="btn-primary">+ Enter an order</Link> : null}</>} />
      <div className="mb-3 flex flex-wrap gap-2">{TABS.map(([k, l, ss]) => { const n = ss.reduce((a, s) => a + (c[s] ?? 0), 0); return <button key={k} onClick={() => set("tab", k === "open" ? "" : k)} className={`rounded-full px-4 py-2 text-sm font-medium ${tab === k ? "bg-blush-600 text-white" : "bg-white text-ink-soft ring-1 ring-cream-300"}`}>{l}{n ? ` (${n})` : ""}</button>; })}</div>
      <div className="mb-4 flex flex-wrap gap-2">
        <input className="input max-w-xs" type="search" placeholder="Order no, name or phone" value={q} onChange={(e) => set("q", e.target.value)} />
        <select className="input w-auto" value={src} onChange={(e) => set("src", e.target.value)}><option value="">All sources</option>{SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}</select>
      </div>
      {list.loading ? <Spinner /> : list.error ? <Alert kind="error">{errMsg(list.error)}</Alert> : !rows.length ? <Empty title="No orders here" /> : (
        <div className="card divide-y divide-cream-200">
          {rows.map((o) => (
            <Link key={o.id} to={`/manage/orders/${o.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 hover:bg-cream-50">
              <div className="w-28 font-mono text-sm font-semibold">{o.order_no}</div>
              <div className="min-w-0 flex-1"><div className="font-medium">{o.customer_name}</div><div className="text-xs text-ink-soft">{o.phone} · {o.source}{o.account_id ? " (account)" : ""} · {o.fulfilment} · {dateTime(o.created_at)}</div></div>
              <OrderBadge s={o.status} />
              <div className="w-32 text-right"><div className="font-semibold">{money(o.total)}</div>
                <div className={`text-xs ${Number(o.order_balance) > 0 ? "text-amber-700" : "text-emerald-700"}`}>{Number(o.order_balance) > 0 ? `Due ${money(o.order_balance)}` : "Paid"}{Number(o.order_pending) > 0 ? " · to check" : ""}</div></div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

interface Hist { id: number; from_status: string | null; to_status: string; note: string | null; changed_by_name: string | null; at: string }
interface Item { id: string; product_name: string; variant_name: string; qty: number; unit_price: number; discount: number; line_total: number }
interface Pay { amount: number; payments: { id: string; payment_no: string; method: string; amount: number; status: string; reference: string | null; recorded_by_name: string | null; paid_at: string } }
interface Delivery { id: string; delivery_no: string; status: string; delivery_person: string | null; delivery_phone: string | null; address: string | null; landmark: string | null; fee: number;
  dispatched_at: string | null; delivered_at: string | null; proof_path: string | null; failure_reason: string | null; notes: string | null }

const NEXT: Record<string, string[]> = {
  new: ["confirmed", "cancelled"], awaiting_confirmation: ["confirmed", "cancelled"], confirmed: ["processing", "ready_for_pickup", "dispatched", "delivered", "cancelled"],
  processing: ["ready_for_pickup", "dispatched", "delivered", "cancelled"], ready_for_pickup: ["delivered", "cancelled"], dispatched: ["delivered", "cancelled", "returned"],
};
const ACTION: Record<string, string> = { confirmed: "Confirm order", processing: "Start preparing", ready_for_pickup: "Ready for pickup", dispatched: "Dispatch", delivered: "Mark completed (creates the sale)", cancelled: "Cancel order", returned: "Mark returned" };

export function OrderDetail() {
  const { id = "" } = useParams();
  const { can } = useAuth();
  const { toast, toastNode } = useToast();
  const o = useQuery(() => supabase.from("online_orders").select(SELECT).eq("id", id).single(), [id]);
  const items = useQuery(() => supabase.from("order_items").select("*").eq("order_id", id), [id]);
  const hist = useQuery(() => supabase.from("order_status_history").select("*").eq("order_id", id).order("at"), [id]);
  const pays = useQuery(() => supabase.from("payment_allocations").select("amount, payments(id, payment_no, method, amount, status, reference, recorded_by_name, paid_at)").eq("order_id", id), [id]);
  const del = useQuery(() => supabase.from("deliveries").select("*").eq("order_id", id).maybeSingle(), [id]);
  const [act, setAct] = useState<string | null>(null); const [note, setNote] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const reload = () => { o.reload(); hist.reload(); pays.reload(); del.reload(); };
  if (o.loading) return <Spinner />;
  if (!o.data) return <Alert kind="error">Order not found.</Alert>;
  const ord = o.data as OrderRow;
  const d = del.data as Delivery | null;
  const next = (NEXT[ord.status] ?? []).filter((s) => !(s === "ready_for_pickup" && ord.fulfilment !== "pickup") && !(s === "dispatched" && ord.fulfilment !== "delivery"));
  const balance = Number(ord.order_balance ?? 0);
  const payList = ((pays.data as unknown as Pay[] | null) ?? []).filter((p) => p.payments);

  async function change() {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("set_order_status", { p_order: id, p_status: act, p_note: note || null });
    setBusy(false);
    if (error) { setErr(errMsg(error)); return; }
    toast(act === "delivered" ? "Order completed and recorded as a sale." : "Order updated."); setAct(null); setNote(""); reload();
  }
  const msg = `Hello ${ord.customer_name}, this is BISMA about your order ${ord.order_no} (${money(ord.total)}). Status: ${statusText(ord.status)}. Track it here: ${location.origin}/order/${ord.order_no}?t=${ord.tracking_token}`;
  const wa = `https://wa.me/${ord.phone.replace(/\D/g, "").replace(/^0/, "233")}?text=${encodeURIComponent(msg)}`;

  return (
    <div className="space-y-4">
      {toastNode}
      <PageHeader title={`Order ${ord.order_no}`} subtitle={<span className="flex flex-wrap items-center gap-2"><OrderBadge s={ord.status} /> {ord.source} · {dateTime(ord.created_at)}</span>}
        actions={<><a href={wa} target="_blank" rel="noreferrer" className="btn-secondary">WhatsApp customer</a>{ord.sale_id ? <Link to={`/manage/sales/${ord.sale_id}`} className="btn-secondary">View sale / receipt</Link> : null}</>} />
      {ord.status === "new" && ord.hold_until ? <Alert kind="warn">Stock is held for this order until {dateTime(ord.hold_until)}. If it is not confirmed or paid by then, it is cancelled automatically and the stock is released.</Alert> : null}
      {Number(ord.order_pending) > 0 ? <Alert kind="warn">The customer sent payment details for {money(ord.order_pending)}. {can("orders.verify_payment") ? <>Check your MoMo or bank statement, then confirm it in <Link className="underline" to="/manage/payments">Payments</Link>.</> : "The CEO must confirm the money arrived."}</Alert> : null}
      {can("orders.manage") && next.length ? <div className="flex flex-wrap gap-2">{next.map((s) => <button key={s} className={s === "cancelled" || s === "returned" ? "btn-ghost text-red-700" : s === next[0] ? "btn-primary" : "btn-secondary"} onClick={() => { setAct(s); setErr(null); }}>{ACTION[s]}</button>)}</div> : null}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-4 lg:col-span-2">
          <h2 className="font-semibold">Items</h2>
          <table className="mt-2 w-full text-sm"><tbody>{((items.data ?? []) as Item[]).map((i) => <tr key={i.id} className="border-b border-cream-200"><td className="py-2">{i.product_name}{i.variant_name !== "Standard" ? ` (${i.variant_name})` : ""}</td><td className="text-right">{Number(i.qty)} × {money(i.unit_price)}</td><td className="w-28 text-right">{money(i.line_total)}{Number(i.discount) > 0 ? <div className="text-xs text-ink-soft">−{money(i.discount)}</div> : null}</td></tr>)}</tbody></table>
          <div className="mt-3 space-y-1 text-sm">
            <div className="flex justify-between"><span>Subtotal</span><span>{money(ord.subtotal)}</span></div>
            {Number(ord.discount) > 0 ? <div className="flex justify-between"><span>Discount</span><span>−{money(ord.discount)}</span></div> : null}
            <div className="flex justify-between"><span>Delivery fee</span><span>{money(ord.delivery_fee)}</span></div>
            <div className="flex justify-between text-base font-semibold"><span>Total</span><span>{money(ord.total)}</span></div>
            <div className="flex justify-between text-emerald-700"><span>Paid (confirmed)</span><span>{money(ord.order_paid)}</span></div>
            <div className={`flex justify-between font-semibold ${balance > 0 ? "text-amber-700" : "text-emerald-700"}`}><span>Balance</span><span>{money(balance)}</span></div>
          </div>
        </div>
        <div className="card space-y-1 p-4 text-sm">
          <h2 className="font-semibold">Customer</h2>
          <div className="font-medium">{ord.customer_name}</div>
          <div><a className="underline" href={`tel:${ord.phone}`}>{ord.phone}</a></div>
          {ord.email ? <div>{ord.email}</div> : null}
          <Link to={`/manage/customers/${ord.customer_id}`} className="text-blush-700 underline">Customer record</Link>
          <div className="pt-2 font-semibold">{ord.fulfilment === "delivery" ? "Delivery" : "Pickup at shop"}</div>
          {ord.delivery_address ? <div>{ord.delivery_address}</div> : null}
          {ord.landmark ? <div className="text-ink-soft">Near {ord.landmark}</div> : null}
          <div className="pt-2">Payment choice: {ord.payment_option.replace(/_/g, " ")}</div>
          {ord.customer_note ? <div className="rounded-lg bg-cream-100 p-2">Customer note: {ord.customer_note}</div> : null}
          {ord.staff_note ? <div className="rounded-lg bg-cream-100 p-2">Staff note: {ord.staff_note}</div> : null}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Payments</h2>{balance > 0 && !ord.sale_id && !["cancelled", "returned"].includes(ord.status) && (can("orders.manage") || can("orders.enter")) ? <button className="btn-secondary px-3 py-1.5 text-sm" onClick={() => setPayOpen(true)}>Record payment</button> : null}</div>
          {!payList.length ? <p className="mt-2 text-sm text-ink-soft">No payments yet.</p> : <ul className="mt-2 divide-y divide-cream-200 text-sm">{payList.map((p) => <li key={p.payments.id} className="flex justify-between gap-2 py-2"><span>{p.payments.payment_no} · {methodLabel(p.payments.method)}{p.payments.reference ? ` · ${p.payments.reference}` : ""}<div className="text-xs text-ink-soft">{p.payments.recorded_by_name} · {dateTime(p.payments.paid_at)}</div></span><span className="text-right">{money(p.amount)}<div className={`text-xs ${p.payments.status === "confirmed" ? "text-emerald-700" : p.payments.status === "pending" ? "text-amber-700" : "text-red-700 line-through"}`}>{p.payments.status}</div></span></li>)}</ul>}
        </div>
        <div className="card p-4"><h2 className="font-semibold">History</h2><ol className="mt-2 space-y-2 text-sm">{((hist.data ?? []) as Hist[]).map((h) => <li key={h.id}><div className="flex justify-between gap-2"><span className="font-medium">{h.to_status.replace(/_/g, " ")}</span><span className="text-ink-soft">{dateTime(h.at)}</span></div><div className="text-xs text-ink-soft">{[h.changed_by_name, h.note].filter(Boolean).join(" · ")}</div></li>)}</ol></div>
      </div>
      {d ? <DeliveryPanel order={ord} d={d} onChange={reload} /> : null}

      <Modal open={!!act} title={act ? ACTION[act] : ""} onClose={() => setAct(null)} footer={<><button className="btn-ghost" onClick={() => setAct(null)}>Back</button><button className={act === "cancelled" || act === "returned" ? "btn-danger" : "btn-primary"} disabled={busy} onClick={() => void change()}>{busy ? "Saving…" : ACTION[act ?? ""]}</button></>}>
        {act === "delivered" ? <p className="mb-3 text-sm text-ink-soft">This records one sale for the order and takes the reserved stock out of inventory. {balance > 0 ? <strong className="text-amber-800">{money(balance)} is still unpaid and will show as the customer's debt.</strong> : null}</p> : null}
        {act === "cancelled" ? <p className="mb-3 text-sm text-ink-soft">Reserved stock goes back on sale. Unconfirmed payment details are rejected. {Number(ord.order_paid) > 0 ? <strong className="text-red-700">{money(ord.order_paid)} was paid: the CEO is told to refund it.</strong> : null}</p> : null}
        <Field label={act === "cancelled" || act === "returned" ? "Reason (required)" : "Note (optional)"}><textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
      </Modal>
      <OrderPaymentModal open={payOpen} order={ord} onClose={() => setPayOpen(false)} onDone={() => { setPayOpen(false); toast("Payment recorded."); reload(); }} />
    </div>
  );
}

function OrderPaymentModal({ open, order, onClose, onDone }: { open: boolean; order: OrderRow; onClose: () => void; onDone: () => void }) {
  const { can } = useAuth();
  const [method, setMethod] = useState("momo"); const [amount, setAmount] = useState(""); const [ref, setRef] = useState(""); const [received, setReceived] = useState(true);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const max = Number(order.order_balance ?? 0) - Number(order.order_pending ?? 0);
  async function save() {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("record_order_payment", { p_order: order.id, p_amount: Number(amount), p_method: method, p_reference: ref || null, p_received: received });
    setBusy(false); if (error) setErr(errMsg(error)); else { setAmount(""); setRef(""); onDone(); }
  }
  return (
    <Modal open={open} title={`Payment for ${order.order_no}`} onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || !(Number(amount) > 0)} onClick={() => void save()}>{busy ? "Saving…" : "Record"}</button></>}>
      <div className="space-y-3">
        <div className="flex gap-2"><select className="input w-40" value={method} onChange={(e) => setMethod(e.target.value)}><option value="cash">Cash</option><option value="momo">Mobile Money</option><option value="bank">Bank transfer</option><option value="card">Card</option></select>
          <input className="input text-right" type="number" step="0.01" min="0" max={max} placeholder={String(max)} value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        {method !== "cash" ? <><input className="input" placeholder="Transaction ID / reference" value={ref} onChange={(e) => setRef(e.target.value)} />
          {can("orders.verify_payment") ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={received} onChange={(e) => setReceived(e.target.checked)} /> I have seen this money arrive</label>
            : <p className="text-xs text-amber-700">Recorded as pending until the CEO confirms it arrived.</p>}</> : null}
        {err ? <Alert kind="error">{err}</Alert> : null}
      </div>
    </Modal>
  );
}

const DSTEPS: [string, string][] = [["awaiting_dispatch", "Waiting"], ["dispatched", "Dispatched"], ["in_transit", "On the way"], ["failed", "Failed"]];
function DeliveryPanel({ order, d, onChange }: { order: OrderRow; d: Delivery; onChange: () => void }) {
  const { can } = useAuth();
  const edit = can("deliveries.manage") && !["delivered", "returned"].includes(d.status) && !["cancelled", "returned"].includes(order.status);
  const [f, setF] = useState({ delivery_person: d.delivery_person ?? "", delivery_phone: d.delivery_phone ?? "", notes: d.notes ?? "", failure_reason: "" });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [proof, setProof] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  async function save(extra: Record<string, string> = {}) {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("update_delivery", { p_order: order.id, p: { ...f, ...extra } });
    setBusy(false); if (error) setErr(errMsg(error)); else onChange();
  }
  async function upload(file: File) {
    setBusy(true); setErr(null);
    try {
      const img = await loadImage(file); const blob = await cropToBlob(img, 0, 0, img.naturalWidth, img.naturalHeight, 1400);
      const path = `${order.id}/${Date.now()}.jpg`;
      const { error } = await supabase.storage.from("delivery-proofs").upload(path, blob, { contentType: "image/jpeg" });
      if (error) throw error;
      await save({ proof_path: path });
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  }
  async function viewProof() { const { data } = await supabase.storage.from("delivery-proofs").createSignedUrl(d.proof_path!, 600); setProof(data?.signedUrl ?? null); }
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Delivery {d.delivery_no}</h2><span className="badge bg-cream-200">{d.status.replace(/_/g, " ")}</span></div>
      <div className="mt-1 text-sm text-ink-soft">{d.address}{d.landmark ? ` · near ${d.landmark}` : ""} · fee {money(d.fee)}{d.dispatched_at ? ` · dispatched ${dateTime(d.dispatched_at)}` : ""}{d.delivered_at ? ` · delivered ${dateTime(d.delivered_at)}` : ""}</div>
      {d.failure_reason ? <div className="mt-1 text-sm text-red-700">Failed: {d.failure_reason}</div> : null}
      {edit ? <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Delivery person / rider"><input className="input" value={f.delivery_person} onChange={(e) => setF({ ...f, delivery_person: e.target.value })} /></Field>
        <Field label="Rider phone"><input className="input" type="tel" value={f.delivery_phone} onChange={(e) => setF({ ...f, delivery_phone: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Field label="Notes"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button className="btn-secondary" disabled={busy} onClick={() => void save()}>Save details</button>
          {DSTEPS.filter(([k]) => k !== d.status && k !== "failed" && k !== "awaiting_dispatch").map(([k, l]) => <button key={k} className="btn-primary" disabled={busy} onClick={() => void save({ status: k })}>Mark {l.toLowerCase()}</button>)}
          <button className="btn-secondary" disabled={busy} onClick={() => fileRef.current?.click()}>{d.proof_path ? "Replace" : "Add"} proof photo</button>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const fl = e.target.files?.[0]; if (fl) void upload(fl); e.target.value = ""; }} />
        </div>
        <div className="flex gap-2 sm:col-span-2"><input className="input" placeholder="If delivery failed: why?" value={f.failure_reason} onChange={(e) => setF({ ...f, failure_reason: e.target.value })} /><button className="btn-ghost text-red-700" disabled={busy || f.failure_reason.trim().length < 3} onClick={() => void save({ status: "failed" })}>Mark failed</button></div>
        <p className="text-xs text-ink-soft sm:col-span-2">When the customer receives the items, use “Mark completed” at the top. That records the sale.</p>
      </div> : null}
      {d.proof_path ? <div className="mt-3"><button className="text-sm text-blush-700 underline" onClick={() => void viewProof()}>View proof of delivery</button>{proof ? <img src={proof} alt="Proof of delivery" className="mt-2 max-h-80 rounded-xl" /> : null}</div> : null}
      {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
    </div>
  );
}

export function Deliveries() {
  const [st, setSt] = useState("active");
  const list = useQuery(() => {
    const r = supabase.from("deliveries").select("*, online_orders!inner(id, order_no, customer_name, phone, status, total)").order("created_at", { ascending: false }).limit(200);
    return st === "active" ? r.in("status", ["awaiting_dispatch", "dispatched", "in_transit", "failed"]) : r.in("status", ["delivered", "returned"]);
  }, [st]);
  type Row = Delivery & { online_orders: { id: string; order_no: string; customer_name: string; phone: string; status: string; total: number } };
  const rows = (list.data ?? []) as Row[];
  return (
    <div>
      <PageHeader title="Deliveries" subtitle="Assign riders, track dispatch and keep proof of delivery" />
      <div className="mb-4 flex gap-2">{[["active", "In progress"], ["done", "Finished"]].map(([k, l]) => <button key={k} onClick={() => setSt(k)} className={`rounded-full px-4 py-2 text-sm font-medium ${st === k ? "bg-blush-600 text-white" : "bg-white text-ink-soft ring-1 ring-cream-300"}`}>{l}</button>)}</div>
      {list.loading ? <Spinner /> : !rows.length ? <Empty title="No deliveries here" /> : <div className="card divide-y divide-cream-200">{rows.map((d) => (
        <Link key={d.id} to={`/manage/orders/${d.online_orders.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 hover:bg-cream-50">
          <div className="w-24 font-mono text-sm">{d.delivery_no}</div>
          <div className="min-w-0 flex-1"><div className="font-medium">{d.online_orders.customer_name} · {d.online_orders.order_no}</div><div className="text-xs text-ink-soft">{d.address}{d.landmark ? ` · near ${d.landmark}` : ""}{d.delivery_person ? ` · rider ${d.delivery_person}` : ""}</div></div>
          <span className={`badge ${d.status === "failed" ? "bg-red-100 text-red-800" : "bg-cream-200"}`}>{d.status.replace(/_/g, " ")}</span>
          <OrderBadge s={d.online_orders.status} />
        </Link>))}</div>}
    </div>
  );
}

export function OrderEntry() {
  const nav = useNavigate();
  const { can, business } = useAuth();
  const inv = useQuery(() => supabase.from("inventory_items").select("*").eq("active", true).order("product_name"), []);
  const [source, setSource] = useState("whatsapp");
  const [cust, setCust] = useState<CustomerLite | null>(null);
  const [name, setName] = useState(""); const [phone, setPhone] = useState("");
  const [ful, setFul] = useState<"delivery" | "pickup">("delivery");
  const [addr, setAddr] = useState(""); const [landmark, setLandmark] = useState(""); const [fee, setFee] = useState(String(business?.default_delivery_fee ?? 0));
  const [payOpt, setPayOpt] = useState("momo"); const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<{ item: InventoryItem; qty: number; discount: string }[]>([]);
  const [pays, setPays] = useState<PayRow[]>([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [ref] = useState(() => crypto.randomUUID());
  const all = (inv.data ?? []) as InventoryItem[];
  const found = useMemo(() => { const w = search.toLowerCase().split(/\s+/).filter(Boolean); return w.length ? all.filter((i) => w.every((x) => `${i.product_name} ${i.variant_name} ${i.sku} ${i.barcode ?? ""}`.toLowerCase().includes(x))).slice(0, 8) : []; }, [search, all]);
  const sub = lines.reduce((a, l) => a + l.qty * Number(l.item.retail_price) - (Number(l.discount) || 0), 0);
  const total = sub + (ful === "delivery" ? Number(fee) || 0 : 0);
  function addItem(i: InventoryItem) { setLines((ls) => ls.some((l) => l.item.variant_id === i.variant_id) ? ls.map((l) => l.item.variant_id === i.variant_id ? { ...l, qty: l.qty + 1 } : l) : [...ls, { item: i, qty: 1, discount: "" }]); setSearch(""); }
  async function submit() {
    setBusy(true); setErr(null);
    const { data, error } = await supabase.rpc("enter_order", { p: {
      client_ref: ref, source, customer_name: cust?.name ?? name, phone: cust?.phone ?? phone, fulfilment: ful, delivery_address: addr, landmark, delivery_fee: fee, payment_option: payOpt, staff_note: note,
      items: lines.map((l) => ({ variant_id: l.item.variant_id, qty: l.qty, discount: Number(l.discount) || 0 })),
      payments: pays.filter((p) => Number(p.amount) > 0).map((p) => ({ amount: Number(p.amount), method: p.method, reference: p.reference, received: p.received })) } });
    setBusy(false);
    if (error) { setErr(errMsg(error)); inv.reload(); return; }
    nav(`/manage/orders/${(data as { id: string }).id}`, { replace: true });
  }
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title="Enter an order" subtitle="For orders received on WhatsApp, Facebook, Instagram or by phone. Stock is reserved straight away." />
      <div className="card grid gap-3 p-4 sm:grid-cols-2">
        <Field label="Order came from"><select className="input" value={source} onChange={(e) => setSource(e.target.value)}>{SOURCES.filter((s) => s !== "website").map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
        <Field label="Existing customer (optional)"><CustomerPicker value={cust} onChange={setCust} /></Field>
        {!cust ? <><Field label="Customer name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Phone"><input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field></> : null}
        {cust && !cust.phone ? <Field label="Phone (needed for orders)"><input className="input" type="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setCust({ ...cust, phone: e.target.value || null }); }} /></Field> : null}
      </div>
      <div className="card p-4">
        <Field label="Add products"><input className="input" type="search" placeholder="Search name, SKU or barcode" value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
        {found.length ? <ul className="mt-1 divide-y divide-cream-200 rounded-xl border border-cream-300">{found.map((i) => <li key={i.variant_id}><button className="flex w-full justify-between gap-2 p-2 text-left text-sm hover:bg-cream-50 disabled:opacity-40" disabled={Number(i.available) <= 0} onClick={() => addItem(i)}><span>{i.product_name}{i.is_default ? "" : ` (${i.variant_name})`}</span><span>{money(i.retail_price)} · {Number(i.available)} available</span></button></li>)}</ul> : null}
        {lines.length ? <table className="mt-3 w-full text-sm"><tbody>{lines.map((l, k) => <tr key={l.item.variant_id} className="border-b border-cream-200">
          <td className="py-2">{l.item.product_name}{l.item.is_default ? "" : ` (${l.item.variant_name})`}<div className="text-xs text-ink-soft">{money(l.item.retail_price)} · {Number(l.item.available)} available</div></td>
          <td><input className="input w-20" type="number" min="1" max={Number(l.item.available)} value={l.qty} onChange={(e) => setLines(lines.map((x, j) => j === k ? { ...x, qty: Math.max(1, Number(e.target.value) || 1) } : x))} /></td>
          {can("sales.discount") ? <td><input className="input w-24" type="number" min="0" placeholder="Discount" value={l.discount} onChange={(e) => setLines(lines.map((x, j) => j === k ? { ...x, discount: e.target.value } : x))} /></td> : null}
          <td className="text-right">{money(l.qty * Number(l.item.retail_price) - (Number(l.discount) || 0))}</td>
          <td><button className="btn-ghost px-2" onClick={() => setLines(lines.filter((_, j) => j !== k))} aria-label="Remove">✕</button></td></tr>)}</tbody></table> : <p className="mt-2 text-sm text-ink-soft">No products added yet.</p>}
      </div>
      <div className="card grid gap-3 p-4 sm:grid-cols-2">
        <Field label="Fulfilment"><select className="input" value={ful} onChange={(e) => setFul(e.target.value as "delivery" | "pickup")}><option value="delivery">Delivery</option><option value="pickup">Pickup at shop</option></select></Field>
        <Field label="Customer will pay by"><select className="input" value={payOpt} onChange={(e) => setPayOpt(e.target.value)}><option value="momo">Mobile Money</option><option value="bank">Bank transfer</option><option value={ful === "delivery" ? "pay_on_delivery" : "pay_on_pickup"}>{ful === "delivery" ? "Pay on delivery" : "Pay at pickup"}</option></select></Field>
        {ful === "delivery" ? <><Field label="Delivery address"><input className="input" value={addr} onChange={(e) => setAddr(e.target.value)} /></Field><Field label="Landmark"><input className="input" value={landmark} onChange={(e) => setLandmark(e.target.value)} /></Field><Field label="Delivery fee (GH₵)"><input className="input" type="number" min="0" step="0.01" value={fee} onChange={(e) => setFee(e.target.value)} /></Field></> : null}
        <div className="sm:col-span-2"><Field label="Staff note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
      </div>
      <div className="card p-4">
        <div className="flex items-center justify-between"><h2 className="font-semibold">Payment received now (optional)</h2>{!pays.length ? <button className="btn-secondary px-3 py-1.5 text-sm" onClick={() => setPays([{ method: "momo", amount: String(Math.round(total * 100) / 100), reference: "", received: true }])}>+ Add payment</button> : null}</div>
        {pays.length ? <div className="mt-3"><PaymentRows rows={pays} setRows={setPays} total={total} /></div> : <p className="mt-1 text-sm text-ink-soft">Leave empty if the customer has not paid yet.</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-lg">Total <span className="font-semibold">{money(total)}</span></div>
        <button className="btn-primary px-8 py-3" disabled={busy || !lines.length} onClick={() => void submit()}>{busy ? "Saving…" : "Save order and reserve stock"}</button>
      </div>
      {err ? <Alert kind="error">{err}</Alert> : null}
    </div>
  );
}
