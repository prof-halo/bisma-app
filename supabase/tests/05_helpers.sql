-- Test helpers (only loaded in the local test database).
create schema if not exists tests;
create or replace function tests.as_user(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false);
  if p is null then execute 'set role anon'; else execute 'set role authenticated'; end if;
end $$;
create or replace function tests.as_admin() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claim.sub', '', false); end $$;
create or replace function tests.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'ok - %', msg; end $$;
grant usage on schema tests to anon, authenticated;
grant execute on all functions in schema tests to anon, authenticated;

-- fixed test users
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'ceo@test'), ('00000000-0000-0000-0000-0000000000e1', 'emp@staff.test');
insert into public.users (id, login_code, full_name, role_id) values
  ('00000000-0000-0000-0000-0000000000c1', 'CEO', 'Test Admin', 'admin'),
  ('00000000-0000-0000-0000-0000000000e1', 'EMP1', 'Test Employee', 'employee');
