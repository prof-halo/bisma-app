import { useState } from "react";
import { Link } from "react-router-dom";
import { errMsg, supabase } from "../lib/supabase";
import { Alert, Field } from "../components/ui";
import AuthShell from "./AuthShell";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: `${location.origin}/reset-password` });
    setBusy(false);
    if (error) setErr(errMsg(error)); else setSent(true);
  }
  return (
    <AuthShell>
      <h1 className="font-serif text-2xl font-semibold">Reset password</h1>
      <p className="mt-1 text-sm text-ink-soft">For accounts that sign in with an email (the Administrator). Staff and CEO passwords are reset by the Administrator.</p>
      {sent ? <div className="mt-5"><Alert kind="ok">If that email has an account, a reset link is on its way. Open it on this device.</Alert></div> : (
        <form onSubmit={submit} className="mt-5 space-y-4">
          <Field label="Email"><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
          {err ? <Alert kind="error">{err}</Alert> : null}
          <button className="btn-primary w-full py-3" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</button>
        </form>
      )}
      <p className="mt-4 text-center text-xs"><Link to="/login" className="text-blush-700 underline">Back to sign in</Link></p>
    </AuthShell>
  );
}
