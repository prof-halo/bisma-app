import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase, errMsg } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import { dateOnly, money, num, todayAccra } from "../../lib/format";
import { methodLabel } from "../../components/Payments";
import { Alert, Empty, Field, PageHeader, Spinner, Stat } from "../../components/ui";
import { ExportButtons } from "../../components/ExportButtons";
import { ColumnChart } from "../../components/ColumnChart";

const iso = (d: Date) => d.toISOString().slice(0, 10);
export function presetRange(k: string): [string, string] {
  const t = todayAccra(); const d = new Date(t + "T00:00:00Z");
  if (k === "today") return [t, t];
  if (k === "yesterday") { d.setUTCDate(d.getUTCDate() - 1); return [iso(d), iso(d)]; }
  if (k === "week") { const s = new Date(d); s.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return [iso(s), t]; }
  if (k === "last_month") { const s = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)); const e = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0)); return [iso(s), iso(e)]; }
  if (k === "year") return [t.slice(0, 4) + "-01-01", t];
  return [t.slice(0, 8) + "01", t];
}
const PRESETS: [string, string][] = [["today", "Today"], ["yesterday", "Yesterday"], ["week", "This week"], ["month", "This month"], ["last_month", "Last month"], ["year", "This year"]];

export function RangePicker({ from, to, onChange }: { from: string; to: string; onChange: (f: string, t: string) => void }) {
  return (
    <div className="mb-4 flex flex-wrap items-end gap-2">
      <div className="flex flex-wrap gap-1">{PRESETS.map(([k, l]) => { const [f, t] = presetRange(k); return <button key={k} onClick={() => onChange(f, t)} className={`rounded-full px-3 py-1.5 text-sm ${f === from && t === to ? "bg-blush-600 text-white" : "bg-white ring-1 ring-cream-300"}`}>{l}</button>; })}</div>
      <Field label="From"><input className="input" type="date" value={from} onChange={(e) => onChange(e.target.value, to)} /></Field>
      <Field label="To"><input className="input" type="date" value={to} onChange={(e) => onChange(from, e.target.value)} /></Field>
    </div>
  );
}

export interface PL {
  from: string; to: string; sales_count: number; gross_sales: number; discounts: number; revenue: number; cogs: number; gross_profit: number; gross_margin_pct: number | null; delivery_income: number;
  other_income?: number; capital_added?: number; income_by_category?: { category: string; amount: number }[];
  expenses: number; stock_losses: number; stock_gains: number; net_profit: number; expenses_by_category: { category: string; amount: number }[]; cash_in: Record<string, number>;
  cash_out_suppliers: number; refunds: number; credit_given: number; receivables_now: number; payables_now: number; purchases: number;
  inventory_now: { value_at_cost?: number; value_at_retail?: number } | null;
}
export interface SalesRep { group: string; show_cost: boolean; rows: { key: string; sales: number; qty?: number; revenue: number; cogs?: number | null; profit?: number | null }[]; totals: { revenue: number; qty?: number; sales?: number; cogs?: number | null; profit?: number | null } }

const Row = ({ label, value, bold, neg, hint }: { label: ReactNode; value: number; bold?: boolean; neg?: boolean; hint?: string }) => (
  <div className={`flex justify-between gap-3 py-1.5 ${bold ? "border-t border-cream-300 font-semibold" : ""}`}><span>{label}{hint ? <span className="block text-xs font-normal text-ink-soft">{hint}</span> : null}</span><span className={value < 0 ? "text-red-700" : ""}>{neg && value ? "−" : ""}{money(Math.abs(value) === value || !neg ? value : -value)}</span></div>
);

