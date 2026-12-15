import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import { imageUrl } from "../../lib/images";
import { money } from "../../lib/format";
import type { InventoryItem } from "../../lib/types";
import { Alert, Field, PageHeader, Spinner } from "../../components/ui";

type Template = "arrival" | "price" | "promo" | "restock";
const TEMPLATES: [Template, string, string][] = [["arrival", "New arrival", "NEW IN STORE"], ["price", "Product spotlight", "NOW AVAILABLE"], ["promo", "Special offer", "SPECIAL OFFER"], ["restock", "Back in stock", "BACK IN STOCK"]];
const SIZES: [string, string, number, number][] = [["square", "Post (1080 × 1080)", 1080, 1080], ["story", "Status / story (1080 × 1920)", 1080, 1920]];
const BLUSH = "#B76E79", CREAM = "#FBF6EF", INK = "#3A2A2A";

function load(src: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
}
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/); const lines: string[] = []; let cur = "";
  for (const w of words) { const t = cur ? cur + " " + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur); return lines;
}
function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export default function Marketing() {
  const { business } = useAuth();
  const inv = useQuery(() => supabase.from("inventory_items").select("*").eq("active", true).order("product_name"), []);
  const [q, setQ] = useState(""); const [item, setItem] = useState<InventoryItem | null>(null);
  const [tpl, setTpl] = useState<Template>("arrival"); const [size, setSize] = useState("square");
  const [headline, setHeadline] = useState(""); const [promo, setPromo] = useState(""); const [note, setNote] = useState(""); const [showPrice, setShowPrice] = useState(true);
  const [contact, setContact] = useState(""); const [err, setErr] = useState<string | null>(null); const [drawing, setDrawing] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const all = (inv.data ?? []) as InventoryItem[];
  const found = useMemo(() => { const w = q.toLowerCase().split(/\s+/).filter(Boolean); return w.length ? all.filter((i) => w.every((x) => `${i.product_name} ${i.variant_name} ${i.sku}`.toLowerCase().includes(x))).slice(0, 8) : []; }, [q, all]);
  useEffect(() => { if (business && !contact) setContact([business.whatsapp && `WhatsApp ${business.whatsapp}`, business.phone && business.phone !== business.whatsapp && `Call ${business.phone}`].filter(Boolean).join("  ·  ")); }, [business]); // eslint-disable-line react-hooks/exhaustive-deps
  const [, , W, H] = SIZES.find((s) => s[0] === size)!;
  const shopLink = item ? `${location.origin}/p/${item.product_id}` : location.origin;
  const price = item ? Number(item.retail_price) : 0;
  const promoN = Number(promo);
  const promoBad = tpl === "promo" && promo !== "" && !(promoN > 0 && promoN < price);

  useEffect(() => {
    let stop = false;
    (async () => {
      const c = canvas.current; if (!c) return; setDrawing(true);
      await Promise.all([document.fonts.load("700 80px 'Playfair Display'"), document.fonts.load("600 40px Inter"), document.fonts.load("400 40px Inter")]).catch(() => null);
      const [photo, logo] = await Promise.all([item?.image_path ? load(imageUrl(item.image_path, 1200) ?? "") : Promise.resolve(null), load("/logo-mark.png")]);
      if (stop) return;
      c.width = W; c.height = H; const ctx = c.getContext("2d")!;
      ctx.fillStyle = CREAM; ctx.fillRect(0, 0, W, H);
      const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#F7E4E6"); g.addColorStop(1, CREAM); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      // header: logo + name
      if (logo) ctx.drawImage(logo, 60, 56, 84, 84);
      ctx.fillStyle = INK; ctx.font = "700 46px 'Playfair Display'"; ctx.textBaseline = "middle"; ctx.fillText((business?.short_name || "BISMA").toUpperCase(), 160, 88);
      ctx.fillStyle = BLUSH; ctx.font = "600 20px Inter"; ctx.fillText("BABY & MOTHER CARE", 162, 124);
      // ribbon
      const label = headline.trim() || TEMPLATES.find((t) => t[0] === tpl)![2];
      ctx.font = "700 30px Inter"; const lw = ctx.measureText(label).width + 56;
      ctx.fillStyle = BLUSH; rounded(ctx, W - lw - 60, 66, lw, 64, 32); ctx.fill(); ctx.fillStyle = "#fff"; ctx.fillText(label, W - lw - 60 + 28, 99);
      // photo
      const story = H > W; const ph = story ? 980 : 560; const py = story ? 200 : 170; const pw = W - 120;
      ctx.save(); rounded(ctx, 60, py, pw, ph, 36); ctx.clip(); ctx.fillStyle = "#fff"; ctx.fillRect(60, py, pw, ph);
      if (photo) { const s = Math.max(pw / photo.width, ph / photo.height); const dw = photo.width * s, dh = photo.height * s; ctx.drawImage(photo, 60 + (pw - dw) / 2, py + (ph - dh) / 2, dw, dh); }
      else { ctx.fillStyle = "#F0C9CE"; ctx.font = "400 200px Inter"; ctx.textAlign = "center"; ctx.fillText("♡", W / 2, py + ph / 2); ctx.textAlign = "left"; }
      ctx.restore();
      // text block
      let y = py + ph + (story ? 90 : 70);
      ctx.fillStyle = INK; ctx.font = `700 ${story ? 72 : 58}px 'Playfair Display'`;
      const name = item ? item.product_name + (item.is_default ? "" : ` · ${item.variant_name}`) : "Choose a product";
      for (const l of wrap(ctx, name, W - 120).slice(0, 2)) { ctx.fillText(l, 60, y); y += story ? 84 : 66; }
      if (item && showPrice) {
        y += 8;
        if (tpl === "promo" && promoN > 0 && promoN < price) {
          ctx.font = `700 ${story ? 84 : 66}px Inter`; ctx.fillStyle = BLUSH; const t = money(promoN); ctx.fillText(t, 60, y); const tw = ctx.measureText(t).width;
          ctx.font = `400 ${story ? 48 : 38}px Inter`; ctx.fillStyle = "#8A7B7B"; const o = money(price); ctx.fillText(o, 90 + tw, y + 6);
          const ow = ctx.measureText(o).width; ctx.strokeStyle = "#8A7B7B"; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(86 + tw, y + 6); ctx.lineTo(94 + tw + ow, y + 6); ctx.stroke();
        } else { ctx.font = `700 ${story ? 84 : 66}px Inter`; ctx.fillStyle = BLUSH; ctx.fillText(money(price), 60, y); }
        y += story ? 90 : 72;
      }
      if (note.trim()) { ctx.fillStyle = "#5A4A4A"; ctx.font = `400 ${story ? 40 : 32}px Inter`; for (const l of wrap(ctx, note.trim(), W - 120).slice(0, 3)) { ctx.fillText(l, 60, y); y += story ? 52 : 42; } }
      // footer bar
      const fh = story ? 150 : 110; ctx.fillStyle = INK; ctx.fillRect(0, H - fh, W, fh);
      ctx.fillStyle = "#fff"; ctx.font = `600 ${story ? 38 : 32}px Inter`; ctx.fillText(contact || "Order online", 60, H - fh / 2 - (story ? 18 : 14));
      ctx.fillStyle = "#F0C9CE"; ctx.font = `400 ${story ? 28 : 24}px Inter`; ctx.fillText(location.host + (item ? "  ·  order online" : ""), 60, H - fh / 2 + (story ? 30 : 24));
      setDrawing(false);
    })().catch((e) => { setErr(String(e)); setDrawing(false); });
    return () => { stop = true; };
  }, [item, tpl, size, headline, promo, note, showPrice, contact, business, W, H, price, promoN]);

  const caption = item ? `${item.product_name}${item.is_default ? "" : ` (${item.variant_name})`}\n${tpl === "promo" && promoN > 0 && promoN < price ? `Now ${money(promoN)} (was ${money(price)})` : money(price)}${note ? `\n${note}` : ""}\nOrder here: ${shopLink}` : "";
  async function blob(): Promise<Blob | null> { return new Promise((r) => canvas.current?.toBlob((b) => r(b), "image/png") ?? r(null)); }
  async function download() {
    try { const b = await blob(); if (!b) throw new Error("No image"); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `bisma-${(item?.sku ?? "promo").toLowerCase()}-${size}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
    catch { setErr("The image could not be saved. If the product photo is from another site, re-upload it in BISMA and try again."); }
  }
  async function share() {
    const b = await blob(); if (!b) return;
    const file = new File([b], "bisma-promo.png", { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text: caption }).catch(() => null);
    else { await download(); await navigator.clipboard?.writeText(caption).catch(() => null); setErr("Sharing isn't supported on this device, so the image was downloaded and the caption copied. Attach it in WhatsApp, Facebook or Instagram."); }
  }
  return (
    <div>
      <PageHeader title="Promotional images" subtitle="Make a branded picture for WhatsApp status, Facebook or Instagram from a product's real photo and price" />
      <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
        <div className="card h-fit space-y-3 p-4">
          <Field label="Product"><input className="input" type="search" placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
          {inv.loading ? <Spinner /> : null}
          {found.length ? <ul className="divide-y divide-cream-200 rounded-xl border border-cream-300">{found.map((i) => <li key={i.variant_id}><button className="flex w-full items-center gap-2 p-2 text-left text-sm hover:bg-cream-50" onClick={() => { setItem(i); setQ(""); setPromo(""); }}>
            <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-cream-100">{i.image_path ? <img src={imageUrl(i.image_path, 80) ?? ""} alt="" className="h-full w-full object-cover" /> : null}</span><span className="flex-1">{i.product_name}{i.is_default ? "" : ` (${i.variant_name})`}</span><span>{money(i.retail_price)}</span></button></li>)}</ul> : null}
          {item ? <div className="rounded-xl bg-cream-100 p-2 text-sm">Selected: <strong>{item.product_name}</strong>{item.image_path ? "" : <span className="block text-amber-700">This product has no photo yet. Add one on the product page for a better image.</span>}</div> : null}
          <Field label="Style"><div className="grid grid-cols-2 gap-2">{TEMPLATES.map(([k, l]) => <button key={k} className={`rounded-xl border px-3 py-2 text-sm ${tpl === k ? "border-blush-600 bg-blush-50 font-semibold" : "border-cream-300"}`} onClick={() => setTpl(k)}>{l}</button>)}</div></Field>
          <Field label="Size"><select className="input" value={size} onChange={(e) => setSize(e.target.value)}>{SIZES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Banner text (optional)"><input className="input" maxLength={24} placeholder={TEMPLATES.find((t) => t[0] === tpl)![2]} value={headline} onChange={(e) => setHeadline(e.target.value.toUpperCase())} /></Field>
          {tpl === "promo" ? <Field label="Offer price (GH₵)" hint={item ? `Normal price ${money(price)}. The offer is only on the picture: change the selling price in Products if the till should charge it.` : undefined}><input className="input" type="number" min="0" step="0.01" value={promo} onChange={(e) => setPromo(e.target.value)} /></Field> : null}
          {promoBad ? <Alert kind="warn">The offer price must be lower than the normal price.</Alert> : null}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} /> Show price</label>
          <Field label="Extra line (optional)"><input className="input" maxLength={90} placeholder="e.g. Sizes 0–24 months. Delivery available." value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <Field label="Contact line"><input className="input" maxLength={60} value={contact} onChange={(e) => setContact(e.target.value)} /></Field>
        </div>
        <div className="space-y-3">
          <div className="card flex items-center justify-center bg-cream-100 p-4"><canvas ref={canvas} className="h-auto max-h-[70vh] w-auto max-w-full rounded-xl shadow" /></div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={!item || drawing || promoBad} onClick={() => void share()}>Share</button>
            <button className="btn-secondary" disabled={!item || drawing || promoBad} onClick={() => void download()}>Download PNG</button>
            <button className="btn-secondary" disabled={!item} onClick={() => void navigator.clipboard?.writeText(caption)}>Copy caption with shop link</button>
          </div>
          {err ? <Alert kind="warn">{err}</Alert> : null}
          {item ? <pre className="whitespace-pre-wrap rounded-xl bg-white p-3 text-sm text-ink-soft ring-1 ring-cream-300">{caption}</pre> : null}
        </div>
      </div>
    </div>
  );
}
