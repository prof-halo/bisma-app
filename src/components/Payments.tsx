import { money } from "../lib/format";

export type Method = "cash" | "momo" | "bank" | "card";
export interface PayRow { method: Method; amount: string; reference: string; received: boolean }
export const METHODS: [Method, string][] = [["cash", "Cash"], ["momo", "Mobile Money"], ["bank", "Bank transfer"], ["card", "Card"]];
export const methodLabel = (m: string) => METHODS.find((x) => x[0] === m)?.[1] ?? m;

/** Payment lines for one transaction. Any unpaid remainder is credit (needs a customer). */
export function PaymentRows({ rows, setRows, total }: { rows: PayRow[]; setRows: (r: PayRow[]) => void; total: number }) {
  const paid = rows.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const left = Math.round((total - paid) * 100) / 100;
  const set = (i: number, k: keyof PayRow, v: string | boolean) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div key={i} className="rounded-xl border border-cream-300 p-3">
          <div className="flex gap-2">
            <select className="input w-40" value={r.method} onChange={(e) => set(i, "method", e.target.value)}>{METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <input className="input text-right text-lg font-semibold" type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={r.amount} onChange={(e) => set(i, "amount", e.target.value)} />
            {rows.length > 1 ? <button type="button" className="btn-ghost px-2" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove">✕</button> : null}
          </div>
          {r.method !== "cash" ? (
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <input className="input flex-1" placeholder={r.method === "momo" ? "MoMo transaction ID" : "Reference"} value={r.reference} onChange={(e) => set(i, "reference", e.target.value)} />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={r.received} onChange={(e) => set(i, "received", e.target.checked)} /> Money seen / received</label>
            </div>
          ) : null}
          {r.method !== "cash" && !r.received ? <p className="mt-1 text-xs text-amber-700">Will be recorded as pending until the CEO confirms it arrived.</p> : null}
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex gap-2">
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => setRows([...rows, { method: "momo", amount: left > 0 ? String(left) : "", reference: "", received: true }])}>+ Split payment</button>
          {left > 0 ? <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => { const last = rows.length - 1; set(last, "amount", String(Math.round(((Number(rows[last].amount) || 0) + left) * 100) / 100)); }}>Fill remaining {money(left)}</button> : null}
        </div>
        <div className={left > 0 ? "font-semibold text-amber-700" : left < 0 ? "font-semibold text-red-700" : "font-semibold text-emerald-700"}>
          {left > 0 ? `Unpaid (credit): ${money(left)}` : left < 0 ? `Over by ${money(-left)}` : "Fully paid"}
        </div>
      </div>
    </div>
  );
}
