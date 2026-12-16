import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, configured } from "./supabase";
import type { AppUser, BusinessInfo } from "./types";

interface AuthState {
  session: Session | null; user: AppUser | null; perms: Set<string>; business: BusinessInfo | null;
  loading: boolean; error: string | null;
  can: (perm: string) => boolean; isCeo: boolean; isAdmin: boolean; refresh: () => Promise<void>;
}
const Ctx = createContext<AuthState>(null as unknown as AuthState);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<AppUser | null>(null);
  const [perms, setPerms] = useState<Set<string>>(new Set());
  const [business, setBusiness] = useState<BusinessInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const lastUid = useRef<string | null>(null);

  const load = useCallback(async (s: Session | null, isSignIn = false) => {
    setSession(s); setError(null);
    supabase.rpc("get_business_info").then(({ data }) => { if (data) setBusiness(data as BusinessInfo); });
    if (!s) { setUser(null); setPerms(new Set()); setLoading(false); lastUid.current = null; return; }
    const [{ data: u, error: uErr }, { data: p }] = await Promise.all([
      supabase.from("users").select("*").eq("id", s.user.id).maybeSingle(),
      supabase.rpc("my_permissions"),
    ]);
    if (uErr) setError(uErr.message);
    else if (!u) setError("This login has no BISMA account. Ask the Administrator to set it up.");
    else if (!u.active) setError("Your account has been deactivated. Please contact the Administrator.");
    setUser(u && u.active ? (u as AppUser) : null);
    setPerms(new Set((p as string[] | null) ?? []));
    if (u?.active && (isSignIn || lastUid.current !== s.user.id)) {
      if (isSignIn) void supabase.rpc("record_login_event", { p_event: "sign_in", p_user_agent: navigator.userAgent });
      localStorage.setItem("bisma_last_name", u.full_name);
    }
    lastUid.current = s.user.id;
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!configured) { setLoading(false); setError("The app is not connected to its database yet (missing Supabase settings)."); return; }
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((ev, s) => {
      if (ev === "SIGNED_IN" || ev === "SIGNED_OUT" || ev === "USER_UPDATED") void load(s, ev === "SIGNED_IN" && lastUid.current !== s?.user.id);
      else if (ev === "TOKEN_REFRESHED") setSession(s);
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const can = useCallback((perm: string) => perms.has(perm), [perms]);
  const value: AuthState = {
    session, user, perms, business, loading, error, can, isCeo: user?.role_id === "admin" || user?.role_id === "ceo", isAdmin: user?.role_id === "admin",
    refresh: async () => load((await supabase.auth.getSession()).data.session),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useAuth = () => useContext(Ctx);

export async function signOut(reason: "sign_out" | "idle_timeout" = "sign_out") {
  try { await supabase.rpc("record_login_event", { p_event: reason, p_user_agent: navigator.userAgent }); } catch { /* ignore */ }
  sessionStorage.setItem("bisma_signed_out", reason);
  localStorage.removeItem(IDLE_KEY);
  await supabase.auth.signOut();
}

/** Automatic sign-out after a period without activity (minutes set in business settings). */
const IDLE_KEY = "bisma_last_activity";
export function IdleGuard() {
  const { session, business } = useAuth();
  const [warn, setWarn] = useState(false);
  const minutes = business?.session_idle_minutes ?? 30;
  useEffect(() => {
    if (!session) { setWarn(false); return; }
    const limit = minutes * 60_000;
    const mark = () => { localStorage.setItem(IDLE_KEY, String(Date.now())); setWarn(false); };
    const check = () => {
      const last = +(localStorage.getItem(IDLE_KEY) || Date.now());
      const idle = Date.now() - last;
      if (idle > limit) void signOut("idle_timeout");
      else setWarn(idle > limit - 60_000);
    };
    check(); mark();
    let lastWrite = 0;
    const touch = () => { const t = Date.now(); if (t - lastWrite > 10_000) { lastWrite = t; check(); mark(); } };
    const evs = ["pointerdown", "keydown", "touchstart", "scroll"];
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const onVis = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVis);
    const iv = window.setInterval(check, 5_000);
    return () => { evs.forEach((e) => window.removeEventListener(e, touch)); document.removeEventListener("visibilitychange", onVis); clearInterval(iv); };
  }, [session, minutes]);
  if (!warn) return null;
  return (
    <div role="alertdialog" className="fixed inset-x-3 top-3 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-sm text-white shadow-lg">
      <span className="flex-1">You'll be signed out in 1 minute because there's been no activity.</span>
      <button className="btn bg-white text-ink" onClick={() => localStorage.setItem(IDLE_KEY, String(Date.now()))}>Stay signed in</button>
    </div>
  );
}
