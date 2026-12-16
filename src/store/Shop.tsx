import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams, useNavigate } from "react-router-dom";
import { imageUrl } from "../lib/images";
import { money } from "../lib/format";
import { Spinner } from "../components/ui";
import { useStore, waLink, type SProduct, type SVariant } from "./data";

const fromPrice = (p: SProduct) => Math.min(...p.variants.map((v) => Number(v.price)));
const inStock = (p: SProduct) => p.variants.some((v) => Number(v.available) > 0);

function Loading() {
  const { error, reload } = useStore();
  return error ? <div className="mx-auto max-w-md px-4 py-20 text-center"><p className="text-ink-soft">{error}</p><button className="btn-primary mt-4" onClick={() => void reload()}>Try again</button></div> : <div className="py-24"><Spinner /></div>;
}

export function ProductCard({ p }: { p: SProduct }) {
  const img = p.images[0]?.path;
  const avail = inStock(p);
  return (
    <Link to={`/p/${p.id}`} className="group overflow-hidden rounded-2xl border border-cream-300/80 bg-white shadow-sm transition hover:shadow-md">
      <div className="relative aspect-square bg-cream-100">
        {img ? <img src={imageUrl(img, 480) ?? ""} alt={p.name} loading="lazy" className="h-full w-full object-cover transition group-hover:scale-[1.03]" />
          : <div className="flex h-full items-center justify-center text-5xl text-blush-300">♡</div>}
        {!avail ? <span className="absolute left-2 top-2 rounded-full bg-ink/80 px-2.5 py-1 text-xs font-semibold text-white">Out of stock</span> : null}
      </div>
      <div className="p-3">
        {p.brand ? <div className="text-xs uppercase tracking-wide text-ink-faint">{p.brand}</div> : null}
        <div className="line-clamp-2 font-medium text-ink">{p.name}</div>
        <div className="mt-1 font-semibold text-blush-700">{p.variants.length > 1 ? "From " : ""}{money(fromPrice(p))}</div>
      </div>
    </Link>
  );
}

export function Home() {
  const { cat } = useStore();
  if (!cat) return <Loading />;
  const tops = cat.categories.filter((c) => !c.parent_id);
  const latest = cat.products.filter(inStock).slice(0, 8);
  return (
    <>
      <section className="bg-gradient-to-b from-blush-100 to-cream-50">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:py-20">
          <h1 className="max-w-2xl font-serif text-4xl leading-tight text-ink sm:text-5xl">{cat.business.tagline || "Everything for mother and baby, in one place."}</h1>
          <p className="mt-4 max-w-xl text-lg text-ink-soft">Shop online with {cat.business.business_name}. Order for delivery or pick up from the shop.</p>
          <div className="mt-6 flex flex-wrap gap-3"><Link to="/shop" className="btn-primary px-6 py-3 text-base">Shop now</Link><Link to="/track" className="btn-secondary px-6 py-3 text-base">Track my order</Link></div>
          <p className="mt-4 text-sm text-ink-soft">Can't find what you need? <Link to="/request" className="font-medium text-blush-700 underline">Ask us for an item</Link> and we'll try to get it for you.</p>
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-4 py-10">
        <h2 className="font-serif text-2xl text-ink">Shop by category</h2>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {tops.map((c) => <Link key={c.id} to={`/shop?c=${c.slug}`} className="rounded-2xl border border-cream-300 bg-white px-4 py-5 font-medium text-ink shadow-sm hover:border-blush-300 hover:bg-blush-50">{c.name}</Link>)}
        </div>
      </section>
      {latest.length ? <section className="mx-auto max-w-6xl px-4 pb-6">
        <div className="flex items-end justify-between"><h2 className="font-serif text-2xl text-ink">In stock now</h2><Link to="/shop" className="text-sm font-medium text-blush-700">See all</Link></div>
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{latest.map((p) => <ProductCard key={p.id} p={p} />)}</div>
      </section> : null}
    </>
  );
}

