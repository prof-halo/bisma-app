import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import type { Category, InventoryItem } from "../../lib/types";
import { imageUrl } from "../../lib/images";
import { money, num } from "../../lib/format";
import { Alert, Empty, PageHeader, Spinner } from "../../components/ui";
import { StockBadge, worstStatus } from "../../components/StockBadge";
import { LogoMark } from "../../components/Logo";

export default function Products() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState("");
  const cat = sp.get("cat") ?? "";
  const showInactive = sp.get("inactive") === "1";
  const items = useQuery(() => supabase.from("inventory_items").select("*").order("product_name").order("variant_name"), []);
  const cats = useQuery(() => supabase.from("product_categories").select("*").is("parent_id", null).eq("active", true).order("sort_order"), []);

  const products = useMemo(() => {
    const m = new Map<string, InventoryItem[]>();
    (items.data as InventoryItem[] | null)?.forEach((i) => m.set(i.product_id, [...(m.get(i.product_id) ?? []), i]));
    const s = q.trim().toLowerCase();
    return [...m.values()].filter((vs) => {
      const p = vs[0];
      if (!showInactive && !vs.some((v) => v.active)) return false;
      if (p.deleted && !(showInactive && can("products.delete"))) return false;
      if (cat && p.category_id !== cat) return false;
      if (!s) return true;
      return vs.some((v) => [v.product_name, v.brand, v.sku, v.product_sku, v.barcode, v.variant_name].some((x) => x?.toLowerCase().includes(s)));
    });
  }, [items.data, q, cat, showInactive, can]);

  return (
    <>
      <PageHeader title="Products" subtitle={items.data ? `${products.length} products` : undefined}
        actions={can("products.create") ? <Link to="/manage/products/new" className="btn-primary">+ Register product</Link> : null} />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <input className="input sm:max-w-sm" type="search" placeholder="Search name, brand, SKU or barcode" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input sm:max-w-xs" value={cat} onChange={(e) => { sp.set("cat", e.target.value); if (!e.target.value) sp.delete("cat"); setSp(sp); }}>
          <option value="">All categories</option>
          {(cats.data as Category[] | null)?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-ink-soft"><input type="checkbox" className="accent-blush-600" checked={showInactive} onChange={(e) => { if (e.target.checked) sp.set("inactive", "1"); else sp.delete("inactive"); setSp(sp); }} /> Show deactivated{can("products.delete") ? " and deleted" : ""}</label>
      </div>
      {items.error ? <Alert kind="error">{items.error}</Alert> : null}
      {items.loading && !items.data ? <Spinner /> : null}
      {items.data && products.length === 0 ? <Empty title={q || cat ? "No products match" : "No products yet"}>{can("products.create") && !q ? <Link to="/manage/products/new" className="text-blush-700 underline">Register the first product</Link> : null}</Empty> : null}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {products.map((vs) => {
          const p = vs[0]; const active = vs.filter((v) => v.active);
          const prices = active.map((v) => Number(v.retail_price));
          const lo = Math.min(...prices), hi = Math.max(...prices);
          const img = imageUrl(vs.find((v) => v.image_path)?.image_path);
          return (
            <Link key={p.product_id} to={`/manage/products/${p.product_id}`} className={`card overflow-hidden transition hover:border-blush-300 ${active.length ? "" : "opacity-60"}`}>
              <div className="aspect-square bg-cream-100">{img ? <img src={img} alt={p.product_name} loading="lazy" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center"><LogoMark className="h-14 w-14 opacity-40" /></div>}</div>
              <div className="p-3">
                <div className="line-clamp-2 text-sm font-semibold leading-snug">{p.product_name}</div>
                <div className="mt-0.5 text-xs text-ink-faint">{p.category_name}{vs.length > 1 ? ` · ${vs.length} options` : ""}</div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-blush-700">{prices.length ? (lo === hi ? money(lo) : `${money(lo)}+`) : "—"}</span>
                  {can("inventory.view") || can("sales.record") ? <span className="text-xs text-ink-soft">{num(vs.reduce((a, v) => a + Number(v.available), 0))} left</span> : null}
                </div>
                {(can("inventory.view") || can("sales.record")) && active.length ? <div className="mt-1.5"><StockBadge status={worstStatus(active.map((v) => v.stock_status))} /></div> : null}
                {p.deleted ? <span className="badge mt-1.5 bg-red-100 text-red-800">deleted</span> : !active.length ? <span className="badge mt-1.5 bg-cream-200 text-ink-soft">deactivated</span> : null}
              </div>
            </Link>
          );
        })}
      </div>
    </>
  );
}
