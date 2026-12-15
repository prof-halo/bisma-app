import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { errMsg, supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import { dateTime, money, todayAccra } from "../../lib/format";
import { Alert, Empty, Field, Modal, PageHeader, Spinner, Stat, useToast } from "../../components/ui";
import { Receipt, receiptText, type ReceiptData } from "../../components/Receipt";

interface SaleRow { id: string; sale_no: string; sold_at: string; sold_by_name: string; customer_name: string | null; total: number; status: string; channel: string; amount_paid: number; balance: number }

export function SalesList() {
  const { can } = useAuth();
  const [from, setFrom] = useState(todayAccra()); const [to, setTo] = useState(todayAccra());
  const list = useQuery(() => supabase.from("sales").select("id, sale_no, sold_at, sold_by_name, customer_name, total, status, channel, amount_paid, balance")
    .gte("sold_at", `${from}T00:00:00Z`).lte("sold_at", `${to}T23:59:59Z`).order("sold_at", { ascending: false }).limit(500), [from, to]);
  const rows = (list.data as SaleRow[] | null) ?? [];
  const done = rows.filter((r) => r.status === "completed");
  return (
    <>
      <PageHeader title="Sales" subtitle={can("sales.view_all") ? "All sales" : "Sales you recorded"} actions={can("sales.record") ? <Link className="btn-primary" to="/manage/pos">New sale</Link> : null} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="From"><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Sales" value={done.length} />
        <Stat label="Total sold" value={money(done.reduce((a, r) => a + Number(r.total), 0))} tone="rose" />
        <Stat label="Unpaid (credit)" value={money(done.reduce((a, r) => a + Number(r.balance), 0))} />
      </div>
      {list.error ? <Alert kind="error">{list.error}</Alert> : null}
      {list.loading && !list.data ? <Spinner /> : null}
      {list.data && !rows.length ? <Empty title="No sales in this period" /> : null}
      <div className="card divide-y divide-cream-200">
        {rows.map((s) => (
          <Link key={s.id} to={`/manage/sales/${s.id}`} className={`flex items-center gap-3 p-3 text-sm hover:bg-cream-50 ${s.status === "voided" ? "opacity-50" : ""}`}>
            <div className="min-w-0 flex-1"><div className="font-medium">{s.sale_no}{s.customer_name ? ` · ${s.customer_name}` : ""}{s.channel === "online" ? <span className="badge ml-1 bg-blush-50 text-blush-800">online</span> : null}</div>
              <div className="text-xs text-ink-faint">{dateTime(s.sold_at)} · {s.sold_by_name}</div></div>
            <div className="text-right"><div className="font-semibold">{money(s.total)}</div>
              {s.status === "voided" ? <span className="badge bg-red-50 text-red-700">voided</span> : Number(s.balance) > 0 ? <span className="badge bg-amber-50 text-amber-800">owes {money(s.balance)}</span> : <span className="badge bg-emerald-50 text-emerald-700">paid</span>}</div>
          </Link>
        ))}
      </div>
    </>
  );
}

export function SaleDetail() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const { can } = useAuth();
  const { toast, toastNode } = useToast();
  const r = useQuery(() => supabase.rpc("sale_receipt", { p_sale: id }), [id]);
  const [voiding, setVoiding] = useState(false); const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  if (r.error) return <Alert kind="error">{r.error}</Alert>;
  if (!r.data) return <Spinner />;
  const data = r.data as unknown as ReceiptData & { sale: { id: string; customer_id: string | null } };
  async function share() {
    const text = receiptText(data);
    if (navigator.share) { try { await navigator.share({ title: `Receipt ${data.sale.sale_no}`, text }); } catch { /* cancelled */ } }
    else { await navigator.clipboard.writeText(text); toast("Receipt copied — paste it into WhatsApp"); }
  }
  const wa = data.customer?.phone ? `https://wa.me/${data.customer.phone.replace(/\D/g, "").replace(/^0/, "233")}?text=${encodeURIComponent(receiptText(data))}` : null;
  async function doVoid() {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("void_sale", { p_sale: id, p_reason: reason });
    setBusy(false);
    if (error) { setErr(errMsg(error)); return; }
    setVoiding(false); toast("Sale voided — stock returned"); void r.reload();
  }
  return (
    <>
      {sp.get("new") ? <div className="mb-4"><Alert kind="ok">Sale {data.sale.sale_no} saved.{Number(data.balance) > 0 ? ` ${money(data.balance)} recorded as credit for ${data.customer?.name}.` : ""}</Alert></div> : null}
      <div className="mb-4 flex flex-wrap gap-2">
        <button className="btn-primary" onClick={() => window.print()}>Print / save PDF</button>
        <button className="btn-secondary" onClick={share}>Share</button>
        {wa ? <a className="btn-secondary" href={wa} target="_blank" rel="noreferrer">Send on WhatsApp</a> : null}
        {can("sales.record") ? <Link className="btn-secondary" to="/manage/pos">New sale</Link> : null}
        {data.sale.customer_id && Number(data.balance) > 0 && can("customers.payments") ? <Link className="btn-secondary" to={`/manage/customers/${data.sale.customer_id}`}>Record repayment</Link> : null}
        {can("sales.void") && data.sale.status === "completed" && data.sale.channel === "shop" ? <button className="btn-ghost text-red-700" onClick={() => setVoiding(true)}>Void sale</button> : null}
      </div>
      <div className="card overflow-hidden"><Receipt r={data} /></div>
      <Modal open={voiding} title={`Void ${data.sale.sale_no}?`} onClose={() => setVoiding(false)} footer={<><button className="btn-secondary" onClick={() => setVoiding(false)}>Cancel</button><button className="btn-danger" onClick={doVoid} disabled={busy || reason.trim().length < 3}>Void sale</button></>}>
        <p className="mb-3 text-sm text-ink-soft">Stock goes back on the shelf and the payments are marked reversed. The sale stays in the records as voided.</p>
        <Field label="Reason"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
      </Modal>
      {toastNode}
    </>
  );
}
