import { useState } from "react";
import { supabase, errMsg } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import { dateOnly, todayAccra } from "../../lib/format";
import { Alert, Empty, Field, PageHeader, Spinner, useToast } from "../../components/ui";
import { ExportButtons } from "../../components/ExportButtons";

export interface Att { id: string; user_id: string; user_name: string | null; work_date: string; clock_in: string; clock_out: string | null; note: string | null }
const time = (s: string | null) => (s ? new Date(s).toLocaleTimeString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" }) : "—");
const hours = (a: Att) => (a.clock_out ? (new Date(a.clock_out).getTime() - new Date(a.clock_in).getTime()) / 3_600_000 : null);
const firstOfMonth = () => todayAccra().slice(0, 8) + "01";

/** Clock in / out button for the signed-in person. Used on the dashboard and the attendance page. */
export function ClockCard({ onChange }: { onChange?: () => void }) {
  const { user } = useAuth();
  const { toast, toastNode } = useToast();
  const me = useQuery(() => supabase.from("attendance").select("*").eq("user_id", user?.id ?? "").eq("work_date", todayAccra()).maybeSingle(), [user?.id]);
  const [busy, setBusy] = useState(false);
  const a = me.data as Att | null;
  async function act(fn: "clock_in" | "clock_out") {
    setBusy(true);
    const { error } = await supabase.rpc(fn, { p_note: null });
    setBusy(false);
    if (error) toast(errMsg(error), "error"); else { toast(fn === "clock_in" ? "Clocked in. Have a good day." : "Clocked out. See you tomorrow."); void me.reload(); onChange?.(); }
  }
  if (me.loading) return null;
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
      {toastNode}
      <div>
        <div className="font-semibold">Attendance today</div>
        <div className="text-sm text-ink-soft">{!a ? "You have not clocked in yet." : a.clock_out ? `In ${time(a.clock_in)} · out ${time(a.clock_out)}` : `Clocked in at ${time(a.clock_in)}`}</div>
      </div>
      {!a ? <button className="btn-primary" disabled={busy} onClick={() => void act("clock_in")}>Clock in</button>
        : !a.clock_out ? <button className="btn-secondary" disabled={busy} onClick={() => void act("clock_out")}>Clock out</button> : null}
    </div>
  );
}

export default function AttendancePage() {
  const { can } = useAuth();
  const all = can("attendance.view_all");
  const [from, setFrom] = useState(firstOfMonth()); const [to, setTo] = useState(todayAccra());
  const list = useQuery(() => supabase.from("attendance").select("*").gte("work_date", from).lte("work_date", to).order("work_date", { ascending: false }).order("clock_in"), [from, to]);
  const rows = (list.data ?? []) as Att[];
  const byPerson = Object.values(rows.reduce<Record<string, { name: string; days: number; hours: number }>>((acc, a) => {
    const p = (acc[a.user_id] ??= { name: a.user_name ?? "—", days: 0, hours: 0 }); p.days += 1; p.hours += hours(a) ?? 0; return acc;
  }, {}));
  return (
    <div>
      <PageHeader title="Attendance" subtitle={all ? "When each person clocked in and out" : "Your clock-in record"} />
      <div className="mb-4"><ClockCard onChange={() => void list.reload()} /></div>
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <Field label="From"><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <ExportButtons build={() => ({ meta: { title: "Attendance", subtitle: `${dateOnly(from)} to ${dateOnly(to)}` }, tables: [{ name: "Attendance", rows, columns: [
          { header: "Date", value: (a: Att) => dateOnly(a.work_date) }, { header: "Name", value: (a: Att) => a.user_name }, { header: "In", value: (a: Att) => time(a.clock_in) },
          { header: "Out", value: (a: Att) => time(a.clock_out) }, { header: "Hours", value: (a: Att) => { const h = hours(a); return h == null ? null : Math.round(h * 10) / 10; }, type: "number" }] }] })} />
      </div>
      {all && byPerson.length ? <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">{byPerson.map((p) => (
        <div key={p.name} className="card p-4"><div className="font-semibold">{p.name}</div><div className="text-sm text-ink-soft">{p.days} day{p.days === 1 ? "" : "s"} · {p.hours.toFixed(1)} h</div></div>))}</div> : null}
      {list.loading ? <Spinner /> : list.error ? <Alert kind="error">{list.error}</Alert> : !rows.length ? <Empty title="No clock-ins in this period" /> : (
        <div className="card divide-y divide-cream-200">{rows.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 text-sm">
            <div className="w-24 text-ink-soft">{dateOnly(a.work_date)}</div>
            <div className="min-w-0 flex-1 font-medium">{a.user_name}</div>
            <div>{time(a.clock_in)} – {time(a.clock_out)}</div>
            <div className="w-16 text-right text-ink-soft">{hours(a) != null ? `${hours(a)!.toFixed(1)} h` : a.work_date === todayAccra() ? "in" : "no out"}</div>
          </div>))}</div>
      )}
    </div>
  );
}
