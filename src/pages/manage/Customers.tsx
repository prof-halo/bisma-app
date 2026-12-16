import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { errMsg, supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import { dateTime, money } from "../../lib/format";
import { Alert, Empty, Field, Modal, PageHeader, Spinner, Stat, useToast } from "../../components/ui";
import { METHODS, methodLabel } from "../../components/Payments";

interface CustomerBal { customer_id: string; name: string; phone: string | null; total_purchases: number; total_paid: number; balance: number; sales_count: number; last_purchase_at: string | null }

export function CustomersList() {
  const { can } = useAuth();
  const [q, setQ] = useState(""); const [owing, setOwing] = useState(false);
  const [adding, setAdding] = useState(false);
  const list = useQuery(() => supabase.from("customer_balances").select("*").order("name"), []);
  const rows = useMemo(() => ((list.data as CustomerBal[] | null) ?? []).filter((c) => (!owing || Number(c.balance) > 0) && (!q || c.name.toLowerCase().includes(q.toLowerCase()) || c.phone?.includes(q))), [list.data, q, owing]);
  const totalOwed = ((list.data as CustomerBal[] | null) ?? []).reduce((a, c) => a + Math.max(0, Number(c.balance)), 0);
  return (
    <>
      <PageHeader title="Customers" actions={can("customers.manage") ? <button className="btn-primary" onClick={() => setAdding(true)}>+ Customer</button> : null} />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:max-w-md"><Stat label="Customers" value={(list.data as unknown[] | null)?.length ?? "…"} /><Stat label="Owed to the shop" value={money(totalOwed)} tone={totalOwed ? "warn" : "default"} /></div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input className="input max-w-sm" type="search" placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-blush-600" checked={owing} onChange={(e) => setOwing(e.target.checked)} /> Only customers who owe</label>
      </div>
      {list.error ? <Alert kind="error">{list.error}</Alert> : null}
      {list.loading && !list.data ? <Spinner /> : null}
      {list.data && !rows.length ? <Empty title="No customers found" /> : null}
      <div className="card divide-y divide-cream-200">
        {rows.map((c) => (
          <Link key={c.customer_id} to={`/manage/customers/${c.customer_id}`} className="flex items-center gap-3 p-3 text-sm hover:bg-cream-50">
            <div className="min-w-0 flex-1"><div className="font-medium">{c.name}</div><div className="text-xs text-ink-faint">{c.phone ?? "no phone"} · {c.sales_count} purchase{Number(c.sales_count) === 1 ? "" : "s"}</div></div>
            <div className="text-right"><div className="text-xs text-ink-soft">{money(c.total_purchases)}</div>{Number(c.balance) > 0 ? <span className="badge bg-amber-50 text-amber-800">owes {money(c.balance)}</span> : null}</div>
          </Link>
        ))}
      </div>
      {adding ? <CustomerForm onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void list.reload(); }} /> : null}
    </>
  );
}

function CustomerForm({ c, onClose, onSaved }: { c?: Record<string, string | null>; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: c?.name ?? "", phone: c?.phone ?? "", email: c?.email ?? "", address: c?.address ?? "", landmark: c?.landmark ?? "", notes: c?.notes ?? "" });
  const [err, setErr] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabase.rpc("upsert_customer", { p: { ...(c?.id ? { id: c.id } : {}), ...f } });
    if (error) setErr(errMsg(error)); else onSaved();
  }
  const s = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open title={c ? "Edit customer" : "New customer"} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Name"><input className="input" value={f.name} onChange={s("name")} required minLength={2} /></Field>
        <Field label="Phone"><input className="input" type="tel" value={f.phone} onChange={s("phone")} /></Field>
        <Field label="Email"><input className="input" type="email" value={f.email} onChange={s("email")} /></Field>
        <Field label="Delivery address"><input className="input" value={f.address} onChange={s("address")} /></Field>
        <Field label="Landmark"><input className="input" value={f.landmark} onChange={s("landmark")} /></Field>
        <Field label="Notes"><textarea className="input" rows={2} value={f.notes} onChange={s("notes")} /></Field>
        <p className="text-xs text-ink-faint">Customer details are kept private and used only for their orders, receipts and account (Ghana Data Protection Act, 2012).</p>
        {err ? <Alert kind="error">{err}</Alert> : null}
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary">Save</button></div>
      </form>
    </Modal>
  );
}

