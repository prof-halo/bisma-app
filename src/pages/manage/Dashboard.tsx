import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { errMsg, supabase } from "../../lib/supabase";
import { Alert, PageHeader, Spinner, Stat } from "../../components/ui";
import { dateTime, money, num } from "../../lib/format";
import { TargetCard } from "../../components/TargetCard";
import { ClockCard } from "./Attendance";

interface Inv { products: number; variants: number; units: number; low: number; critical: number; out: number; expiring: number; value_at_cost?: number; value_at_retail?: number; potential_profit?: number }
interface Summary { users_active: number; categories_active: number; unread_notifications: number; can_see_financial: boolean; inventory: Inv | null; pending_adjustments: number | null }

export default function Dashboard() {
  const { user, isCeo, business, can } = useAuth();
  const [s, setS] = useState<Summary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [today, setToday] = useState<{ sales_count: number; revenue: number; cash_in: number; pending_payments: number; pending_expenses: number | null; profit?: { gross_profit: number; net_profit: number; expenses: number } } | null>(null);
  useEffect(() => { void supabase.rpc("today_summary").then(({ data }) => setToday(data as typeof today)); }, []);
  const [orders, setOrders] = useState<Record<string, number> | null>(null);
  const seeOrders = can("orders.manage") || can("orders.enter") || can("deliveries.manage");
  useEffect(() => { if (seeOrders) void supabase.rpc("order_counts").then(({ data }) => setOrders((data as Record<string, number>) ?? {})); }, [seeOrders]);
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
          <ClockCard />
          {can("cashup.submit") && hour >= 16 ? <Link to="/manage/cash-up" className="block"><Alert>Closing soon? Do today's <b>cash-up</b>: count the cash and Mobile Money taken today.</Alert></Link> : null}
          <TargetCard />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Unread notifications" value={s.unread_notifications} tone={s.unread_notifications ? "rose" : "default"} hint={<Link className="underline" to="/manage/notifications">Open</Link>} />
            <Stat label="Active users" value={s.users_active} />
            <Stat label="Product categories" value={s.categories_active} />
          </div>
          {today ? (
            <section>
              <div className="mb-2 flex items-center justify-between"><h2 className="font-serif text-lg font-semibold">Today</h2>{can("reports.sales") || can("reports.financial") ? <Link to="/manage/reports" className="text-sm text-blush-700 underline">Reports</Link> : null}</div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="Sales today" value={money(today.revenue)} hint={`${num(today.sales_count)} sales`} tone="rose" />
                <Stat label="Money received" value={money(today.cash_in)} />
                {today.profit ? <><Stat label="Gross profit today" value={money(today.profit.gross_profit)} /><Stat label="Net profit today" value={money(today.profit.net_profit)} tone={today.profit.net_profit >= 0 ? "good" : "bad"} hint={`after ${money(today.profit.expenses)} expenses`} /></> : null}
                {today.pending_payments ? <Stat label="Payments to confirm" value={num(today.pending_payments)} tone="warn" hint={<Link className="underline" to="/manage/payments">Open</Link>} /> : null}
                {today.pending_expenses ? <Stat label="Expenses to approve" value={num(today.pending_expenses)} tone="warn" hint={<Link className="underline" to="/manage/expenses">Open</Link>} /> : null}
              </div>
            </section>
          ) : null}
          {orders ? (
            <section>
              <div className="mb-2 flex items-center justify-between"><h2 className="font-serif text-lg font-semibold">Orders</h2><Link to="/manage/orders" className="text-sm text-blush-700 underline">Open orders</Link></div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="New" value={num(orders.new ?? 0)} tone={orders.new ? "rose" : "default"} />
                <Stat label="Payment to check" value={num(orders.awaiting_confirmation ?? 0)} tone={orders.awaiting_confirmation ? "warn" : "default"} />
                <Stat label="Confirmed / preparing" value={num((orders.confirmed ?? 0) + (orders.processing ?? 0))} />
                <Stat label="Ready / on the way" value={num((orders.ready_for_pickup ?? 0) + (orders.dispatched ?? 0))} />
              </div>
            </section>
          ) : null}
          {s.inventory ? (
            <section>
              <div className="mb-2 flex items-center justify-between"><h2 className="font-serif text-lg font-semibold">Inventory</h2><Link to="/manage/inventory" className="text-sm text-blush-700 underline">Open inventory</Link></div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="Registered products" value={num(s.inventory.products)} hint={`${num(s.inventory.variants)} options`} />
                <Stat label="Units in stock" value={num(s.inventory.units)} />
                <Stat label="Low / critical" value={`${num(s.inventory.low)} / ${num(s.inventory.critical)}`} tone={s.inventory.low || s.inventory.critical ? "warn" : "default"} hint={<Link className="underline" to="/manage/inventory/low-stock">Low-stock list</Link>} />
                <Stat label="Out of stock" value={num(s.inventory.out)} tone={s.inventory.out ? "bad" : "default"} hint={s.inventory.expiring ? `${s.inventory.expiring} expiring soon` : undefined} />
              </div>
              {s.inventory.value_at_cost !== undefined ? (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Stat label="Inventory at cost" value={money(s.inventory.value_at_cost)} />
                  <Stat label="Inventory at selling price" value={money(s.inventory.value_at_retail)} tone="rose" />
                  <Stat label="Potential gross profit" value={money(s.inventory.potential_profit)} tone="good" hint="Unsold stock — not yet earned" />
                </div>
              ) : null}
              {s.pending_adjustments ? <div className="mt-3"><Link to="/manage/inventory/adjustments"><Alert kind="warn">{s.pending_adjustments} stock adjustment{s.pending_adjustments > 1 ? "s" : ""} waiting for your approval.</Alert></Link></div> : null}
            </section>
          ) : null}
          {isCeo ? (
            <div className="card p-5">
              <h2 className="font-serif text-lg font-semibold">Getting started</h2>
              <p className="mt-1 text-sm text-ink-soft">Finish these so receipts, the shop website and your staff accounts are ready.</p>
              <ol className="mt-4 space-y-2 text-sm">
                <Step done={setupDone} to="/manage/settings">Add the shop's phone, WhatsApp number and address</Step>
                <Step done={s.users_active > 1} to="/manage/users">Create your employee's login</Step>
                <Step done={false} optional to="/manage/settings?tab=categories">Review product categories and add subcategories</Step>
                <Step done={(s.inventory?.products ?? 0) > 0} to="/manage/products/new">Register your products with photos and opening stock</Step>
                <Step done={false} optional to="/manage">Set this month's sales target (card above)</Step>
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
