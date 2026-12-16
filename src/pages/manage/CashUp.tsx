import { useState } from "react";
import { supabase, errMsg } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import { dateOnly, dateTime, money, todayAccra } from "../../lib/format";
import { Alert, Empty, Field, Modal, PageHeader, Spinner, Stat, useToast } from "../../components/ui";

type Part = { received: number; other_income: number; paid_out: number; expenses: number; expected: number };
interface CashUp { id: string; cashup_date: string; counted_cash: number; counted_momo: number; expected_cash: number; expected_momo: number; difference: number;
  status: "balanced" | "short" | "over"; breakdown: { cash?: Part; momo?: Part }; note: string | null; submitted_by_name: string | null; submitted_at: string; ceo_note: string | null; reviewed_at: string | null }
const BADGE: Record<CashUp["status"], string> = { balanced: "bg-emerald-100 text-emerald-900", short: "bg-red-100 text-red-900", over: "bg-amber-100 text-amber-900" };
const monthStart = (d: string) => d.slice(0, 8) + "01";
const shiftMonth = (m: string, n: number) => { const d = new Date(m + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 8) + "01"; };
const sign = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + money(Math.abs(n));

/** Daily cash-up, as in the Leo-Ahema app: count at closing, compare with what the records say. */
export default function CashUpPage() {
  const { can } = useAuth();
  const { toast, toastNode } = useToast();
  const review = can("cashup.review");
  const today = todayAccra();
  const [month, setMonth] = useState(monthStart(today));
  const list = useQuery(() => supabase.from("cash_ups").select("*").gte("cashup_date", month).lt("cashup_date", shiftMonth(month, 1)).order("cashup_date", { ascending: false }), [month]);
  const live = useQuery(() => (review ? supabase.rpc("cash_expected_today") : Promise.resolve({ data: null, error: null })), [review]);
  const rows = (list.data ?? []) as CashUp[];
  const doneToday = rows.some((r) => r.cashup_date === today) && month === monthStart(today);
  const [open, setOpen] = useState<CashUp | null>(null);
  const short = rows.filter((r) => r.status === "short").reduce((a, r) => a - Number(r.difference), 0);
  const over = rows.filter((r) => r.status === "over").reduce((a, r) => a + Number(r.difference), 0);
  const lv = live.data as { cash: Part; momo: Part } | null;
  return (
    <div>
      {toastNode}
      <PageHeader title="Daily cash-up" subtitle="At closing, count the cash in the drawer and check the Mobile Money received today. The app compares it with the sales, income and expenses recorded for the day." />
      {can("cashup.submit") && !doneToday ? <CountForm onDone={(c) => { toast(c.status === "balanced" ? "Balanced. Thank you." : `Saved. The count is ${c.status} by ${money(Math.abs(c.difference))}.`, c.status === "balanced" ? "ok" : "error"); list.reload(); live.reload(); }} /> : null}
      {doneToday ? <div className="mb-4"><Alert kind="ok">Today's cash-up has been done.</Alert></div> : null}
      {review && lv ? (
        <section className="mb-5">
          <h2 className="mb-2 font-serif text-lg font-semibold">So far today (records)</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Cash expected" value={money(lv.cash.expected)} hint={`${money(lv.cash.received + lv.cash.other_income)} in · ${money(lv.cash.expenses + lv.cash.paid_out)} out`} />
            <Stat label="MoMo expected" value={money(lv.momo.expected)} hint={`${money(lv.momo.received + lv.momo.other_income)} in · ${money(lv.momo.expenses + lv.momo.paid_out)} out`} />
          </div>
          <p className="mt-1 text-xs text-ink-soft">Staff don't see these figures until they have submitted their count.</p>
        </section>
      ) : null}
      <div className="mb-3 flex items-center gap-2">
        <button className="btn-ghost px-3" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">‹</button>
        <b className="min-w-32 text-center">{new Date(month + "T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</b>
        <button className="btn-ghost px-3" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month" disabled={month >= monthStart(today)}>›</button>
      </div>
      {review && rows.length ? <div className="mb-4 grid grid-cols-3 gap-3">
        <Stat label="Balanced days" value={`${rows.filter((r) => r.status === "balanced").length} of ${rows.length}`} />
        <Stat label="Total short" value={money(short)} tone={short ? "bad" : "default"} />
        <Stat label="Total over" value={money(over)} tone={over ? "warn" : "default"} />
      </div> : null}
      {list.loading ? <Spinner /> : list.error ? <Alert kind="error">{list.error}</Alert> : !rows.length ? <Empty title="No cash-ups this month" /> : (
        <div className="card divide-y divide-cream-200">{rows.map((c) => (
          <button key={c.id} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 p-3 text-left hover:bg-cream-50" onClick={() => setOpen(c)}>
            <div className="w-24 text-sm text-ink-soft">{dateOnly(c.cashup_date)}</div>
            <div className="min-w-0 flex-1"><div className="font-medium">Counted {money(Number(c.counted_cash) + Number(c.counted_momo))}</div>
              <div className="text-xs text-ink-soft">by {c.submitted_by_name}{c.note ? ` · ${c.note}` : ""}{c.ceo_note ? ` · CEO: ${c.ceo_note}` : ""}</div></div>
            <span className={`badge ${BADGE[c.status]}`}>{c.status}</span>
            <div className={`w-28 text-right font-semibold ${c.difference < 0 ? "text-red-700" : ""}`}>{sign(Number(c.difference))}</div>
          </button>))}</div>
      )}
      {open ? <Detail c={open} review={review} onClose={() => setOpen(null)} onDone={(msg) => { setOpen(null); toast(msg); list.reload(); }} /> : null}
    </div>
  );
}

function CountForm({ onDone }: { onDone: (c: CashUp) => void }) {
  const [cash, setCash] = useState(""); const [momo, setMomo] = useState(""); const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function submit() {
    setBusy(true); setErr(null);
    const { data, error } = await supabase.rpc("submit_cash_up", { p_date: todayAccra(), p_cash: Number(cash || 0), p_momo: Number(momo || 0), p_note: note || null });
    setBusy(false);
    if (error) { setErr(errMsg(error)); return; }
    setCash(""); setMomo(""); setNote(""); onDone(data as CashUp);
  }
  return (
    <div className="card mb-5 p-4">
      <h2 className="font-semibold">Count for today, {dateOnly(todayAccra())}</h2>
      <p className="mt-1 text-sm text-ink-soft">Count only the money taken today. Leave out the opening float (change you started the day with).</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Field label="Cash counted (GH₵)"><input className="input" type="number" inputMode="decimal" min="0" step="0.01" value={cash} onChange={(e) => setCash(e.target.value)} /></Field>
        <Field label="Mobile Money received today (GH₵)" hint="From the MoMo wallet statement"><input className="input" type="number" inputMode="decimal" min="0" step="0.01" value={momo} onChange={(e) => setMomo(e.target.value)} /></Field>
        <Field label="Note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. GH₵ 20 change owed to a customer" /></Field>
      </div>
      {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
      <button className="btn-primary mt-3" disabled={busy || (cash === "" && momo === "")} onClick={() => void submit()}>{busy ? "Saving…" : "Submit cash-up"}</button>
    </div>
  );
}

function Detail({ c, review, onClose, onDone }: { c: CashUp; review: boolean; onClose: () => void; onDone: (msg: string) => void }) {
  const [note, setNote] = useState(c.ceo_note ?? ""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function save(reopen: boolean) {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("review_cash_up", { p_id: c.id, p_note: note || null, p_reopen: reopen });
    setBusy(false); if (error) { setErr(errMsg(error)); return; }
    onDone(reopen ? `${c.submitted_by_name ?? "They"} will be asked to count again.` : "Note saved.");
  }
  const R = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between gap-3 py-1"><span className="text-ink-soft">{k}</span><b className="text-right">{v}</b></div>;
  const part = (label: string, p?: Part) => p ? <div className="mt-2 rounded-xl bg-cream-50 p-3 text-xs">
    <div className="mb-1 font-semibold">{label}</div>
    <R k="Received from customers" v={money(p.received)} /><R k="Other income" v={money(p.other_income)} />
    <R k="Expenses paid" v={"−" + money(p.expenses)} /><R k="Paid to suppliers / refunds" v={"−" + money(p.paid_out)} /><R k="Should be there" v={money(p.expected)} />
  </div> : null;
  return (
    <Modal open title={`Cash-up · ${dateOnly(c.cashup_date)}`} onClose={onClose}>
      <div className="text-sm">
        <R k="Status" v={c.status} />
        <R k="Cash counted / recorded" v={`${money(c.counted_cash)} / ${money(c.expected_cash)}`} />
        <R k="MoMo counted / recorded" v={`${money(c.counted_momo)} / ${money(c.expected_momo)}`} />
        <R k="Gap" v={sign(Number(c.difference))} />
        <R k="Submitted" v={`${c.submitted_by_name ?? ""} · ${dateTime(c.submitted_at)}`} />
        {c.note ? <R k="Their note" v={c.note} /> : null}
        {part("Cash", c.breakdown?.cash)}{part("Mobile Money", c.breakdown?.momo)}
      </div>
      {review ? <>
        <div className="mt-3"><Field label="Your note"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Explained: change owed" /></Field></div>
        {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button className="btn-ghost" disabled={busy} onClick={() => void save(true)}>Ask them to count again</button>
          <button className="btn-primary" disabled={busy} onClick={() => void save(false)}>Save note</button>
        </div>
      </> : null}
    </Modal>
  );
}
