import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { errMsg, supabase } from "../lib/supabase";
import { Alert, Field, PasswordInput } from "../components/ui";
import { useAuth } from "../lib/auth";
import AuthShell from "./AuthShell";

/** Opened from the reset-password email link (Supabase signs the user in with a recovery session). */
export default function ResetPassword() {
  const { session } = useAuth();
  const nav = useNavigate();
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    if (pw !== pw2) { setErr("The two passwords do not match."); return; }
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) { setErr("Use at least 8 characters with letters and numbers."); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) { setErr(errMsg(error)); return; }
    void supabase.rpc("record_login_event", { p_event: "password_changed", p_user_agent: navigator.userAgent });
    nav("/manage", { replace: true });
  }
  return (
    <AuthShell>
      <h1 className="font-serif text-2xl font-semibold">Choose a new password</h1>
      {!session ? <div className="mt-4"><Alert kind="warn">This reset link has expired or was already used. Request a new one.</Alert></div> : (
        <form onSubmit={submit} className="mt-5 space-y-4">
          <Field label="New password"><PasswordInput value={pw} onChange={(e) => setPw(e.target.value)} required autoComplete="new-password" /></Field>
          <Field label="Confirm new password"><PasswordInput value={pw2} onChange={(e) => setPw2(e.target.value)} required autoComplete="new-password" /></Field>
          {err ? <Alert kind="error">{err}</Alert> : null}
          <button className="btn-primary w-full py-3" disabled={busy}>{busy ? "Saving…" : "Save password"}</button>
        </form>
      )}
    </AuthShell>
  );
}
