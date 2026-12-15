import { useState } from "react";
import { errMsg, supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import type { InventoryItem } from "../lib/types";
import { Alert, Field, Modal } from "./ui";
import { num } from "../lib/format";

const KINDS = [
  { id: "count", label: "Stock count (set to counted number)" },
  { id: "increase", label: "Found / extra units (increase)" },
  { id: "decrease", label: "Missing / lost units (decrease)" },
  { id: "damage", label: "Damaged (move to damaged stock)" },
  { id: "expired", label: "Expired (remove)" },
  { id: "write_off_damaged", label: "Throw away damaged stock" },
];

export function AdjustStock({ item, onClose, onDone }: { item: InventoryItem; onClose: () => void; onDone: (msg: string) => void }) {
  const { can } = useAuth();
  const [kind, setKind] = useState("count");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const direct = can("inventory.adjust");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true);
    const { data, error } = await supabase.rpc("request_stock_adjustment", { p_variant: item.variant_id, p_kind: kind, p_qty: Number(qty), p_reason: reason });
    setBusy(false);
    if (error) { setErr(errMsg(error)); return; }
    onDone((data as { status: string }).status === "approved" ? "Stock updated" : "Sent to the CEO for approval");
  }
  return (
    <Modal open title="Adjust stock" onClose={onClose}>
      <div className="mb-4 rounded-2xl bg-cream-100 p-3 text-sm">
        <div className="font-semibold">{item.product_name}{item.is_default ? "" : ` · ${item.variant_name}`}</div>
        <div className="text-ink-soft">On shelf {num(item.on_hand)} · reserved {num(item.reserved)} · damaged {num(item.damaged)}</div>
      </div>
      <form onSubmit={submit} className="space-y-4">
        <Field label="What happened?"><select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></Field>
        <Field label={kind === "count" ? "Units counted on the shelf" : "Number of units"}><input className="input" type="number" inputMode="numeric" min={kind === "count" ? 0 : 1} step="1" value={qty} onChange={(e) => setQty(e.target.value)} required /></Field>
        <Field label="Reason" hint="Required. It is kept permanently in the stock ledger."><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
        {!direct ? <Alert kind="info">The CEO must approve this before stock changes.</Alert> : null}
        {err ? <Alert kind="error">{err}</Alert> : null}
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy}>{busy ? "Saving…" : direct ? "Save adjustment" : "Send for approval"}</button></div>
      </form>
    </Modal>
  );
}
