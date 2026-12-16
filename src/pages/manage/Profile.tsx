import { roleLabel } from "../../lib/types";
import { useState } from "react";
import { useAuth } from "../../lib/auth";
import { errMsg, staffEmail, supabase } from "../../lib/supabase";
import { Alert, Field, PageHeader, PasswordInput, useToast } from "../../components/ui";

export default function Profile() {
  const { user, refresh, perms } = useAuth();
  const { toast, toastNode } = useToast();
  const [name, setName] = useState(user?.full_name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const { error } = await supabase.from("users").update({ full_name: name.trim(), phone: phone.trim() || null }).eq("id", user!.id);
    setBusy(false);
    if (error) toast(errMsg(error), "error"); else { toast("Profile saved"); void refresh(); }
  }
  async function changePassword(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    if (pw.next !== pw.confirm) { setErr("The new passwords do not match."); return; }
    if (pw.next.length < 8 || !/[A-Za-z]/.test(pw.next) || !/\d/.test(pw.next)) { setErr("Use at least 8 characters with letters and numbers."); return; }
    setBusy(true);
    const email = user!.email ?? staffEmail(user!.login_code);
    const { error: e1 } = await supabase.auth.signInWithPassword({ email, password: pw.current });
    if (e1) { setBusy(false); setErr("Your current password is wrong."); return; }
    const { error } = await supabase.auth.updateUser({ password: pw.next });
    setBusy(false);
    if (error) { setErr(errMsg(error)); return; }
    void supabase.rpc("record_login_event", { p_event: "password_changed", p_user_agent: navigator.userAgent });
    setPw({ current: "", next: "", confirm: "" }); toast("Password changed");
  }
  return (
    <>
      <PageHeader title="My profile" subtitle={`${roleLabel(user?.role_id ?? "employee")} · Login ID ${user?.login_code}${user?.email ? ` · ${user.email}` : ""}`} />
      <div className="grid gap-5 lg:grid-cols-2">
        <form onSubmit={saveProfile} className="card space-y-4 p-5">
          <h2 className="font-serif text-lg font-semibold">Details</h2>
          <Field label="Full name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} /></Field>
          <Field label="Phone"><input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <button className="btn-primary" disabled={busy}>Save</button>
        </form>
        <form onSubmit={changePassword} className="card space-y-4 p-5">
          <h2 className="font-serif text-lg font-semibold">Change password</h2>
          <Field label="Current password"><PasswordInput value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required autoComplete="current-password" /></Field>
          <Field label="New password"><PasswordInput value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required autoComplete="new-password" /></Field>
          <Field label="Confirm new password"><PasswordInput value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required autoComplete="new-password" /></Field>
          {err ? <Alert kind="error">{err}</Alert> : null}
          <button className="btn-primary" disabled={busy}>Change password</button>
        </form>
      </div>
      <div className="card mt-5 p-5">
        <h2 className="font-serif text-lg font-semibold">What I can do</h2>
        <div className="mt-3 flex flex-wrap gap-2">{[...perms].sort().map((p) => <span key={p} className="badge bg-blush-50 text-blush-800">{p}</span>)}</div>
      </div>
      {toastNode}
    </>
  );
}
