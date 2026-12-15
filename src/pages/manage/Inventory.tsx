import { useMemo, useState } from "react";
import { Link, NavLink, Route, Routes, useSearchParams } from "react-router-dom";
import { errMsg, supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import type { Adjustment, InventoryItem, StockStatus } from "../../lib/types";
import { imageUrl } from "../../lib/images";
import { dateOnly, dateTime, money, num, todayAccra } from "../../lib/format";
import { Alert, Empty, Field, Modal, PageHeader, Spinner, Stat, useToast } from "../../components/ui";
import { ExportButtons } from "../../components/ExportButtons";
import { StockBadge } from "../../components/StockBadge";
import { AdjustStock } from "../../components/AdjustStock";

const LABELS: Record<string, string> = {
  opening_stock: "Opening stock", purchase_receipt: "Purchase received", sale: "Sale", sale_reversal: "Sale reversed",
  reservation: "Reserved for order", reservation_release: "Reservation released", order_fulfilment: "Order fulfilled",
  customer_return_resalable: "Customer return (resalable)", customer_return_damaged: "Customer return (damaged)", supplier_return: "Returned to supplier",
  damage: "Marked damaged", damaged_write_off: "Damaged stock thrown away", adjustment_in: "Adjustment (+)", adjustment_out: "Adjustment (−)",
};
export const movementLabel = (t: string) => LABELS[t] ?? t;
const KIND: Record<string, string> = { count: "Stock count", increase: "Increase", decrease: "Decrease", damage: "Damaged", expired: "Expired", write_off_damaged: "Damaged thrown away" };

export default function Inventory() {
  const { can } = useAuth();
  const tabs = [
    { to: "/manage/inventory", label: "Stock", end: true, show: true },
    { to: "/manage/inventory/low-stock", label: "Low stock", show: true },
    { to: "/manage/inventory/adjustments", label: "Adjustments", show: true },
    { to: "/manage/inventory/movements", label: "Ledger", show: true },
    { to: "/manage/inventory/valuation", label: "Valuation", show: can("inventory.valuation") },
  ].filter((t) => t.show);
  return (
    <>
      <PageHeader title="Inventory" />
      <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1">
        {tabs.map((t) => <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => `whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium ${isActive ? "bg-blush-600 text-white" : "bg-white text-ink-soft ring-1 ring-cream-300"}`}>{t.label}</NavLink>)}
      </div>
      <Routes>
        <Route index element={<StockList />} />
        <Route path="low-stock" element={<StockList lowOnly />} />
        <Route path="adjustments" element={<Adjustments />} />
        <Route path="movements" element={<Ledger />} />
        {can("inventory.valuation") ? <Route path="valuation" element={<Valuation />} /> : null}
      </Routes>
    </>
  );
}

