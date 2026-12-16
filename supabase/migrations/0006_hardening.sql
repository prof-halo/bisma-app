-- 0006: hardening from the Supabase security advisor.
-- Pin search_path on the small helper functions and stop signed-in users
-- from calling trigger functions directly through the API (triggers still fire).
alter function public.clean_method(text) set search_path = public;
alter function public.clean_sku(text) set search_path = public;
alter function public.touch_updated_at() set search_path = public;
alter function public.block_change() set search_path = public;
alter function public.block_delete() set search_path = public;
alter function public.accra_date(timestamptz) set search_path = public;
revoke execute on function public.audit_trigger(), public.guard_user_update(), public.track_price_change(),
  public.touch_updated_at(), public.block_change(), public.block_delete() from public, anon, authenticated;
