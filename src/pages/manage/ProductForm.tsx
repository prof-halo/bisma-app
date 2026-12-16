import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { errMsg, supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import type { Category, Product, Variant } from "../../lib/types";
import { uploadProductImage } from "../../lib/images";
import { Alert, Field, PageHeader, Spinner } from "../../components/ui";
import { PhotoButtons } from "../../components/PhotoCapture";

interface VRow { id?: string; age_group: string; size: string; colour: string; variant_type: string; name: string; retail_price: string; wholesale_price: string;
  min_stock: string; barcode: string; expiry_date: string; opening_qty: string; opening_cost: string; active: boolean; qty?: string; qty0?: string }
const blankV = (): VRow => ({ age_group: "", size: "", colour: "", variant_type: "", name: "", retail_price: "", wholesale_price: "", min_stock: "", barcode: "", expiry_date: "", opening_qty: "", opening_cost: "", active: true });
const s = (x: unknown) => (x === null || x === undefined ? "" : String(x));

export default function ProductForm() {
  const { id } = useParams();
  const editing = !!id;
  const nav = useNavigate();
  const { can } = useAuth();
  const [cats, setCats] = useState<Category[]>([]);
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([]);
  const [f, setF] = useState({ name: "", sku: "", category_id: "", subcategory_id: "", brand: "", description: "", supplier_id: "", tracks_expiry: false, show_online: true, active: true });
  const [hasVariants, setHasVariants] = useState(false);
  const [vs, setVs] = useState<VRow[]>([blankV()]);
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [loading, setLoading] = useState(editing);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const canOpening = can("inventory.adjust") && can("products.view_cost");
  const canPrice = !editing || can("products.prices");
  const canMin = !editing || can("inventory.adjust");
  const canQty = editing && can("inventory.adjust");
  const [deleted, setDeleted] = useState(false);

  useEffect(() => {
    supabase.from("product_categories").select("*").eq("active", true).order("sort_order").order("name").then(({ data }) => setCats((data as Category[]) ?? []));
    supabase.from("suppliers").select("id, name").eq("active", true).order("name").then(({ data }) => setSuppliers(data ?? []));
    if (!editing) return;
    Promise.all([supabase.from("products").select("*").eq("id", id).single(), supabase.from("product_variants").select("*").eq("product_id", id).order("sort_order"),
      supabase.from("inventory_items").select("variant_id, on_hand").eq("product_id", id)])
      .then(([p, v, st]) => {
        const onHand = new Map(((st.data as { variant_id: string; on_hand: number }[] | null) ?? []).map((x) => [x.variant_id, s(Number(x.on_hand))]));
        if (p.error) { setErr(errMsg(p.error)); setLoading(false); return; }
        const pr = p.data as Product;
        setDeleted(!!pr.deleted_at);
        setF({ name: pr.name, sku: pr.sku, category_id: pr.category_id, subcategory_id: s(pr.subcategory_id), brand: s(pr.brand), description: s(pr.description), supplier_id: s(pr.supplier_id), tracks_expiry: pr.tracks_expiry, show_online: pr.show_online, active: pr.active });
        const rows = ((v.data as Variant[]) ?? []).map((x) => ({ id: x.id, age_group: s(x.age_group), size: s(x.size), colour: s(x.colour), variant_type: s(x.variant_type), name: x.name,
          retail_price: s(x.retail_price), wholesale_price: s(x.wholesale_price), min_stock: s(x.min_stock), barcode: s(x.barcode), expiry_date: s(x.expiry_date), opening_qty: "", opening_cost: "", active: x.active, qty: onHand.get(x.id) ?? "0", qty0: onHand.get(x.id) ?? "0" }));
        setVs(rows.length ? rows : [blankV()]); setHasVariants(rows.length > 1 || rows.some((r) => r.name !== "Standard"));
        setLoading(false);
      });
  }, [id, editing]);

  const parents = cats.filter((c) => !c.parent_id);
  const subs = useMemo(() => cats.filter((c) => c.parent_id === f.category_id), [cats, f.category_id]);
  const setV = (i: number, k: keyof VRow, val: string | boolean) => setVs(vs.map((v, j) => (j === i ? { ...v, [k]: val } : v)));

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    const rows = hasVariants ? vs : vs.slice(0, 1);
    if (hasVariants && rows.some((r) => !r.id && !r.age_group && !r.size && !r.colour && !r.variant_type && !r.name)) { setErr("Give every variation an age group, size, colour or name."); return; }
    if (rows.some((r) => r.retail_price === "" || Number(r.retail_price) < 0)) { setErr("Enter a selling price for every option."); return; }
    if (rows.some((r) => Number(r.opening_qty) > 0 && r.opening_cost === "")) { setErr("Enter the unit cost for opening stock."); return; }
    if (canQty && rows.some((r) => r.id && (r.qty === "" || Number(r.qty) < 0 || !Number.isFinite(Number(r.qty))))) { setErr("Enter the quantity in stock (0 or more)."); return; }
    setBusy(true);
    const variants = rows.map((r) => ({
      ...(r.id ? { id: r.id } : {}),
      name: hasVariants ? [r.age_group, r.size, r.colour, r.variant_type].map((x) => x.trim()).filter(Boolean).join(" / ") || r.name || undefined : r.id ? undefined : "Standard",
      age_group: r.age_group, size: r.size, colour: r.colour, variant_type: r.variant_type, barcode: r.barcode,
      retail_price: r.retail_price, wholesale_price: r.wholesale_price, min_stock: r.min_stock || "0", expiry_date: r.expiry_date,
      ...(r.id ? { active: r.active } : { opening_qty: r.opening_qty, opening_cost: r.opening_cost }),
    }));
    try {
      let pid = id;
      const body = { ...f, subcategory_id: f.subcategory_id || null, supplier_id: f.supplier_id || null, variants };
      if (editing) {
        // send only price/min fields the user may change
        for (const v of body.variants as Record<string, unknown>[]) { if (!canPrice && v.id) { delete v.retail_price; delete v.wholesale_price; } if (!canMin && v.id) delete v.min_stock; }
        const { error } = await supabase.rpc("update_product", { p_id: id, p: body });
        if (error) throw error;
        if (canQty) for (const r of rows) {
          if (!r.id || Number(r.qty) === Number(r.qty0)) continue;
          const { error: e2 } = await supabase.rpc("request_stock_adjustment", { p_variant: r.id, p_kind: "count", p_qty: Number(r.qty), p_reason: `Quantity changed from ${r.qty0} to ${r.qty} on Edit product` });
          if (e2) throw e2;
        }
      } else {
        const { data, error } = await supabase.rpc("create_product", { p: body });
        if (error) throw error;
        pid = data as string;
      }
      for (let i = 0; i < photos.length; i++) await uploadProductImage(pid!, photos[i], null, !editing && i === 0);
      nav(`/manage/products/${pid}`, { replace: true });
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  }

  if (loading) return <Spinner />;
  if (deleted) return <><PageHeader title="Edit product" subtitle={f.sku} /><Alert kind="warn">This product was deleted. Restore it from the product page before editing it.</Alert></>;
  return (
    <>
      <PageHeader title={editing ? "Edit product" : "Register product"} subtitle={editing ? f.sku : "Products are saved with their photos, prices and stock options."} />
      <form onSubmit={submit} className="space-y-5">
        <section className="card grid gap-4 p-5 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Product name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={2} placeholder="e.g. Baby Girl Dress" /></Field></div>
          <Field label="Category"><select className="input" value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value, subcategory_id: "" })} required>
            <option value="">Choose…</option>{parents.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Subcategory"><select className="input" value={f.subcategory_id} onChange={(e) => setF({ ...f, subcategory_id: e.target.value })} disabled={!subs.length}>
            <option value="">{subs.length ? "None" : "No subcategories"}</option>{subs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Brand"><input className="input" value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} /></Field>
          <Field label="SKU / product code" hint={editing ? "Cannot be changed." : "Leave blank to create one automatically (BIS-…)."}>
            <input className="input uppercase" value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value })} disabled={editing} /></Field>
          <Field label="Supplier"><select className="input" value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })}>
            <option value="">—</option>{suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
          <div className="sm:col-span-2"><Field label="Description" hint="Shown on the online shop."><textarea className="input" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
          <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={f.tracks_expiry} onChange={(e) => setF({ ...f, tracks_expiry: e.target.checked })} /> Has an expiry date</label>
          <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={f.show_online} onChange={(e) => setF({ ...f, show_online: e.target.checked })} /> Show on the online shop</label>
          {editing ? <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active (untick to deactivate)</label> : null}
        </section>

        {can("products.photos") ? (
          <section className="card p-5">
            <h2 className="font-serif text-lg font-semibold">Photos</h2>
            <p className="mb-3 mt-1 text-sm text-ink-soft">{editing ? "Add more photos here; manage existing ones on the product page." : "The first photo becomes the main picture."}</p>
            <PhotoButtons onPhoto={(b) => setPhotos([...photos, b])} />
            {photos.length ? <div className="mt-3 flex flex-wrap gap-2">{photos.map((b, i) => (
              <div key={i} className="relative"><img src={URL.createObjectURL(b)} alt="" className="h-24 w-24 rounded-xl object-cover" />
                <button type="button" className="absolute -right-2 -top-2 h-7 w-7 rounded-full bg-ink text-xs text-white" onClick={() => setPhotos(photos.filter((_, j) => j !== i))} aria-label="Remove">✕</button></div>))}</div> : null}
          </section>
        ) : null}

        <section className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-serif text-lg font-semibold">Prices and stock</h2>
            {!(editing && vs.length > 1) ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={hasVariants} onChange={(e) => setHasVariants(e.target.checked)} /> Comes in sizes / colours / ages</label> : null}
          </div>
          {editing && !canPrice ? <p className="mt-2 text-xs text-ink-faint">Only the CEO can change prices.</p> : null}
          <div className="mt-4 space-y-4">
            {(hasVariants ? vs : vs.slice(0, 1)).map((v, i) => (
              <div key={v.id ?? i} className={`grid gap-3 sm:grid-cols-4 ${hasVariants ? "rounded-2xl border border-cream-300 p-4" : ""} ${v.active ? "" : "opacity-60"}`}>
                {hasVariants ? (<>
                  <Field label="Age group"><input className="input" value={v.age_group} onChange={(e) => setV(i, "age_group", e.target.value)} placeholder="0–3 months" list="ages" /></Field>
                  <Field label="Size"><input className="input" value={v.size} onChange={(e) => setV(i, "size", e.target.value)} /></Field>
                  <Field label="Colour"><input className="input" value={v.colour} onChange={(e) => setV(i, "colour", e.target.value)} /></Field>
                  <Field label="Type"><input className="input" value={v.variant_type} onChange={(e) => setV(i, "variant_type", e.target.value)} /></Field>
                </>) : null}
                <Field label="Selling price (GHS)"><input className="input" type="number" inputMode="decimal" min="0" step="0.01" value={v.retail_price} onChange={(e) => setV(i, "retail_price", e.target.value)} required disabled={!!v.id && !canPrice} /></Field>
                <Field label="Wholesale price"><input className="input" type="number" inputMode="decimal" min="0" step="0.01" value={v.wholesale_price} onChange={(e) => setV(i, "wholesale_price", e.target.value)} disabled={!!v.id && !canPrice} /></Field>
                <Field label="Minimum stock" hint="Alert when stock falls to this."><input className="input" type="number" inputMode="numeric" min="0" value={v.min_stock} onChange={(e) => setV(i, "min_stock", e.target.value)} disabled={!!v.id && !canMin} /></Field>
                <Field label="Barcode"><input className="input" value={v.barcode} onChange={(e) => setV(i, "barcode", e.target.value)} /></Field>
                {f.tracks_expiry ? <Field label="Expiry date"><input className="input" type="date" value={v.expiry_date} onChange={(e) => setV(i, "expiry_date", e.target.value)} /></Field> : null}
                {v.id && canQty ? <Field label="Quantity in stock" hint={v.qty !== v.qty0 ? `Was ${v.qty0}. Saved as a stock count.` : "Units on the shelf now."}>
                  <input className="input" type="number" inputMode="decimal" min="0" step="any" value={v.qty ?? ""} onChange={(e) => setV(i, "qty", e.target.value)} /></Field> : null}
                {!v.id && canOpening ? (<>
                  <Field label="Opening stock (units)" hint="Units already in the shop."><input className="input" type="number" inputMode="numeric" min="0" value={v.opening_qty} onChange={(e) => setV(i, "opening_qty", e.target.value)} /></Field>
                  <Field label="Unit cost (GHS)" hint="What one unit cost you."><input className="input" type="number" inputMode="decimal" min="0" step="0.01" value={v.opening_cost} onChange={(e) => setV(i, "opening_cost", e.target.value)} /></Field>
                </>) : null}
                {hasVariants ? (
                  <div className="flex items-end gap-2 sm:col-span-4">
                    {v.id ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-blush-600" checked={v.active} onChange={(e) => setV(i, "active", e.target.checked)} /> Active</label>
                      : vs.length > 1 ? <button type="button" className="btn-ghost text-xs" onClick={() => setVs(vs.filter((_, j) => j !== i))}>Remove option</button> : null}
                  </div>
                ) : null}
              </div>
            ))}
            <datalist id="ages">{["Newborn", "0–3 months", "3–6 months", "6–9 months", "9–12 months", "12–18 months", "18–24 months", "2–3 years", "3–4 years"].map((a) => <option key={a} value={a} />)}</datalist>
            {hasVariants ? <button type="button" className="btn-secondary" onClick={() => setVs([...vs, { ...blankV(), retail_price: vs[vs.length - 1]?.retail_price ?? "", min_stock: vs[vs.length - 1]?.min_stock ?? "" }])}>+ Add option</button> : null}
            {!editing && !canOpening ? <p className="text-xs text-ink-faint">Stock is added when goods are received through Purchases (or by the CEO as opening stock).</p> : null}
          </div>
        </section>
        {err ? <Alert kind="error">{err}</Alert> : null}
        <div className="flex gap-2"><button type="button" className="btn-secondary" onClick={() => nav(-1)}>Cancel</button><button className="btn-primary px-6" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Register product"}</button></div>
      </form>
    </>
  );
}