export function ProfitLoss({ from, to }: { from: string; to: string }) {
  const r = useQuery(() => supabase.rpc("profit_and_loss", { p_from: from, p_to: to }), [from, to]);
  if (r.loading) return <Spinner />;
  if (r.error) return <Alert kind="error">{errMsg(r.error)}</Alert>;
  const p = r.data as PL;
  const range = `${dateOnly(p.from)} to ${dateOnly(p.to)}`;
  const lines: [string, number][] = [["Sales before discounts", p.gross_sales], ["Discounts given", -p.discounts], ["Revenue", p.revenue], ["Cost of goods sold", -p.cogs], ["Gross profit", p.gross_profit],
    ["Delivery fees charged", p.delivery_income], ["Other income", p.other_income ?? 0], ["Expenses", -p.expenses], ["Stock written off", -p.stock_losses], ["Stock found in counts", p.stock_gains], ["Net profit", p.net_profit]];
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><ExportButtons build={() => ({ meta: { title: "Profit and loss", subtitle: range, summary: [["Sales", String(p.sales_count)], ["Gross margin", p.gross_margin_pct != null ? `${p.gross_margin_pct}%` : "—"]] },
        tables: [{ name: "Profit and loss", columns: [{ header: "Line", value: (x: [string, number]) => x[0] }, { header: "GH₵", value: (x: [string, number]) => x[1], type: "money" }], rows: lines },
                 { name: "Expenses by category", columns: [{ header: "Category", value: (x: { category: string }) => x.category }, { header: "GH₵", value: (x: { amount: number }) => x.amount, type: "money" }], rows: p.expenses_by_category }] })} /></div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Revenue (after discounts)" value={money(p.revenue)} hint={`${num(p.sales_count)} sales`} />
        <Stat label="Gross profit" value={money(p.gross_profit)} tone="rose" hint={p.gross_margin_pct != null ? `${p.gross_margin_pct}% margin` : undefined} />
        <Stat label="Expenses" value={money(p.expenses)} />
        <Stat label="Net profit" value={money(p.net_profit)} tone={p.net_profit >= 0 ? "good" : "bad"} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-4 text-sm">
          <h2 className="mb-2 font-semibold">Profit and loss · {dateOnly(p.from)} to {dateOnly(p.to)}</h2>
          <Row label="Sales before discounts" value={p.gross_sales} />
          <Row label="Discounts given" value={p.discounts} neg />
          <Row label="Revenue" value={p.revenue} bold />
          <Row label="Cost of goods sold" value={p.cogs} neg hint="What the items sold cost the shop (weighted average)" />
          <Row label="Gross profit" value={p.gross_profit} bold />
          <Row label="Delivery fees charged" value={p.delivery_income} />
          <Row label="Other income" value={p.other_income ?? 0} hint="Services, commission and other money not from product sales" />
          <Row label="Expenses" value={p.expenses} neg />
          <Row label="Stock written off (expired, damaged, missing)" value={p.stock_losses} neg />
          {p.stock_gains ? <Row label="Stock found in counts" value={p.stock_gains} /> : null}
          <Row label="Net profit" value={p.net_profit} bold />
        </div>
        <div className="space-y-4">
          <div className="card p-4 text-sm"><h2 className="mb-2 font-semibold">Expenses by category</h2>
            {p.expenses_by_category.length ? p.expenses_by_category.map((e) => <div key={e.category} className="flex justify-between py-1"><span>{e.category}</span><span>{money(e.amount)}</span></div>) : <p className="text-ink-soft">No approved expenses in this period.</p>}
            <Link to="/manage/expenses" className="mt-2 inline-block text-blush-700 underline">Open expenses</Link></div>
          {p.income_by_category?.length || p.capital_added ? <div className="card p-4 text-sm"><h2 className="mb-2 font-semibold">Other income by category</h2>
            {(p.income_by_category ?? []).map((e) => <div key={e.category} className="flex justify-between py-1"><span>{e.category}</span><span>{money(e.amount)}</span></div>)}
            {p.capital_added ? <p className="mt-1 text-xs text-ink-soft">Owner capital added ({money(p.capital_added)}) is money in, not profit, so it is left out of net profit.</p> : null}
            <Link to="/manage/income" className="mt-2 inline-block text-blush-700 underline">Open income</Link></div> : null}
          <div className="card p-4 text-sm"><h2 className="mb-2 font-semibold">Money movement</h2>
            {Object.entries(p.cash_in).map(([m, a]) => <div key={m} className="flex justify-between py-1"><span>Received by {methodLabel(m)}</span><span>{money(a)}</span></div>)}
            <div className="flex justify-between py-1"><span>Paid to suppliers</span><span>{money(p.cash_out_suppliers)}</span></div>
            {p.refunds ? <div className="flex justify-between py-1"><span>Refunds</span><span>{money(p.refunds)}</span></div> : null}
            <div className="flex justify-between py-1"><span>Sold on credit (still unpaid)</span><span>{money(p.credit_given)}</span></div>
            <div className="flex justify-between py-1"><span>Stock bought (purchases)</span><span>{money(p.purchases)}</span></div>
          </div>
          <div className="card p-4 text-sm"><h2 className="mb-2 font-semibold">Position today</h2>
            <div className="flex justify-between py-1"><span>Customers owe the shop</span><span>{money(p.receivables_now)}</span></div>
            <div className="flex justify-between py-1"><span>Shop owes suppliers</span><span>{money(p.payables_now)}</span></div>
            {p.inventory_now?.value_at_cost != null ? <div className="flex justify-between py-1"><span>Stock at cost</span><span>{money(p.inventory_now.value_at_cost)}</span></div> : null}
          </div>
        </div>
      </div>
      <p className="text-xs text-ink-soft">Every figure comes from recorded sales, stock movements, payments and approved expenses. Voided sales and voided or rejected expenses are left out.</p>
    </div>
  );
}

