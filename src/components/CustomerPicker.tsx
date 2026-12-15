import { useEffect, useState } from "react";
import { errMsg, supabase } from "../lib/supabase";
import { Alert, Field } from "./ui";

export interface CustomerLite { id: string; name: string; phone: string | null; customer_no: string }

/** Search customers by name or phone, or add a new one on the spot. */
export function CustomerPicker({ value, onChange }: { value: CustomerLite | null; onChange: (c: CustomerLite | null) => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<CustomerLite[]>([]);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: "", phone: "" });
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setRows([]); return; }
    const t = setTimeout(() => {
      const s = q.trim().replace(/[%,()]/g, "");
      supabase.from("customers").select("id, name, phone, customer_no").eq("active", true).or(`name.ilike.%${s}%,phone.ilike.%${s}%`).limit(8).then(({ data }) => setRows((data as CustomerLite[]) ?? []));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  async function add() {
    setErr(null);
    const { data, error } = await supabase.rpc("upsert_customer", { p: f });
    if (error) { setErr(errMsg(error)); return; }
    onChange(data as CustomerLite); setAdding(false); setF({ name: "", phone: "" });
  }
  if (value) return (
    <div className="flex items-center justify-between rounded-xl border border-blush-200 bg-blush-50 px-3 py-2.5 text-sm">
      <span><b>{value.name}</b>{value.phone ? ` · ${value.phone}` : ""}</span>
      <button type="button" className="text-blush-700 underline" onClick={() => onChange(null)}>Change</button>
    </div>
  );
  if (adding) return (
    <div className="space-y-3 rounded-xl border border-cream-300 p-3">
      <Field label="Customer name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Phone"><input className="input" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      {err ? <Alert kind="error">{err}</Alert> : null}
      <div className="flex gap-2"><button type="button" className="btn-secondary" onClick={() => setAdding(false)}>Cancel</button><button type="button" className="btn-primary" onClick={add} disabled={f.name.trim().length < 2}>Save customer</button></div>
    </div>
  );
  return (
    <div>
      <input className="input" placeholder="Search customer by name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
      {rows.length ? <div className="mt-1 divide-y divide-cream-200 rounded-xl border border-cream-300 bg-white">{rows.map((c) => (
        <button type="button" key={c.id} className="block w-full px-3 py-2 text-left text-sm hover:bg-cream-50" onClick={() => { onChange(c); setQ(""); }}><b>{c.name}</b> <span className="text-ink-faint">{c.phone ?? ""}</span></button>))}</div> : null}
      <button type="button" className="mt-2 text-sm text-blush-700 underline" onClick={() => { setAdding(true); setF({ name: /\d{5,}/.test(q) ? "" : q, phone: /\d{5,}/.test(q) ? q : "" }); }}>+ New customer</button>
    </div>
  );
}
