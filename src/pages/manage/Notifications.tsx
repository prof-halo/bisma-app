import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { errMsg, supabase } from "../../lib/supabase";
import type { Notice } from "../../lib/types";
import { Alert, Empty, PageHeader, Spinner } from "../../components/ui";
import { timeAgo } from "../../lib/format";

export default function Notifications() {
  const [rows, setRows] = useState<Notice[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(200);
    if (error) setErr(errMsg(error)); else setRows(data as Notice[]);
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function markAll() { await supabase.rpc("mark_notifications_read", { p_ids: null }); void load(); }
  async function markOne(id: string) { await supabase.rpc("mark_notifications_read", { p_ids: [id] }); void load(); }
  const unread = rows?.filter((r) => !r.read_at).length ?? 0;
  return (
    <>
      <PageHeader title="Notifications" subtitle={unread ? `${unread} unread` : "All caught up"} actions={unread ? <button className="btn-secondary" onClick={markAll}>Mark all as read</button> : null} />
      {err ? <Alert kind="error">{err}</Alert> : null}
      {!rows && !err ? <Spinner /> : null}
      {rows && rows.length === 0 ? <Empty title="No notifications yet">Stock alerts, new orders and payments will appear here.</Empty> : null}
      <div className="space-y-2">
        {rows?.map((n) => (
          <div key={n.id} className={`card flex items-start gap-3 p-4 ${n.read_at ? "opacity-70" : ""}`}>
            <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${n.read_at ? "bg-cream-300" : "bg-blush-600"}`} />
            <div className="min-w-0 flex-1">
              <div className="font-medium">{n.title}</div>
              {n.body ? <div className="mt-0.5 text-sm text-ink-soft">{n.body}</div> : null}
              <div className="mt-1 flex gap-3 text-xs text-ink-faint">
                <span>{timeAgo(n.created_at)}</span>
                {n.link ? <Link to={n.link} onClick={() => markOne(n.id)} className="font-medium text-blush-700 underline">Open</Link> : null}
                {!n.read_at ? <button onClick={() => markOne(n.id)} className="underline">Mark read</button> : null}
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
