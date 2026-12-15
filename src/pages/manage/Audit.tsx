import { useCallback, useEffect, useState } from "react";
import { errMsg, supabase } from "../../lib/supabase";
import type { AuditRow } from "../../lib/types";
import { Alert, Empty, PageHeader, Spinner } from "../../components/ui";
import { dateTime } from "../../lib/format";

const PAGE = 50;
const LABEL: Record<string, string> = { insert: "Created", update: "Changed", delete: "Deleted" };
const HIDE = new Set(["updated_at", "created_at"]);

function describe(r: AuditRow) {
  if (r.summary) return r.summary;
  const what = (r.table_name ?? "").replace(/_/g, " ");
  const name = (r.new_data?.name ?? r.new_data?.full_name ?? r.old_data?.name ?? r.old_data?.full_name) as string | undefined;
  return `${LABEL[r.action] ?? r.action} ${what}${name ? `: ${name}` : ""}`;
}
function changes(r: AuditRow): [string, unknown, unknown][] {
  if (r.action !== "update" || !r.old_data || !r.new_data) return [];
  return Object.keys(r.new_data).filter((k) => !HIDE.has(k) && JSON.stringify(r.old_data![k]) !== JSON.stringify(r.new_data![k])).map((k) => [k, r.old_data![k], r.new_data![k]]);
}
const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

export default function Audit() {
  const [tab, setTab] = useState<"audit" | "logins">("audit");
  return (
    <>
      <PageHeader title="Audit log" subtitle="Every important change, with who made it and when. Records cannot be edited or deleted." />
      <div className="mb-5 flex gap-2">
        {(["audit", "logins"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-full px-4 py-2 text-sm font-medium ${tab === t ? "bg-blush-600 text-white" : "bg-white text-ink-soft ring-1 ring-cream-300"}`}>{t === "audit" ? "Changes" : "Sign-in activity"}</button>
        ))}
      </div>
      {tab === "audit" ? <Changes /> : <Logins />}
    </>
  );
}

function Changes() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [done, setDone] = useState(false); const [loading, setLoading] = useState(true);
  const [table, setTable] = useState(""); const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback(async (reset: boolean, from = 0) => {
    setLoading(true);
    let q = supabase.from("audit_logs").select("*").order("at", { ascending: false }).range(from, from + PAGE - 1);
    if (table) q = q.eq("table_name", table);
    const { data, error } = await q;
    setLoading(false);
    if (error) { setErr(errMsg(error)); return; }
    setRows((r) => (reset ? (data as AuditRow[]) : [...r, ...(data as AuditRow[])])); setDone((data?.length ?? 0) < PAGE);
  }, [table]);
  useEffect(() => { void load(true); }, [load]);
  return (
    <>
      <select className="input mb-4 max-w-xs" value={table} onChange={(e) => setTable(e.target.value)}>
        <option value="">All records</option>
        {["users", "business_settings", "branches", "product_categories", "expense_categories", "user_permissions"].map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
      </select>
      {err ? <Alert kind="error">{err}</Alert> : null}
      {!loading && rows.length === 0 ? <Empty title="Nothing recorded yet" /> : null}
      <div className="space-y-2">
        {rows.map((r) => {
          const ch = changes(r);
          return (
            <div key={r.id} className="card p-4">
              <button className="w-full text-left" onClick={() => setOpen(open === r.id ? null : r.id)}>
                <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-medium">{describe(r)}</span><span className="text-xs text-ink-faint">{dateTime(r.at)}</span></div>
                <div className="text-xs text-ink-soft">by {r.user_name ?? "system"}{ch.length ? ` · ${ch.map((c) => c[0]).join(", ")}` : ""}</div>
              </button>
              {open === r.id && ch.length ? (
                <table className="mt-3 w-full text-xs"><tbody>{ch.map(([k, a, b]) => <tr key={k} className="border-t border-cream-200"><td className="py-1 pr-2 font-medium">{k}</td><td className="py-1 pr-2 text-red-700 line-through">{show(a)}</td><td className="py-1 text-emerald-700">{show(b)}</td></tr>)}</tbody></table>
              ) : null}
            </div>
          );
        })}
      </div>
      {loading ? <Spinner /> : !done ? <button className="btn-secondary mt-4" onClick={() => load(false, rows.length)}>Load more</button> : null}
    </>
  );
}

function Logins() {
  const [rows, setRows] = useState<{ id: number; at: string; login_code: string; event: string; user_agent: string | null; users: { full_name: string } | null }[] | null>(null);
  useEffect(() => { supabase.from("login_activity").select("*, users(full_name)").order("at", { ascending: false }).limit(200).then(({ data }) => setRows(data as never)); }, []);
  const ev: Record<string, string> = { sign_in: "Signed in", sign_out: "Signed out", idle_timeout: "Signed out (inactive)", password_changed: "Changed password" };
  if (!rows) return <Spinner />;
  if (!rows.length) return <Empty title="No sign-ins recorded yet" />;
  return (
    <div className="card divide-y divide-cream-200">
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
          <span className="font-medium">{r.users?.full_name ?? r.login_code}</span>
          <span className={`badge ${r.event === "sign_in" ? "bg-emerald-50 text-emerald-700" : "bg-cream-200 text-ink-soft"}`}>{ev[r.event] ?? r.event}</span>
          <span className="ml-auto text-xs text-ink-faint">{dateTime(r.at)}</span>
          {r.user_agent ? <span className="w-full truncate text-xs text-ink-faint">{r.user_agent}</span> : null}
        </div>
      ))}
    </div>
  );
}
