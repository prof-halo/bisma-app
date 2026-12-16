import { useState } from "react";
import { supabase, errMsg } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import { dateOnly, money, todayAccra } from "../../lib/format";
import { Alert, Empty, Field, Modal, PageHeader, Spinner, useToast } from "../../components/ui";
import { METHODS, methodLabel } from "../../components/Payments";
import { ExportButtons } from "../../components/ExportButtons";

interface Income { id: string; income_no: string; income_date: string; amount: number; method: string; payer: string | null; description: string; reference: string | null;
  counts_as_profit: boolean; status: string; recorded_by_name: string | null; void_reason: string | null; income_categories: { name: string } | null }
const firstOfMonth = () => todayAccra().slice(0, 8) + "01";

/** Money received that is not from selling products: services, commission, rent received, owner capital. */
export default function IncomePage() {
  const { can } = useAuth();
  const { toast, toastNode } = useToast();
  const [from, setFrom] = useState(firstOfMonth()); const [to, setTo] = useState(todayAccra()); const [cat, setCat] = useState("");
  const cats = useQuery(() => supabase.from("income_categories").select("id, name, active").order("sort_order"), []);
  const list = useQuery(() => {
    let q = supabase.from("other_income").select("*, income_categories(name)").gte("income_date", from).lte("income_date", to)
      .order("income_date", { ascending: false }).order("created_at", { ascending: false });
    if (cat) q = q.eq("category_id", cat);
    return q;
  }, [from, to, cat]);
  const [open, setOpen] = useState(false);
  const [voiding, setVoiding] = useState<Income | null>(null);
  const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const rows = (list.data ?? []) as Income[];
  const live = rows.filter((r) => r.status === "recorded");
  const earned = live.filter((r) => r.counts_as_profit).reduce((a, r) => a + Number(r.amount), 0);
  const capital = live.filter((r) => !r.counts_as_profit).reduce((a, r) => a + Number(r.amount), 0);
  async function doVoid() {
    if (!voiding) return; setBusy(true); setErr(null);
    const { error } = await supabase.rpc("void_income", { p_id: voiding.id, p_reason: reason });
    setBusy(false); if (error) { setErr(errMsg(error)); return; }
    setVoiding(null); setReason(""); toast("Voided."); list.reload();
  }
  return (
    <div>
      {toastNode}
      <PageHeader title="Income" subtitle="Money received that is not from selling products, such as services, commission or rent received. Product sales are recorded in Sell (POS)."
        actions={can("income.record") ? <button className="btn-primary" onClick={() => setOpen(true)}>+ Record income</button> : null} />
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <Field label="From"><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Category"><select className="input" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All</option>{((cats.data ?? []) as { id: string; name: string }[]).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <ExportButtons build={() => ({ meta: { title: "Other income", subtitle: `${dateOnly(from)} to ${dateOnly(to)}`, summary: [["Income (counts as profit)", money(earned)], ["Owner capital added", money(capital)]] }, tables: [{ name: "Income", rows, columns: [
          { header: "Date", value: (e: Income) => dateOnly(e.income_date) }, { header: "No", value: (e: Income) => e.income_no }, { header: "Category", value: (e: Income) => e.income_categories?.name },
          { header: "Description", value: (e: Income) => e.description }, { header: "Received by", value: (e: Income) => methodLabel(e.method) }, { header: "From", value: (e: Income) => e.payer },
          { header: "Status", value: (e: Income) => e.status }, { header: "Recorded by", value: (e: Income) => e.recorded_by_name }, { header: "Amount", value: (e: Income) => e.amount, type: "money" }] }] })} landscape />
        <div className="ml-auto text-right"><div className="text-sm text-ink-soft">Income in this view</div><div className="text-xl font-semibold">{money(earned)}</div>
          {capital ? <div className="text-xs text-ink-soft">+ {money(capital)} owner capital</div> : null}</div>
      </div>
      {list.loading ? <Spinner /> : list.error ? <Alert kind="error">{errMsg(list.error)}</Alert> : !rows.length ? <Empty title="No other income in this period">Sales of products appear under Sales, not here.</Empty> : (
        <div className="card divide-y divide-cream-200">{rows.map((e) => (
          <div key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3">
            <div className="w-24 text-sm text-ink-soft">{dateOnly(e.income_date)}</div>
            <div className="min-w-0 flex-1"><div className={`font-medium ${e.status === "voided" ? "line-through opacity-60" : ""}`}>{e.description}</div>
              <div className="text-xs text-ink-soft">{e.income_no} · {e.income_categories?.name} · {methodLabel(e.method)}{e.payer ? ` · from ${e.payer}` : ""}{e.reference ? ` · ref ${e.reference}` : ""} · by {e.recorded_by_name}</div>
              {e.void_reason ? <div className="text-xs text-ink-soft">Voided: {e.void_reason}</div> : null}</div>
            {!e.counts_as_profit ? <span className="badge bg-cream-200 text-ink-soft">capital</span> : null}
            {e.status === "voided" ? <span className="badge bg-cream-200 text-ink-soft">voided</span> : null}
            <div className="w-28 text-right font-semibold text-emerald-800">{money(e.amount)}</div>
            {can("reports.financial") && e.status === "recorded" ? <button className="btn-ghost px-3 py-1.5 text-xs text-red-700" onClick={() => setVoiding(e)}>Void</button> : null}
          </div>))}</div>
      )}
      <IncomeForm open={open} onClose={() => setOpen(false)} onDone={() => { setOpen(false); toast("Income recorded."); list.reload(); }}
        cats={((cats.data ?? []) as { id: string; name: string; active: boolean }[]).filter((c) => c.active)} />
      <Modal open={!!voiding} title={voiding ? `Void ${voiding.income_no}` : ""} onClose={() => setVoiding(null)}
        footer={<><button className="btn-ghost" onClick={() => setVoiding(null)}>Back</button><button className="btn-danger" disabled={busy || reason.trim().length < 3} onClick={() => void doVoid()}>{busy ? "Saving…" : "Void"}</button></>}>
        <p className="mb-3 text-sm">{voiding?.description} · {money(voiding?.amount)}</p>
        <Field label="Reason (required)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
      </Modal>
    </div>
  );
}

