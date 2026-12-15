import { useState } from "react";
import { useAuth } from "../lib/auth";
import { exportExcel, exportPdf, type ExportMeta, type Table } from "../lib/exports";

/** Excel / PDF buttons. Shown only to people with the reports.export permission. */
export function ExportButtons({ build, landscape }: { build: () => { meta: ExportMeta; tables: Table<any>[] } | null; landscape?: boolean }) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const { can, business, user } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  if (!can("reports.export")) return null;
  async function run(kind: "xlsx" | "pdf") {
    const b = build(); if (!b) return;
    const meta = { business: business?.business_name, by: user?.full_name, ...b.meta };
    setBusy(kind);
    try { if (kind === "xlsx") await exportExcel(meta, b.tables); else await exportPdf(meta, b.tables, landscape); } finally { setBusy(null); }
  }
  return (
    <div className="flex gap-2">
      <button className="btn-secondary px-3 py-1.5 text-sm" disabled={!!busy} onClick={() => void run("xlsx")}>{busy === "xlsx" ? "Preparing…" : "Excel"}</button>
      <button className="btn-secondary px-3 py-1.5 text-sm" disabled={!!busy} onClick={() => void run("pdf")}>{busy === "pdf" ? "Preparing…" : "PDF"}</button>
    </div>
  );
}
