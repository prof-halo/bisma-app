import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { adminCall, errMsg, staffEmail, supabase } from "../lib/supabase";
import { Alert, PasswordInput } from "../components/ui";
import { signOut } from "../lib/auth";
import AuthShell from "./AuthShell";
import { Icon } from "../components/Icon";
import { APK_URL, WINDOWS_URL, isAndroidApp, isDesktopApp, isInstalledWebApp } from "../lib/install";

export default function Login({ notice }: { notice?: string | null }) {
  const [id, setId] = useState(() => localStorage.getItem("bisma_last_id") || "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [needsCeo, setNeedsCeo] = useState(false);
  const [out] = useState(() => { const r = sessionStorage.getItem("bisma_signed_out"); sessionStorage.removeItem("bisma_signed_out"); return r; });
  const isEmail = id.includes("@");

  useEffect(() => { adminCall<{ needsCeo: boolean }>("bootstrap_status").then((r) => setNeedsCeo(r.needsCeo)).catch(() => {}); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true);
    const email = isEmail ? id.trim().toLowerCase() : staffEmail(id);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      setErr(/invalid/i.test(error.message) ? "Login ID/email or password is wrong." : /banned/i.test(error.message) ? "This account has been deactivated. Contact the Administrator." : errMsg(error));
      return;
    }
    localStorage.setItem("bisma_last_id", isEmail ? id.trim() : id.trim().toUpperCase());
  }

  const first = (localStorage.getItem("bisma_last_name") || "").split(" ")[0];
  return (
    <AuthShell>
      <h1 className="font-serif text-2xl font-semibold">{first && id ? `Welcome back, ${first}` : "Sign in"}</h1>
      <p className="mt-1 text-sm text-ink-soft">Staff and the CEO use their Login ID. The Administrator uses their email.</p>
      <div className="mt-4 space-y-3">
        {out === "idle_timeout" ? <Alert kind="warn">You were signed out after a period without activity.</Alert> : null}
        {out === "sign_out" ? <Alert kind="ok">You have signed out.</Alert> : null}
        {notice ? <Alert kind="error">{notice} <button className="underline" onClick={() => signOut()}>Sign out</button></Alert> : null}
        {needsCeo ? <Alert>First-time setup: <Link className="font-semibold underline" to="/setup">create the Administrator account</Link>.</Alert> : null}
      </div>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <label className="block"><span className="label">Login ID or email</span>
          <input className="input" value={id} onChange={(e) => setId(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" placeholder="e.g. EMP01 or you@email.com" required />
        </label>
        <label className="block"><span className="label">Password</span>
          <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {err ? <Alert kind="error">{err}</Alert> : null}
        <button className="btn-primary w-full py-3 text-base" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
      <p className="mt-5 text-center text-xs text-ink-soft">
        Forgot your password? Administrator: <Link to="/forgot-password" className="font-medium text-blush-700 underline">reset by email</Link>. Everyone else: ask the Administrator.
      </p>
      {isAndroidApp() || isDesktopApp() || isInstalledWebApp() ? null : (
        <div className="mt-5 border-t border-cream-300 pt-4">
          <p className="text-center text-sm font-semibold text-ink">Get the BISMA app</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a className="btn-secondary px-2" href={APK_URL}><Icon name="phone" className="h-4 w-4" /> Android</a>
            <a className="btn-secondary px-2" href={WINDOWS_URL}><Icon name="download" className="h-4 w-4" /> Windows</a>
          </div>
          <p className="mt-2 text-center text-xs text-ink-soft">
            iPhone, Mac and install help: <Link to="/app" className="font-medium text-blush-700 underline">all download options</Link>
          </p>
        </div>
      )}
    </AuthShell>
  );
}
