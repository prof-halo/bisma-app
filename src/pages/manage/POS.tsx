import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { errMsg, supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import type { Category, InventoryItem } from "../../lib/types";
import { imageUrl } from "../../lib/images";
import { money, num } from "../../lib/format";
import { Alert, Field, Modal, Spinner } from "../../components/ui";
import { LogoMark } from "../../components/Logo";
import { CustomerPicker, type CustomerLite } from "../../components/CustomerPicker";
import { PaymentRows, type PayRow } from "../../components/Payments";

interface Line { item: InventoryItem; qty: number; discount: number; wholesale: boolean }
const CART_KEY = "bisma_pos_cart";

export default function POS() {
  const { can } = useAuth();
  const nav = useNavigate();
  const items = useQuery(() => supabase.from("inventory_items").select("*").eq("active", true).order("product_name"), []);
  const cats = useQuery(() => supabase.from("product_categories").select("*").is("parent_id", null).eq("active", true).order("sort_order"), []);
  const [q, setQ] = useState(""); const [cat, setCat] = useState("");
  const [cart, setCart] = useState<Line[]>(() => { try { return JSON.parse(localStorage.getItem(CART_KEY) || "[]"); } catch { return []; } });
  const [pick, setPick] = useState<InventoryItem[] | null>(null);
  const [checkout, setCheckout] = useState(false);
  const [showCart, setShowCart] = useState(false);
  useEffect(() => { localStorage.setItem(CART_KEY, JSON.stringify(cart)); }, [cart]);

  const all = (items.data as InventoryItem[] | null) ?? [];
  const products = useMemo(() => {
    const m = new Map<string, InventoryItem[]>();
    const s = q.trim().toLowerCase();
    all.forEach((i) => {
      if (cat && i.category_id !== cat) return;
      if (s && ![i.product_name, i.brand, i.sku, i.barcode, i.variant_name].some((x) => x?.toLowerCase().includes(s))) return;
      m.set(i.product_id, [...(m.get(i.product_id) ?? []), i]);
    });
    return [...m.values()];
  }, [all, q, cat]);

  const inCart = (vid: string) => cart.find((l) => l.item.variant_id === vid)?.qty ?? 0;
  function add(i: InventoryItem) {
    if (inCart(i.variant_id) + 1 > Number(i.available)) return;
    setCart((c) => c.some((l) => l.item.variant_id === i.variant_id) ? c.map((l) => (l.item.variant_id === i.variant_id ? { ...l, qty: l.qty + 1 } : l)) : [...c, { item: i, qty: 1, discount: 0, wholesale: false }]);
  }
  // exact barcode / SKU → add straight away (works with USB / Bluetooth scanners that type + Enter)
  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    const hit = all.find((i) => i.barcode === q.trim() || i.sku.toLowerCase() === q.trim().toLowerCase());
    if (hit) { add(hit); setQ(""); }
  }
  const price = (l: Line) => (l.wholesale && l.item.wholesale_price != null ? Number(l.item.wholesale_price) : Number(l.item.retail_price));
  const total = cart.reduce((a, l) => a + l.qty * price(l) - l.discount, 0);
  const count = cart.reduce((a, l) => a + l.qty, 0);

  const cartPanel = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-cream-300 p-4"><h2 className="font-serif text-lg font-semibold">Cart ({count})</h2>{cart.length ? <button className="text-xs text-red-700 underline" onClick={() => setCart([])}>Clear</button> : null}</div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {!cart.length ? <p className="py-10 text-center text-sm text-ink-faint">Tap products to add them.</p> : null}
        {cart.map((l, i) => (
          <div key={l.item.variant_id} className="rounded-xl border border-cream-300 p-3">
            <div className="flex justify-between gap-2 text-sm"><span className="font-medium">{l.item.product_name}{l.item.is_default ? "" : <span className="text-ink-faint"> · {l.item.variant_name}</span>}</span><span className="font-semibold">{money(l.qty * price(l) - l.discount)}</span></div>
            <div className="mt-2 flex items-center gap-2">
              <button className="btn-secondary h-9 w-9 p-0" onClick={() => setCart(cart.map((x, j) => (j === i ? { ...x, qty: x.qty - 1 } : x)).filter((x) => x.qty > 0))}>−</button>
              <span className="w-8 text-center font-semibold">{l.qty}</span>
              <button className="btn-secondary h-9 w-9 p-0" disabled={l.qty >= Number(l.item.available)} onClick={() => add(l.item)}>+</button>
              <span className="text-xs text-ink-faint">× {money(price(l))}</span>
            </div>
            {can("sales.discount") ? (
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-1">Discount GHS <input className="w-20 rounded-lg border border-cream-300 px-2 py-1" type="number" min="0" step="0.5" value={l.discount || ""} onChange={(e) => setCart(cart.map((x, j) => (j === i ? { ...x, discount: Math.min(Number(e.target.value) || 0, x.qty * price(x)) } : x)))} /></label>
                {l.item.wholesale_price != null ? <label className="flex items-center gap-1"><input type="checkbox" className="accent-blush-600" checked={l.wholesale} onChange={(e) => setCart(cart.map((x, j) => (j === i ? { ...x, wholesale: e.target.checked } : x)))} /> Wholesale price</label> : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <div className="border-t border-cream-300 p-4">
        <div className="mb-3 flex justify-between text-lg font-semibold"><span>Total</span><span className="text-blush-700">{money(total)}</span></div>
        <button className="btn-primary w-full py-3.5 text-base" disabled={!cart.length} onClick={() => { setShowCart(false); setCheckout(true); }}>Take payment</button>
      </div>
    </div>
  );

  return (
    <div className="lg:flex lg:gap-5">
      <div className="min-w-0 flex-1">
        <div className="mb-3 flex items-center justify-between"><h1 className="font-serif text-2xl font-semibold">Point of sale</h1></div>
        <input className="input mb-3" type="search" placeholder="Search or scan barcode / SKU" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onSearchKey} autoFocus />
        <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1">
          <button onClick={() => setCat("")} className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium ${!cat ? "bg-ink text-white" : "bg-white ring-1 ring-cream-300"}`}>All</button>
          {(cats.data as Category[] | null)?.map((c) => <button key={c.id} onClick={() => setCat(c.id)} className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium ${cat === c.id ? "bg-ink text-white" : "bg-white ring-1 ring-cream-300"}`}>{c.name}</button>)}
        </div>
        {items.error ? <Alert kind="error">{items.error}</Alert> : null}
        {items.loading && !items.data ? <Spinner /> : null}
        <div className="grid grid-cols-2 gap-3 pb-24 sm:grid-cols-3 xl:grid-cols-4 lg:pb-0">
          {products.map((vs) => {
            const p = vs[0]; const avail = vs.reduce((a, v) => a + Number(v.available), 0);
            const img = imageUrl(vs.find((v) => v.image_path)?.image_path);
            const lo = Math.min(...vs.map((v) => Number(v.retail_price)));
            return (
              <button key={p.product_id} disabled={avail <= 0} onClick={() => (vs.length > 1 ? setPick(vs) : add(p))} className="card overflow-hidden text-left transition active:scale-[.98] disabled:opacity-50">
                <div className="relative aspect-[4/3] bg-cream-100">{img ? <img src={img} alt="" className="h-full w-full object-cover" loading="lazy" /> : <div className="flex h-full items-center justify-center"><LogoMark className="h-10 w-10 opacity-40" /></div>}
                  {vs.reduce((a, v) => a + inCart(v.variant_id), 0) ? <span className="absolute right-2 top-2 rounded-full bg-blush-600 px-2 py-0.5 text-xs font-bold text-white">{vs.reduce((a, v) => a + inCart(v.variant_id), 0)}</span> : null}</div>
                <div className="p-2.5"><div className="line-clamp-2 text-sm font-medium leading-snug">{p.product_name}</div>
                  <div className="mt-1 flex justify-between text-xs"><span className="font-semibold text-blush-700">{vs.length > 1 ? "from " : ""}{money(lo)}</span><span className={avail <= 0 ? "text-red-700" : "text-ink-faint"}>{avail <= 0 ? "Out" : `${num(avail)} left`}</span></div></div>
              </button>
            );
          })}
        </div>
      </div>
      <aside className="card sticky top-6 hidden h-[calc(100dvh-4rem)] w-96 shrink-0 overflow-hidden lg:block">{cartPanel}</aside>
      {cart.length ? (
        <div className="safe-bottom fixed inset-x-0 bottom-[60px] z-20 border-t border-cream-300 bg-white p-3 lg:hidden">
          <button className="btn-primary w-full justify-between py-3.5 text-base" onClick={() => setShowCart(true)}><span>{count} item{count > 1 ? "s" : ""}</span><span>{money(total)} ›</span></button>
        </div>
      ) : null}
      {showCart ? <div className="fixed inset-0 z-40 bg-ink/40 lg:hidden" onClick={() => setShowCart(false)}><div className="absolute inset-x-0 bottom-0 h-[85dvh] rounded-t-3xl bg-white" onClick={(e) => e.stopPropagation()}>{cartPanel}</div></div> : null}
      <Modal open={!!pick} title={pick?.[0].product_name ?? ""} onClose={() => setPick(null)}>
        <div className="grid gap-2">{pick?.map((v) => (
          <button key={v.variant_id} disabled={Number(v.available) - inCart(v.variant_id) <= 0} onClick={() => { add(v); setPick(null); }} className="flex items-center justify-between rounded-xl border border-cream-300 px-4 py-3 text-left disabled:opacity-40">
            <span className="font-medium">{v.variant_name}</span><span className="text-sm"><b className="text-blush-700">{money(v.retail_price)}</b> <span className="text-ink-faint">· {num(Number(v.available) - inCart(v.variant_id))} left</span></span>
          </button>))}</div>
      </Modal>
      {checkout ? <Checkout cart={cart} total={total} price={price} onClose={() => setCheckout(false)} onDone={(id) => { setCart([]); localStorage.removeItem(CART_KEY); nav(`/manage/sales/${id}?new=1`); }} /> : null}
    </div>
  );
}

function Checkout({ cart, total, price, onClose, onDone }: { cart: Line[]; total: number; price: (l: Line) => number; onClose: () => void; onDone: (saleId: string) => void }) {
  const [customer, setCustomer] = useState<CustomerLite | null>(null);
  const [rows, setRows] = useState<PayRow[]>([{ method: "cash", amount: String(Math.round(total * 100) / 100), reference: "", received: true }]);
  const [tendered, setTendered] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [ref] = useState(() => crypto.randomUUID());
  const paid = rows.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const credit = Math.round((total - paid) * 100) / 100;
  const cash = rows.filter((r) => r.method === "cash").reduce((a, r) => a + (Number(r.amount) || 0), 0);
  async function submit() {
    setErr(null);
    if (credit < 0) { setErr("Payments are more than the total. Enter only the amount applied to this sale; give change separately."); return; }
    if (credit > 0 && !customer) { setErr("Choose the customer to record the unpaid part as credit."); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc("record_sale", { p: {
      client_ref: ref, customer_id: customer?.id ?? null, notes,
      items: cart.map((l) => ({ variant_id: l.item.variant_id, qty: l.qty, discount: l.discount, price_type: l.wholesale ? "wholesale" : "retail" })),
      payments: rows.filter((r) => Number(r.amount) > 0).map((r) => ({ method: r.method, amount: Number(r.amount), reference: r.reference, received: r.method === "cash" ? true : r.received })),
    } });
    setBusy(false);
    if (error) { setErr(errMsg(error)); return; }
    onDone((data as { id: string }).id);
  }
  return (
    <Modal open title={`Take payment · ${money(total)}`} onClose={onClose}>
      <div className="space-y-5">
        <div className="text-sm text-ink-soft">{cart.map((l) => `${l.qty}× ${l.item.product_name}${l.item.is_default ? "" : ` (${l.item.variant_name})`} ${money(l.qty * price(l) - l.discount)}`).join(" · ")}</div>
        <PaymentRows rows={rows} setRows={setRows} total={total} />
        {cash > 0 ? (
          <div className="flex items-end gap-3">
            <Field label="Cash handed over (optional)"><input className="input w-40" type="number" inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value)} /></Field>
            {Number(tendered) > cash ? <div className="pb-3 text-lg font-semibold text-emerald-700">Change: {money(Number(tendered) - cash)}</div> : null}
          </div>
        ) : null}
        <div><span className="label">Customer {credit > 0 ? <b className="text-amber-700">(required for credit)</b> : "(optional)"}</span><CustomerPicker value={customer} onChange={setCustomer} /></div>
        <Field label="Note (optional)"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        {err ? <Alert kind="error">{err}</Alert> : null}
        <button className="btn-primary w-full py-3.5 text-base" onClick={submit} disabled={busy}>{busy ? "Saving…" : credit > 0 ? `Complete sale · ${money(credit)} on credit` : "Complete sale"}</button>
      </div>
    </Modal>
  );
}