export function Catalogue() {
  const { cat } = useStore();
  const [sp, setSp] = useSearchParams();
  const q = sp.get("q") ?? ""; const c = sp.get("c") ?? ""; const sort = sp.get("sort") ?? "name"; const only = sp.get("stock") === "1";
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const list = useMemo(() => {
    if (!cat) return [];
    const catIds = c ? cat.categories.filter((x) => x.slug === c || cat.categories.find((y) => y.slug === c)?.id === x.parent_id).map((x) => x.id) : null;
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const r = cat.products.filter((p) => (!catIds || catIds.includes(p.category_id) || (p.subcategory_id && catIds.includes(p.subcategory_id)))
      && (!only || inStock(p))
      && words.every((w) => [p.name, p.brand, p.description, ...p.variants.flatMap((v) => [v.name, v.size, v.colour, v.age_group])].join(" ").toLowerCase().includes(w)));
    return sort === "low" ? r.sort((a, b) => fromPrice(a) - fromPrice(b)) : sort === "high" ? r.sort((a, b) => fromPrice(b) - fromPrice(a)) : r;
  }, [cat, q, c, sort, only]);
  if (!cat) return <Loading />;
  const tops = cat.categories.filter((x) => !x.parent_id);
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="font-serif text-3xl text-ink">{cat.categories.find((x) => x.slug === c)?.name ?? "All products"}</h1>
      <div className="mt-4 flex flex-wrap gap-2">
        <input className="input max-w-xs" type="search" placeholder="Search products" value={q} onChange={(e) => set("q", e.target.value)} />
        <select className="input w-auto" value={c} onChange={(e) => set("c", e.target.value)}><option value="">All categories</option>
          {tops.map((t) => [<option key={t.id} value={t.slug}>{t.name}</option>, ...cat.categories.filter((s) => s.parent_id === t.id).map((s) => <option key={s.id} value={s.slug}>  · {s.name}</option>)])}</select>
        <select className="input w-auto" value={sort} onChange={(e) => set("sort", e.target.value)}><option value="name">Name</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option></select>
        <label className="flex items-center gap-2 px-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={only} onChange={(e) => set("stock", e.target.checked ? "1" : "")} /> In stock only</label>
      </div>
      {list.length ? <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{list.map((p) => <ProductCard key={p.id} p={p} />)}</div>
        : <p className="mt-16 text-center text-ink-soft">No products match. Try another search, <Link className="font-medium text-blush-700 underline" to="/request">request the item</Link>{cat.business.whatsapp ? <>, or <a className="underline" href={waLink(cat.business.whatsapp, "Hello, do you have…") ?? "#"}>ask us on WhatsApp</a></> : null}.</p>}
      {list.length ? <p className="mt-8 text-center text-sm text-ink-soft">Not finding what you need? <Link className="font-medium text-blush-700 underline" to="/request">Request an item</Link></p> : null}
    </div>
  );
}

