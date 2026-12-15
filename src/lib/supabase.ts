import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
export const configured = !!url && !!key;

export const supabase = createClient(url || "http://localhost:54321", key || "missing-key", {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export const STAFF_DOMAIN = (import.meta.env.VITE_STAFF_LOGIN_DOMAIN as string) || "staff.bisma.app";
/** Staff sign in with a Login ID (e.g. EMP01); it maps to a hidden email on the staff domain. */
export const staffEmail = (code: string) => `${code.trim().toLowerCase()}@${STAFF_DOMAIN}`;

/** Readable message from a Supabase / Postgres error. */
export function errMsg(e: unknown): string {
  if (!e) return "Something went wrong.";
  const m = (e as { message?: string }).message ?? String(e);
  if (/JWT|session/i.test(m) && /expired|invalid/i.test(m)) return "Your session has ended. Please sign in again.";
  if (/Failed to fetch|NetworkError/i.test(m)) return "No connection. Check your internet and try again.";
  return m;
}

/** Calls the admin-users server function and turns its error body into a readable message. */
export async function adminCall<T = unknown>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke("admin-users", { body: { action, ...payload } });
  if (error) {
    let msg = error.message;
    try { const ctx = (error as { context?: Response }).context; if (ctx) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* ignore */ }
    throw new Error(msg);
  }
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
  return data as T;
}
