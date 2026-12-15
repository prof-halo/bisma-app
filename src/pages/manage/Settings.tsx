import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { errMsg, supabase } from "../../lib/supabase";
import type { Branch, Category } from "../../lib/types";
import { Alert, Field, Modal, PageHeader, Spinner, useToast } from "../../components/ui";

const TABS = [
  { id: "business", label: "Business details", perm: "settings.manage" },
  { id: "branches", label: "Branches", perm: "settings.manage" },
  { id: "categories", label: "Product categories", perm: "categories.manage" },
  { id: "expenses", label: "Expense categories", perm: "settings.manage" },
];

export default function Settings() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tabs = TABS.filter((t) => can(t.perm));
  const tab = tabs.find((t) => t.id === sp.get("tab"))?.id ?? tabs[0]?.id;
  const { toast, toastNode } = useToast();
  return (
    <>
      <PageHeader title="Settings" />
      <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setSp({ tab: t.id })} className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium ${tab === t.id ? "bg-blush-600 text-white" : "bg-white text-ink-soft ring-1 ring-cream-300"}`}>{t.label}</button>
        ))}
      </div>
      {tab === "business" ? <BusinessTab toast={toast} /> : null}
      {tab === "branches" ? <BranchesTab toast={toast} /> : null}
      {tab === "categories" ? <CategoriesTab toast={toast} /> : null}
      {tab === "expenses" ? <ExpenseCatsTab toast={toast} /> : null}
      {toastNode}
    </>
  );
}
type T = { toast: (m: string, k?: "ok" | "error") => void };

function BusinessTab({ toast }: T) {
  const { refresh } = useAuth();
  const [f, setF] = useState<Record<string, string | number | boolean> | null>(null);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { supabase.from("business_settings").select("*").eq("id", 1).single().then(({ data, error }) => { if (error) setErr(errMsg(error)); else setF(data); }); }, []);
  if (!f) return err ? <Alert kind="error">{err}</Alert> : <Spinner />;
  const s = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    const keys = ["business_name", "short_name", "tagline", "phone", "whatsapp", "email", "address", "receipt_footer", "critical_stock_ratio", "expiry_alert_days", "session_idle_minutes", "allow_pay_on_delivery", "default_delivery_fee", "momo_number", "momo_name", "bank_details", "order_hold_hours", "max_order_qty"];
    const { error: e1 } = await supabase.rpc("update_business_settings", { p: Object.fromEntries(keys.map((k) => [k, f![k]])) });
    const lim = f!.expense_approval_limit;
    const { error: e2 } = e1 ? { error: null } : await supabase.rpc("update_expense_settings", { p_limit: lim === "" || lim == null ? null : Number(lim) });
    const error = e1 ?? e2;
    setBusy(false);
    if (error) setErr(errMsg(error)); else { toast("Settings saved"); void refresh(); }
  }
  return (
    <form onSubmit={save} className="card grid gap-4 p-5 sm:grid-cols-2">
      <Field label="Business name"><input className="input" value={String(f.business_name ?? "")} onChange={s("business_name")} required /></Field>
      <Field label="Short name (on receipts)"><input className="input" value={String(f.short_name ?? "")} onChange={s("short_name")} required /></Field>
      <Field label="Tagline"><input className="input" value={String(f.tagline ?? "")} onChange={s("tagline")} /></Field>
      <Field label="Phone"><input className="input" type="tel" value={String(f.phone ?? "")} onChange={s("phone")} placeholder="024 000 0000" /></Field>
      <Field label="WhatsApp number" hint="With country code, e.g. +233 24 000 0000"><input className="input" type="tel" value={String(f.whatsapp ?? "")} onChange={s("whatsapp")} /></Field>
      <Field label="Email"><input className="input" type="email" value={String(f.email ?? "")} onChange={s("email")} /></Field>
      <div className="sm:col-span-2"><Field label="Shop address / landmark"><textarea className="input" rows={2} value={String(f.address ?? "")} onChange={s("address")} /></Field></div>
      <div className="sm:col-span-2"><Field label="Receipt footer message"><input className="input" value={String(f.receipt_footer ?? "")} onChange={s("receipt_footer")} /></Field></div>
      <Field label="Critical stock level" hint="Share of the minimum stock at which a product is 'critical' (0.5 = half)."><input className="input" type="number" step="0.05" min="0.05" max="0.95" value={String(f.critical_stock_ratio)} onChange={s("critical_stock_ratio")} /></Field>
      <Field label="Expiry warning (days before)"><input className="input" type="number" min="1" max="365" value={String(f.expiry_alert_days)} onChange={s("expiry_alert_days")} /></Field>
      <Field label="Sign out after inactivity (minutes)"><input className="input" type="number" min="5" max="240" value={String(f.session_idle_minutes)} onChange={s("session_idle_minutes")} /></Field>
      <Field label="Default delivery fee (GHS)"><input className="input" type="number" min="0" step="0.5" value={String(f.default_delivery_fee)} onChange={s("default_delivery_fee")} /></Field>
      <label className="flex items-center gap-3 sm:col-span-2"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={!!f.allow_pay_on_delivery} onChange={(e) => setF({ ...f, allow_pay_on_delivery: e.target.checked })} /><span className="text-sm">Allow payment on delivery for online orders</span></label>
      <Field label="Expenses above this need CEO approval (GH₵)" hint="Leave empty if staff expenses never need approval."><input className="input" type="number" min="0" step="1" value={f.expense_approval_limit == null ? "" : String(f.expense_approval_limit)} onChange={s("expense_approval_limit")} /></Field>
      <div className="sm:col-span-2 pt-2 font-semibold text-ink">Online shop payments</div>
      <Field label="Mobile Money number customers pay to"><input className="input" value={String(f.momo_number ?? "")} onChange={s("momo_number")} /></Field>
      <Field label="Name on the MoMo account"><input className="input" value={String(f.momo_name ?? "")} onChange={s("momo_name")} /></Field>
      <div className="sm:col-span-2"><Field label="Bank transfer details (optional)" hint="Bank, branch, account name and number, as customers should see them."><textarea className="input" rows={3} value={String(f.bank_details ?? "")} onChange={s("bank_details")} /></Field></div>
      <Field label="Hold stock for unpaid website orders (hours)" hint="Unconfirmed, unpaid orders are cancelled after this and the stock is released."><input className="input" type="number" min="1" max="336" value={String(f.order_hold_hours ?? 48)} onChange={s("order_hold_hours")} /></Field>
      <Field label="Most of one item a customer can order online"><input className="input" type="number" min="1" max="1000" value={String(f.max_order_qty ?? 20)} onChange={s("max_order_qty")} /></Field>
      {err ? <div className="sm:col-span-2"><Alert kind="error">{err}</Alert></div> : null}
      <div className="sm:col-span-2"><button className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save settings"}</button></div>
    </form>
  );
}

function BranchesTab({ toast }: T) {
  const [rows, setRows] = useState<Branch[] | null>(null);
  const [edit, setEdit] = useState<Partial<Branch> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => supabase.from("branches").select("*").order("is_main", { ascending: false }).order("name").then(({ data }) => setRows(data as Branch[])), []);
  useEffect(() => { void load(); }, [load]);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    const b = { code: (edit!.code ?? "").toUpperCase(), name: edit!.name, address: edit!.address || null, phone: edit!.phone || null, active: edit!.active ?? true };
    const { error } = edit!.id ? await supabase.from("branches").update(b).eq("id", edit!.id) : await supabase.from("branches").insert(b);
    if (error) setErr(errMsg(error)); else { setEdit(null); toast("Branch saved"); void load(); }
  }
  return (
    <>
      <p className="mb-3 text-sm text-ink-soft">BISMA runs one shop today. Every sale, purchase and stock record already carries a branch, so more shops can be added later.</p>
      {!rows ? <Spinner /> : (
        <div className="space-y-2">
          {rows.map((b) => (
            <div key={b.id} className="card flex items-center gap-3 p-4">
              <div className="flex-1"><div className="font-semibold">{b.name} {b.is_main ? <span className="badge ml-1 bg-blush-100 text-blush-800">main</span> : null}</div><div className="text-xs text-ink-soft">{b.code}{b.address ? ` · ${b.address}` : ""}</div></div>
              {!b.active ? <span className="badge bg-red-50 text-red-700">inactive</span> : null}
              <button className="btn-secondary" onClick={() => setEdit(b)}>Edit</button>
            </div>
          ))}
        </div>
      )}
      <button className="btn-secondary mt-3" onClick={() => setEdit({ active: true })}>+ Add branch</button>
      <Modal open={!!edit} title={edit?.id ? "Edit branch" : "New branch"} onClose={() => setEdit(null)}>
        {edit ? <form onSubmit={save} className="space-y-4">
          <Field label="Branch code" hint="Short code, e.g. MAIN or KSI"><input className="input uppercase" value={edit.code ?? ""} onChange={(e) => setEdit({ ...edit, code: e.target.value })} required /></Field>
          <Field label="Name"><input className="input" value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></Field>
          <Field label="Address"><input className="input" value={edit.address ?? ""} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></Field>
          <Field label="Phone"><input className="input" value={edit.phone ?? ""} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
          {!edit.is_main ? <label className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={edit.active ?? true} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Active</label> : null}
          {err ? <Alert kind="error">{err}</Alert> : null}
          <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary">Save</button></div>
        </form> : null}
      </Modal>
    </>
  );
}

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

function CategoriesTab({ toast }: T) {
  const [rows, setRows] = useState<Category[] | null>(null);
  const [edit, setEdit] = useState<Partial<Category> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => supabase.from("product_categories").select("*").order("sort_order").order("name").then(({ data }) => setRows(data as Category[])), []);
  useEffect(() => { void load(); }, [load]);
  const parents = rows?.filter((r) => !r.parent_id) ?? [];
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    const name = (edit!.name ?? "").trim();
    const parent = rows?.find((r) => r.id === edit!.parent_id);
    const c = { name, parent_id: edit!.parent_id || null, description: edit!.description || null, active: edit!.active ?? true, show_online: edit!.show_online ?? true, sort_order: Number(edit!.sort_order ?? 100),
      slug: edit!.slug || slugify((parent ? parent.slug + "-" : "") + name) };
    const { error } = edit!.id ? await supabase.from("product_categories").update(c).eq("id", edit!.id) : await supabase.from("product_categories").insert(c);
    if (error) setErr(/duplicate|unique/i.test(error.message) ? "A category with that name already exists here." : errMsg(error)); else { setEdit(null); toast("Category saved"); void load(); }
  }
  return (
    <>
      <div className="mb-3 flex justify-between gap-3"><p className="text-sm text-ink-soft">Categories group products in the shop and on the website. Deactivate instead of deleting so past records keep their category.</p>
        <button className="btn-primary shrink-0" onClick={() => setEdit({ active: true, show_online: true, sort_order: 100 })}>+ Category</button></div>
      {!rows ? <Spinner /> : (
        <div className="divide-y divide-cream-200 rounded-2xl border border-cream-300 bg-white">
          {parents.map((p) => (
            <div key={p.id}>
              <CatRow c={p} onEdit={() => setEdit(p)} onSub={() => setEdit({ parent_id: p.id, active: true, show_online: true, sort_order: 100 })} />
              {rows.filter((r) => r.parent_id === p.id).map((s) => <CatRow key={s.id} c={s} sub onEdit={() => setEdit(s)} />)}
            </div>
          ))}
        </div>
      )}
      <Modal open={!!edit} title={edit?.id ? "Edit category" : edit?.parent_id ? "New subcategory" : "New category"} onClose={() => setEdit(null)}>
        {edit ? <form onSubmit={save} className="space-y-4">
          <Field label="Name"><input className="input" value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required minLength={2} /></Field>
          <Field label="Parent category">
            <select className="input" value={edit.parent_id ?? ""} onChange={(e) => setEdit({ ...edit, parent_id: e.target.value || null })}>
              <option value="">— none (main category) —</option>
              {parents.filter((p) => p.id !== edit.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Description (shown on the website)"><textarea className="input" rows={2} value={edit.description ?? ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          <Field label="Order" hint="Lower numbers show first."><input className="input" type="number" value={edit.sort_order ?? 100} onChange={(e) => setEdit({ ...edit, sort_order: Number(e.target.value) })} /></Field>
          <label className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={edit.active ?? true} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Active</label>
          <label className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5 accent-blush-600" checked={edit.show_online ?? true} onChange={(e) => setEdit({ ...edit, show_online: e.target.checked })} /> Show on the online shop</label>
          {err ? <Alert kind="error">{err}</Alert> : null}
          <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary">Save</button></div>
        </form> : null}
      </Modal>
    </>
  );
}
function CatRow({ c, sub, onEdit, onSub }: { c: Category; sub?: boolean; onEdit: () => void; onSub?: () => void }) {
  return (
    <div className={`flex items-center gap-2 px-4 py-3 ${sub ? "bg-cream-50 pl-10" : ""}`}>
      <div className={`flex-1 ${c.active ? "" : "text-ink-faint line-through"}`}><span className={sub ? "text-sm" : "font-medium"}>{sub ? "↳ " : ""}{c.name}</span>
        {!c.show_online && c.active ? <span className="badge ml-2 bg-cream-200 text-ink-soft">not online</span> : null}</div>
      {onSub ? <button className="btn-ghost px-2 text-xs" onClick={onSub}>+ Sub</button> : null}
      <button className="btn-ghost px-2 text-xs" onClick={onEdit}>Edit</button>
    </div>
  );
}

function ExpenseCatsTab({ toast }: T) {
  const [rows, setRows] = useState<{ id: string; name: string; active: boolean; sort_order: number }[] | null>(null);
  const [name, setName] = useState(""); const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => supabase.from("expense_categories").select("*").order("sort_order").then(({ data }) => setRows(data)), []);
  useEffect(() => { void load(); }, [load]);
  async function add(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    const { error } = await supabase.from("expense_categories").insert({ name: name.trim(), sort_order: (rows?.length ?? 0) + 1 });
    if (error) setErr(errMsg(error)); else { setName(""); toast("Expense category added"); void load(); }
  }
  async function toggle(id: string, active: boolean) {
    const { error } = await supabase.from("expense_categories").update({ active }).eq("id", id);
    if (error) toast(errMsg(error), "error"); else void load();
  }
  return (
    <div className="card p-5">
      {!rows ? <Spinner /> : (
        <ul className="divide-y divide-cream-200">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2.5">
              <span className={`flex-1 text-sm ${r.active ? "" : "text-ink-faint line-through"}`}>{r.name}</span>
              <button className="btn-ghost px-2 text-xs" onClick={() => toggle(r.id, !r.active)}>{r.active ? "Deactivate" : "Activate"}</button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="mt-4 flex gap-2"><input className="input" placeholder="New expense category" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} /><button className="btn-primary">Add</button></form>
      {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
    </div>
  );
}
