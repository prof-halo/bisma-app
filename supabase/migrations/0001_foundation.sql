-- BISMA Management System — Phase 1: foundation.
-- Branches, settings, users, roles, permissions, audit trail, login activity, notifications, categories.
-- Every table has RLS. Sensitive changes go through SECURITY DEFINER functions that check permissions.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- branches
create table public.branches (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9-]{2,12}$'),
  name text not null check (length(trim(name)) between 2 and 80),
  address text,
  phone text,
  is_main boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index branches_one_main on public.branches (is_main) where is_main;
insert into public.branches (code, name, is_main) values ('MAIN', 'Main shop', true);

create or replace function public.main_branch_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.branches where is_main limit 1
$$;

-- ---------------------------------------------------------------- business settings (one row)
create table public.business_settings (
  id smallint primary key default 1 check (id = 1),
  business_name text not null default 'Bisma Baby and Mother Care Shop',
  short_name text not null default 'BISMA',
  tagline text default 'Caring for mother and baby',
  phone text,
  whatsapp text,
  email text,
  address text,
  currency text not null default 'GHS' check (currency = 'GHS'),
  timezone text not null default 'Africa/Accra',
  receipt_footer text default 'Thank you for shopping with BISMA.',
  critical_stock_ratio numeric(4,2) not null default 0.5 check (critical_stock_ratio > 0 and critical_stock_ratio < 1),
  expiry_alert_days int not null default 30 check (expiry_alert_days between 1 and 365),
  session_idle_minutes int not null default 30 check (session_idle_minutes between 5 and 240),
  allow_pay_on_delivery boolean not null default true,
  default_delivery_fee numeric(12,2) not null default 0 check (default_delivery_fee >= 0),
  -- one-time code that lets the first CEO account be created (cleared once used)
  setup_code_hash text,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.business_settings (id) values (1);

-- ---------------------------------------------------------------- roles and permissions
create table public.roles (
  id text primary key check (id ~ '^[a-z_]{2,30}$'),
  name text not null,
  description text,
  is_admin boolean not null default false,   -- admin roles hold every permission
  created_at timestamptz not null default now()
);
insert into public.roles (id, name, description, is_admin) values
  ('ceo', 'CEO / Business Owner', 'Full access to every module, financial report and setting.', true),
  ('employee', 'Employee', 'Shop operations. Financial and sensitive screens only when the CEO grants them.', false);

create table public.permissions (
  key text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  module text not null,
  label text not null,
  description text,
  sensitive boolean not null default false,  -- money/cost/admin data; shown in red on the permissions screen
  sort_order int not null default 100
);
insert into public.permissions (key, module, label, description, sensitive, sort_order) values
  ('dashboard.financial',   'Dashboard',  'See financial dashboard figures', 'Sales totals, profit, expenses, debts and balances on the dashboard.', true, 10),
  ('products.create',       'Products',   'Register products', 'Add new products and variations.', false, 20),
  ('products.edit',         'Products',   'Edit products', 'Change names, descriptions, categories and photos of existing products.', false, 21),
  ('products.photos',       'Products',   'Take and manage product photos', null, false, 22),
  ('products.prices',       'Products',   'Change selling prices', 'Every price change is recorded in the audit log.', true, 23),
  ('products.view_cost',    'Products',   'See cost prices', 'Unit costs, margins and inventory value at cost.', true, 24),
  ('categories.manage',     'Products',   'Manage categories', 'Create, edit and deactivate product categories.', false, 25),
  ('inventory.view',        'Inventory',  'View stock levels', null, false, 30),
  ('inventory.adjust',      'Inventory',  'Make stock adjustments', 'Correct stock with a reason (damaged, count difference, etc.).', true, 31),
  ('inventory.valuation',   'Inventory',  'See inventory valuation', 'Inventory at cost, at selling price, and potential profit.', true, 32),
  ('sales.record',          'Sales',      'Record sales (POS)', null, false, 40),
  ('sales.discount',        'Sales',      'Give discounts', null, false, 41),
  ('sales.view_all',        'Sales',      'See all sales', 'Not just the sales this user recorded.', false, 42),
  ('sales.void',            'Sales',      'Void / refund sales', 'Reversals with a reason; nothing is deleted.', true, 43),
  ('customers.manage',      'Customers',  'Register and edit customers', null, false, 50),
  ('customers.payments',    'Customers',  'Record customer repayments', null, false, 51),
  ('purchases.record',      'Purchases',  'Record purchases and receive goods', null, true, 60),
  ('suppliers.manage',      'Purchases',  'Manage suppliers', null, false, 61),
  ('suppliers.payments',    'Purchases',  'Record supplier payments', null, true, 62),
  ('orders.enter',          'Orders',     'Enter online orders', 'Orders from WhatsApp, Facebook and Instagram.', false, 70),
  ('orders.manage',         'Orders',     'Update order status', null, false, 71),
  ('orders.verify_payment', 'Orders',     'Confirm online payments', null, true, 72),
  ('deliveries.manage',     'Orders',     'Manage deliveries and pickups', null, false, 73),
  ('expenses.record',       'Expenses',   'Record expenses', null, false, 80),
  ('expenses.view_all',     'Expenses',   'See all expenses and totals', null, true, 81),
  ('expenses.approve',      'Expenses',   'Approve or edit expenses', null, true, 82),
  ('reports.sales',         'Reports',    'Sales reports', null, true, 90),
  ('reports.financial',     'Reports',    'Profit, debts and financial reports', null, true, 91),
  ('reports.export',        'Reports',    'Export reports to PDF and Excel', null, true, 92),
  ('marketing.share',       'Marketing',  'Make and share promotional images', null, false, 100),
  ('users.manage',          'Admin',      'Manage user accounts', 'Create employees, reset passwords, activate/deactivate.', true, 110),
  ('permissions.manage',    'Admin',      'Grant and revoke permissions', null, true, 111),
  ('audit.view',            'Admin',      'See audit log and login activity', null, true, 112),
  ('settings.manage',       'Admin',      'Change business settings', null, true, 113);

create table public.role_permissions (
  role_id text not null references public.roles(id) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  primary key (role_id, permission_key)
);
-- Employee defaults (spec section 4). The CEO can grant more per person.
insert into public.role_permissions (role_id, permission_key)
select 'employee', k from unnest(array[
  'products.create', 'products.edit', 'products.photos', 'inventory.view',
  'sales.record', 'customers.manage', 'customers.payments',
  'orders.enter', 'orders.manage', 'deliveries.manage', 'marketing.share'
]) k;

-- ---------------------------------------------------------------- users (one row per login; id = auth.users.id)
create table public.users (
  id uuid primary key references auth.users(id) on delete restrict,
  login_code text not null unique check (login_code ~ '^[A-Z0-9_-]{2,20}$'),
  full_name text not null check (length(trim(full_name)) between 2 and 80),
  email text,
  phone text,
  role_id text not null references public.roles(id),
  branch_id uuid not null references public.branches(id) default public.main_branch_id(),
  active boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users(id)
);
create index users_role on public.users(role_id);

-- Per-user overrides on top of the role: granted = true adds, granted = false removes.
create table public.user_permissions (
  user_id uuid not null references public.users(id) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  granted boolean not null,
  changed_by uuid references public.users(id),
  changed_at timestamptz not null default now(),
  primary key (user_id, permission_key)
);

-- ---------------------------------------------------------------- permission helpers
create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where id = auth.uid() and active)
$$;

