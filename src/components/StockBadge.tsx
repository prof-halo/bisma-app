import type { StockStatus } from "../lib/types";
const S: Record<StockStatus, [string, string]> = {
  in_stock: ["In stock", "bg-emerald-50 text-emerald-700"],
  low: ["Low stock", "bg-amber-50 text-amber-800"],
  critical: ["Critical", "bg-orange-100 text-orange-800"],
  out_of_stock: ["Out of stock", "bg-red-50 text-red-700"],
};
export function StockBadge({ status }: { status: StockStatus }) {
  const [l, c] = S[status] ?? S.in_stock;
  return <span className={`badge ${c}`}>{l}</span>;
}
export const worstStatus = (list: StockStatus[]): StockStatus =>
  (["out_of_stock", "critical", "low", "in_stock"] as StockStatus[]).find((s) => list.includes(s)) ?? "in_stock";