function StockList({ lowOnly }: { lowOnly?: boolean }) {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState("");
  const { toast, toastNode } = useToast();
  const [adjust, setAdjust] = useState<InventoryItem | null>(null);
  const filter = (sp.get("filter") ?? (lowOnly ? "attention" : "all")) as "all" | "attention" | StockStatus | "expiring";
  const items = useQuery(() => supabase.from("inventory_items").select("*").eq("active", true).order("product_name").order("variant_name"), []);
  const totals = useQuery(() => supabase.rpc("inventory_totals"), []);
  const t = totals.data as Record<string, number> | null;
  const expiryDays = 30;
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const soon = new Date(Date.now() + expiryDays * 86400000).toISOString().slice(0, 10);
    return ((items.data as InventoryItem[] | null) ?? []).filter((i) => {
      if (filter === "attention" && i.stock_status === "in_stock") return false;
      if (["low", "critical", "out_of_stock"].includes(filter) && i.stock_status !== filter) return false;
      if (filter === "expiring" && !(i.expiry_date && i.expiry_date <= soon && Number(i.on_hand) > 0)) return false;
      return !s || [i.product_name, i.variant_name, i.sku, i.barcode, i.brand].some((x) => x?.toLowerCase().includes(s));
    }).sort((a, b) => (lowOnly ? Number(a.available) - Number(b.available) : 0));
  }, [items.data, q, filter, lowOnly]);
  const chips: [string, string][] = lowOnly ? [["attention", "All alerts"], ["low", "Low"], ["critical", "Critical"], ["out_of_stock", "Out of stock"], ["expiring", "Expiring"]]
    : [["all", "All"], ["attention", "Needs attention"], ["expiring", "Expiring soon"]];

  return (
    <>
      {t ? (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Products" value={num(t.products)} hint={`${num(t.variants)} options`} />
          <Stat label="Units available" value={num(t.units)} />
          <Stat label="Low / critical" value={`${num(t.low)} / ${num(t.critical)}`} tone={t.low || t.critical ? "warn" : "default"} />
          <Stat label="Out of stock" value={num(t.out)} tone={t.out ? "bad" : "default"} hint={t.expiring ? `${t.expiring} expiring soon` : undefined} />
        </div>
      ) : null}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input className="input sm:max-w-sm" type="search" placeholder="Search product, SKU, barcode" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex flex-wrap gap-2">{chips.map(([k, l]) => <button key={k} onClick={() => setSp({ filter: k })} className={`rounded-full px-3 py-1.5 text-xs font-medium ${filter === k ? "bg-ink text-white" : "bg-white ring-1 ring-cream-300"}`}>{l}</button>)}</div>
      </div>
      {items.error ? <Alert kind="error">{items.error}</Alert> : null}
      {items.loading && !items.data ? <Spinner /> : null}
      {items.data && rows.length === 0 ? <Empty title={lowOnly ? "Nothing is running low" : "No stock items match"} /> : null}
      <div className="card divide-y divide-cream-200">
        {rows.map((i) => (
          <div key={i.variant_id} className="flex items-center gap-3 p-3">
            <Link to={`/manage/products/${i.product_id}`} className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-cream-100">{i.image_path ? <img src={imageUrl(i.image_path)!} alt="" className="h-full w-full object-cover" loading="lazy" /> : null}</Link>
            <Link to={`/manage/products/${i.product_id}`} className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{i.product_name}</div>
              <div className="truncate text-xs text-ink-faint">{i.is_default ? i.sku : `${i.variant_name} · ${i.sku}`}{i.expiry_date ? ` · exp ${dateOnly(i.expiry_date)}` : ""}</div>
            </Link>
            <div className="text-right">
              <div className="text-sm font-semibold">{num(i.available)} <span className="text-xs font-normal text-ink-faint">/ min {num(i.min_stock)}</span></div>
              <StockBadge status={i.stock_status} />
            </div>
            <button className="btn-ghost hidden px-2 text-xs sm:inline-flex" onClick={() => setAdjust(i)}>Adjust</button>
          </div>
        ))}
      </div>
      {adjust ? <AdjustStock item={adjust} onClose={() => setAdjust(null)} onDone={(m) => { setAdjust(null); toast(m); void items.reload(); void totals.reload(); }} /> : null}
      {toastNode}
    </>
  );
}

function Adjustments() {
  const { can } = useAuth();
  const { toast, toastNode } = useToast();
  const [status, setStatus] = useState<"pending" | "approved" | "rejected">("pending");
  const list = useQuery(() => supabase.from("inventory_adjustments").select("*, product_variants(name, is_default, products(name))").eq("status", status).order("requested_at", { ascending: false }).limit(100), [status]);
  const [decide, setDecide] = useState<{ a: Adjustment; approve: boolean } | null>(null);
  const [note, setNote] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function submit() {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("decide_stock_adjustment", { p_id: decide!.a.id, p_approve: decide!.approve, p_note: note });
    setBusy(false);
    if (error) { setErr(errMsg(error)); return; }
    toast(decide!.approve ? "Approved — stock updated" : "Rejected"); setDecide(null); setNote(""); void list.reload();
  }
  type Row = Adjustment & { product_variants: { name: string; is_default: boolean; products: { name: string } } };
  return (
    <>
      <div className="mb-4 flex gap-2">{(["pending", "approved", "rejected"] as const).map((s) => <button key={s} onClick={() => setStatus(s)} className={`rounded-full px-3 py-1.5 text-xs font-medium capitalize ${status === s ? "bg-ink text-white" : "bg-white ring-1 ring-cream-300"}`}>{s}</button>)}</div>
      <p className="mb-3 text-sm text-ink-soft">To adjust stock, open the Stock list or a product and choose <b>Adjust</b>. {can("inventory.adjust") ? "Your adjustments apply immediately." : "Your adjustments wait for the CEO's approval."}</p>
      {list.loading && !list.data ? <Spinner /> : null}
      {list.data && !(list.data as Row[]).length ? <Empty title={`No ${status} adjustments`} /> : null}
      <div className="space-y-2">
        {(list.data as Row[] | null)?.map((a) => (
          <div key={a.id} className="card p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-semibold">{a.product_variants.products.name}{a.product_variants.is_default ? "" : ` · ${a.product_variants.name}`}</span><span className="text-xs text-ink-faint">{a.adjustment_no} · {dateTime(a.requested_at)}</span></div>
            <div className="mt-1 text-sm">{KIND[a.kind] ?? a.kind}: <b>{num(a.quantity)}</b> — {a.reason}</div>
            <div className="text-xs text-ink-soft">by {a.requested_by_name}{a.decision_note ? ` · note: ${a.decision_note}` : ""}</div>
            {a.status === "pending" && can("inventory.adjust") ? <div className="mt-3 flex gap-2"><button className="btn-primary" onClick={() => setDecide({ a, approve: true })}>Approve</button><button className="btn-secondary" onClick={() => setDecide({ a, approve: false })}>Reject</button></div> : null}
          </div>
        ))}
      </div>
      <Modal open={!!decide} title={decide?.approve ? "Approve adjustment" : "Reject adjustment"} onClose={() => setDecide(null)} footer={<><button className="btn-secondary" onClick={() => setDecide(null)}>Cancel</button><button className={decide?.approve ? "btn-primary" : "btn-danger"} onClick={submit} disabled={busy}>{decide?.approve ? "Approve" : "Reject"}</button></>}>
        <Field label={decide?.approve ? "Note (optional)" : "Reason for rejecting"}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
      </Modal>
      {toastNode}
    </>
  );
}

