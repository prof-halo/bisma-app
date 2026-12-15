import { LogoMark } from "./Logo";
import { dateTime, money } from "../lib/format";
import { methodLabel } from "./Payments";
import type { BusinessInfo } from "../lib/types";

export interface ReceiptData {
  sale: { sale_no: string; sold_at: string; sold_by_name: string; subtotal: number; discount_total: number; delivery_fee: number; total: number; status: string; void_reason: string | null; channel: string };
  business: BusinessInfo;
  items: { name: string; variant: string; qty: number; unit_price: number; discount: number; line_total: number }[];
  payments: { method: string; amount: number; status: string; reference: string | null }[];
  paid: number; pending: number; balance: number;
  customer: { name: string; phone: string | null } | null;
}

/** Printable receipt (80mm-friendly). The same markup is used on screen and when printing. */
export function Receipt({ r }: { r: ReceiptData }) {
  const b = r.business;
  return (
    <div id="receipt" className="mx-auto w-full max-w-[360px] bg-white p-5 font-sans text-[13px] text-ink">
      <div className="text-center">
        <LogoMark className="mx-auto h-12 w-12" />
        <div className="mt-1 font-serif text-xl font-bold tracking-[0.2em] text-cocoa-700">{b.short_name}</div>
        <div className="text-[11px] uppercase tracking-wider text-ink-soft">{b.business_name}</div>
        {b.address ? <div className="text-[11px] text-ink-soft">{b.address}</div> : null}
        {b.phone || b.whatsapp ? <div className="text-[11px] text-ink-soft">{[b.phone && `Tel ${b.phone}`, b.whatsapp && `WhatsApp ${b.whatsapp}`].filter(Boolean).join(" · ")}</div> : null}
      </div>
      <div className="my-3 border-t border-dashed border-ink-faint" />
      <div className="flex justify-between"><span>Receipt</span><b>{r.sale.sale_no}</b></div>
      <div className="flex justify-between"><span>Date</span><span>{dateTime(r.sale.sold_at)}</span></div>
      <div className="flex justify-between"><span>Served by</span><span>{r.sale.sold_by_name}</span></div>
      {r.customer ? <div className="flex justify-between"><span>Customer</span><span>{r.customer.name}</span></div> : null}
      {r.sale.status === "voided" ? <div className="mt-2 rounded bg-red-50 p-1 text-center font-bold text-red-700">VOIDED — {r.sale.void_reason}</div> : null}
      <div className="my-3 border-t border-dashed border-ink-faint" />
      {r.items.map((it, i) => (
        <div key={i} className="mb-1.5">
          <div>{it.name}{it.variant && it.variant !== "Standard" ? ` (${it.variant})` : ""}</div>
          <div className="flex justify-between text-ink-soft"><span>{Number(it.qty)} × {money(it.unit_price)}{Number(it.discount) ? ` − ${money(it.discount)}` : ""}</span><span className="text-ink">{money(it.line_total)}</span></div>
        </div>
      ))}
      <div className="my-3 border-t border-dashed border-ink-faint" />
      <div className="flex justify-between"><span>Subtotal</span><span>{money(r.sale.subtotal)}</span></div>
      {Number(r.sale.discount_total) ? <div className="flex justify-between"><span>Discounts</span><span>− {money(r.sale.discount_total)}</span></div> : null}
      {Number(r.sale.delivery_fee) ? <div className="flex justify-between"><span>Delivery</span><span>{money(r.sale.delivery_fee)}</span></div> : null}
      <div className="mt-1 flex justify-between text-base font-bold"><span>TOTAL</span><span>{money(r.sale.total)}</span></div>
      <div className="my-3 border-t border-dashed border-ink-faint" />
      {r.payments.map((p, i) => <div key={i} className="flex justify-between"><span>{methodLabel(p.method)}{p.reference ? ` (${p.reference})` : ""}{p.status === "pending" ? " — pending" : ""}</span><span>{money(p.amount)}</span></div>)}
      <div className="flex justify-between font-semibold"><span>Paid</span><span>{money(r.paid)}</span></div>
      {Number(r.balance) > 0 ? <div className="flex justify-between font-bold text-red-700"><span>Outstanding balance</span><span>{money(r.balance)}</span></div> : null}
      <div className="my-3 border-t border-dashed border-ink-faint" />
      <div className="text-center text-[11px] text-ink-soft">{b.receipt_footer}</div>
    </div>
  );
}

export function receiptText(r: ReceiptData) {
  const lines = [
    `${r.business.short_name} — ${r.business.business_name}`, `Receipt ${r.sale.sale_no} · ${dateTime(r.sale.sold_at)}`, "",
    ...r.items.map((i) => `${Number(i.qty)} × ${i.name}${i.variant && i.variant !== "Standard" ? ` (${i.variant})` : ""} = ${money(i.line_total)}`), "",
    `TOTAL ${money(r.sale.total)}`, `Paid ${money(r.paid)}`, ...(Number(r.balance) > 0 ? [`Balance ${money(r.balance)}`] : []), "",
    r.business.receipt_footer ?? "", r.business.phone ? `Tel ${r.business.phone}` : "",
  ];
  return lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n").trim();
}