export function ProductPage() {
  const { id } = useParams();
  const { cat, add, cart } = useStore();
  const nav = useNavigate();
  const p = cat?.products.find((x) => x.id === id);
  const [vid, setVid] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [imgIdx, setImgIdx] = useState(0);
  if (!cat) return <Loading />;
  if (!p) return <div className="py-24 text-center text-ink-soft">This product is not available. <Link to="/shop" className="underline">Back to the shop</Link></div>;
  const v: SVariant = p.variants.find((x) => x.id === vid) ?? p.variants.find((x) => Number(x.available) > 0) ?? p.variants[0];
  const inCart = cart.find((l) => l.variant_id === v.id)?.qty ?? 0;
  const max = Math.max(0, Math.min(Number(v.available), cat.business.max_order_qty ?? 20) - inCart);
  const imgs = [...p.images.filter((i) => i.variant_id === v.id), ...p.images.filter((i) => i.variant_id !== v.id)];
  const img = imgs[Math.min(imgIdx, imgs.length - 1)]?.path;
  const wa = waLink(cat.business.whatsapp, `Hello, I'm interested in ${p.name}${p.variants.length > 1 ? ` (${v.name})` : ""}.`);
  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 md:grid-cols-2">
      <div>
        <div className="aspect-square overflow-hidden rounded-3xl bg-cream-100">{img ? <img src={imageUrl(img, 1000) ?? ""} alt={p.name} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-7xl text-blush-300">♡</div>}</div>
        {imgs.length > 1 ? <div className="mt-3 flex gap-2 overflow-x-auto">{imgs.map((im, i) => <button key={im.path} onClick={() => setImgIdx(i)} className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 ${i === imgIdx ? "border-blush-500" : "border-transparent"}`}><img src={imageUrl(im.path, 160) ?? ""} alt="" className="h-full w-full object-cover" /></button>)}</div> : null}
      </div>
      <div>
        <Link to="/shop" className="text-sm text-ink-soft">← Shop</Link>
        {p.brand ? <div className="mt-3 text-sm uppercase tracking-wide text-ink-faint">{p.brand}</div> : null}
        <h1 className="font-serif text-3xl text-ink">{p.name}</h1>
        <div className="mt-2 text-2xl font-semibold text-blush-700">{money(v.price)}</div>
        {p.variants.length > 1 ? <div className="mt-5"><div className="text-sm font-medium text-ink">Choose an option</div>
          <div className="mt-2 flex flex-wrap gap-2">{p.variants.map((x) => <button key={x.id} onClick={() => { setVid(x.id); setQty(1); setImgIdx(0); }} disabled={Number(x.available) <= 0}
            className={`rounded-full border px-4 py-2 text-sm ${x.id === v.id ? "border-blush-600 bg-blush-50 font-semibold text-blush-800" : "border-cream-300 bg-white"} disabled:opacity-40 disabled:line-through`}>{x.name}</button>)}</div></div> : null}
        <div className="mt-4 text-sm">{Number(v.available) <= 0 ? <span className="font-semibold text-red-700">Out of stock</span> : Number(v.available) <= 5 ? <span className="font-semibold text-amber-700">Only {Number(v.available)} left</span> : <span className="text-emerald-700">In stock</span>}</div>
        {max > 0 ? <div className="mt-5 flex items-center gap-3">
          <div className="flex items-center rounded-full border border-cream-300 bg-white"><button className="px-4 py-2 text-lg" onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Less">−</button><span className="w-8 text-center font-semibold">{qty}</span><button className="px-4 py-2 text-lg" onClick={() => setQty(Math.min(max, qty + 1))} aria-label="More">+</button></div>
          <button className="btn-primary flex-1 py-3 text-base" onClick={() => { add(p, v, qty); nav("/cart"); }}>Add to cart</button>
        </div> : Number(v.available) > 0 ? <p className="mt-5 text-sm text-ink-soft">You already have the most you can order of this in your cart.</p> : null}
        {Number(v.available) <= 0 ? <Link to={`/request?p=${p.id}&v=${v.id}`} className="btn-primary mt-5 w-full py-3 text-base">Request this item</Link> : null}
        {Number(v.available) <= 0 ? <p className="mt-2 text-sm text-ink-soft">Out of stock right now. Send us a request and we'll let you know when we have it.</p> : null}
        {wa ? <a href={wa} target="_blank" rel="noreferrer" className="btn-secondary mt-3 w-full py-3">Ask about this on WhatsApp</a> : null}
        {p.description ? <div className="mt-6 whitespace-pre-line text-ink-soft">{p.description}</div> : null}
        {[v.size && `Size: ${v.size}`, v.colour && `Colour: ${v.colour}`, v.age_group && `Age: ${v.age_group}`].filter(Boolean).length ? <ul className="mt-4 space-y-1 text-sm text-ink-soft">{[v.size && `Size: ${v.size}`, v.colour && `Colour: ${v.colour}`, v.age_group && `Age: ${v.age_group}`].filter(Boolean).map((t) => <li key={t as string}>{t}</li>)}</ul> : null}
      </div>
    </div>
  );
}