const GROUPS: [string, string][] = [["day", "By day"], ["month", "By month"], ["product", "By product"], ["category", "By category"], ["staff", "By staff"], ["channel", "Shop vs online"], ["payment", "By payment method"]];
export function SalesReport({ from, to }: { from: string; to: string }) {
  const [g, setG] = useState("day");
  const r = useQuery(() => supabase.rpc("sales_report", { p_from: from, p_to: to, p_group: g }), [from, to, g]);
  const d = r.data as SalesRep | null;
  const max = Math.max(1, ...(d?.rows ?? []).map((x) => Number(x.revenue)));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap gap-1">{GROUPS.map(([k, l]) => <button key={k} onClick={() => setG(k)} className={`rounded-full px-3 py-1.5 text-sm ${g === k ? "bg-ink text-white" : "bg-white ring-1 ring-cream-300"}`}>{l}</button>)}</div>
        <ExportButtons build={() => d ? { meta: { title: `Sales ${GROUPS.find((x) => x[0] === g)?.[1].toLowerCase()}`, subtitle: `${dateOnly(from)} to ${dateOnly(to)}`, summary: [["Total revenue", money(d.totals.revenue)], ...(d.show_cost ? [["Total profit", money(d.totals.profit)] as [string, string]] : [])] },
          tables: [{ name: "Sales", rows: d.rows, columns: [{ header: g, value: (x: SalesRep["rows"][0]) => g === "payment" ? methodLabel(x.key) : x.key }, { header: "Sales", value: (x: SalesRep["rows"][0]) => x.sales, type: "number" },
            ...(g !== "payment" ? [{ header: "Qty", value: (x: SalesRep["rows"][0]) => x.qty, type: "number" as const }] : []), { header: "Revenue", value: (x: SalesRep["rows"][0]) => x.revenue, type: "money" },
            ...(d.show_cost ? [{ header: "Cost", value: (x: SalesRep["rows"][0]) => x.cogs, type: "money" as const }, { header: "Profit", value: (x: SalesRep["rows"][0]) => x.profit, type: "money" as const }] : [])] }] } : null} /></div>
      {r.loading ? <Spinner /> : r.error ? <Alert kind="error">{errMsg(r.error)}</Alert> : !d?.rows.length ? <Empty title="No sales in this period" /> : (
        <div className="card overflow-x-auto p-4">
          {(g === "day" || g === "month") && d.rows.length > 1 ? <div className="mb-4"><div className="mb-1 text-sm font-medium text-ink-soft">Revenue {g === "day" ? "per day" : "per month"}</div>
            <ColumnChart tip={money} label={`Revenue ${g === "day" ? "per day" : "per month"}`} format={(n) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n)))}
              data={d.rows.map((x) => ({ key: x.key, value: Number(x.revenue), label: g === "day" ? new Date(x.key + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : new Date(x.key + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }) }))} /></div> : null}
          <table className="w-full text-sm">
            <thead><tr className="text-left text-ink-soft"><th className="py-2">{GROUPS.find((x) => x[0] === g)?.[1].replace("By ", "")}</th><th className="text-right">{g === "payment" ? "Payments" : "Sales"}</th>{g !== "payment" ? <th className="text-right">Qty</th> : null}<th className="text-right">Revenue</th>{d.show_cost ? <><th className="text-right">Cost</th><th className="text-right">Profit</th></> : null}<th className="hidden w-1/4 sm:table-cell"></th></tr></thead>
            <tbody>{d.rows.map((x) => <tr key={x.key} className="border-t border-cream-200">
              <td className="py-2">{g === "day" ? dateOnly(x.key) : g === "payment" ? methodLabel(x.key) : x.key}</td><td className="text-right">{num(x.sales)}</td>{g !== "payment" ? <td className="text-right">{num(x.qty)}</td> : null}
              <td className="text-right font-medium">{money(x.revenue)}</td>{d.show_cost ? <><td className="text-right">{money(x.cogs)}</td><td className="text-right">{money(x.profit)}</td></> : null}
              <td className="hidden pl-3 sm:table-cell"><div className="h-2 rounded-full bg-blush-400" style={{ width: `${(Number(x.revenue) / max) * 100}%` }} /></td></tr>)}</tbody>
            <tfoot><tr className="border-t-2 border-cream-300 font-semibold"><td className="py-2">Total</td><td className="text-right">{g === "payment" ? "" : num(d.totals.sales)}</td>{g !== "payment" ? <td className="text-right">{num(d.totals.qty)}</td> : null}<td className="text-right">{money(d.totals.revenue)}</td>{d.show_cost ? <><td className="text-right">{money(d.totals.cogs)}</td><td className="text-right">{money(d.totals.profit)}</td></> : null}<td className="hidden sm:table-cell" /></tr></tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

