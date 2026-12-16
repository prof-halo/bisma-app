-- 0009 Customer accounts on the online shop, and item requests.
--
-- Customers sign up with their phone number and a password (no email needed: the sign-up runs in the
-- customer-accounts edge function, which creates a confirmed login). A customer login has NO row in
-- public.users, so has_perm()/is_active_user() are false for it and every staff table stays closed.
-- Customers reach their own data only through the functions below.
--
-- Orders are still placed by place_order() (no login needed). A signed-in customer then links the order to
-- their account with claim_order(order_no, tracking_token), so we never trust the browser for ownership:
-- only someone holding the secret tracking code can add an order to their account.

-- ---------------------------------------------------------------- phone numbers
-- One canonical form per number, e.g. 024 123 4567, +233 24 123 4567 and 0233241234567 all -> 233241234567.
create or replace function public.phone_key(p text) returns text language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if d like '00%' then d := substr(d, 3); end if;
  if length(d) = 10 and d like '0%' then d := '233' || substr(d, 2);
  elsif length(d) = 9 then d := '233' || d;
  elsif length(d) = 13 and d like '0233%' then d := substr(d, 2);
  elsif length(d) = 13 and d like '2330%' then d := '233' || substr(d, 5);
  end if;
  if length(d) < 10 or length(d) > 15 then return null; end if;
  return d;
end $$;

