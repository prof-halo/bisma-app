import { useState } from "react";
import { errMsg, supabase } from "../../lib/supabase";
import { useQuery } from "../../lib/useData";
import { dateTime, money } from "../../lib/format";
import { Alert, Empty, Field, Modal, PageHeader, Spinner, useToast } from "../../components/ui";
import { methodLabel } from "../../components/Payments";
import { useAuth } from "../../lib/auth";

type Pay = { id: string; payment_no: string; direction: string; kind: string; method: string; amount: number; status: string; reference: string | null; paid_at: string; recorded_by_name: string | null; customers: { name: string } | null; suppliers: { name: string } | null; reverse_reason: string | null };
const KIND: Record<string, string> = { sale: "Sale", customer_repayment: "Customer repayment", order: "Online order", supplier_payment: "Supplier payment", refund: "Refund" };

export default function Payments() {
  const { isCeo } = useAuth();
  const { toast, toastNode } = useToast();
  const pending = useQuery(() => supabase.from("payments").select("*, customers(name), suppliers(name)").eq("status", "pending").order("paid_at"), []);
  const recent = useQuery(() => supabase.from("payments").select("*, customers(name), suppliers(name)").neq("status", "pending").order("paid_at", { ascending: false }).limit(100), []);
  const [rev, setRev] = useState<Pay | null>(null); const [reason, setReason] = useState(""); const [err, setErr] = useState<string | null>(null);
  async function confirm(p: Pay) {
    const { error } = await supabase.rpc("confirm_payment", { p_payment: p.id });
    if (error) toast(errMsg(error), "error"); else { toast("Payment confirmed"); void pending.reload(); void recent.reload(); }
  }
  async function reverse() {
    const { error } = await supabase.rpc("reverse_payment", { p_payment: rev!.id, p_reason: reason });
    if (error) { setErr(errMsg(error)); return; }
    setRev(null); setReason(""); toast("Payment reversed"); void pending.reload(); void recent.reload();
  }
  const row = (p: Pay, actions?: React.ReactNode) => (
    <div key={p.id} className={`flex flex-wrap items-center gap-3 p-3 text-sm ${p.status === "reversed" ? "opacity-50" : ""}`}>
      <div className="min-w-0 flex-1"><div className="font-medium">{p.direction === "out" ? "Paid to " : "From "}{p.customers?.name ?? p.suppliers?.name ?? "walk-in customer"} <span className="text-ink-faint">· {KIND[p.kind] ?? p.kind}</span></div>
        <div className="text-xs text-ink-faint">{p.payment_no} · {methodLabel(p.method)}{p.reference ? ` (${p.reference})` : ""} · {dateTime(p.paid_at)} · {p.recorded_by_name}{p.reverse_reason ? ` · reversed: ${p.reverse_reason}` : ""}</div></div>
      <div className={`font-semibold ${p.direction === "out" ? "text-red-700" : "text-emerald-700"}`}>{p.direction === "out" ? "−" : "+"}{money(p.amount)}</div>
      {actions}
    </div>
  );
  return (
    <>
      <PageHeader title="Payments" subtitle="Money received and paid out. Pending payments do not count as received until confirmed." />
      <h2 className="mb-2 font-serif text-lg font-semibold">Waiting for confirmation</h2>
      {pending.loading && !pending.data ? <Spinner /> : null}
      {pending.data && !(pending.data as Pay[]).length ? <Empty title="Nothing waiting" /> : null}
      <div className="card mb-6 divide-y divide-cream-200">{(pending.data as Pay[] | null)?.map((p) => row(p, <div className="flex gap-2"><button className="btn-primary px-3 py-1.5 text-xs" onClick={() => confirm(p)}>Money arrived</button>{isCeo ? <button className="btn-ghost px-2 text-xs text-red-700" onClick={() => setRev(p)}>Not received</button> : null}</div>))}</div>
      <h2 className="mb-2 font-serif text-lg font-semibold">Recent</h2>
      <div className="card divide-y divide-cream-200">{(recent.data as Pay[] | null)?.map((p) => row(p, isCeo && p.status === "confirmed" ? <button className="btn-ghost px-2 text-xs" onClick={() => setRev(p)}>Reverse</button> : undefined))}</div>
      <Modal open={!!rev} title="Reverse payment" onClose={() => setRev(null)} footer={<><button className="btn-secondary" onClick={() => setRev(null)}>Cancel</button><button className="btn-danger" disabled={reason.trim().length < 3} onClick={reverse}>Reverse</button></>}>
        <p className="mb-3 text-sm text-ink-soft">The payment stays on record as reversed and the amount becomes unpaid again.</p>
        <Field label="Reason"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
      </Modal>
      {toastNode}
    </>
  );
}
