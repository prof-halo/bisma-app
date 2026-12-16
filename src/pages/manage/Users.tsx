import { useCallback, useEffect, useMemo, useState } from "react";
import { adminCall, errMsg, supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { roleLabel, type AppUser, type PermRow } from "../../lib/types";
import { Alert, Confirm, Field, Modal, PageHeader, PasswordInput, Spinner, useToast } from "../../components/ui";
import { dateTime } from "../../lib/format";

export default function Users() {
  const { user: me } = useAuth();
  const { toast, toastNode } = useToast();
  const [rows, setRows] = useState<AppUser[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [sel, setSel] = useState<AppUser | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("users").select("*").order("role_id").order("full_name");
    if (error) setErr(errMsg(error)); else setRows(data as AppUser[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <>
      <PageHeader title="Users & permissions" subtitle="Each person has their own login. The Administrator controls the system; the CEO runs the business; employees see what you allow."
        actions={<button className="btn-primary" onClick={() => setCreating(true)}>+ New login</button>} />
      {err ? <Alert kind="error">{err}</Alert> : null}
      {!rows && !err ? <Spinner /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        {rows?.map((u) => (
          <button key={u.id} onClick={() => setSel(u)} className="card flex items-center gap-4 p-4 text-left transition hover:border-blush-300">
            <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full font-serif text-lg font-semibold ${u.role_id !== "employee" ? "bg-cocoa-500 text-white" : "bg-blush-100 text-blush-800"}`}>
              {u.full_name.split(" ").map((x) => x[0]).slice(0, 2).join("")}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{u.full_name}{u.id === me?.id ? <span className="ml-1 text-xs font-normal text-ink-faint">(you)</span> : null}</div>
              <div className="text-xs text-ink-soft">{roleLabel(u.role_id)} · {u.login_code}</div>
              <div className="text-xs text-ink-faint">Last sign-in: {dateTime(u.last_login_at)}</div>
            </div>
            <span className={`badge ${u.active ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{u.active ? "Active" : "Deactivated"}</span>
          </button>
        ))}
      </div>
      <CreateEmployee open={creating} onClose={() => setCreating(false)} onDone={(n) => { setCreating(false); toast(`${n} can now sign in`); void load(); }} />
      {sel ? <UserPanel u={sel} isMe={sel.id === me?.id} onClose={() => setSel(null)} onChanged={(m) => { toast(m); void load(); }} /> : null}
      {toastNode}
    </>
  );
}

function CreateEmployee({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (name: string) => void }) {
  const blank = { full_name: "", login_code: "", phone: "", password: "", role_id: "employee" };
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true);
    try { await adminCall("create_employee", { ...f, login_code: f.login_code.toUpperCase() }); onDone(f.full_name); setF(blank); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} title="New login" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Role"><select className="input" value={f.role_id} onChange={(e) => setF({ ...f, role_id: e.target.value })}><option value="employee">Employee</option><option value="ceo">CEO (business owner)</option></select></Field>
        <Field label="Full name"><input className="input" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} required minLength={2} /></Field>
        <Field label="Login ID" hint="What they type to sign in, e.g. EMP01 or CEO. Letters and numbers only.">
          <input className="input uppercase" value={f.login_code} onChange={(e) => setF({ ...f, login_code: e.target.value.replace(/[^A-Za-z0-9_-]/g, "") })} required minLength={2} maxLength={20} />
        </Field>
        <Field label="Phone (optional)"><input className="input" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Starting password" hint="At least 8 characters with letters and numbers. Ask them to change it after signing in.">
          <PasswordInput value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required minLength={8} autoComplete="new-password" />
        </Field>
        <p className="text-xs text-ink-soft">{f.role_id === "ceo" ? "The CEO sees and runs the whole business: stock, sales, income, expenses, profit, reports, approvals and the audit log. Only you, the Administrator, manage logins, permissions and settings." : <>New employees start with the standard employee permissions (sales, products, stock view, customers, orders). Cost prices and financial reports stay hidden unless you grant them.</>}</p>
        {err ? <Alert kind="error">{err}</Alert> : null}
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy}>{busy ? "Creating…" : "Create login"}</button></div>
      </form>
    </Modal>
  );
}

function UserPanel({ u, isMe, onClose, onChanged }: { u: AppUser; isMe: boolean; onClose: () => void; onChanged: (msg: string) => void }) {
  const [perms, setPerms] = useState<PermRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | "active">(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false);
  const ceo = u.role_id === "admin"; // the Administrator always holds every permission
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("user_permission_matrix", { p_user: u.id });
    if (error) setErr(errMsg(error)); else setPerms(data as PermRow[]);
  }, [u.id]);
  useEffect(() => { void load(); }, [load]);
  const groups = useMemo(() => {
    const g = new Map<string, PermRow[]>();
    perms?.forEach((p) => g.set(p.module, [...(g.get(p.module) ?? []), p]));
    return [...g.entries()];
  }, [perms]);

  async function toggle(p: PermRow) {
    setBusyKey(p.key); setErr(null);
    const { error } = await supabase.rpc("set_user_permission", { p_user: u.id, p_key: p.key, p_granted: !p.effective });
    setBusyKey(null);
    if (error) setErr(errMsg(error)); else { void load(); onChanged(`${p.label}: ${!p.effective ? "granted" : "removed"}`); }
  }
  async function setActive() {
    setBusy(true);
    try { await adminCall("set_active", { user_id: u.id, active: !u.active }); onChanged(`${u.full_name} ${u.active ? "deactivated" : "activated"}`); onClose(); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); setConfirm(null); }
  }
  async function resetPw(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try { await adminCall("reset_password", { user_id: u.id, password: pw }); setResetOpen(false); setPw(""); onChanged(`Password reset for ${u.full_name}`); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <Modal open title={u.full_name} onClose={onClose}>
      <div className="text-sm text-ink-soft">{roleLabel(u.role_id)} · Login ID <b>{u.login_code}</b>{u.phone ? ` · ${u.phone}` : ""}</div>
      {!isMe ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {!ceo ? <button className="btn-secondary" onClick={() => setResetOpen(!resetOpen)}>Reset password</button> : null}
          <button className={u.active ? "btn-danger" : "btn-primary"} onClick={() => setConfirm("active")}>{u.active ? "Deactivate" : "Activate"}</button>
        </div>
      ) : null}
      {resetOpen ? (
        <form onSubmit={resetPw} className="mt-4 space-y-3 rounded-2xl bg-cream-100 p-4">
          <Field label="New password" hint="Give it to them privately; they can change it in My profile."><PasswordInput value={pw} onChange={(e) => setPw(e.target.value)} required minLength={8} autoComplete="new-password" /></Field>
          <button className="btn-primary" disabled={busy}>Save new password</button>
        </form>
      ) : null}
      {err ? <div className="mt-3"><Alert kind="error">{err}</Alert></div> : null}
      <h3 className="mt-6 font-serif text-lg font-semibold">Permissions</h3>
      {ceo ? <p className="mt-1 text-sm text-ink-soft">The Administrator always has every permission.</p> : <p className="mt-1 text-sm text-ink-soft">Tap to grant or remove. Items marked <span className="badge bg-red-50 text-red-700">sensitive</span> show money, costs or admin data.</p>}
      {!perms ? <Spinner /> : (
        <div className="mt-3 space-y-4">
          {groups.map(([mod, list]) => (
            <div key={mod}>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-faint">{mod}</div>
              <div className="divide-y divide-cream-200 rounded-2xl border border-cream-300">
                {list.map((p) => (
                  <label key={p.key} className={`flex items-center gap-3 px-3 py-2.5 ${ceo ? "" : "cursor-pointer hover:bg-cream-50"}`}>
                    <input type="checkbox" className="h-5 w-5 accent-blush-600" checked={p.effective} disabled={ceo || busyKey === p.key} onChange={() => toggle(p)} />
                    <span className="min-w-0 flex-1">
                      <span className="text-sm font-medium">{p.label}</span>
                      {p.sensitive ? <span className="badge ml-2 bg-red-50 text-red-700">sensitive</span> : null}
                      {p.override !== null && !ceo ? <span className="badge ml-1 bg-blush-50 text-blush-800">{p.override ? "granted by Administrator" : "removed by Administrator"}</span> : null}
                      {p.description ? <span className="block text-xs text-ink-faint">{p.description}</span> : null}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <Confirm open={confirm === "active"} title={u.active ? `Deactivate ${u.full_name}?` : `Activate ${u.full_name}?`}
        message={u.active ? "They will be signed out and unable to sign in. Their records stay in the system." : "They will be able to sign in again with their existing password."}
        confirmLabel={u.active ? "Deactivate" : "Activate"} danger={u.active} busy={busy} onConfirm={setActive} onClose={() => setConfirm(null)} />
    </Modal>
  );
}
