import { useRef, useState } from "react";
import { supabase, errMsg } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import { dateOnly, money, todayAccra } from "../../lib/format";
import { cropToBlob, loadImage } from "../../lib/images";
import { Alert, Empty, Field, Modal, PageHeader, Spinner, useToast } from "../../components/ui";
import { METHODS, methodLabel } from "../../components/Payments";
import { ExportButtons } from "../../components/ExportButtons";

interface Expense { id: string; expense_no: string; category_id: string; expense_date: string; amount: number; method: string; payee: string | null; description: string; reference: string | null;
  receipt_path: string | null; status: string; recorded_by_name: string | null; decision_note: string | null; void_reason: string | null; expense_categories: { name: string } | null }
const firstOfMonth = () => todayAccra().slice(0, 8) + "01";

export default function Expenses() {
  const { can } = useAuth();
  const { toast, toastNode } = useToast();
  const [from, setFrom] = useState(firstOfMonth()); const [to, setTo] = useState(todayAccra()); const [cat, setCat] = useState(""); const [st, setSt] = useState("");
  const cats = useQuery(() => supabase.from("expense_categories").select("id, name, active").order("sort_order"), []);
  const list = useQuery(() => {
    let q = supabase.from("expenses").select("*, expense_categories(name)").gte("expense_date", from).lte("expense_date", to).order("expense_date", { ascending: false }).order("created_at", { ascending: false });
    if (cat) q = q.eq("category_id", cat); if (st) q = q.eq("status", st);
    return q;
  }, [from, to, cat, st]);
  const [open, setOpen] = useState(false);
  const [act, setAct] = useState<{ e: Expense; kind: "approve" | "reject" | "void" } | null>(null);
  const [note, setNote] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [img, setImg] = useState<string | null>(null);
  const rows = (list.data ?? []) as Expense[];
  const total = rows.filter((r) => r.status === "approved").reduce((a, r) => a + Number(r.amount), 0);
  const pending = rows.filter((r) => r.status === "pending");
  async function decide() {
    if (!act) return; setBusy(true); setErr(null);
    const { error } = act.kind === "void" ? await supabase.rpc("void_expense", { p_expense: act.e.id, p_reason: note })
      : await supabase.rpc("decide_expense", { p_expense: act.e.id, p_approve: act.kind === "approve", p_note: note || null });
    setBusy(false); if (error) { setErr(errMsg(error)); return; }
    setAct(null); setNote(""); toast("Saved."); list.reload();
  }
  async function showReceipt(path: string) { const { data } = await supabase.storage.from("expense-receipts").createSignedUrl(path, 600); setImg(data?.signedUrl ?? null); }
  return (
    <div>
      {toastNode}
      <PageHeader title="Expenses" subtitle="Rent, utilities, transport, salaries and other running costs" actions={can("expenses.record") ? <button className="btn-primary" onClick={() => setOpen(true)}>+ Record expense</button> : null} />
      {pending.length && can("expenses.approve") ? <div className="mb-3"><Alert kind="warn">{pending.length} expense{pending.length > 1 ? "s" : ""} waiting for your approval below.</Alert></div> : null}
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <Field label="From"><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Category"><select className="input" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All</option>{((cats.data ?? []) as { id: string; name: string }[]).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Status"><select className="input" value={st} onChange={(e) => setSt(e.target.value)}><option value="">All</option><option value="approved">Approved</option><option value="pending">Waiting approval</option><option value="rejected">Rejected</option><option value="voided">Voided</option></select></Field>
        <ExportButtons build={() => ({ meta: { title: "Expenses", subtitle: `${dateOnly(from)} to ${dateOnly(to)}`, summary: [["Approved total", money(total)]] }, tables: [{ name: "Expenses", rows, columns: [
          { header: "Date", value: (e: Expense) => dateOnly(e.expense_date) }, { header: "No", value: (e: Expense) => e.expense_no }, { header: "Category", value: (e: Expense) => e.expense_categories?.name },
          { header: "Description", value: (e: Expense) => e.description }, { header: "Paid by", value: (e: Expense) => methodLabel(e.method) }, { header: "Payee", value: (e: Expense) => e.payee },
          { header: "Status", value: (e: Expense) => e.status }, { header: "Recorded by", value: (e: Expense) => e.recorded_by_name }, { header: "Amount", value: (e: Expense) => e.amount, type: "money" }] }] })} landscape />
        <div className="ml-auto text-right"><div className="text-sm text-ink-soft">Approved in this view</div><div className="text-xl font-semibold">{money(total)}</div></div>
      </div>
      {list.loading ? <Spinner /> : list.error ? <Alert kind="error">{errMsg(list.error)}</Alert> : !rows.length ? <Empty title="No expenses in this period" /> : (
        <div className="card divide-y divide-cream-200">{rows.map((e) => (
          <div key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3">
            <div className="w-24 text-sm text-ink-soft">{dateOnly(e.expense_date)}</div>
            <div className="min-w-0 flex-1"><div className={`font-medium ${e.status === "voided" || e.status === "rejected" ? "line-through opacity-60" : ""}`}>{e.description}</div>
              <div className="text-xs text-ink-soft">{e.expense_no} · {e.expense_categories?.name} · {methodLabel(e.method)}{e.payee ? ` · ${e.payee}` : ""}{e.reference ? ` · ref ${e.reference}` : ""} · by {e.recorded_by_name}</div>
              {e.void_reason || e.decision_note ? <div className="text-xs text-ink-soft">{e.void_reason ?? e.decision_note}</div> : null}</div>
            {e.receipt_path ? <button className="text-sm text-blush-700 underline" onClick={() => void showReceipt(e.receipt_path!)}>Receipt</button> : null}
            <span className={`badge ${e.status === "approved" ? "bg-emerald-100 text-emerald-900" : e.status === "pending" ? "bg-amber-100 text-amber-900" : "bg-cream-200 text-ink-soft"}`}>{e.status === "pending" ? "waiting approval" : e.status}</span>
            <div className="w-28 text-right font-semibold">{money(e.amount)}</div>
            {can("expenses.approve") ? <div className="flex gap-1">
              {e.status === "pending" ? <><button className="btn-primary px-3 py-1.5 text-xs" onClick={() => setAct({ e, kind: "approve" })}>Approve</button><button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setAct({ e, kind: "reject" })}>Reject</button></> : null}
              {e.status === "approved" ? <button className="btn-ghost px-3 py-1.5 text-xs text-red-700" onClick={() => setAct({ e, kind: "void" })}>Void</button> : null}
            </div> : null}
          </div>))}</div>
      )}
      <ExpenseForm open={open} onClose={() => setOpen(false)} onDone={(pend) => { setOpen(false); toast(pend ? "Saved. It will count once the CEO approves it." : "Expense recorded."); list.reload(); }} cats={((cats.data ?? []) as { id: string; name: string; active: boolean }[]).filter((c) => c.active)} />
      <Modal open={!!act} title={act ? `${act.kind === "approve" ? "Approve" : act.kind === "reject" ? "Reject" : "Void"} ${act.e.expense_no}` : ""} onClose={() => setAct(null)}
        footer={<><button className="btn-ghost" onClick={() => setAct(null)}>Back</button><button className={act?.kind === "approve" ? "btn-primary" : "btn-danger"} disabled={busy} onClick={() => void decide()}>{busy ? "Saving…" : "Confirm"}</button></>}>
        <p className="mb-3 text-sm">{act?.e.description} · {money(act?.e.amount)}</p>
        <Field label={act?.kind === "approve" ? "Note (optional)" : "Reason (required)"}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
      </Modal>
      <Modal open={!!img} title="Receipt" onClose={() => setImg(null)}>{img ? <img src={img} alt="Expense receipt" className="max-h-[70vh] w-full rounded-xl object-contain" /> : null}</Modal>
    </div>
  );
}

