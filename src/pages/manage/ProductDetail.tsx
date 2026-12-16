import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { errMsg, supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import type { InventoryItem, Movement, Product, ProductImage } from "../../lib/types";
import { imageUrl, removeProductImage, uploadProductImage } from "../../lib/images";
import { dateOnly, dateTime, money, num } from "../../lib/format";
import { Alert, Confirm, PageHeader, Spinner, useToast } from "../../components/ui";
import { PhotoButtons } from "../../components/PhotoCapture";
import { StockBadge } from "../../components/StockBadge";
import { AdjustStock } from "../../components/AdjustStock";
import { movementLabel } from "./Inventory";

export default function ProductDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const { toast, toastNode } = useToast();
  const product = useQuery(() => supabase.from("products").select("*, suppliers(name)").eq("id", id!).single(), [id]);
  const items = useQuery(() => supabase.from("inventory_items").select("*").eq("product_id", id!).order("variant_name"), [id]);
  const images = useQuery(() => supabase.from("product_images").select("*").eq("product_id", id!).order("is_primary", { ascending: false }).order("sort_order"), [id]);
  const costs = useQuery(() => (can("products.view_cost") ? supabase.from("variant_costs").select("*").in("variant_id", ((items.data as InventoryItem[] | null) ?? []).map((i) => i.variant_id)) : Promise.resolve({ data: [], error: null })), [items.data]);
  const moves = useQuery(() => (can("inventory.view") ? supabase.from("stock_movements").select("*").eq("product_id", id!).order("created_at", { ascending: false }).limit(50) : Promise.resolve({ data: [], error: null })), [id]);
  const prices = useQuery(() => supabase.from("price_history").select("*, product_variants!inner(product_id, name)").eq("product_variants.product_id", id!).order("changed_at", { ascending: false }).limit(20), [id]);
  const [adjust, setAdjust] = useState<InventoryItem | null>(null);
  const [delImg, setDelImg] = useState<ProductImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [delReason, setDelReason] = useState("");
  const nav = useNavigate();

  if (product.loading && !product.data) return <Spinner />;
  if (product.error) return <Alert kind="error">{product.error}</Alert>;
  const p = product.data as unknown as Product & { suppliers: { name: string } | null };
  if (!p) return <Spinner />;
  const vs = (items.data as InventoryItem[] | null) ?? [];
  const imgs = (images.data as ProductImage[] | null) ?? [];
  const costOf = (vid: string) => (costs.data as { variant_id: string; avg_cost: number; last_cost: number | null }[] | null)?.find((c) => c.variant_id === vid);
  const seeStock = can("inventory.view") || can("sales.record");

  async function addPhoto(b: Blob) {
    setBusy(true);
    try { await uploadProductImage(p.id, b, null, imgs.length === 0); toast("Photo saved"); void images.reload(); void items.reload(); }
    catch (e) { toast(errMsg(e), "error"); } finally { setBusy(false); }
  }
  async function makePrimary(img: ProductImage) {
    await supabase.from("product_images").update({ is_primary: false }).eq("product_id", p.id).eq("is_primary", true);
    const { error } = await supabase.from("product_images").update({ is_primary: true }).eq("id", img.id);
    if (error) toast(errMsg(error), "error"); else { void images.reload(); void items.reload(); }
  }
  async function setImgVariant(img: ProductImage, variantId: string) {
    const { error } = await supabase.from("product_images").update({ variant_id: variantId || null }).eq("id", img.id);
    if (error) toast(errMsg(error), "error"); else void images.reload();
  }
  async function deleteProduct() {
    if (delReason.trim().length < 3) { toast("Give a reason for deleting this product.", "error"); return; }
    setBusy(true);
    const { error } = await supabase.rpc("delete_product", { p_id: p.id, p_reason: delReason.trim() });
    setBusy(false);
    if (error) { toast(errMsg(error), "error"); return; }
    setDelOpen(false); nav("/manage/products", { replace: true });
  }
  async function restoreProduct() {
    setBusy(true);
    const { error } = await supabase.rpc("restore_product", { p_id: p.id });
    setBusy(false);
    if (error) toast(errMsg(error), "error"); else { toast("Product restored. Stock is 0: set the quantity to add stock back."); void product.reload(); void items.reload(); }
  }
  const stockLeft = vs.reduce((a, v) => a + Number(v.on_hand) + Number(v.damaged), 0);
  async function removeImg() {
    if (!delImg) return; setBusy(true);
    try { await removeProductImage(delImg.id, delImg.storage_path); toast("Photo removed"); void images.reload(); void items.reload(); }
    catch (e) { toast(errMsg(e), "error"); } finally { setBusy(false); setDelImg(null); }
  }

  return (
    <>
      <PageHeader title={p.name} subtitle={<>{p.sku} · {vs[0]?.category_name}{vs[0]?.subcategory_name ? ` › ${vs[0].subcategory_name}` : ""}{p.brand ? ` · ${p.brand}` : ""}{p.deleted_at ? " · deleted" : !p.active ? " · deactivated" : ""}</>}
        actions={<>{can("products.edit") && !p.deleted_at ? <Link to={`/manage/products/${p.id}/edit`} className="btn-secondary">Edit</Link> : null}
          {can("products.delete") && !p.deleted_at ? <button className="btn-danger" onClick={() => { setDelReason(""); setDelOpen(true); }}>Delete</button> : null}
          {can("products.delete") && p.deleted_at ? <button className="btn-primary" onClick={restoreProduct} disabled={busy}>Restore product</button> : null}<Link to="/manage/products" className="btn-ghost">All products</Link></>} />

      {p.deleted_at ? <div className="mb-4"><Alert kind="warn">This product was deleted on {dateTime(p.deleted_at)}{p.delete_reason ? ` (${p.delete_reason})` : ""}. It is hidden from the products list, the till and the online shop. Past sales and reports still show it.</Alert></div> : null}
      <div className="grid gap-5 lg:grid-cols-5">
        <section className="card p-5 lg:col-span-2">
          <h2 className="mb-3 font-serif text-lg font-semibold">Photos</h2>
          {imgs.length === 0 ? <p className="mb-3 text-sm text-ink-soft">No photos yet.</p> : null}
          <div className="grid grid-cols-2 gap-3">
            {imgs.map((img) => (
              <div key={img.id} className="overflow-hidden rounded-2xl border border-cream-300">
                <a href={imageUrl(img.storage_path)!} target="_blank" rel="noreferrer"><img src={imageUrl(img.storage_path)!} alt="" className="aspect-square w-full object-cover" loading="lazy" /></a>
                {can("products.photos") ? (
                  <div className="space-y-1.5 p-2 text-xs">
                    {img.is_primary ? <span className="badge bg-blush-100 text-blush-800">Main photo</span> : <button className="text-blush-700 underline" onClick={() => makePrimary(img)}>Make main</button>}
                    {vs.length > 1 ? <select className="w-full rounded-lg border border-cream-300 px-1 py-1" value={img.variant_id ?? ""} onChange={(e) => setImgVariant(img, e.target.value)}>
                      <option value="">All options</option>{vs.map((v) => <option key={v.variant_id} value={v.variant_id}>{v.variant_name}</option>)}</select> : null}
                    <button className="block text-red-700 underline" onClick={() => setDelImg(img)}>Remove</button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          {can("products.photos") ? <div className="mt-4"><PhotoButtons onPhoto={addPhoto} disabled={busy} /></div> : null}
          {p.description ? <p className="mt-5 whitespace-pre-line text-sm text-ink-soft">{p.description}</p> : null}
          {p.suppliers ? <p className="mt-3 text-xs text-ink-faint">Supplier: {p.suppliers.name}</p> : null}
        </section>

        <section className="card p-5 lg:col-span-3">
          <h2 className="mb-3 font-serif text-lg font-semibold">{vs.length > 1 ? "Options, prices and stock" : "Price and stock"}</h2>
          <div className="space-y-3">
            {vs.map((v) => {
              const c = costOf(v.variant_id);
              return (
                <div key={v.variant_id} className={`rounded-2xl border border-cream-300 p-4 ${v.active ? "" : "opacity-60"}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><div className="font-semibold">{v.is_default && vs.length === 1 ? "Standard" : v.variant_name}</div><div className="text-xs text-ink-faint">{v.sku}{v.barcode ? ` · ${v.barcode}` : ""}</div></div>
                    <div className="text-right"><div className="text-lg font-semibold text-blush-700">{money(v.retail_price)}</div>{v.wholesale_price ? <div className="text-xs text-ink-soft">Wholesale {money(v.wholesale_price)}</div> : null}</div>
                  </div>
                  {seeStock ? (
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                      <StockBadge status={v.stock_status} />
                      <span><b>{num(v.available)}</b> available</span>
                      {Number(v.reserved) ? <span className="text-ink-soft">{num(v.reserved)} reserved</span> : null}
                      {Number(v.damaged) ? <span className="text-red-700">{num(v.damaged)} damaged</span> : null}
                      <span className="text-ink-faint">min {num(v.min_stock)}</span>
                      {v.expiry_date ? <span className="text-ink-soft">expires {dateOnly(v.expiry_date)}</span> : null}
                    </div>
                  ) : null}
                  {c ? <div className="mt-2 text-xs text-ink-soft">Average cost {money(c.avg_cost)}{c.last_cost !== null ? ` · last bought at ${money(c.last_cost)}` : ""} · margin {money(Number(v.retail_price) - Number(c.avg_cost))}</div> : null}
                  {can("inventory.view") && !p.deleted_at ? <button className="btn-ghost mt-2 px-2 text-xs" onClick={() => setAdjust(v)}>{can("inventory.adjust") ? "Change quantity / adjust stock" : "Adjust stock"}</button> : null}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {can("inventory.view") ? (
        <section className="card mt-5 p-5">
          <h2 className="mb-3 font-serif text-lg font-semibold">Stock movements</h2>
          {(moves.data as Movement[] | null)?.length ? (
            <div className="-mx-5 overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
              <thead><tr className="border-b border-cream-300 text-left text-xs uppercase text-ink-faint"><th className="px-5 py-2">When</th><th>Option</th><th>Type</th><th className="text-right">Before</th><th className="text-right">Change</th><th className="text-right">After</th><th className="pl-3">Ref · by</th></tr></thead>
              <tbody>{(moves.data as Movement[]).map((m) => (
                <tr key={m.id} className="border-b border-cream-200 last:border-0">
                  <td className="whitespace-nowrap px-5 py-2 text-xs">{dateTime(m.created_at)}</td>
                  <td className="text-xs">{vs.find((v) => v.variant_id === m.variant_id)?.variant_name}</td>
                  <td>{movementLabel(m.movement_type)}{m.reason ? <div className="text-xs text-ink-faint">{m.reason}</div> : null}</td>
                  <td className="text-right">{num(m.prev_on_hand)}</td>
                  <td className={`text-right font-semibold ${Number(m.qty_change) > 0 ? "text-emerald-700" : Number(m.qty_change) < 0 ? "text-red-700" : "text-ink-soft"}`}>{Number(m.qty_change) > 0 ? "+" : ""}{num(m.qty_change)}{Number(m.reserved_change) ? <div className="text-xs font-normal text-ink-faint">res {Number(m.reserved_change) > 0 ? "+" : ""}{num(m.reserved_change)}</div> : null}{Number(m.damaged_change) ? <div className="text-xs font-normal text-ink-faint">dmg {Number(m.damaged_change) > 0 ? "+" : ""}{num(m.damaged_change)}</div> : null}</td>
                  <td className="text-right">{num(m.new_on_hand)}</td>
                  <td className="pl-3 text-xs text-ink-soft">{m.reference_no}<div>{m.created_by_name}</div></td>
                </tr>))}</tbody>
            </table></div>
          ) : <p className="text-sm text-ink-soft">No stock movements yet.</p>}
        </section>
      ) : null}

      {(prices.data as unknown[] | null)?.length ? (
        <section className="card mt-5 p-5">
          <h2 className="mb-3 font-serif text-lg font-semibold">Price history</h2>
          <ul className="space-y-1.5 text-sm">{(prices.data as { id: number; changed_at: string; old_retail: number | null; new_retail: number; changed_by_name: string | null; product_variants: { name: string } }[]).map((h) => (
            <li key={h.id} className="flex flex-wrap gap-x-3"><span className="text-ink-faint">{dateTime(h.changed_at)}</span><span>{vs.length > 1 ? h.product_variants.name + ": " : ""}{h.old_retail === null ? `set to ${money(h.new_retail)}` : `${money(h.old_retail)} → ${money(h.new_retail)}`}</span><span className="text-ink-soft">{h.changed_by_name}</span></li>))}</ul>
        </section>
      ) : null}

      {adjust ? <AdjustStock item={adjust} onClose={() => setAdjust(null)} onDone={(m) => { setAdjust(null); toast(m); void items.reload(); void moves.reload(); }} /> : null}
      <Confirm open={!!delImg} title="Remove this photo?" message="The photo will be deleted from storage." confirmLabel="Remove" danger busy={busy} onConfirm={removeImg} onClose={() => setDelImg(null)} />
      <Confirm open={delOpen} title={`Delete ${p.name}?`} danger busy={busy} confirmLabel="Delete product" onConfirm={deleteProduct} onClose={() => setDelOpen(false)}
        message={<div className="space-y-3">
          <p>It will disappear from the products list, the till and the online shop. Past sales, receipts and reports keep it. You can restore it later.</p>
          {stockLeft > 0 ? <p className="font-semibold text-red-700">{num(stockLeft)} unit(s) still in stock will be written off as a stock decrease.</p> : null}
          <label className="block"><span className="label">Reason</span><input className="input mt-1" value={delReason} onChange={(e) => setDelReason(e.target.value)} placeholder="e.g. no longer sold" autoFocus /></label>
        </div>} />
      {toastNode}
    </>
  );
}