export interface Debt { customer_id: string; name: string; phone: string | null; balance: number; oldest: string; days: number; b0_30: number | null; b31_60: number | null; b61_90: number | null; b90: number | null }
export function Debts() {
  const r = useQuery(() => supabase.rpc("receivables_aging"), []);
  const rows = (r.data ?? []) as Debt[];
  const sum = (k: keyof Debt) => rows.reduce((a, x) => a + Number(x[k] ?? 0), 0);
  if (r.loading) return <Spinner />;
  if (r.error) return <Alert kind="error">{errMsg(r.error)}</Alert>;
  if (!rows.length) return <Empty title="No customer owes the shop money" />;
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><ExportButtons build={() => ({ meta: { title: "Customer debts", subtitle: `As at ${dateOnly(todayAccra())}`, summary: [["Total owed", money(sum("balance"))]] },
        tables: [{ name: "Debts", rows, columns: [{ header: "Customer", value: (x: Debt) => x.name }, { header: "Phone", value: (x: Debt) => x.phone }, { header: "Oldest unpaid", value: (x: Debt) => dateOnly(x.oldest) },
          { header: "Days", value: (x: Debt) => x.days, type: "number" }, { header: "0–30", value: (x: Debt) => x.b0_30, type: "money" }, { header: "31–60", value: (x: Debt) => x.b31_60, type: "money" },
          { header: "61–90", value: (x: Debt) => x.b61_90, type: "money" }, { header: "90+", value: (x: Debt) => x.b90, type: "money" }, { header: "Total", value: (x: Debt) => x.balance, type: "money" }] }] })} landscape /></div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5"><Stat label="Total owed" value={money(sum("balance"))} tone="rose" /><Stat label="0–30 days" value={money(sum("b0_30"))} /><Stat label="31–60 days" value={money(sum("b31_60"))} /><Stat label="61–90 days" value={money(sum("b61_90"))} tone={sum("b61_90") ? "warn" : "default"} /><Stat label="Over 90 days" value={money(sum("b90"))} tone={sum("b90") ? "bad" : "default"} /></div>
      <div className="card divide-y divide-cream-200">{rows.map((x) => {
        const wa = x.phone ? `https://wa.me/${x.phone.replace(/\D/g, "").replace(/^0/, "233")}?text=${encodeURIComponent(`Hello ${x.name}, a friendly reminder from BISMA that ${money(x.balance)} is outstanding on your account. Thank you.`)}` : null;
        return <div key={x.customer_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3">
          <Link to={`/manage/customers/${x.customer_id}`} className="min-w-0 flex-1"><div className="font-medium">{x.name}</div><div className="text-xs text-ink-soft">{x.phone} · oldest unpaid {dateOnly(x.oldest)} ({x.days} days)</div></Link>
          {wa ? <a href={wa} target="_blank" rel="noreferrer" className="btn-ghost px-3 py-1.5 text-xs">Remind on WhatsApp</a> : null}
          <div className={`w-28 text-right font-semibold ${x.days > 60 ? "text-red-700" : "text-amber-700"}`}>{money(x.balance)}</div></div>;
      })}</div>
    </div>
  );
}

