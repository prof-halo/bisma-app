// Excel and PDF exports. The libraries load only when someone exports, so the app stays light.
export type ColType = "text" | "money" | "number" | "date";
export interface Col<T> { header: string; value: (r: T) => string | number | null | undefined; type?: ColType; width?: number }
export interface Table<T> { name: string; columns: Col<T>[]; rows: T[] }
export interface ExportMeta { title: string; subtitle?: string; business?: string; by?: string; summary?: [string, string][] }

const fmtMoney = (n: number) => new Intl.NumberFormat("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const stamp = () => new Date().toLocaleString("en-GB", { timeZone: "Africa/Accra", dateStyle: "medium", timeStyle: "short" });
const safe = (s: string) => s.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "report";

export async function exportExcel(meta: ExportMeta, tables: Table<any>[]) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const sheets = tables.map((t) => {
    const head = [
      [{ value: `${meta.business ?? "BISMA"} · ${meta.title}`, fontWeight: "bold" as const }],
      [{ value: [meta.subtitle, `Exported ${stamp()}${meta.by ? ` by ${meta.by}` : ""}`].filter(Boolean).join(" · ") }],
      [],
      t.columns.map((c) => ({ value: c.header, fontWeight: "bold" as const, backgroundColor: "#F3E3E5" })),
    ];
    const body = t.rows.map((r) => t.columns.map((c) => {
      const v = c.value(r);
      if (v == null || v === "") return null;
      if (c.type === "money" || c.type === "number") return { value: Number(v), type: Number, format: c.type === "money" ? "#,##0.00" : "#,##0.##" };
      return { value: String(v), type: String };
    }));
    const extra = t === tables[0] && meta.summary?.length ? [[], ...meta.summary.map(([k, v]) => [{ value: k, fontWeight: "bold" as const }, { value: v }])] : [];
    return { data: [...head, ...body, ...extra], sheet: t.name.slice(0, 31), columns: t.columns.map((c) => ({ width: c.width ?? (c.type === "text" || !c.type ? 28 : 14) })) };
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await writeXlsxFile(sheets.map((s) => ({ data: s.data, sheet: s.sheet, columns: s.columns, stickyRowsCount: 4 })) as any).toFile(`${safe(meta.title)}.xlsx`);
}

export async function exportPdf(meta: ExportMeta, tables: Table<any>[], landscape = false) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: landscape ? "landscape" : "portrait", unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  doc.setFillColor(183, 110, 121); doc.rect(0, 0, W, 6, "F");
  doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.setTextColor(60, 40, 40); doc.text(meta.business ?? "BISMA", 40, 40);
  doc.setFontSize(12); doc.text(meta.title, 40, 60);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(110, 100, 100);
  doc.text([meta.subtitle, `Exported ${stamp()}${meta.by ? ` by ${meta.by}` : ""}`].filter(Boolean).join("  ·  "), 40, 76);
  let y = 92;
  if (meta.summary?.length) {
    autoTable(doc, { startY: y, body: meta.summary, theme: "plain", styles: { fontSize: 9, cellPadding: 2 }, columnStyles: { 0: { fontStyle: "bold" }, 1: { halign: "right" } }, tableWidth: 300, margin: { left: 40 } });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
  }
  for (const t of tables) {
    if (tables.length > 1) { doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(60, 40, 40); doc.text(t.name, 40, y); y += 6; }
    autoTable(doc, {
      startY: y, margin: { left: 40, right: 40 },
      head: [t.columns.map((c) => c.header)],
      body: t.rows.map((r) => t.columns.map((c) => { const v = c.value(r); return v == null ? "" : c.type === "money" ? fmtMoney(Number(v)) : String(v); })),
      styles: { fontSize: 8.5, cellPadding: 4 }, headStyles: { fillColor: [183, 110, 121], textColor: 255 }, alternateRowStyles: { fillColor: [251, 246, 239] },
      columnStyles: Object.fromEntries(t.columns.map((c, i) => [i, { halign: c.type === "money" || c.type === "number" ? "right" : "left" }])),
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(150); doc.text(`Page ${i} of ${pages}`, W - 40, doc.internal.pageSize.getHeight() - 20, { align: "right" }); }
  doc.save(`${safe(meta.title)}.pdf`);
}
