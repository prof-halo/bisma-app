import { useState } from "react";

/** Single-series column chart (e.g. revenue per day). One hue, no legend, hover tooltip; the table below it is the table view. */
export function ColumnChart({ data, format, tip = format, label }: { data: { key: string; label: string; value: number }[]; format: (n: number) => string; tip?: (n: number) => string; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 760, H = 220, L = 64, R = 12, T = 12, B = 28;
  const max = Math.max(1, ...data.map((d) => d.value));
  const step = Math.pow(10, Math.floor(Math.log10(max))); const top = Math.ceil(max / step) * step;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * top);
  const band = (W - L - R) / data.length; const bw = Math.min(24, Math.max(2, band - 2));
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const every = Math.ceil(data.length / 10);
  const h = hover != null ? data[hover] : null;
  return (
    <figure className="relative" aria-label={label}>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#E9DFD3" strokeWidth={1} /><text x={L - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize="11" fill="#7A6A6A">{format(t)}</text></g>)}
        {data.map((d, i) => {
          const x = L + i * band + (band - bw) / 2; const top_ = y(d.value); const hgt = H - B - top_; const r = Math.min(4, hgt, bw / 2);
          return (
            <g key={d.key} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>
              <rect x={L + i * band} y={T} width={band} height={H - T - B} fill="transparent" />
              {d.value > 0 ? <path d={`M${x},${H - B} V${top_ + r} Q${x},${top_} ${x + r},${top_} H${x + bw - r} Q${x + bw},${top_} ${x + bw},${top_ + r} V${H - B} Z`} fill="#B76E79" opacity={hover == null || hover === i ? 1 : 0.55} /> : null}
              {i % every === 0 ? <text x={L + i * band + band / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="#7A6A6A">{d.label}</text> : null}
            </g>
          );
        })}
        <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="#CDBFB0" strokeWidth={1} />
      </svg>
      {h ? <div className="pointer-events-none absolute top-0 rounded-lg bg-ink px-2.5 py-1.5 text-xs text-white shadow" style={{ left: `${((L + hover! * band + band / 2) / W) * 100}%`, transform: "translateX(-50%)" }}>{h.label}: <strong>{tip(h.value)}</strong></div> : null}
    </figure>
  );
}
