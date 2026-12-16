import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { adminCall, errMsg, supabase } from "../lib/supabase";
import { Alert, Field, PasswordInput } from "../components/ui";
import AuthShell from "./AuthShell";

/** One-time creation of the Administrator account, protected by the setup code given at installation. */
export default function Setup() {
  const nav = useNavigate();
  const [f, setF] = useState({ setup_code: "", full_name: "", email: "", password: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    if (f.password !== f.confirm) { setErr("The two passwords do not match."); return; }
    setBusy(true);
    try {
      await adminCall("bootstrap_ceo", { setup_code: f.setup_code, full_name: f.full_name, email: f.email, password: f.password });
      const { error } = await supabase.auth.signInWithPassword({ email: f.email.trim().toLowerCase(), password: f.password });
      if (error) throw error;
      nav("/manage", { replace: true });
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <AuthShell>
      <h1 className="font-serif text-2xl font-semibold">Create the Administrator account</h1>
      <p className="mt-1 text-sm text-ink-soft">This is done once. You need the setup code you were given.</p>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <Field label="Setup code"><input className="input uppercase tracking-widest" value={f.setup_code} onChange={set("setup_code")} required autoComplete="off" /></Field>
        <Field label="Your full name"><input className="input" value={f.full_name} onChange={set("full_name")} required autoComplete="name" /></Field>
        <Field label="Email" hint="You'll sign in with this and can reset your password by email."><input className="input" type="email" value={f.email} onChange={set("email")} required autoComplete="email" /></Field>
        <Field label="Password" hint="At least 8 characters, with letters and numbers."><PasswordInput value={f.password} onChange={set("password")} required minLength={8} autoComplete="new-password" /></Field>
        <Field label="Confirm password"><PasswordInput value={f.confirm} onChange={set("confirm")} required autoComplete="new-password" /></Field>
        {err ? <Alert kind="error">{err}</Alert> : null}
        <button className="btn-primary w-full py-3" disabled={busy}>{busy ? "Creating…" : "Create Administrator account"}</button>
      </form>
      <p className="mt-4 text-center text-xs"><Link to="/login" className="text-blush-700 underline">Back to sign in</Link></p>
    </AuthShell>
  );
}