create or replace function public.is_ceo() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users u join public.roles r on r.id = u.role_id
                 where u.id = auth.uid() and u.active and r.is_admin)
$$;

create or replace function public.has_perm(p_key text, p_user uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  with u as (
    select u.id, u.role_id, r.is_admin from public.users u join public.roles r on r.id = u.role_id
    where u.id = coalesce(p_user, auth.uid()) and u.active
  )
  select coalesce((
    select case
      when u.is_admin then true
      else coalesce(
        (select up.granted from public.user_permissions up where up.user_id = u.id and up.permission_key = p_key),
        exists (select 1 from public.role_permissions rp where rp.role_id = u.role_id and rp.permission_key = p_key))
    end from u), false)
$$;

create or replace function public.my_permissions() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.key order by p.key), '{}') from public.permissions p where public.has_perm(p.key)
$$;

create or replace function public.current_user_name() returns text
language sql stable security definer set search_path = public as $$
  select full_name from public.users where id = auth.uid()
$$;

-- ---------------------------------------------------------------- audit trail
create table public.audit_logs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  user_name text,
  action text not null,                 -- insert / update / delete / or a business action like 'permission.grant'
  table_name text,
  record_id text,
  summary text,
  old_data jsonb,
  new_data jsonb,
  branch_id uuid
);
create index audit_logs_at on public.audit_logs(at desc);
create index audit_logs_table on public.audit_logs(table_name, record_id);
create index audit_logs_user on public.audit_logs(user_id, at desc);