function Ledger() {
  const [type, setType] = useState("");
  const list = useQuery(() => {
    let q = supabase.from("stock_movements").select("*, products(name), product_variants(name, is_default)").order("created_at", { ascending: false }).limit(200);
    if (type) q = q.eq("movement_type", type);
    return q;
  }, [type]);
  type Row = { id: string; movement_no: string; created_at: string; movement_type: string; qty_change: number; prev_on_hand: number; new_on_hand: number; reference_no: string; reason: string | null; created_by_name: string | null; product_id: string; products: { name: string }; product_variants: { name: string; is_default: boolean } };
  return (
    <>
      <select className="input mb-4 max-w-xs" value={type} onChange={(e) => setType(e.target.value)}><option value="">All movement types</option>{Object.entries(LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      {list.loading && !list.data ? <Spinner /> : null}
      {list.data && !(list.data as Row[]).length ? <Empty title="No stock movements yet" /> : null}
      <div className="card divide-y divide-cream-200">
        {(list.data as Row[] | null)?.map((m) => (
          <Link to={`/manage/products/${m.product_id}`} key={m.id} className="flex items-center gap-3 p-3 text-sm hover:bg-cream-50">
            <div className="min-w-0 flex-1"><div className="truncate font-medium">{m.products.name}{m.product_variants.is_default ? "" : ` · ${m.product_variants.name}`}</div>
              <div className="truncate text-xs text-ink-faint">{movementLabel(m.movement_type)} · {m.reference_no} · {m.created_by_name ?? "system"} · {dateTime(m.created_at)}{m.reason ? ` · ${m.reason}` : ""}</div></div>
            <div className="text-right"><div className={`font-semibold ${Number(m.qty_change) > 0 ? "text-emerald-700" : Number(m.qty_change) < 0 ? "text-red-700" : "text-ink-soft"}`}>{Number(m.qty_change) > 0 ? "+" : ""}{num(m.qty_change)}</div><div className="text-xs text-ink-faint">{num(m.prev_on_hand)} → {num(m.new_on_hand)}</div></div>
          </Link>
        ))}
      </div>
    </>
  );
}

function Valuation() {
  const v = useQuery(() => supabase.rpc("inventory_valuation"), []);
  type Row = { variant_id: string; product_name: string; variant_name: string; category_name: string; on_hand: number; damaged: number; avg_cost: number; retail_price: number; value_at_cost: number; value_at_retail: number; potential_profit: number; damaged_value_at_cost: number };
  const rows = (v.data as Row[] | null) ?? [];
  const sum = (k: keyof Row) => rows.reduce((a, r) => a + Number(r[k]), 0);
  const byCat = useMemo(() => {
    const m = new Map<string, { cost: number; retail: number }>();
    rows.forEach((r) => { const x = m.get(r.category_name) ?? { cost: 0, retail: 0 }; x.cost += Number(r.value_at_cost); x.retail += Number(r.value_at_retail); m.set(r.category_name, x); });
    return [...m.entries()].sort((a, b) => b[1].cost - a[1].cost);
  }, [rows]);
  if (v.error) return <Alert kind="error">{v.error}</Alert>;
  if (v.loading && !v.data) return <Spinner />;
  return (
    <>
      <div className="mb-3 flex justify-end"><ExportButtons landscape build={() => ({ meta: { title: "Inventory valuation", subtitle: `As at ${todayAccra()}`, summary: [["At cost", money(sum("value_at_cost"))], ["At selling price", money(sum("value_at_retail"))], ["Potential gross profit", money(sum("potential_profit"))]] },
        tables: [{ name: "Valuation", rows, columns: [{ header: "Product", value: (r: Row) => r.product_name }, { header: "Option", value: (r: Row) => r.variant_name }, { header: "Category", value: (r: Row) => r.category_name },
          { header: "On hand", value: (r: Row) => r.on_hand, type: "number" }, { header: "Avg cost", value: (r: Row) => r.avg_cost, type: "money" }, { header: "Price", value: (r: Row) => r.retail_price, type: "money" },
          { header: "Value at cost", value: (r: Row) => r.value_at_cost, type: "money" }, { header: "Value at price", value: (r: Row) => r.value_at_retail, type: "money" }] }] })} /></div>
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Inventory at cost" value={money(sum("value_at_cost"))} hint="Units on hand × weighted-average cost" />
        <Stat label="Inventory at selling price" value={money(sum("value_at_retail"))} hint="Units on hand × current selling price" tone="rose" />
        <Stat label="Potential gross profit" value={money(sum("potential_profit"))} hint="Not yet earned — only realised when sold" tone="good" />
      </div>
      {sum("damaged_value_at_cost") > 0 ? <div className="mb-4"><Alert kind="warn">Damaged stock (not included above): {money(sum("damaged_value_at_cost"))} at cost.</Alert></div> : null}
      {byCat.length ? (
        <div className="card mb-5 p-5">
          <h2 className="mb-3 font-serif text-lg font-semibold">By category</h2>
          <div className="space-y-2">{byCat.map(([c, x]) => {
            const max = byCat[0][1].retail || 1;
            return (<div key={c} className="text-sm"><div className="flex justify-between"><span>{c}</span><span className="text-ink-soft">{money(x.cost)} cost · {money(x.retail)} retail</span></div>
              <div className="mt-1 h-2 rounded-full bg-cream-200"><div className="h-2 rounded-full bg-blush-300" style={{ width: `${(x.retail / max) * 100}%` }}><div className="h-2 rounded-full bg-blush-600" style={{ width: `${x.retail ? (x.cost / x.retail) * 100 : 0}%` }} /></div></div></div>);
          })}</div>
          <p className="mt-3 text-xs text-ink-faint">Dark bar: value at cost. Light bar: value at selling price.</p>
        </div>
      ) : null}
      <div className="card -mx-4 overflow-x-auto sm:mx-0">
        <table className="w-full min-w-[720px] text-sm">
          <thead><tr className="border-b border-cream-300 text-left text-xs uppercase text-ink-faint"><th className="px-4 py-2">Product</th><th className="text-right">On hand</th><th className="text-right">Avg cost</th><th className="text-right">Price</th><th className="text-right">At cost</th><th className="text-right">At price</th><th className="px-4 text-right">Potential profit</th></tr></thead>
          <tbody>{rows.filter((r) => Number(r.on_hand) > 0).map((r) => (
            <tr key={r.variant_id} className="border-b border-cream-200 last:border-0"><td className="px-4 py-2">{r.product_name}{r.variant_name !== "Standard" ? <span className="text-ink-faint"> · {r.variant_name}</span> : null}</td>
              <td className="text-right">{num(r.on_hand)}</td><td className="text-right">{money(r.avg_cost)}</td><td className="text-right">{money(r.retail_price)}</td>
              <td className="text-right">{money(r.value_at_cost)}</td><td className="text-right">{money(r.value_at_retail)}</td><td className="px-4 text-right font-medium text-emerald-700">{money(r.potential_profit)}</td></tr>))}</tbody>
          <tfoot><tr className="border-t-2 border-cream-300 font-semibold"><td className="px-4 py-2">Total</td><td className="text-right">{num(sum("on_hand"))}</td><td /><td /><td className="text-right">{money(sum("value_at_cost"))}</td><td className="text-right">{money(sum("value_at_retail"))}</td><td className="px-4 text-right text-emerald-700">{money(sum("potential_profit"))}</td></tr></tfoot>
        </table>
      </div>
    </>
  );
}
