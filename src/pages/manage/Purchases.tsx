import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { errMsg, supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import type { InventoryItem } from "../../lib/types";
import { dateOnly, dateTime, money, num } from "../../lib/format";
import { Alert, Empty, Field, Modal, PageHeader, Spinner, Stat, useToast } from "../../components/ui";
import { METHODS, methodLabel } from "../../components/Payments";

const STATUS: Record<string, [string, string]> = { ordered: ["Awaiting goods", "bg-amber-50 text-amber-800"], partially_received: ["Partly received", "bg-blush-50 text-blush-800"], received: ["Received", "bg-emerald-50 text-emerald-700"], cancelled: ["Cancelled", "bg-red-50 text-red-700"] };
interface SupplierBal { supplier_id: string; name: string; total_purchases: number; total_paid: number; balance: number; next_due: string | null }

// ---------------------------------------------------------------- suppliers
export function Suppliers() {
  const { can } = useAuth();
  const list = useQuery(() => supabase.from("suppliers").select("*").order("name"), []);
  const bals = useQuery(() => (can("suppliers.payments") || can("purchases.record") ? supabase.from("supplier_balances").select("*") : Promise.resolve({ data: [], error: null })), []);
  const [edit, setEdit] = useState<Record<string, string | boolean | null> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const bal = (id: string) => (bals.data as SupplierBal[] | null)?.find((b) => b.supplier_id === id);
  const owed = ((bals.data as SupplierBal[] | null) ?? []).reduce((a, b) => a + Math.max(0, Number(b.balance)), 0);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    const row = { name: edit!.name, contact_person: edit!.contact_person || null, phone: edit!.phone || null, email: edit!.email || null, address: edit!.address || null, notes: edit!.notes || null, active: edit!.active ?? true };
    const { error } = edit!.id ? await supabase.from("suppliers").update(row).eq("id", edit!.id as string) : await supabase.from("suppliers").insert(row);
    if (error) setErr(/unique|duplicate/i.test(error.message) ? "A supplier with that name exists." : errMsg(error)); else { setEdit(null); void list.reload(); }
  }
  const s = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setEdit({ ...edit, [k]: e.target.value });
  return (
    <>
      <PageHeader title="Suppliers" actions={can("suppliers.manage") ? <button className="btn-primary" onClick={() => setEdit({ active: true })}>+ Supplier</button> : null} />
      {bals.data && (bals.data as unknown[]).length ? <div className="mb-4 max-w-xs"><Stat label="Owed to suppliers" value={money(owed)} tone={owed ? "warn" : "default"} /></div> : null}
      {list.loading && !list.data ? <Spinner /> : null}
      {list.data && !(list.data as unknown[]).length ? <Empty title="No suppliers yet" /> : null}
      <div className="card divide-y divide-cream-200">
        {(list.data as Record<string, string | boolean | null>[] | null)?.map((x) => { const b = bal(x.id as string); return (
          <div key={x.id as string} className={`flex items-center gap-3 p-3 text-sm ${x.active ? "" : "opacity-50"}`}>
            <div className="min-w-0 flex-1"><div className="font-medium">{x.name}</div><div className="text-xs text-ink-faint">{[x.contact_person, x.phone].filter(Boolean).join(" · ") || "—"}</div></div>
            {b ? <div className="text-right text-xs"><div>{money(b.total_purchases)} bought</div>{Number(b.balance) > 0 ? <span className="badge bg-amber-50 text-amber-800">we owe {money(b.balance)}</span> : null}</div> : null}
            <Link className="btn-ghost px-2 text-xs" to={`/manage/purchases?supplier=${x.id}`}>History</Link>
            {can("suppliers.manage") ? <button className="btn-ghost px-2 text-xs" onClick={() => setEdit(x)}>Edit</button> : null}
          </div>); })}
      </div>
      <Modal open={!!edit} title={edit?.id ? "Edit supplier" : "New supplier"} onClose={() => setEdit(null)}>
        {edit ? <form onSubmit={save} className="space-y-4">
          <Field label="Name"><input className="input" value={(edit.name as string) ?? ""} onChange={s("name")} required minLength={2} /></Field>
          <Field label="Contact person"><input className="input" value={(edit.contact_person as string) ?? ""} onChange={s("contact_person")} /></Field>
          <Field label="Phone"><input className="input" type="tel" value={(edit.phone as string) ?? ""} onChange={s("phone")} /></Field>
          <Field label="Email"><input className="input" type="email" value={(edit.email as string) ?? ""} onChange={s("email")} /></Field>
          <Field label="Address"><input className="input" value={(edit.address as string) ?? ""} onChange={s("address")} /></Field>
          <Field label="Notes"><textarea className="input" rows={2} value={(edit.notes as string) ?? ""} onChange={s("notes")} /></Field>
          {edit.id ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-blush-600" checked={!!edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Active</label> : null}
          {err ? <Alert kind="error">{err}</Alert> : null}
          <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary">Save</button></div>
        </form> : null}
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------- purchases list
export function PurchasesList() {
  const { can } = useAuth();
  const sup = new URLSearchParams(location.search).get("supplier");
  const list = useQuery(() => { let q = supabase.from("purchases").select("*, suppliers(name), amount_paid, balance").order("created_at", { ascending: false }).limit(300); if (sup) q = q.eq("supplier_id", sup); return q; }, [sup]);
  type Row = { id: string; purchase_no: string; created_at: string; status: string; total: number; supplier_invoice_no: string | null; due_date: string | null; suppliers: { name: string }; amount_paid: number; balance: number };
  return (
    <>
      <PageHeader title="Purchases" subtitle="Stock bought from suppliers. Stock increases only when goods are received." actions={<>{can("purchases.record") ? <Link className="btn-primary" to="/manage/purchases/new">+ New purchase</Link> : null}<Link className="btn-secondary" to="/manage/suppliers">Suppliers</Link></>} />
      {list.error ? <Alert kind="error">{list.error}</Alert> : null}
      {list.loading && !list.data ? <Spinner /> : null}
      {list.data && !(list.data as Row[]).length ? <Empty title="No purchases recorded yet" /> : null}
      <div className="card divide-y divide-cream-200">
        {(list.data as Row[] | null)?.map((p) => (
          <Link key={p.id} to={`/manage/purchases/${p.id}`} className="flex items-center gap-3 p-3 text-sm hover:bg-cream-50">
            <div className="min-w-0 flex-1"><div className="font-medium">{p.suppliers.name} <span className="text-ink-faint">· {p.purchase_no}{p.supplier_invoice_no ? ` · inv ${p.supplier_invoice_no}` : ""}</span></div>
              <div className="text-xs text-ink-faint">{dateTime(p.created_at)}{p.due_date ? ` · due ${dateOnly(p.due_date)}` : ""}</div></div>
            <div className="text-right"><div className="font-semibold">{money(p.total)}</div><span className={`badge ${STATUS[p.status][1]}`}>{STATUS[p.status][0]}</span>
              {p.status !== "cancelled" && Number(p.balance) > 0 ? <div className="text-xs text-amber-700">owe {money(p.balance)}</div> : null}</div>
          </Link>
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- new purchase
interface PLine { item: InventoryItem; qty: string; unit_cost: string; line_discount: string }
export function PurchaseForm() {
  const nav = useNavigate();
  const { can } = useAuth();
  const sups = useQuery(() => supabase.from("suppliers").select("id, name").eq("active", true).order("name"), []);
  const items = useQuery(() => supabase.from("inventory_items").select("*").eq("active", true).order("product_name"), []);
  const [f, setF] = useState({ supplier_id: "", supplier_invoice_no: "", invoice_date: "", due_date: "", discount: "", delivery_cost: "", other_costs: "", notes: "", receive_all: true });
  const [lines, setLines] = useState<PLine[]>([]);
  const [q, setQ] = useState("");
  const [pay, setPay] = useState({ amount: "", method: "cash", reference: "" });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const matches = useMemo(() => { const s = q.trim().toLowerCase(); if (s.length < 2) return []; return ((items.data as InventoryItem[] | null) ?? []).filter((i) => [i.product_name, i.variant_name, i.sku, i.barcode].some((x) => x?.toLowerCase().includes(s))).slice(0, 8); }, [q, items.data]);
  const sub = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unit_cost) || 0) - (Number(l.line_discount) || 0), 0);
  const total = sub - (Number(f.discount) || 0) + (Number(f.delivery_cost) || 0) + (Number(f.other_costs) || 0);
  const setL = (i: number, k: keyof PLine, v: string) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    if (!lines.length) { setErr("Add the products you bought."); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc("create_purchase", { p: {
      ...f, items: lines.map((l) => ({ variant_id: l.item.variant_id, qty: Number(l.qty), unit_cost: Number(l.unit_cost), line_discount: Number(l.line_discount) || 0 })),
      ...(Number(pay.amount) > 0 && can("suppliers.payments") ? { payment: { amount: Number(pay.amount), method: pay.method, reference: pay.reference } } : {}),
    } });
    setBusy(false);
    if (error) { setErr(errMsg(error)); return; }
    nav(`/manage/purchases/${(data as { id: string }).id}`, { replace: true });
  }
  return (
    <>
      <PageHeader title="New purchase" />
      <form onSubmit={submit} className="space-y-5">
        <section className="card grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Supplier"><select className="input" value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })} required><option value="">Choose…</option>{(sups.data as { id: string; name: string }[] | null)?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            {can("suppliers.manage") ? <Link to="/manage/suppliers" className="mt-1 block text-xs text-blush-700 underline">Add a supplier</Link> : null}</Field>
          <Field label="Supplier invoice number"><input className="input" value={f.supplier_invoice_no} onChange={(e) => setF({ ...f, supplier_invoice_no: e.target.value })} /></Field>
          <Field label="Invoice date"><input className="input" type="date" value={f.invoice_date} onChange={(e) => setF({ ...f, invoice_date: e.target.value })} /></Field>
          <Field label="Payment due date"><input className="input" type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
        </section>
        <section className="card p-5">
          <h2 className="font-serif text-lg font-semibold">Products bought</h2>
          <div className="relative mt-3"><input className="input" placeholder="Search product to add" value={q} onChange={(e) => setQ(e.target.value)} />
            {matches.length ? <div className="absolute z-10 mt-1 w-full divide-y divide-cream-200 rounded-xl border border-cream-300 bg-white shadow-card">{matches.map((m) => (
              <button type="button" key={m.variant_id} className="block w-full px-3 py-2 text-left text-sm hover:bg-cream-50" onClick={() => { if (!lines.some((l) => l.item.variant_id === m.variant_id)) setLines([...lines, { item: m, qty: "", unit_cost: "", line_discount: "" }]); setQ(""); }}>
                {m.product_name}{m.is_default ? "" : ` · ${m.variant_name}`} <span className="text-ink-faint">({num(m.on_hand)} in stock)</span></button>))}</div> : null}</div>
          {can("products.create") ? <p className="mt-1 text-xs text-ink-faint">New product? <Link to="/manage/products/new" className="text-blush-700 underline">Register it first</Link>.</p> : null}
          <div className="mt-4 space-y-3">{lines.map((l, i) => (
            <div key={l.item.variant_id} className="grid grid-cols-3 gap-2 rounded-xl border border-cream-300 p-3 sm:grid-cols-5">
              <div className="col-span-3 text-sm font-medium sm:col-span-2">{l.item.product_name}{l.item.is_default ? "" : <span className="text-ink-faint"> · {l.item.variant_name}</span>}
                <button type="button" className="ml-2 text-xs text-red-700 underline" onClick={() => setLines(lines.filter((_, j) => j !== i))}>remove</button></div>
              <input className="input" type="number" inputMode="numeric" min="1" placeholder="Qty" value={l.qty} onChange={(e) => setL(i, "qty", e.target.value)} required />
              <input className="input" type="number" inputMode="decimal" min="0" step="0.01" placeholder="Unit cost" value={l.unit_cost} onChange={(e) => setL(i, "unit_cost", e.target.value)} required />
              <input className="input" type="number" inputMode="decimal" min="0" step="0.01" placeholder="Discount" value={l.line_discount} onChange={(e) => setL(i, "line_discount", e.target.value)} />
            </div>))}</div>
        </section>
        <section className="card grid gap-4 p-5 sm:grid-cols-3">
          <Field label="Invoice discount (GHS)"><input className="input" type="number" min="0" step="0.01" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} /></Field>
          <Field label="Delivery / transport cost"><input className="input" type="number" min="0" step="0.01" value={f.delivery_cost} onChange={(e) => setF({ ...f, delivery_cost: e.target.value })} /></Field>
          <Field label="Other landed costs" hint="Customs, loading, etc."><input className="input" type="number" min="0" step="0.01" value={f.other_costs} onChange={(e) => setF({ ...f, other_costs: e.target.value })} /></Field>
          <div className="text-sm text-ink-soft sm:col-span-3">Goods {money(sub)} {Number(f.discount) ? `− discount ${money(f.discount)} ` : ""}{Number(f.delivery_cost) + Number(f.other_costs) ? `+ costs ${money(Number(f.delivery_cost) + Number(f.other_costs))} ` : ""}= <b className="text-lg text-ink">{money(total)}</b>
            <div className="text-xs">Delivery and other costs are spread over the products by value, so each unit's cost includes them.</div></div>
          <label className="flex items-center gap-3 text-sm sm:col-span-3"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={f.receive_all} onChange={(e) => setF({ ...f, receive_all: e.target.checked })} /> All goods have arrived (add them to stock now)</label>
        </section>
        {can("suppliers.payments") ? (
          <section className="card grid gap-4 p-5 sm:grid-cols-3">
            <h2 className="font-serif text-lg font-semibold sm:col-span-3">Paid now? <span className="text-sm font-normal text-ink-soft">(leave empty if you'll pay later)</span></h2>
            <Field label="Amount paid"><input className="input" type="number" min="0" step="0.01" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
            <Field label="Paid by"><select className="input" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>{METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="Reference"><input className="input" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field>
          </section>
        ) : null}
        {err ? <Alert kind="error">{err}</Alert> : null}
        <div className="flex gap-2"><button type="button" className="btn-secondary" onClick={() => nav(-1)}>Cancel</button><button className="btn-primary px-6" disabled={busy}>{busy ? "Saving…" : "Save purchase"}</button></div>
      </form>
    </>
  );
}

// ---------------------------------------------------------------- purchase detail
export function PurchaseDetail() {
  const { id } = useParams();
  const { can, isCeo } = useAuth();
  const { toast, toastNode } = useToast();
  const p = useQuery(() => supabase.from("purchases").select("*, suppliers(name, phone), amount_paid, balance").eq("id", id!).single(), [id]);
  const items = useQuery(() => supabase.from("purchase_items").select("*, product_variants(name, is_default, products(name))").eq("purchase_id", id!), [id]);
  const pays = useQuery(() => supabase.from("payment_allocations").select("amount, payments(payment_no, method, reference, paid_at, status, recorded_by_name)").eq("purchase_id", id!), [id]);
  const receipts = useQuery(() => supabase.from("purchase_receipts").select("*, purchase_receipt_items(qty, purchase_item_id)").eq("purchase_id", id!).order("received_at"), [id]);
  const [recv, setRecv] = useState<Record<string, string> | null>(null);
  const [payF, setPayF] = useState<{ amount: string; method: string; reference: string } | null>(null);
  const [cancel, setCancel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  if (p.error) return <Alert kind="error">{p.error}</Alert>;
  if (!p.data) return <Spinner />;
  type It = { id: string; qty_ordered: number; qty_received: number; unit_cost: number; line_discount: number; line_total: number; landed_unit_cost: number; product_variants: { name: string; is_default: boolean; products: { name: string } } };
  const pu = p.data as unknown as { id: string; purchase_no: string; status: string; subtotal: number; discount: number; delivery_cost: number; other_costs: number; total: number; supplier_invoice_no: string | null; invoice_date: string | null; due_date: string | null; notes: string | null; created_at: string; created_by_name: string; cancel_reason: string | null; suppliers: { name: string; phone: string | null }; amount_paid: number; balance: number };
  const its = (items.data as It[] | null) ?? [];
  const reload = () => { void p.reload(); void items.reload(); void pays.reload(); void receipts.reload(); };
  async function run(fn: () => PromiseLike<{ error: unknown }>, ok: string, close: () => void) {
    setBusy(true); setErr(null);
    const { error } = await fn();
    setBusy(false);
    if (error) { setErr(errMsg(error)); return; }
    close(); toast(ok); reload();
  }
  const open = pu.status === "ordered" || pu.status === "partially_received";
  return (
    <>
      <PageHeader title={`${pu.suppliers.name} · ${pu.purchase_no}`} subtitle={<>{dateTime(pu.created_at)} by {pu.created_by_name}{pu.supplier_invoice_no ? ` · invoice ${pu.supplier_invoice_no}` : ""}{pu.due_date ? ` · due ${dateOnly(pu.due_date)}` : ""}</>}
        actions={<>
          {open && can("purchases.record") ? <button className="btn-primary" onClick={() => setRecv(Object.fromEntries(its.map((i) => [i.id, String(Number(i.qty_ordered) - Number(i.qty_received))])))}>Receive goods</button> : null}
          {pu.status !== "cancelled" && Number(pu.balance) > 0 && can("suppliers.payments") ? <button className="btn-secondary" onClick={() => setPayF({ amount: String(pu.balance), method: "cash", reference: "" })}>Record payment</button> : null}
          {pu.status === "ordered" && isCeo ? <button className="btn-ghost text-red-700" onClick={() => setCancel("")}>Cancel</button> : null}
        </>} />
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Status" value={<span className={`badge text-sm ${STATUS[pu.status][1]}`}>{STATUS[pu.status][0]}</span>} />
        <Stat label="Total" value={money(pu.total)} /><Stat label="Paid" value={money(pu.amount_paid)} /><Stat label="Still owed" value={money(pu.balance)} tone={Number(pu.balance) > 0 ? "warn" : "good"} />
      </div>
      {pu.cancel_reason ? <div className="mb-4"><Alert kind="error">Cancelled: {pu.cancel_reason}</Alert></div> : null}
      <section className="card -mx-4 mb-5 overflow-x-auto sm:mx-0"><table className="w-full min-w-[600px] text-sm">
        <thead><tr className="border-b border-cream-300 text-left text-xs uppercase text-ink-faint"><th className="px-4 py-2">Product</th><th className="text-right">Ordered</th><th className="text-right">Received</th><th className="text-right">Unit cost</th><th className="text-right">Line</th><th className="px-4 text-right">Landed / unit</th></tr></thead>
        <tbody>{its.map((i) => (<tr key={i.id} className="border-b border-cream-200 last:border-0"><td className="px-4 py-2">{i.product_variants.products.name}{i.product_variants.is_default ? "" : <span className="text-ink-faint"> · {i.product_variants.name}</span>}</td>
          <td className="text-right">{num(i.qty_ordered)}</td><td className={`text-right ${Number(i.qty_received) < Number(i.qty_ordered) ? "text-amber-700" : "text-emerald-700"}`}>{num(i.qty_received)}</td>
          <td className="text-right">{money(i.unit_cost)}</td><td className="text-right">{money(i.line_total)}</td><td className="px-4 text-right">{money(i.landed_unit_cost)}</td></tr>))}</tbody>
        <tfoot className="text-sm"><tr><td className="px-4 pt-2 text-ink-soft" colSpan={5}>Goods {money(pu.subtotal)}{Number(pu.discount) ? ` − discount ${money(pu.discount)}` : ""}{Number(pu.delivery_cost) ? ` + delivery ${money(pu.delivery_cost)}` : ""}{Number(pu.other_costs) ? ` + other ${money(pu.other_costs)}` : ""}</td><td className="px-4 pt-2 text-right font-semibold">{money(pu.total)}</td></tr></tfoot>
      </table></section>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5"><h2 className="mb-3 font-serif text-lg font-semibold">Deliveries received</h2>
          {(receipts.data as unknown[] | null)?.length ? (receipts.data as { id: string; receipt_no: string; received_at: string; received_by_name: string; purchase_receipt_items: { qty: number }[] }[]).map((r) => (
            <div key={r.id} className="flex justify-between py-1.5 text-sm"><span>{r.receipt_no} · {dateTime(r.received_at)} · {r.received_by_name}</span><span>{num(r.purchase_receipt_items.reduce((a, x) => a + Number(x.qty), 0))} units</span></div>)) : <p className="text-sm text-ink-soft">Nothing received yet.</p>}
        </section>
        <section className="card p-5"><h2 className="mb-3 font-serif text-lg font-semibold">Payments to supplier</h2>
          {(pays.data as unknown[] | null)?.length ? (pays.data as unknown as { amount: number; payments: { payment_no: string; method: string; reference: string | null; paid_at: string; status: string; recorded_by_name: string } }[]).map((a, i) => (
            <div key={i} className={`flex justify-between py-1.5 text-sm ${a.payments.status === "reversed" ? "line-through opacity-50" : ""}`}><span>{methodLabel(a.payments.method)}{a.payments.reference ? ` (${a.payments.reference})` : ""} · {dateTime(a.payments.paid_at)}</span><span>{money(a.amount)}</span></div>)) : <p className="text-sm text-ink-soft">No payments yet.</p>}
        </section>
      </div>
      <Modal open={!!recv} title="Receive goods" onClose={() => setRecv(null)} footer={<><button className="btn-secondary" onClick={() => setRecv(null)}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={() => run(() => supabase.rpc("receive_purchase", { p_purchase: id, p_items: Object.entries(recv!).map(([k, v]) => ({ purchase_item_id: k, qty: Number(v) || 0 })), p_note: null }), "Goods received — stock updated", () => setRecv(null))}>Add to stock</button></>}>
        <p className="mb-3 text-sm text-ink-soft">Enter what actually arrived. Anything missing stays open for a later delivery.</p>
        <div className="space-y-2">{its.filter((i) => Number(i.qty_received) < Number(i.qty_ordered)).map((i) => (
          <label key={i.id} className="flex items-center gap-3 text-sm"><span className="flex-1">{i.product_variants.products.name}{i.product_variants.is_default ? "" : ` · ${i.product_variants.name}`} <span className="text-ink-faint">(max {num(Number(i.qty_ordered) - Number(i.qty_received))})</span></span>
            <input className="input w-24" type="number" min="0" max={Number(i.qty_ordered) - Number(i.qty_received)} value={recv?.[i.id] ?? ""} onChange={(e) => setRecv({ ...recv, [i.id]: e.target.value })} /></label>))}</div>
        {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
      </Modal>
      <Modal open={!!payF} title="Pay supplier" onClose={() => setPayF(null)} footer={<><button className="btn-secondary" onClick={() => setPayF(null)}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={() => run(() => supabase.rpc("record_supplier_payment", { p_purchase: id, p_amount: Number(payF!.amount), p_method: payF!.method, p_reference: payF!.reference || null, p_note: null }), "Payment recorded", () => setPayF(null))}>Save payment</button></>}>
        {payF ? <div className="space-y-4">
          <Field label="Amount (GHS)"><input className="input" type="number" min="0.01" step="0.01" value={payF.amount} onChange={(e) => setPayF({ ...payF, amount: e.target.value })} /></Field>
          <Field label="Paid by"><select className="input" value={payF.method} onChange={(e) => setPayF({ ...payF, method: e.target.value })}>{METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Reference"><input className="input" value={payF.reference} onChange={(e) => setPayF({ ...payF, reference: e.target.value })} /></Field>
          {err ? <Alert kind="error">{err}</Alert> : null}</div> : null}
      </Modal>
      <Modal open={cancel !== null} title="Cancel this purchase?" onClose={() => setCancel(null)} footer={<><button className="btn-secondary" onClick={() => setCancel(null)}>Keep</button>
        <button className="btn-danger" disabled={busy || (cancel ?? "").trim().length < 3} onClick={() => run(() => supabase.rpc("cancel_purchase", { p_purchase: id, p_reason: cancel }), "Purchase cancelled", () => setCancel(null))}>Cancel purchase</button></>}>
        <Field label="Reason"><input className="input" value={cancel ?? ""} onChange={(e) => setCancel(e.target.value)} /></Field>
        {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
      </Modal>
      {toastNode}
    </>
  );
}
