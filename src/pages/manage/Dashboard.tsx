import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { errMsg, supabase } from "../../lib/supabase";
import { Alert, PageHeader, Spinner, Stat } from "../../components/ui";
import { dateTime } from "../../lib/format";

interface Summary { users_active: number; categories_active: number; unread_notifications: number; can_see_financial: boolean }

export default function Dashboard() {
  const { user, isCeo, business, can } = useAuth();
  const [s, setS] = useState<Summary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { supabase.rpc("dashboard_summary").then(({ data, error }) => { if (error) setErr(errMsg(error)); else setS(data as Summary); }); }, []);

  const hour = Number(new Date().toLocaleString("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", hour12: false }));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const setupDone = !!business?.phone && !!business?.address;

  return (
    <>
      <PageHeader title={`${greet}, ${user?.full_name.split(" ")[0]}`} subtitle={`${business?.business_name ?? "BISMA"} · last sign-in ${dateTime(user?.last_login_at)}`} />
      {err ? <Alert kind="error">{err}</Alert> : null}
      {!s && !err ? <Spinner /> : null}
      {s ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Unread notifications" value={s.unread_notifications} tone={s.unread_notifications ? "rose" : "default"} hint={<Link className="underline" to="/manage/notifications">Open</Link>} />
            <Stat label="Active users" value={s.users_active} />
            <Stat label="Product categories" value={s.categories_active} />
          </div>
          {isCeo ? (
            <div className="card p-5">
              <h2 className="font-serif text-lg font-semibold">Getting started</h2>
              <p className="mt-1 text-sm text-ink-soft">Finish these so receipts, the shop website and your staff accounts are ready.</p>
              <ol className="mt-4 space-y-2 text-sm">
                <Step done={setupDone} to="/manage/settings">Add the shop's phone, WhatsApp number and address</Step>
                <Step done={s.users_active > 1} to="/manage/users">Create your employee's login</Step>
                <Step done={false} optional to="/manage/settings?tab=categories">Review product categories and add subcategories</Step>
              </ol>
            </div>
          ) : (
            <div className="card p-5 text-sm text-ink-soft">
              You are signed in as an employee. Your screens depend on the permissions the CEO has given you
              {can("sales.record") ? " (including recording sales)" : ""}.
            </div>
          )}
        </div>
      ) : null}
    </>
  );
}

function Step({ done, to, optional, children }: { done: boolean; to: string; optional?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${done ? "bg-emerald-600 text-white" : "border-2 border-blush-300 text-blush-600"}`}>{done ? "✓" : ""}</span>
      <Link to={to} className={`flex-1 ${done ? "text-ink-faint line-through" : "text-ink hover:text-blush-700"}`}>{children}</Link>
      {optional && !done ? <span className="badge bg-cream-200 text-ink-soft">optional</span> : null}
    </li>
  );
}