export interface Payable { purchase_id: string; purchase_no: string; supplier: string; total: number; paid: number; balance: number; due_date: string | null; overdue: boolean }
export function Payables() {
  const r = useQuery(() => supabase.rpc("payables_list"), []);
  const rows = (r.data ?? []) as Payable[];
  if (r.loading) return <Spinner />;
  if (r.error) return <Alert kind="error">{errMsg(r.error)}</Alert>;
  if (!rows.length) return <Empty title="The shop owes no supplier money" />;
  const total = rows.reduce((a, x) => a + Number(x.balance), 0); const over = rows.filter((x) => x.overdue).reduce((a, x) => a + Number(x.balance), 0);
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><ExportButtons build={() => ({ meta: { title: "Owed to suppliers", subtitle: `As at ${dateOnly(todayAccra())}`, summary: [["Total owed", money(total)], ["Overdue", money(over)]] },
        tables: [{ name: "Payables", rows, columns: [{ header: "Supplier", value: (x: Payable) => x.supplier }, { header: "Purchase", value: (x: Payable) => x.purchase_no }, { header: "Due", value: (x: Payable) => x.due_date ? dateOnly(x.due_date) : "" },
          { header: "Total", value: (x: Payable) => x.total, type: "money" }, { header: "Paid", value: (x: Payable) => x.paid, type: "money" }, { header: "Balance", value: (x: Payable) => x.balance, type: "money" }] }] })} /></div>
      <div className="grid grid-cols-2 gap-3"><Stat label="Owed to suppliers" value={money(total)} tone="rose" /><Stat label="Overdue" value={money(over)} tone={over ? "bad" : "default"} /></div>
      <div className="card divide-y divide-cream-200">{rows.map((x) => <Link key={x.purchase_id} to={`/manage/purchases/${x.purchase_id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 hover:bg-cream-50">
        <div className="min-w-0 flex-1"><div className="font-medium">{x.supplier} · {x.purchase_no}</div><div className="text-xs text-ink-soft">Total {money(x.total)} · paid {money(x.paid)}{x.due_date ? ` · due ${dateOnly(x.due_date)}` : ""}</div></div>
        {x.overdue ? <span className="badge bg-red-100 text-red-800">overdue</span> : null}<div className="w-28 text-right font-semibold">{money(x.balance)}</div></Link>)}</div>
    </div>
  );
}

export default function Reports() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tabs: [string, string, boolean][] = [
    ["profit", "Profit & loss", can("reports.financial")], ["sales", "Sales", can("reports.sales") || can("reports.financial")],
    ["debts", "Customer debts", can("customers.payments") || can("reports.financial")], ["payables", "Owed to suppliers", can("suppliers.payments") || can("reports.financial")],
  ];
  const allowed = tabs.filter((t) => t[2]);
  const tab = allowed.find((t) => t[0] === sp.get("tab"))?.[0] ?? allowed[0]?.[0];
  const [def0, def1] = presetRange("month");
  const from = sp.get("from") ?? def0; const to = sp.get("to") ?? def1;
  const set = (o: Record<string, string>) => { const n = new URLSearchParams(sp); Object.entries(o).forEach(([k, v]) => n.set(k, v)); setSp(n, { replace: true }); };
  return (
    <div>
      <PageHeader title="Reports" subtitle="Figures are calculated from recorded transactions only" />
      <div className="mb-4 flex flex-wrap gap-2">{allowed.map(([k, l]) => <button key={k} onClick={() => set({ tab: k })} className={`rounded-full px-4 py-2 text-sm font-medium ${tab === k ? "bg-blush-600 text-white" : "bg-white text-ink-soft ring-1 ring-cream-300"}`}>{l}</button>)}</div>
      {tab === "profit" || tab === "sales" ? <RangePicker from={from} to={to} onChange={(f, t) => set({ from: f, to: t })} /> : null}
      {tab === "profit" ? <ProfitLoss from={from} to={to} /> : tab === "sales" ? <SalesReport from={from} to={to} /> : tab === "debts" ? <Debts /> : tab === "payables" ? <Payables /> : <Empty title="You have no reports to view" />}
    </div>
  );
}
