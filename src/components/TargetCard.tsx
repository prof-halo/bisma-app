import { useState } from "react";
import { supabase, errMsg } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useQuery } from "../lib/useData";
import { money } from "../lib/format";
import { Alert, Field, Modal } from "./ui";

interface Progress { month: string; target: number | null; sales: number; days_in_month: number; day: number; pct: number | null; pace_pct: number; needed_per_day: number }

/** This month's sales against the CEO's target, with where the shop should be by today (from the Leo-Ahema app). */
export function TargetCard() {
  const { can } = useAuth();
  const q = useQuery(() => supabase.rpc("target_progress"), []);
  const [edit, setEdit] = useState(false);
  const p = q.data as Progress | null;
  if (!p) return null;
  const monthName = new Date(p.month + "T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const pct = p.pct ?? 0; const onTrack = pct >= p.pace_pct - 2;
  return (
    <section className="card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-serif text-lg font-semibold">Sales target · {monthName}</h2>
        {can("targets.manage") ? <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setEdit(true)}>{p.target ? "Change" : "Set target"}</button> : null}
      </div>
      {!p.target ? <p className="mt-1 text-sm text-ink-soft">No target for this month yet. Sales so far: {money(p.sales)}.</p> : <>
        <div className="mt-2 flex justify-between text-sm"><span>{money(p.sales)} of {money(p.target)}</span><b>{Math.round(pct)}%</b></div>
        <div className="relative mt-1.5 h-3 overflow-hidden rounded-full bg-cream-200">
          <div className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-600" : onTrack ? "bg-blush-500" : "bg-amber-500"}`} style={{ width: `${Math.min(100, pct)}%` }} />
          <div className="absolute top-0 h-full w-0.5 bg-ink/60" style={{ left: `${Math.min(100, p.pace_pct)}%` }} title="Where sales should be by today" />
        </div>
        <p className="mt-1 text-xs text-ink-soft">{pct >= 100 ? "Target reached. Well done." : onTrack ? `On track. Day ${p.day} of ${p.days_in_month}.` : `Behind pace: about ${money(p.needed_per_day)} a day is needed from here.`}</p>
      </>}
      {edit ? <EditTarget month={p.month} current={p.target} onClose={() => setEdit(false)} onDone={() => { setEdit(false); void q.reload(); }} /> : null}
    </section>
  );
}

function EditTarget({ month, current, onClose, onDone }: { month: string; current: number | null; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState(current ? String(current) : ""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function save() {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("set_sales_target", { p_month: month, p_target: Number(v || 0) });
    setBusy(false); if (error) setErr(errMsg(error)); else onDone();
  }
  return (
    <Modal open title="Sales target for the month" onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button></>}>
      <Field label="Target sales (GH₵)" hint="Leave empty to remove the target."><input className="input" type="number" inputMode="decimal" min="0" step="1" value={v} onChange={(e) => setV(e.target.value)} /></Field>
      {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
    </Modal>
  );
}
