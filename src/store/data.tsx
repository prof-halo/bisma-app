import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "../lib/supabase";
import type { BusinessInfo } from "../lib/types";

export interface SVariant { id: string; name: string; size: string | null; colour: string | null; age_group: string | null; price: number; available: number }
export interface SProduct { id: string; name: string; brand: string | null; description: string | null; category_id: string; subcategory_id: string | null; images: { path: string; variant_id: string | null }[]; variants: SVariant[] }
export interface SCategory { id: string; name: string; slug: string; parent_id: string | null; description: string | null }
export interface Catalogue { business: BusinessInfo & { momo_number: string | null; momo_name: string | null; bank_details: string | null; max_order_qty: number }; categories: SCategory[]; products: SProduct[] }
export interface CartLine { variant_id: string; product_id: string; qty: number }

interface Store {
  cat: Catalogue | null; error: string | null; reload: () => Promise<void>;
  cart: CartLine[]; add: (product: SProduct, v: SVariant, qty?: number) => void; setQty: (variantId: string, qty: number) => void; clear: () => void;
  lines: { line: CartLine; product: SProduct; variant: SVariant }[]; subtotal: number; count: number;
}
const Ctx = createContext<Store>(null as unknown as Store);
const KEY = "bisma_store_cart";

export function StoreProvider({ children }: { children: ReactNode }) {
  const [cat, setCat] = useState<Catalogue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>(() => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } });
  const reload = useCallback(async () => {
    const { data, error } = await supabase.rpc("storefront_catalogue");
    if (error) setError("We couldn't load the shop. Check your connection and try again."); else { setError(null); setCat(data as Catalogue); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(cart)); }, [cart]);
  const lines = useMemo(() => cart.flatMap((line) => {
    const product = cat?.products.find((p) => p.id === line.product_id); const variant = product?.variants.find((v) => v.id === line.variant_id);
    return product && variant ? [{ line, product, variant }] : [];
  }), [cart, cat]);
  const value: Store = {
    cat, error, reload, cart, lines,
    subtotal: lines.reduce((a, l) => a + l.line.qty * Number(l.variant.price), 0),
    count: lines.reduce((a, l) => a + l.line.qty, 0),
    add: (product, v, qty = 1) => setCart((c) => {
      const max = Math.min(Number(v.available), cat?.business.max_order_qty ?? 20);
      const ex = c.find((l) => l.variant_id === v.id);
      if (ex) return c.map((l) => (l.variant_id === v.id ? { ...l, qty: Math.min(max, l.qty + qty) } : l));
      return [...c, { variant_id: v.id, product_id: product.id, qty: Math.min(max, qty) }];
    }),
    setQty: (id, qty) => setCart((c) => (qty <= 0 ? c.filter((l) => l.variant_id !== id) : c.map((l) => (l.variant_id === id ? { ...l, qty } : l)))),
    clear: () => setCart([]),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useStore = () => useContext(Ctx);
export const waLink = (num: string | null | undefined, text: string) => (num ? `https://wa.me/${num.replace(/\D/g, "").replace(/^0/, "233")}?text=${encodeURIComponent(text)}` : null);