create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rid text;
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
begin
  -- never copy secrets into the log
  o := o - 'setup_code_hash'; n := n - 'setup_code_hash';
  if tg_op = 'UPDATE' and o - 'updated_at' = n - 'updated_at' then return new; end if;
  rid := coalesce(n->>'id', o->>'id', n->>'user_id', o->>'user_id');
  insert into public.audit_logs (user_id, user_name, action, table_name, record_id, old_data, new_data, branch_id)
  values (auth.uid(), public.current_user_name(), lower(tg_op), tg_table_name, rid, o, n,
          coalesce((n->>'branch_id')::uuid, (o->>'branch_id')::uuid));
  return coalesce(new, old);
end $$;

create or replace function public.log_action(p_action text, p_table text, p_record text, p_summary text, p_data jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (user_id, user_name, action, table_name, record_id, summary, new_data)
  values (auth.uid(), public.current_user_name(), p_action, p_table, p_record, p_summary, p_data)
$$;
revoke execute on function public.log_action(text, text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- ---------------------------------------------------------------- login activity
create table public.login_activity (
  id bigint generated always as identity primary key,
  user_id uuid references public.users(id),
  login_code text,
  event text not null check (event in ('sign_in', 'sign_out', 'idle_timeout', 'password_changed')),
  user_agent text,
  at timestamptz not null default now()
);
create index login_activity_at on public.login_activity(at desc);

create or replace function public.record_login_event(p_event text, p_user_agent text default null) returns void
language plpgsql security definer set search_path = public as $$
declare me public.users;
begin
  select * into me from public.users where id = auth.uid();
  if me.id is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if p_event not in ('sign_in', 'sign_out', 'idle_timeout', 'password_changed') then raise exception 'Unknown event'; end if;
  insert into public.login_activity (user_id, login_code, event, user_agent) values (me.id, me.login_code, p_event, left(p_user_agent, 300));
  if p_event = 'sign_in' then update public.users set last_login_at = now() where id = me.id; end if;
end $$;

-- ---------------------------------------------------------------- notifications
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user on public.notifications(user_id, created_at desc);
create index notifications_unread on public.notifications(user_id) where read_at is null;

-- Notify every active user who holds a permission (CEO always included).
create or replace function public.notify_perm(p_perm text, p_kind text, p_title text, p_body text default null, p_link text default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.notifications (user_id, kind, title, body, link)
  select u.id, p_kind, p_title, p_body, p_link from public.users u where u.active and public.has_perm(p_perm, u.id);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.notify_perm(text, text, text, text, text) from public, anon, authenticated;

create or replace function public.mark_notifications_read(p_ids uuid[] default null) returns void
language sql security definer set search_path = public as $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids))
$$;

-- ---------------------------------------------------------------- categories
create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.product_categories(id),   -- set for subcategories
  name text not null check (length(trim(name)) between 2 and 60),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,70}$'),
  description text,
  active boolean not null default true,
  show_online boolean not null default true,
  sort_order int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (parent_id, name)
);
insert into public.product_categories (name, slug, sort_order) values
  ('Baby clothing', 'baby-clothing', 1), ('Baby footwear', 'baby-footwear', 2),
  ('Baby feeding accessories', 'baby-feeding', 3), ('Diapers and wipes', 'diapers-wipes', 4),
  ('Baby toiletries', 'baby-toiletries', 5), ('Baby bedding', 'baby-bedding', 6),
  ('Baby toys', 'baby-toys', 7), ('Baby care products', 'baby-care', 8),
  ('Maternity clothing', 'maternity-clothing', 9), ('Maternity accessories', 'maternity-accessories', 10),
  ('Mother care products', 'mother-care', 11), ('Other products', 'other', 12);

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 2 and 60),
  active boolean not null default true,
  sort_order int not null default 100,
  created_at timestamptz not null default now()
);
insert into public.expense_categories (name, sort_order) values
  ('Rent', 1), ('Electricity', 2), ('Water', 3), ('Transportation', 4), ('Delivery expenses', 5),
  ('Staff salaries', 6), ('Internet', 7), ('Packaging', 8), ('Repairs', 9), ('Marketing', 10), ('Other expenses', 11);

