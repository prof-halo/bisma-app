const ghs = new Intl.NumberFormat("en-GH", { style: "currency", currency: "GHS", minimumFractionDigits: 2 });
export const money = (n: number | string | null | undefined) => ghs.format(Number(n ?? 0)).replace("GH₵", "GH₵ ");
export const num = (n: number | string | null | undefined) => new Intl.NumberFormat("en-GH").format(Number(n ?? 0));
const TZ = "Africa/Accra";
export const dateTime = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString("en-GB", { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
export const dateOnly = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleDateString("en-GB", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" }) : "—";
export const timeAgo = (s: string) => {
  const d = (Date.now() - new Date(s).getTime()) / 1000;
  if (d < 60) return "just now";
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  return dateOnly(s);
};
export const todayAccra = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
