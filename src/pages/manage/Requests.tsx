import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase, errMsg } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { useQuery } from "../../lib/useData";
import { dateTime } from "../../lib/format";
import { Alert, Empty, Field, Modal, PageHeader, Spinner, useToast } from "../../components/ui";

interface Req {
  id: string; request_no: string; account_id: string; customer_id: string | null; customer_name: string; phone: string; product_id: string | null; item: string; details: string | null;
  qty: number; status: string; response: string | null; staff_note: string | null; handled_by_name: string | null; created_at: string; updated_at: string;
}
const STATUSES: [string, string][] = [["new", "New"], ["looking", "Looking for it"], ["available", "Available"], ["fulfilled", "Done"], ["unavailable", "Not available"], ["cancelled", "Cancelled"]];
const label = (s: string) => STATUSES.find((x) => x[0] === s)?.[1] ?? s;
const TABS: [string, string, string[]][] = [["open", "Open", ["new", "looking", "available"]], ["closed", "Closed", ["fulfilled", "unavailable", "cancelled"]]];
const tone = (s: string) => ({ new: "bg-blush-600 text-white", looking: "bg-amber-100 text-amber-900", available: "bg-emerald-100 text-emerald-900" } as Record<string, string>)[s] ?? "bg-cream-200 text-ink-soft";
const wa = (phone: string, text: string) => `https://wa.me/${phone.replace(/\D/g, "").replace(/^0/, "233")}?text=${encodeURIComponent(text)}`;

export default function Requests() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") ?? "open"; const q = sp.get("q") ?? "";
  const statuses = TABS.find((t) => t[0] === tab)?.[2] ?? TABS[0][2];
  const counts = useQuery(() => supabase.rpc("item_request_counts"), []);
  const list = useQuery(() => {
    let r = supabase.from("item_requests").select("*").in("status", statuses).order("created_at", { ascending: tab === "open" }).limit(300);
    if (q.trim()) r = r.or(`request_no.ilike.%${q.trim()}%,customer_name.ilike.%${q.trim()}%,phone.ilike.%${q.trim()}%,item.ilike.%${q.trim()}%`);
    return r;
  }, [tab, q]);
  const [open, setOpen] = useState<Req | null>(null);
  const { toast, toastNode } = useToast();
  const c = (counts.data ?? {}) as Record<string, number>;
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const rows = (list.data ?? []) as Req[];
  return (
    <div>
      <PageHeader title="Item requests" subtitle="Items customers asked for on the online shop (out of stock or not sold yet)" actions={<Link to="/manage/orders" className="btn-secondary">Orders</Link>} />
      <div className="mb-3 flex flex-wrap gap-2">{TABS.map(([k, l, ss]) => { const n = ss.reduce((a, s) => a + (c[s] ?? 0), 0); return <button key={k} onClick={() => set("tab", k === "open" ? "" : k)} className={`rounded-full px-4 py-2 text-sm font-medium ${tab === k ? "bg-blush-600 text-white" : "bg-white text-ink-soft ring-1 ring-cream-300"}`}>{l}{n ? ` (${n})` : ""}</button>; })}</div>
      <input className="input mb-4 max-w-xs" type="search" placeholder="Request no, name, phone or item" value={q} onChange={(e) => set("q", e.target.value)} />
      {list.loading ? <Spinner /> : list.error ? <Alert kind="error">{list.error}</Alert> : !rows.length ? <Empty title={tab === "open" ? "No open requests" : "No closed requests"}>When a signed-in customer asks for an item, it appears here and you get a notification.</Empty> : (
        <div className="card divide-y divide-cream-200">
          {rows.map((r) => (
            <button key={r.id} onClick={() => setOpen(r)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 p-3 text-left hover:bg-cream-50">
              <div className="w-24 font-mono text-sm font-semibold">{r.request_no}</div>
              <div className="min-w-0 flex-1"><div className="font-medium">{r.qty} × {r.item}</div><div className="text-xs text-ink-soft">{r.customer_name} · {r.phone} · {dateTime(r.created_at)}</div></div>
              <span className={`badge ${tone(r.status)}`}>{label(r.status)}</span>
            </button>
          ))}
        </div>
      )}
      {open ? <RequestModal r={open} canEdit={can("orders.manage")} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); toast("Request updated"); void list.reload(); void counts.reload(); }} /> : null}
      {toastNode}
    </div>
  );
}

function RequestModal({ r, canEdit, onClose, onSaved }: { r: Req; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ status: r.status === "new" ? "looking" : r.status, response: r.response ?? "", staff_note: r.staff_note ?? "" });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    const { error } = await supabase.rpc("update_item_request", { p_id: r.id, p_status: f.status, p_response: f.response, p_staff_note: f.staff_note });
    setBusy(false);
    if (error) setErr(errMsg(error)); else onSaved();
  }
  return (
    <Modal open title={`Request ${r.request_no}`} onClose={onClose}>
      <div className="space-y-1 text-sm">
        <div className="text-base font-semibold">{r.qty} × {r.item}</div>
        {r.details ? <p className="whitespace-pre-line text-ink-soft">{r.details}</p> : null}
        <p>{r.customer_name} · <a className="underline" href={`tel:${r.phone}`}>{r.phone}</a> · <a className="underline" target="_blank" rel="noreferrer" href={wa(r.phone, `Hello ${r.customer_name.split(" ")[0]}, about your request ${r.request_no} for ${r.item}: `)}>WhatsApp</a></p>
        <p className="text-xs text-ink-faint">Asked {dateTime(r.created_at)}{r.handled_by_name ? ` · last updated by ${r.handled_by_name} ${dateTime(r.updated_at)}` : ""}</p>
        <div className="flex gap-3 pt-1">
          {r.product_id ? <Link className="text-blush-700 underline" to={`/manage/products/${r.product_id}`}>Open product</Link> : null}
          {r.customer_id ? <Link className="text-blush-700 underline" to={`/manage/customers/${r.customer_id}`}>Open customer</Link> : null}
        </div>
      </div>
      {canEdit ? <form onSubmit={save} className="mt-4 space-y-3">
        <Field label="Status"><select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Reply to the customer" hint="The customer sees this in their account."><textarea className="input" rows={3} maxLength={1000} placeholder="e.g. We have it now at GHS 850. You can order it on the shop." value={f.response} onChange={(e) => setF({ ...f, response: e.target.value })} /></Field>
        <Field label="Staff note (not shown to the customer)"><textarea className="input" rows={2} maxLength={1000} value={f.staff_note} onChange={(e) => setF({ ...f, staff_note: e.target.value })} /></Field>
        {err ? <Alert kind="error">{err}</Alert> : null}
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Close</button><button className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button></div>
      </form> : <div className="mt-4 space-y-2 text-sm">{r.response ? <p><span className="font-medium">Reply:</span> {r.response}</p> : null}<p className="text-ink-soft">Status: {label(r.status)}</p></div>}
    </Modal>
  );
}