-- ---------------------------------------------------------------- triggers
create trigger trg_touch_branches before update on public.branches for each row execute function public.touch_updated_at();
create trigger trg_touch_settings before update on public.business_settings for each row execute function public.touch_updated_at();
create trigger trg_touch_users before update on public.users for each row execute function public.touch_updated_at();
create trigger trg_touch_categories before update on public.product_categories for each row execute function public.touch_updated_at();

create trigger trg_audit_branches after insert or update or delete on public.branches for each row execute function public.audit_trigger();
create trigger trg_audit_settings after update on public.business_settings for each row execute function public.audit_trigger();
create trigger trg_audit_users after insert or update or delete on public.users for each row execute function public.audit_trigger();
create trigger trg_audit_user_permissions after insert or update or delete on public.user_permissions for each row execute function public.audit_trigger();
create trigger trg_audit_role_permissions after insert or update or delete on public.role_permissions for each row execute function public.audit_trigger();
create trigger trg_audit_product_categories after insert or update or delete on public.product_categories for each row execute function public.audit_trigger();
create trigger trg_audit_expense_categories after insert or update or delete on public.expense_categories for each row execute function public.audit_trigger();

-- A user cannot change their own role, code or active flag through the API.
create or replace function public.guard_user_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;   -- service role / migrations
  if not public.has_perm('users.manage') then
    if new.id <> auth.uid() then raise exception 'Not allowed.' using errcode = '42501'; end if;
    if new.role_id is distinct from old.role_id or new.login_code is distinct from old.login_code
       or new.active is distinct from old.active or new.branch_id is distinct from old.branch_id then
      raise exception 'Only the CEO can change roles, login IDs, branches or account status.' using errcode = '42501';
    end if;
  end if;
  if new.id = auth.uid() and new.active is distinct from old.active then raise exception 'You cannot deactivate your own account.'; end if;
  if old.role_id = 'ceo' and new.role_id <> 'ceo' and (select count(*) from public.users where role_id = 'ceo' and active) <= 1 then
    raise exception 'There must always be at least one active CEO.';
  end if;
  return new;
end $$;
create trigger trg_guard_users before update on public.users for each row execute function public.guard_user_update();

-- ---------------------------------------------------------------- permission changes (CEO)
create or replace function public.set_user_permission(p_user uuid, p_key text, p_granted boolean) returns void
language plpgsql security definer set search_path = public as $$
declare target public.users; is_role_default boolean;
begin
  if not public.has_perm('permissions.manage') then raise exception 'Only the CEO can change permissions.' using errcode = '42501'; end if;
  select * into target from public.users where id = p_user;
  if target.id is null then raise exception 'User not found.'; end if;
  if (select is_admin from public.roles where id = target.role_id) then raise exception 'The CEO always has every permission.'; end if;
  if not exists (select 1 from public.permissions where key = p_key) then raise exception 'Unknown permission %', p_key; end if;
  is_role_default := exists (select 1 from public.role_permissions where role_id = target.role_id and permission_key = p_key);
  if p_granted = is_role_default then
    delete from public.user_permissions where user_id = p_user and permission_key = p_key;   -- back to the role default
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

