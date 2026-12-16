import { useState } from "react";
import { supabase, errMsg } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { exportExcel, type Table } from "../../lib/exports";
import { Alert, PageHeader } from "../../components/ui";

// Everything the business records, one sheet each. Supabase also keeps daily database backups on paid plans;
// this download is the owner's own copy and works on the free plan.
const TABLES: [string, string][] = [
  ["products", "Products"], ["product_variants", "Product options"], ["stock_levels", "Stock levels"], ["stock_movements", "Stock movements"],
  ["sales", "Sales"], ["sale_items", "Sale items"], ["payments", "Payments"], ["customers", "Customers"],
  ["suppliers", "Suppliers"], ["purchases", "Purchases"], ["purchase_items", "Purchase items"],
  ["expenses", "Expenses"], ["other_income", "Other income"], ["cash_ups", "Cash-ups"],
  ["online_orders", "Online orders"], ["order_items", "Order items"], ["deliveries", "Deliveries"],
  ["attendance", "Attendance"], ["sales_targets", "Sales targets"], ["users", "Users"], ["audit_logs", "Audit log"],
];
const PAGE = 1000;

async function fetchAll(table: string) {
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(table).select("*").range(from, from + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as Record<string, unknown>[]));
    if (!data || data.length < PAGE) return out;
  }
}

export default function Backup() {
  const { user } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  async function run() {
    setErr(null); setDone(null);
    try {
      const tables: Table<Record<string, unknown>>[] = [];
      let rows = 0;
      for (const [t, name] of TABLES) {
        setBusy(`Reading ${name.toLowerCase()}…`);
        const data = await fetchAll(t);
        rows += data.length;
        const keys = Array.from(new Set(data.flatMap((r) => Object.keys(r)))).filter((k) => !/hash$/.test(k));
        tables.push({ name, rows: data, columns: (keys.length ? keys : ["(empty)"]).map((k) => ({ header: k, value: (r: Record<string, unknown>) => {
          const v = r[k]; return v == null ? null : typeof v === "object" ? JSON.stringify(v) : (v as string | number);
        } })) });
      }
      setBusy("Writing the Excel file…");
      await exportExcel({ title: `BISMA backup ${new Date().toISOString().slice(0, 10)}`, by: user?.full_name }, tables);
      setDone(`Downloaded ${rows.toLocaleString()} records in ${tables.length} sheets.`);
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(null); }
  }
  return (
    <div>
      <PageHeader title="Data backup" subtitle="Download a full copy of the business records as one Excel file" />
      <div className="card max-w-xl p-5 text-sm">
        <p>The file has one sheet for each kind of record: products, stock, sales, payments, customers, suppliers, purchases, expenses, income, cash-ups, orders, attendance and the audit log.</p>
        <p className="mt-2 text-ink-soft">Keep it somewhere safe, such as Google Drive. A good habit is once a week and at every month end. Product photos are not included; they stay in the app's photo storage.</p>
        <button className="btn-primary mt-4" disabled={!!busy} onClick={() => void run()}>{busy ?? "Download backup"}</button>
        {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
        {done ? <div className="mt-3"><Alert kind="ok">{done}</Alert></div> : null}
      </div>
    </div>
  );
}
