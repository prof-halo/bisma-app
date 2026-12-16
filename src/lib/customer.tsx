import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { createClient, type Session } from "@supabase/supabase-js";
import { configured } from "./supabase";

/**
 * Online-shop customer sign-in. It uses its own Supabase client with its own storage key, so a customer
 * session never mixes with a staff session on the same device (and the staff idle sign-out does not apply).
 * A customer login has no staff permissions in the database; it can only use the customer functions.
 */
export const shop = createClient(
  (import.meta.env.VITE_SUPABASE_URL as string) || "http://localhost:54321",
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string) || "missing-key",
  { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "bisma-customer-auth" } },
);

export const CUSTOMER_DOMAIN = (import.meta.env.VITE_CUSTOMER_LOGIN_DOMAIN as string) || "customers.bisma.app";
/** Same rule as public.phone_key() and the customer-accounts function: 024 123 4567 → 233241234567. */
export function phoneKey(p: string): string | null {
  let d = p.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10 && d.startsWith("0")) d = "233" + d.slice(1);
  else if (d.length === 9) d = "233" + d;
  else if (d.length === 13 && d.startsWith("0233")) d = d.slice(1);
  else if (d.length === 13 && d.startsWith("2330")) d = "233" + d.slice(4);
  return d.length >= 10 && d.length <= 15 ? d : null;
}

export interface Account { id: string; full_name: string; phone: string; email: string | null; address: string | null; landmark: string | null; created_at: string }

interface CustomerState {
  session: Session | null; account: Account | null; loading: boolean;
  signIn: (phone: string, password: string) => Promise<void>;
  signUp: (f: { full_name: string; phone: string; password: string; email?: string; address?: string; landmark?: string }) => Promise<void>;
  signOut: () => Promise<void>; refresh: () => Promise<void>;
}
const Ctx = createContext<CustomerState>(null as unknown as CustomerState);

export function CustomerProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async (s: Session | null) => {
    setSession(s);
    if (!s) { setAccount(null); setLoading(false); return; }
    const { data } = await shop.rpc("my_account");
    setAccount((data as Account | null) ?? null);
    setLoading(false);
  }, []);
  useEffect(() => {
    if (!configured) { setLoading(false); return; }
    shop.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = shop.auth.onAuthStateChange((ev, s) => {
      if (ev === "SIGNED_IN" || ev === "SIGNED_OUT" || ev === "USER_UPDATED") void load(s);
      else if (ev === "TOKEN_REFRESHED") setSession(s);
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const signIn = async (phone: string, password: string) => {
    const k = phoneKey(phone);
    if (!k) throw new Error("Enter the phone number you signed up with, e.g. 024 123 4567.");
    const { data, error } = await shop.auth.signInWithPassword({ email: `${k}@${CUSTOMER_DOMAIN}`, password });
    if (error) throw new Error(/invalid/i.test(error.message) ? "Wrong phone number or password." : error.message);
    const { data: acc } = await shop.rpc("my_account");
    if (!acc) { await shop.auth.signOut(); throw new Error("This account is not active. Please contact the shop."); }
    setAccount(acc as Account); setSession(data.session);
  };
  const signUp: CustomerState["signUp"] = async (f) => {
    const { data, error } = await shop.functions.invoke("customer-accounts", { body: { action: "signup", ...f } });
    if (error) {
      let msg = error.message;
      try { const ctx = (error as { context?: Response }).context; if (ctx) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* ignore */ }
      throw new Error(/Failed to fetch|NetworkError/i.test(msg) ? "No connection. Check your internet and try again." : msg);
    }
    if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
    await signIn(f.phone, f.password);
  };
  const value: CustomerState = {
    session, account, loading, signIn, signUp,
    signOut: async () => { await shop.auth.signOut(); setAccount(null); setSession(null); },
    refresh: async () => load((await shop.auth.getSession()).data.session),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useCustomer = () => useContext(Ctx);
