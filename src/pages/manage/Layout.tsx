import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Logo } from "../../components/Logo";
import { Icon } from "../../components/Icon";
import { signOut, useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { refreshApp } from "../../lib/install";
import { roleLabel } from "../../lib/types";

interface Item { to: string; label: string; icon: string; perm?: string | string[]; end?: boolean; mobile?: boolean }
// Each phase adds its modules here; an item only shows when the user holds one of its permissions.
export const NAV: Item[] = [
  { to: "/manage", label: "Dashboard", icon: "home", end: true, mobile: true },
  { to: "/manage/pos", label: "Sell (POS)", icon: "cart", perm: "sales.record", mobile: true },
  { to: "/manage/orders", label: "Orders", icon: "bag", perm: ["orders.manage", "orders.enter", "deliveries.manage", "reports.sales"], mobile: true },
  { to: "/manage/requests", label: "Item requests", icon: "bell", perm: ["orders.manage", "orders.enter"] },
  { to: "/manage/deliveries", label: "Deliveries", icon: "truck", perm: "deliveries.manage" },
  { to: "/manage/sales", label: "Sales", icon: "receipt", perm: ["sales.record", "sales.view_all", "reports.sales"] },
  { to: "/manage/products", label: "Products", icon: "tag", perm: ["products.create", "products.edit", "inventory.view", "sales.record"], mobile: true },
  { to: "/manage/inventory", label: "Inventory", icon: "box", perm: "inventory.view" },
  { to: "/manage/payments", label: "Payments", icon: "cash", perm: ["reports.financial", "orders.verify_payment"] },
  { to: "/manage/customers", label: "Customers", icon: "users", perm: ["customers.manage", "customers.payments"] },
  { to: "/manage/purchases", label: "Purchases", icon: "truck", perm: ["purchases.record", "suppliers.payments"] },
  { to: "/manage/suppliers", label: "Suppliers", icon: "factory", perm: ["suppliers.manage", "purchases.record", "suppliers.payments"] },
  { to: "/manage/expenses", label: "Expenses", icon: "wallet", perm: ["expenses.record", "expenses.view_all", "expenses.approve"] },
  { to: "/manage/income", label: "Income", icon: "income", perm: ["income.record", "income.view_all", "reports.financial"] },
  { to: "/manage/cash-up", label: "Cash-up", icon: "cash", perm: ["cashup.submit", "cashup.review"] },
  { to: "/manage/reports", label: "Reports", icon: "chart", perm: ["reports.financial", "reports.sales", "customers.payments", "suppliers.payments"] },
  { to: "/manage/marketing", label: "Promo images", icon: "image", perm: "marketing.share" },
  { to: "/manage/notifications", label: "Notifications", icon: "bell" },
  { to: "/manage/attendance", label: "Attendance", icon: "clock" },
  { to: "/manage/users", label: "Users & permissions", icon: "lock", perm: "users.manage" },
  { to: "/manage/settings", label: "Settings", icon: "settings", perm: ["settings.manage", "categories.manage"] },
  { to: "/manage/audit", label: "Audit log", icon: "audit", perm: "audit.view" },
  { to: "/manage/backup", label: "Data backup", icon: "download", perm: "settings.manage" },
  { to: "/", label: "View online shop", icon: "globe" },
  { to: "/app", label: "Get the app", icon: "phone" },
  { to: "/manage/profile", label: "My profile", icon: "user" },
];

export default function Layout() {
  const { user, can } = useAuth();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  useEffect(() => {
    if (!user) return;
    const load = () => supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null).then(({ count }) => setUnread(count ?? 0));
    void load();
    const ch = supabase.channel("notif-" + user.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` }, () => void load())
      .subscribe();
    const iv = setInterval(load, 60_000);
    return () => { void supabase.removeChannel(ch); clearInterval(iv); };
  }, [user, loc.pathname]);

  const items = NAV.filter((i) => !i.perm || (Array.isArray(i.perm) ? i.perm.some(can) : can(i.perm)));
  const link = (i: Item) => (
    <NavLink key={i.to} to={i.to} end={i.end}
      className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${isActive ? "bg-blush-100 text-blush-800" : "text-ink-soft hover:bg-cream-200 hover:text-ink"}`}>
      <Icon name={i.icon} />
      <span className="flex-1">{i.label}</span>
      {i.icon === "bell" && unread > 0 ? <span className="badge bg-blush-600 text-white">{unread}</span> : null}
    </NavLink>
  );
  const [refreshing, setRefreshing] = useState(false);
  const refresh = (cls: string) => (
    <button className={cls} onClick={() => { setRefreshing(true); void refreshApp(); }} disabled={refreshing} aria-label="Refresh" title="Refresh (load the latest)">
      <Icon name="refresh" className={`h-5 w-5 ${refreshing ? "animate-spin" : ""}`} />
    </button>
  );
  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-2 px-4 pb-6 pt-5"><Logo />{refresh("rounded-xl p-2 text-ink-soft hover:bg-cream-200 hover:text-ink")}</div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3">{items.map(link)}</nav>
      <div className="border-t border-cream-300 p-4">
        <div className="text-sm font-semibold text-ink">{user?.full_name}</div>
        <div className="text-xs text-ink-faint">{roleLabel(user?.role_id ?? "employee")} · {user?.login_code}</div>
        <button className="btn-ghost mt-3 w-full justify-start px-2" onClick={() => signOut()}><Icon name="out" /> Sign out</button>
      </div>
    </div>
  );
  const mobileItems = items.filter((i) => i.mobile).slice(0, 3);

  return (
    <div className="min-h-dvh lg:flex">
      <aside className="hidden w-64 shrink-0 border-r border-cream-300 bg-cream-50 lg:block"><div className="sticky top-0 h-dvh">{sidebar}</div></aside>
      {open ? (
        <div className="fixed inset-0 z-40 bg-ink/40 lg:hidden" onClick={() => setOpen(false)}>
          <aside className="h-full w-72 bg-cream-50 shadow-xl" onClick={(e) => e.stopPropagation()}>{sidebar}</aside>
        </div>
      ) : null}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-cream-300 bg-cream-100/90 px-4 py-3 backdrop-blur lg:hidden">
          <Logo size="sm" sub={false} />
          <div className="flex items-center gap-1">
          {refresh("rounded-xl p-2 text-ink-soft")}
          <NavLink to="/manage/notifications" className="relative rounded-xl p-2 text-ink-soft" aria-label="Notifications">
            <Icon name="bell" />{unread > 0 ? <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-blush-600" /> : null}
          </NavLink>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 pb-28 pt-5 sm:px-6 lg:pb-10 lg:pt-8"><Outlet /></main>
        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-cream-300 bg-white/95 backdrop-blur lg:hidden">
          {mobileItems.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium ${isActive ? "text-blush-700" : "text-ink-faint"}`}>
              <Icon name={i.icon} /> {i.label.split(" ")[0]}
            </NavLink>
          ))}
          <button className="flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium text-ink-faint" onClick={() => setOpen(true)}><Icon name="menu" /> More</button>
        </nav>
      </div>
    </div>
  );
}