function ExpenseForm({ open, onClose, onDone, cats }: { open: boolean; onClose: () => void; onDone: (pending: boolean) => void; cats: { id: string; name: string }[] }) {
  const blank = () => ({ category_id: "", amount: "", method: "cash", payee: "", description: "", reference: "", expense_date: todayAccra() });
  const [f, setF] = useState(blank()); const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [ref, setRef] = useState(() => crypto.randomUUID());
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof ReturnType<typeof blank>) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setBusy(true); setErr(null);
    try {
      let receipt_path: string | null = null;
      if (file) {
        const im = await loadImage(file); const blob = await cropToBlob(im, 0, 0, im.naturalWidth, im.naturalHeight, 1600);
        receipt_path = `${todayAccra().slice(0, 7)}/${ref}.jpg`;
        const { error } = await supabase.storage.from("expense-receipts").upload(receipt_path, blob, { contentType: "image/jpeg", upsert: false });
        if (error && !/exists/i.test(error.message)) throw error;
      }
      const { data, error } = await supabase.rpc("record_expense", { p: { ...f, amount: Number(f.amount), client_ref: ref, receipt_path } });
      if (error) throw error;
      setF(blank()); setFile(null); setRef(crypto.randomUUID());
      onDone((data as { status: string }).status === "pending");
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} title="Record an expense" onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || !f.category_id || !(Number(f.amount) > 0) || f.description.trim().length < 3} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Category"><select className="input" value={f.category_id} onChange={set("category_id")}><option value="">Choose…</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Amount (GH₵)"><input className="input" type="number" inputMode="decimal" min="0" step="0.01" value={f.amount} onChange={set("amount")} /></Field>
        <div className="sm:col-span-2"><Field label="What was it for?"><input className="input" value={f.description} onChange={set("description")} /></Field></div>
        <Field label="Paid by"><select className="input" value={f.method} onChange={set("method")}>{METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Date"><input className="input" type="date" max={todayAccra()} value={f.expense_date} onChange={set("expense_date")} /></Field>
        <Field label="Paid to (optional)"><input className="input" value={f.payee} onChange={set("payee")} /></Field>
        <Field label="Reference (optional)"><input className="input" value={f.reference} onChange={set("reference")} /></Field>
        <div className="sm:col-span-2"><button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()}>{file ? `Receipt: ${file.name}` : "Add receipt photo (optional)"}</button>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
      </div>
      {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
    </Modal>
  );
}
