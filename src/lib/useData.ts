import { useCallback, useEffect, useState } from "react";
import { errMsg } from "./supabase";

/** Runs a Supabase query and keeps data / error / loading state with a reload(). */
export function useQuery<T>(fn: () => PromiseLike<{ data: T | null; error: unknown }>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  const reload = useCallback(async () => {
    setLoading(true);
    const { data, error } = await run();
    if (error) setError(errMsg(error)); else { setError(null); setData(data); }
    setLoading(false);
  }, [run]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}