-- Effective permissions for a user (CEO screen).
create or replace function public.user_permission_matrix(p_user uuid)
returns table (key text, module text, label text, description text, sensitive boolean, role_default boolean, override boolean, effective boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.has_perm('permissions.manage') or p_user = auth.uid()) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return query
    select p.key, p.module, p.label, p.description, p.sensitive,
           exists (select 1 from public.role_permissions rp join public.users u on u.role_id = rp.role_id where u.id = p_user and rp.permission_key = p.key),
           (select up.granted from public.user_permissions up where up.user_id = p_user and up.permission_key = p.key),
           public.has_perm(p.key, p_user)
    from public.permissions p order by p.sort_order, p.key;
end $$;

-- ---------------------------------------------------------------- settings update (validated)
create or replace function public.update_business_settings(p jsonb) returns public.business_settings
language plpgsql security definer set search_path = public as $$
declare s public.business_settings;
begin
  if not public.has_perm('settings.manage') then raise exception 'Only the CEO can change business settings.' using errcode = '42501'; end if;
  update public.business_settings set
    business_name = coalesce(nullif(trim(p->>'business_name'), ''), business_name),
    short_name = coalesce(nullif(trim(p->>'short_name'), ''), short_name),
    tagline = case when p ? 'tagline' then nullif(trim(p->>'tagline'), '') else tagline end,
    phone = case when p ? 'phone' then nullif(trim(p->>'phone'), '') else phone end,
    whatsapp = case when p ? 'whatsapp' then nullif(regexp_replace(p->>'whatsapp', '[^0-9+]', '', 'g'), '') else whatsapp end,
    email = case when p ? 'email' then nullif(trim(p->>'email'), '') else email end,
    address = case when p ? 'address' then nullif(trim(p->>'address'), '') else address end,
    receipt_footer = case when p ? 'receipt_footer' then nullif(trim(p->>'receipt_footer'), '') else receipt_footer end,
    critical_stock_ratio = coalesce((p->>'critical_stock_ratio')::numeric, critical_stock_ratio),
    expiry_alert_days = coalesce((p->>'expiry_alert_days')::int, expiry_alert_days),
    session_idle_minutes = coalesce((p->>'session_idle_minutes')::int, session_idle_minutes),
    allow_pay_on_delivery = coalesce((p->>'allow_pay_on_delivery')::boolean, allow_pay_on_delivery),
    default_delivery_fee = coalesce((p->>'default_delivery_fee')::numeric, default_delivery_fee),
    updated_by = auth.uid()
  where id = 1 returning * into s;
  return s;
end $$;

-- Public business details for the storefront, receipts and login screen (no secrets).
create or replace function public.get_business_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('business_name', business_name, 'short_name', short_name, 'tagline', tagline, 'phone', phone,
    'whatsapp', whatsapp, 'email', email, 'address', address, 'currency', currency, 'timezone', timezone,
    'receipt_footer', receipt_footer, 'allow_pay_on_delivery', allow_pay_on_delivery,
    'default_delivery_fee', default_delivery_fee, 'session_idle_minutes', session_idle_minutes)
  from public.business_settings where id = 1
$$;

-- ---------------------------------------------------------------- RLS
alter table public.branches enable row level security;
alter table public.business_settings enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.users enable row level security;
alter table public.user_permissions enable row level security;
alter table public.audit_logs enable row level security;
alter table public.login_activity enable row level security;
alter table public.notifications enable row level security;
alter table public.product_categories enable row level security;
alter table public.expense_categories enable row level security;