export function CustomerDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const { toast, toastNode } = useToast();
  const c = useQuery(() => supabase.from("customers").select("*").eq("id", id!).single(), [id]);
  const bal = useQuery(() => supabase.from("customer_balances").select("*").eq("customer_id", id!).single(), [id]);
  const sales = useQuery(() => supabase.from("sales").select("id, sale_no, sold_at, total, status, amount_paid, balance").eq("customer_id", id!).order("sold_at", { ascending: false }), [id]);
  const pays = useQuery(() => supabase.from("payments").select("*").eq("customer_id", id!).order("paid_at", { ascending: false }), [id]);
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [f, setF] = useState({ amount: "", method: "cash", reference: "", received: true }); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  if (c.error) return <Alert kind="error">{c.error}</Alert>;
  if (!c.data) return <Spinner />;
  const cu = c.data as Record<string, string | null>; const b = bal.data as CustomerBal | null;
  async function pay(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    const { error } = await supabase.rpc("record_customer_payment", { p_customer: id, p_amount: Number(f.amount), p_method: f.method, p_reference: f.reference || null, p_sale: null, p_note: null, p_received: f.method === "cash" ? true : f.received });
    setBusy(false);
    if (error) { setErr(errMsg(error)); return; }
    setPaying(false); setF({ amount: "", method: "cash", reference: "", received: true }); toast("Payment recorded"); void bal.reload(); void sales.reload(); void pays.reload();
  }
  return (
    <>
      <PageHeader title={cu.name ?? ""} subtitle={[cu.customer_no, cu.phone, cu.email].filter(Boolean).join(" · ")}
        actions={<>{can("customers.manage") ? <button className="btn-secondary" onClick={() => setEditing(true)}>Edit</button> : null}
          {can("customers.payments") && Number(b?.balance) > 0 ? <button className="btn-primary" onClick={() => setPaying(true)}>Record repayment</button> : null}</>} />
      {cu.address || cu.landmark || cu.notes ? <p className="mb-4 text-sm text-ink-soft">{[cu.address, cu.landmark].filter(Boolean).join(" · ")}{cu.notes ? <><br />{cu.notes}</> : null}</p> : null}
      <div className="mb-5 grid grid-cols-3 gap-3"><Stat label="Total purchases" value={money(b?.total_purchases)} /><Stat label="Paid" value={money(b?.total_paid)} /><Stat label="Owes" value={money(b?.balance)} tone={Number(b?.balance) > 0 ? "warn" : "good"} /></div>
      <OnlineAccount customerId={id!} canManage={can("customers.manage")} onDone={(t) => toast(t)} />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5"><h2 className="mb-3 font-serif text-lg font-semibold">Purchases</h2>
          {(sales.data as unknown[] | null)?.length ? <div className="divide-y divide-cream-200">{(sales.data as unknown as { id: string; sale_no: string; sold_at: string; total: number; status: string; balance: number }[]).map((s) => (
            <Link key={s.id} to={`/manage/sales/${s.id}`} className={`flex justify-between py-2 text-sm ${s.status === "voided" ? "opacity-50" : ""}`}><span>{s.sale_no} <span className="text-xs text-ink-faint">{dateTime(s.sold_at)}</span></span><span>{money(s.total)}{Number(s.balance) > 0 ? <span className="ml-2 text-xs text-amber-700">owes {money(s.balance)}</span> : null}</span></Link>))}</div> : <p className="text-sm text-ink-soft">No purchases yet.</p>}
        </section>
        <section className="card p-5"><h2 className="mb-3 font-serif text-lg font-semibold">Payments</h2>
          {(pays.data as unknown[] | null)?.length ? <div className="divide-y divide-cream-200">{(pays.data as { id: string; payment_no: string; paid_at: string; amount: number; method: string; status: string; kind: string }[]).map((p) => (
            <div key={p.id} className={`flex justify-between py-2 text-sm ${p.status === "reversed" ? "line-through opacity-50" : ""}`}><span>{methodLabel(p.method)} <span className="text-xs text-ink-faint">{p.payment_no} · {dateTime(p.paid_at)}{p.kind === "customer_repayment" ? " · repayment" : ""}</span></span><span>{money(p.amount)}{p.status === "pending" ? <span className="badge ml-1 bg-amber-50 text-amber-800">pending</span> : null}</span></div>))}</div> : <p className="text-sm text-ink-soft">No payments yet.</p>}
        </section>
      </div>
      {editing ? <CustomerForm c={cu} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void c.reload(); }} /> : null}
      <Modal open={paying} title="Record repayment" onClose={() => setPaying(false)}>
        <form onSubmit={pay} className="space-y-4">
          <p className="text-sm text-ink-soft">{cu.name} owes {money(b?.balance)}. The payment settles the oldest unpaid purchases first.</p>
          <Field label="Amount (GHS)"><input className="input text-lg font-semibold" type="number" inputMode="decimal" min="0.01" step="0.01" max={Number(b?.balance)} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required /></Field>
          <Field label="Paid by"><select className="input" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          {f.method !== "cash" ? <><Field label="Reference / transaction ID"><input className="input" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={f.received} onChange={(e) => setF({ ...f, received: e.target.checked })} /> I have seen the money arrive</label></> : null}
          {err ? <Alert kind="error">{err}</Alert> : null}
          <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setPaying(false)}>Cancel</button><button className="btn-primary" disabled={busy}>Save payment</button></div>
        </form>
      </Modal>
      {toastNode}
    </>
  );
}