-- ---------------------------------------------------------------- accounts
create table public.customer_accounts (
  id uuid primary key references auth.users(id) on delete cascade,
  customer_id uuid references public.customers(id),
  full_name text not null check (length(trim(full_name)) between 2 and 80),
  phone text not null,
  phone_key text not null unique,
  email text check (email is null or length(email) <= 120),
  address text check (address is null or length(address) <= 300),
  landmark text check (landmark is null or length(landmark) <= 120),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customer_accounts_customer on public.customer_accounts(customer_id);

alter table public.online_orders add column account_id uuid references public.customer_accounts(id);
create index online_orders_account on public.online_orders(account_id, created_at desc) where account_id is not null;

-- the signed-in customer's account (null for staff and for anyone without one)
create or replace function public.current_account() returns public.customer_accounts
language sql stable security definer set search_path = public as $$
  select * from public.customer_accounts where id = auth.uid() and active
$$;
revoke execute on function public.current_account() from public, anon, authenticated;

-- Called by the customer-accounts edge function (service role) right after it creates the login.
create or replace function public.register_customer_account(p_user uuid, p jsonb) returns public.customer_accounts
language plpgsql security definer set search_path = public as $$
declare a public.customer_accounts; c public.customers; k text := public.phone_key(p->>'phone'); nm text := regexp_replace(trim(coalesce(p->>'full_name', '')), '\s+', ' ', 'g');
begin
  if p_user is null then raise exception 'Missing login.'; end if;
  if exists (select 1 from public.users where id = p_user) then raise exception 'Staff logins cannot be customer accounts.'; end if;
  if length(nm) < 2 or length(nm) > 80 then raise exception 'Enter your name.'; end if;
  if k is null then raise exception 'Enter a valid phone number.'; end if;
  if exists (select 1 from public.customer_accounts where phone_key = k) then raise exception 'An account with this phone number already exists. Please sign in.'; end if;
  c := public.upsert_customer_internal(jsonb_build_object('name', nm, 'phone', trim(p->>'phone'), 'email', p->>'email', 'address', p->>'address', 'landmark', p->>'landmark'));
  insert into public.customer_accounts (id, customer_id, full_name, phone, phone_key, email, address, landmark)
  values (p_user, c.id, nm, trim(p->>'phone'), k, nullif(lower(trim(p->>'email')), ''), nullif(trim(p->>'address'), ''), nullif(trim(p->>'landmark'), ''))
  returning * into a;
  return a;
end $$;
revoke execute on function public.register_customer_account(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.register_customer_account(uuid, jsonb) to service_role;

create or replace function public.my_account() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', a.id, 'full_name', a.full_name, 'phone', a.phone, 'email', a.email, 'address', a.address, 'landmark', a.landmark, 'created_at', a.created_at)
  from public.customer_accounts a where a.id = auth.uid() and a.active
$$;

create or replace function public.update_my_account(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.customer_accounts := public.current_account(); nm text := regexp_replace(trim(coalesce(p->>'full_name', '')), '\s+', ' ', 'g');
begin
  if a.id is null then raise exception 'Please sign in to your account.' using errcode = '42501'; end if;
  if length(nm) < 2 or length(nm) > 80 then raise exception 'Enter your name.'; end if;
  if nullif(trim(p->>'email'), '') is not null and trim(p->>'email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address or leave it empty.'; end if;
  update public.customer_accounts set full_name = nm, email = nullif(lower(trim(p->>'email')), ''),
    address = nullif(left(trim(p->>'address'), 300), ''), landmark = nullif(left(trim(p->>'landmark'), 120), '')
  where id = a.id;
  return public.my_account();
end $$;

-- Link an order to the signed-in customer's account. Needs the order's secret tracking code.
create or replace function public.claim_order(p_order_no text, p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.customer_accounts := public.current_account(); o public.online_orders;
begin
  if a.id is null then raise exception 'Please sign in to your account.' using errcode = '42501'; end if;
  select * into o from public.online_orders where order_no = upper(trim(p_order_no)) and tracking_token = trim(p_token) for update;
  if o.id is null then raise exception 'We could not find that order. Check the order number and tracking code.'; end if;
  if o.account_id is not null and o.account_id <> a.id then raise exception 'This order is already linked to another account.'; end if;
  if o.account_id is null then update public.online_orders set account_id = a.id where id = o.id; end if;
  return jsonb_build_object('order_no', o.order_no);
end $$;

create or replace function public.my_orders() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('order_no', o.order_no, 'token', o.tracking_token, 'status', o.status, 'created_at', o.created_at,
    'total', o.total, 'paid', public.order_paid(o), 'fulfilment', o.fulfilment,
    'items', (select jsonb_agg(jsonb_build_object('name', i.product_name, 'variant', i.variant_name, 'qty', i.qty) order by i.product_name) from public.order_items i where i.order_id = o.id))
    order by o.created_at desc), '[]')
  from public.online_orders o where o.account_id = auth.uid() and exists (select 1 from public.customer_accounts a where a.id = auth.uid() and a.active)
$$;

-- ---------------------------------------------------------------- item requests
create sequence public.item_request_seq start 1001;
create table public.item_requests (
  id uuid primary key default gen_random_uuid(),
  request_no text not null unique default ('REQ-' || nextval('public.item_request_seq')),
  account_id uuid not null references public.customer_accounts(id),
  customer_id uuid references public.customers(id),
  customer_name text not null,
  phone text not null,
  product_id uuid references public.products(id),
  variant_id uuid references public.product_variants(id),
  item text not null check (length(trim(item)) between 2 and 200),
  details text check (details is null or length(details) <= 1000),
  qty int not null default 1 check (qty between 1 and 1000),
  status text not null default 'new' check (status in ('new', 'looking', 'available', 'fulfilled', 'unavailable', 'cancelled')),
  response text check (response is null or length(response) <= 1000),
  staff_note text check (staff_note is null or length(staff_note) <= 1000),
  handled_by uuid references public.users(id),
  handled_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index item_requests_status on public.item_requests(status, created_at desc);
create index item_requests_account on public.item_requests(account_id, created_at desc);

create or replace function public.submit_item_request(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.customer_accounts := public.current_account(); r public.item_requests; pr public.products; v public.product_variants;
  it text := regexp_replace(trim(coalesce(p->>'item', '')), '\s+', ' ', 'g'); q int;
begin
  if a.id is null then raise exception 'Please sign in to make a request.' using errcode = '42501'; end if;
  if nullif(p->>'variant_id', '') is not null then
    select * into v from public.product_variants where id = (p->>'variant_id')::uuid;
    if v.id is null then raise exception 'That product was not found.'; end if;
    select * into pr from public.products where id = v.product_id;
  elsif nullif(p->>'product_id', '') is not null then
    select * into pr from public.products where id = (p->>'product_id')::uuid;
    if pr.id is null then raise exception 'That product was not found.'; end if;
  end if;
  if pr.id is not null and length(it) < 2 then it := pr.name || case when v.id is not null and not v.is_default then ' (' || v.name || ')' else '' end; end if;
  if length(it) < 2 then raise exception 'Tell us which item you are looking for.'; end if;
  if length(it) > 200 then raise exception 'Keep the item name short (at most 200 characters). Put more in the details.'; end if;
  if length(coalesce(p->>'details', '')) > 1000 then raise exception 'Details are too long (at most 1000 characters).'; end if;
  q := coalesce(nullif(p->>'qty', '')::numeric, 1);
  if q < 1 or q > 1000 or q <> trunc(q) then raise exception 'Enter a quantity between 1 and 1000.'; end if;
  if (select count(*) from public.item_requests where account_id = a.id and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'You have made 5 requests today. Please wait for our reply, or contact us on WhatsApp.';
  end if;
  insert into public.item_requests (account_id, customer_id, customer_name, phone, product_id, variant_id, item, details, qty)
  values (a.id, a.customer_id, a.full_name, a.phone, pr.id, v.id, it, nullif(trim(p->>'details'), ''), q)
  returning * into r;
  perform public.notify_perm('orders.manage', 'item_request', 'Item request ' || r.request_no,
    format('%s (%s) asks for %s × %s', r.customer_name, r.phone, r.qty, r.item), '/manage/requests');
  return jsonb_build_object('request_no', r.request_no, 'id', r.id);
end $$;

create or replace function public.my_item_requests() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'request_no', r.request_no, 'item', r.item, 'details', r.details, 'qty', r.qty, 'status', r.status,
    'response', r.response, 'product_id', r.product_id, 'created_at', r.created_at, 'updated_at', r.updated_at) order by r.created_at desc), '[]')
  from public.item_requests r where r.account_id = auth.uid() and exists (select 1 from public.customer_accounts a where a.id = auth.uid() and a.active)
$$;

create or replace function public.cancel_my_item_request(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a public.customer_accounts := public.current_account(); r public.item_requests;
begin
  if a.id is null then raise exception 'Please sign in to your account.' using errcode = '42501'; end if;
  select * into r from public.item_requests where id = p_id and account_id = a.id for update;
  if r.id is null then raise exception 'Request not found.'; end if;
  if r.status not in ('new', 'looking', 'available') then raise exception 'This request is already closed.'; end if;
  update public.item_requests set status = 'cancelled' where id = r.id;
end $$;

-- Staff: reply to / move a request along.
create or replace function public.update_item_request(p_id uuid, p_status text, p_response text default null, p_staff_note text default null) returns public.item_requests
language plpgsql security definer set search_path = public as $$
declare r public.item_requests;
begin
  if not public.has_perm('orders.manage') then raise exception 'You are not allowed to handle item requests.' using errcode = '42501'; end if;
  if p_status not in ('new', 'looking', 'available', 'fulfilled', 'unavailable', 'cancelled') then raise exception 'Unknown status.'; end if;
  update public.item_requests set status = p_status, response = nullif(left(trim(p_response), 1000), ''), staff_note = nullif(left(trim(p_staff_note), 1000), ''),
    handled_by = auth.uid(), handled_by_name = public.current_user_name()
  where id = p_id returning * into r;
  if r.id is null then raise exception 'Request not found.'; end if;
  return r;
end $$;

create or replace function public.item_request_counts() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from public.item_requests
    where (public.has_perm('orders.manage') or public.has_perm('orders.enter')) group by status) t
$$;

-- ---------------------------------------------------------------- triggers, RLS, grants
create trigger trg_touch_customer_accounts before update on public.customer_accounts for each row execute function public.touch_updated_at();
create trigger trg_touch_item_requests before update on public.item_requests for each row execute function public.touch_updated_at();
create trigger trg_audit_item_requests after insert or update on public.item_requests for each row execute function public.audit_trigger();
create trigger trg_item_requests_nodelete before delete on public.item_requests for each row execute function public.block_delete();

alter table public.customer_accounts enable row level security;
alter table public.item_requests enable row level security;
revoke all on public.customer_accounts, public.item_requests from anon, authenticated;
revoke all on sequence public.item_request_seq from anon, authenticated;
-- staff read access only; customers use the functions above
create policy customer_accounts_read on public.customer_accounts for select to authenticated using (public.has_perm('customers.manage') or public.has_perm('orders.manage'));
create policy item_requests_read on public.item_requests for select to authenticated using (public.has_perm('orders.manage') or public.has_perm('orders.enter'));
grant select on public.customer_accounts, public.item_requests to authenticated;

revoke execute on function public.phone_key(text), public.my_account(), public.update_my_account(jsonb), public.claim_order(text, text), public.my_orders(),
  public.submit_item_request(jsonb), public.my_item_requests(), public.cancel_my_item_request(uuid),
  public.update_item_request(uuid, text, text, text), public.item_request_counts() from public, anon;
grant execute on function public.phone_key(text), public.my_account(), public.update_my_account(jsonb), public.claim_order(text, text), public.my_orders(),
  public.submit_item_request(jsonb), public.my_item_requests(), public.cancel_my_item_request(uuid),
  public.update_item_request(uuid, text, text, text), public.item_request_counts() to authenticated;