revoke all on all tables in schema public from anon, authenticated;

create policy branches_read on public.branches for select to authenticated using (public.is_active_user());
create policy branches_write on public.branches for all to authenticated using (public.has_perm('settings.manage')) with check (public.has_perm('settings.manage'));
grant select, insert, update on public.branches to authenticated;

-- settings: read through public_business_info; the table itself is CEO-only (it holds the setup code hash)
create policy settings_read on public.business_settings for select to authenticated using (public.has_perm('settings.manage'));
grant select on public.business_settings to authenticated;

create policy roles_read on public.roles for select to authenticated using (public.is_active_user());
create policy permissions_read on public.permissions for select to authenticated using (public.is_active_user());
create policy role_permissions_read on public.role_permissions for select to authenticated using (public.is_active_user());
create policy role_permissions_write on public.role_permissions for all to authenticated using (public.is_ceo()) with check (public.is_ceo());
grant select on public.roles, public.permissions to authenticated;
grant select, insert, delete on public.role_permissions to authenticated;

create policy users_read on public.users for select to authenticated using (id = auth.uid() or (public.is_active_user()));
-- names of colleagues are visible (receipts, assignments); editing is limited by the guard trigger
create policy users_update on public.users for update to authenticated using (id = auth.uid() or public.has_perm('users.manage')) with check (id = auth.uid() or public.has_perm('users.manage'));
grant select on public.users to authenticated;
grant update (full_name, phone, email, role_id, branch_id, active) on public.users to authenticated;

create policy user_permissions_read on public.user_permissions for select to authenticated using (user_id = auth.uid() or public.has_perm('permissions.manage'));
grant select on public.user_permissions to authenticated;

create policy audit_read on public.audit_logs for select to authenticated using (public.has_perm('audit.view'));
grant select on public.audit_logs to authenticated;

create policy login_activity_read on public.login_activity for select to authenticated using (user_id = auth.uid() or public.has_perm('audit.view'));
grant select on public.login_activity to authenticated;

create policy notifications_own on public.notifications for select to authenticated using (user_id = auth.uid());
grant select on public.notifications to authenticated;

create policy categories_public_read on public.product_categories for select to anon using (active and show_online);
create policy categories_read on public.product_categories for select to authenticated using (public.is_active_user());
create policy categories_write on public.product_categories for all to authenticated using (public.has_perm('categories.manage')) with check (public.has_perm('categories.manage'));
grant select on public.product_categories to anon;
grant select, insert, update on public.product_categories to authenticated;

create policy expense_categories_read on public.expense_categories for select to authenticated using (public.is_active_user());
create policy expense_categories_write on public.expense_categories for all to authenticated using (public.is_ceo()) with check (public.is_ceo());
grant select, insert, update on public.expense_categories to authenticated;

-- functions: only signed-in users may call the user-facing ones
revoke execute on all functions in schema public from public, anon;
grant execute on function public.is_active_user(), public.is_ceo(), public.has_perm(text, uuid), public.my_permissions(),
  public.current_user_name(), public.main_branch_id(), public.record_login_event(text, text), public.mark_notifications_read(uuid[]),
  public.set_user_permission(uuid, text, boolean), public.user_permission_matrix(uuid), public.update_business_settings(jsonb)
  to authenticated;
-- storefront / login screen
grant execute on function public.get_business_info() to anon, authenticated;

-- ---------------------------------------------------------------- dashboard summary (grows each phase)
create or replace function public.dashboard_summary(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_active_user() then raise exception 'Sign in first.' using errcode = '42501'; end if;
  r := jsonb_build_object(
    'users_active', (select count(*) from public.users where active),
    'categories_active', (select count(*) from public.product_categories where active),
    'unread_notifications', (select count(*) from public.notifications where user_id = auth.uid() and read_at is null),
    'can_see_financial', public.has_perm('dashboard.financial')
  );
  return r;
end $$;
grant execute on function public.dashboard_summary(date, date) to authenticated;