/** The customer's login on the online shop, if they made one. Staff can set a new password when the customer forgets theirs. */
function OnlineAccount({ customerId, canManage, onDone }: { customerId: string; canManage: boolean; onDone: (t: string) => void }) {
  const acc = useQuery(() => supabase.from("customer_accounts").select("id, full_name, phone, email, active, created_at").eq("customer_id", customerId), [customerId]);
  const [target, setTarget] = useState<{ id: string; full_name: string } | null>(null);
  const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const rows = (acc.data ?? []) as { id: string; full_name: string; phone: string; email: string | null; active: boolean; created_at: string }[];
  if (!rows.length) return null;
  async function reset(e: React.FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true);
    const { data, error } = await supabase.functions.invoke("customer-accounts", { body: { action: "reset_password", account_id: target!.id, password: pw } });
    let msg = (data as { error?: string } | null)?.error ?? null;
    if (error) { msg = error.message; try { const ctx = (error as { context?: Response }).context; if (ctx) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* ignore */ } }
    setBusy(false);
    if (msg) { setErr(msg); return; }
    setTarget(null); setPw(""); onDone("New password set. Give it to the customer.");
  }
  return (
    <section className="card mb-5 p-4 text-sm">
      <h2 className="font-semibold">Online shop account</h2>
      {rows.map((a) => (
        <div key={a.id} className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span>Signs in with <span className="font-mono">{a.phone}</span>{a.email ? ` · ${a.email}` : ""} · since {dateTime(a.created_at)}{a.active ? "" : " · deactivated"}</span>
          {canManage ? <button className="btn-secondary" onClick={() => { setTarget(a); setErr(null); }}>Set new password</button> : null}
        </div>
      ))}
      <Modal open={!!target} title="Set a new password" onClose={() => setTarget(null)}>
        <form onSubmit={reset} className="space-y-3">
          <p className="text-sm text-ink-soft">For {target?.full_name}. Tell the customer the new password; they can change it under My details.</p>
          <Field label="New password" hint="At least 8 characters, with letters and numbers."><input className="input" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          {err ? <Alert kind="error">{err}</Alert> : null}
          <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setTarget(null)}>Cancel</button><button className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Set password"}</button></div>
        </form>
      </Modal>
    </section>
  );
}
