-- 0008: separate Administrator and CEO.
--   * Administrator (new role 'admin'): full control of the system, as the old CEO role had. The first account made with
--     the setup code is the Administrator.
--   * CEO (role 'ceo'): the business owner's login. Sees and runs the whole business (stock, sales, income, expenses,
--     profit, reports, approvals, audit log) but does not manage user accounts, permissions or system settings.
--     The Administrator can still grant or remove any single permission for the CEO.

insert into public.roles (id, name, description, is_admin) values
  ('admin', 'Administrator', 'Full control: every module, user accounts, permissions and system settings.', true)
on conflict (id) do update set name = excluded.name, description = excluded.description, is_admin = true;

-- anyone who was the all-powerful CEO becomes Administrator (runs as the migration owner, so the user guard lets it through)
update public.users set role_id = 'admin' where role_id = 'ceo';

update public.roles set name = 'CEO', is_admin = false,
  description = 'Business owner: all business screens and reports. User accounts, permissions and system settings stay with the Administrator.'
where id = 'ceo';
delete from public.role_permissions where role_id = 'ceo';
insert into public.role_permissions (role_id, permission_key)
select 'ceo', key from public.permissions where key not in ('users.manage', 'permissions.manage', 'settings.manage');

-- is_admin(): system Administrator. is_ceo(): the business owner OR the Administrator (business decisions such as
-- reversing a payment, cancelling a purchase or setting a credit limit, which the old CEO role could do).
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users u join public.roles r on r.id = u.role_id where u.id = auth.uid() and u.active and r.is_admin)
$$;
create or replace function public.is_ceo() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users u join public.roles r on r.id = u.role_id where u.id = auth.uid() and u.active and (r.is_admin or r.id = 'ceo'))
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
drop policy role_permissions_write on public.role_permissions;
create policy role_permissions_write on public.role_permissions for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.guard_user_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;   -- service role / migrations
  if not public.has_perm('users.manage') then
    if new.id <> auth.uid() then raise exception 'Not allowed.' using errcode = '42501'; end if;
    if new.role_id is distinct from old.role_id or new.login_code is distinct from old.login_code
       or new.active is distinct from old.active or new.branch_id is distinct from old.branch_id then
      raise exception 'Only the Administrator can change roles, login IDs, branches or account status.' using errcode = '42501';
    end if;
  end if;
  if (new.role_id = 'admin' or old.role_id = 'admin') and new.role_id is distinct from old.role_id and not public.is_admin() then
    raise exception 'Only an Administrator can give or take away the Administrator role.' using errcode = '42501';
  end if;
  if new.id = auth.uid() and new.active is distinct from old.active then raise exception 'You cannot deactivate your own account.'; end if;
  if old.role_id = 'admin' and (new.role_id <> 'admin' or not new.active) and (select count(*) from public.users where role_id = 'admin' and active) <= 1 then
    raise exception 'There must always be at least one active Administrator.';
  end if;
  return new;
end $$;
revoke execute on function public.guard_user_update() from public, anon, authenticated;

create or replace function public.set_user_permission(p_user uuid, p_key text, p_granted boolean) returns void
language plpgsql security definer set search_path = public as $$
declare target public.users; is_role_default boolean;
begin
  if not public.has_perm('permissions.manage') then raise exception 'Only the Administrator can change permissions.' using errcode = '42501'; end if;
  select * into target from public.users where id = p_user;
  if target.id is null then raise exception 'User not found.'; end if;
  if (select is_admin from public.roles where id = target.role_id) then raise exception 'The Administrator always has every permission.'; end if;
  if not exists (select 1 from public.permissions where key = p_key) then raise exception 'Unknown permission %', p_key; end if;
  is_role_default := exists (select 1 from public.role_permissions where role_id = target.role_id and permission_key = p_key);
  if p_granted = is_role_default then
    delete from public.user_permissions where user_id = p_user and permission_key = p_key;
  else
    insert into public.user_permissions (user_id, permission_key, granted, changed_by)
    values (p_user, p_key, p_granted, auth.uid())
    on conflict (user_id, permission_key) do update set granted = excluded.granted, changed_by = excluded.changed_by, changed_at = now();
  end if;
  perform public.log_action(case when p_granted then 'permission.grant' else 'permission.revoke' end, 'users', p_user::text,
    format('%s %s "%s" for %s', public.current_user_name(), case when p_granted then 'granted' else 'revoked' end, p_key, target.full_name));
  perform public.notify_perm('users.manage', 'permission', 'Permissions changed for ' || target.full_name,
    format('%s: %s', p_key, case when p_granted then 'granted' else 'revoked' end), '/manage/users');
end $$;