function IncomeForm({ open, onClose, onDone, cats }: { open: boolean; onClose: () => void; onDone: () => void; cats: { id: string; name: string }[] }) {
  const blank = () => ({ category_id: "", amount: "", method: "cash", payer: "", description: "", reference: "", income_date: todayAccra() });
  const [f, setF] = useState(blank());
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [ref, setRef] = useState(() => crypto.randomUUID());
  const set = (k: keyof ReturnType<typeof blank>) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("record_income", { p: { ...f, amount: Number(f.amount), client_ref: ref } });
    setBusy(false);
    if (error) { setErr(errMsg(error)); return; }
    setF(blank()); setRef(crypto.randomUUID()); onDone();
  }
  const isCapital = cats.find((c) => c.id === f.category_id)?.name === "Owner capital added";
  return (
    <Modal open={open} title="Record income" onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || !f.category_id || !(Number(f.amount) > 0) || f.description.trim().length < 3} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Category"><select className="input" value={f.category_id} onChange={set("category_id")}><option value="">Choose…</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Amount (GH₵)"><input className="input" type="number" inputMode="decimal" min="0" step="0.01" value={f.amount} onChange={set("amount")} /></Field>
        <div className="sm:col-span-2"><Field label="What was it for?"><input className="input" value={f.description} onChange={set("description")} placeholder="e.g. Gift wrapping, delivery for a neighbour shop" /></Field></div>
        <Field label="Received by"><select className="input" value={f.method} onChange={set("method")}>{METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Date"><input className="input" type="date" max={todayAccra()} value={f.income_date} onChange={set("income_date")} /></Field>
        <Field label="Received from (optional)"><input className="input" value={f.payer} onChange={set("payer")} /></Field>
        <Field label="Reference (optional)" hint="MoMo transaction ID or bank reference"><input className="input" value={f.reference} onChange={set("reference")} /></Field>
      </div>
      {isCapital ? <div className="mt-3"><Alert>Owner capital is money you put into the business. It counts in the cash-up but not as profit.</Alert></div> : null}
      {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
    </Modal>
  );
}
