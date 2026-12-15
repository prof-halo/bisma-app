-- BISMA — Phase 4: online storefront, orders (website + WhatsApp/Facebook/Instagram), stock reservations, deliveries and pickups.
-- Rules:
--  * Placing an order reserves stock at once (row locks prevent two customers taking the last unit).
--  * Cancelling releases the reservation. Delivering converts the order into ONE sale that deducts the reserved stock once.
--  * Payments can be recorded against the order before it becomes a sale; they count toward that sale's balance.
--  * Website payments are never marked paid from the browser: they stay pending until staff confirm, or a verified gateway webhook records them.

alter table public.business_settings
  add column momo_number text,
  add column momo_name text,
  add column bank_details text,
  add column order_hold_hours int not null default 48 check (order_hold_hours between 1 and 336),
  add column max_order_qty int not null default 20 check (max_order_qty between 1 and 1000);

create or replace function public.get_business_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('business_name', business_name, 'short_name', short_name, 'tagline', tagline, 'phone', phone,
    'whatsapp', whatsapp, 'email', email, 'address', address, 'currency', currency, 'timezone', timezone,
    'receipt_footer', receipt_footer, 'allow_pay_on_delivery', allow_pay_on_delivery,
    'default_delivery_fee', default_delivery_fee, 'session_idle_minutes', session_idle_minutes,
    'momo_number', momo_number, 'momo_name', momo_name, 'bank_details', bank_details, 'max_order_qty', max_order_qty)
  from public.business_settings where id = 1
$$;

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
    momo_number = case when p ? 'momo_number' then nullif(trim(p->>'momo_number'), '') else momo_number end,
    momo_name = case when p ? 'momo_name' then nullif(trim(p->>'momo_name'), '') else momo_name end,
    bank_details = case when p ? 'bank_details' then nullif(trim(p->>'bank_details'), '') else bank_details end,
    order_hold_hours = coalesce((p->>'order_hold_hours')::int, order_hold_hours),
    max_order_qty = coalesce((p->>'max_order_qty')::int, max_order_qty),
    updated_by = auth.uid()
  where id = 1 returning * into s;
  return s;
end $$;

-- ---------------------------------------------------------------- orders
create type public.order_status as enum ('new', 'awaiting_confirmation', 'confirmed', 'processing', 'ready_for_pickup', 'dispatched', 'delivered', 'cancelled', 'returned');
create sequence public.order_seq start 1001;
create table public.online_orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique default ('ORD-' || nextval('public.order_seq')),
  tracking_token text not null default encode(gen_random_bytes(12), 'hex'),
  client_ref text unique,
  branch_id uuid not null references public.branches(id) default public.main_branch_id(),
  source text not null check (source in ('website', 'whatsapp', 'facebook', 'instagram', 'phone', 'other')),
  customer_id uuid not null references public.customers(id),
  customer_name text not null,
  phone text not null,
  email text,
  fulfilment text not null check (fulfilment in ('delivery', 'pickup')),
  delivery_address text,
  landmark text,
  delivery_fee numeric(12,2) not null default 0 check (delivery_fee >= 0),
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  total numeric(12,2) not null default 0 check (total >= 0),
  payment_option text not null check (payment_option in ('momo', 'card', 'bank', 'pay_on_delivery', 'pay_on_pickup')),
  status public.order_status not null default 'new',
  customer_note text,
  staff_note text,
  assigned_to uuid references public.users(id),
  sale_id uuid references public.sales(id),
  hold_until timestamptz,
  created_by uuid references public.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (fulfilment = 'pickup' or delivery_address is not null),
  check (total = subtotal - discount + delivery_fee)
);
create index online_orders_status on public.online_orders(status, created_at desc);
create index online_orders_customer on public.online_orders(customer_id);
alter table public.sales add constraint sales_order_fk foreign key (order_id) references public.online_orders(id);
create unique index sales_one_per_order on public.sales(order_id) where order_id is not null and status = 'completed';

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.online_orders(id),
  variant_id uuid not null references public.product_variants(id),
  product_id uuid not null references public.products(id),
  product_name text not null,
  variant_name text not null,
  qty numeric(12,2) not null check (qty > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  line_total numeric(12,2) not null,
  unique (order_id, variant_id),
  check (line_total = qty * unit_price - discount)
);

create table public.order_status_history (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.online_orders(id),
  from_status public.order_status,
  to_status public.order_status not null,
  note text,
  changed_by uuid references public.users(id),
  changed_by_name text,
  at timestamptz not null default now()
);
create index order_status_history_order on public.order_status_history(order_id, at);

create table public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.online_orders(id),
  order_item_id uuid not null references public.order_items(id),
  branch_id uuid not null references public.branches(id),
  variant_id uuid not null references public.product_variants(id),
  qty numeric(12,2) not null check (qty > 0),
  status text not null default 'active' check (status in ('active', 'released', 'fulfilled')),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (order_item_id)
);

-- order payments: allocations may point at an order (before it is a sale)
alter table public.payment_allocations add column order_id uuid references public.online_orders(id);
alter table public.payment_allocations drop constraint payment_allocations_check;
alter table public.payment_allocations add constraint payment_allocations_one_target check (num_nonnulls(sale_id, purchase_id, order_id) = 1);
create index payment_allocations_order on public.payment_allocations(order_id);

-- ---------------------------------------------------------------- deliveries
create sequence public.delivery_seq start 1001;
create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  delivery_no text not null unique default ('DEL-' || nextval('public.delivery_seq')),
  order_id uuid not null unique references public.online_orders(id),
  status text not null default 'awaiting_dispatch' check (status in ('awaiting_dispatch', 'dispatched', 'in_transit', 'delivered', 'failed', 'returned')),
  delivery_person text,
  delivery_phone text,
  address text,
  landmark text,
  fee numeric(12,2) not null default 0,
  dispatched_at timestamptz,
  delivered_at timestamptz,
  proof_path text,                      -- photo in the delivery-proofs bucket
  failure_reason text,
  notes text,
  updated_by uuid references public.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.delivery_items (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.deliveries(id),
  order_item_id uuid not null references public.order_items(id),
  qty numeric(12,2) not null check (qty > 0)
);

-- ---------------------------------------------------------------- payments now count order allocations
create or replace function public.sale_paid_total(p_sale uuid, p_statuses text[]) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(a.amount), 0) from public.payment_allocations a join public.payments p on p.id = a.payment_id
  join public.sales s on s.id = p_sale
  where (a.sale_id = s.id or (s.order_id is not null and a.order_id = s.order_id)) and p.status = any(p_statuses)
$$;
create or replace function public.amount_paid(s public.sales) returns numeric language sql stable security definer set search_path = public as $$
  select public.sale_paid_total(s.id, array['confirmed']) $$;
create or replace function public.sale_balance(p_sale uuid) returns numeric language sql stable security definer set search_path = public as $$
  select s.total - public.sale_paid_total(s.id, array['confirmed', 'pending']) from public.sales s where s.id = p_sale $$;
create or replace view public.sale_balances with (security_invoker = true) as
select s.id as sale_id, s.total, public.sale_paid_total(s.id, array['confirmed']) as paid, public.sale_paid_total(s.id, array['pending']) as pending,
       s.total - public.sale_paid_total(s.id, array['confirmed']) as balance
from public.sales s where s.status = 'completed';

create or replace function public.order_paid(o public.online_orders) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(a.amount), 0) from public.payment_allocations a join public.payments p on p.id = a.payment_id where a.order_id = o.id and p.status = 'confirmed' $$;
create or replace function public.order_pending(o public.online_orders) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(a.amount), 0) from public.payment_allocations a join public.payments p on p.id = a.payment_id where a.order_id = o.id and p.status = 'pending' $$;
create or replace function public.order_balance(o public.online_orders) returns numeric language sql stable security definer set search_path = public as $$
  select case when o.status in ('cancelled') then 0 else o.total - public.order_paid(o) end $$;

-- receipt also lists order payments
create or replace function public.sale_receipt(p_sale uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.sales;
begin
  select * into s from public.sales where id = p_sale;
  if s.id is null then raise exception 'Sale not found.'; end if;
  if not (public.has_perm('sales.view_all') or (s.sold_by = auth.uid() and public.is_active_user()) or public.has_perm('reports.sales') or public.has_perm('orders.manage')) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'sale', to_jsonb(s), 'business', public.get_business_info(),
    'order_no', (select order_no from public.online_orders where id = s.order_id),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', product_name, 'variant', variant_name, 'qty', qty, 'unit_price', unit_price, 'discount', discount, 'line_total', line_total) order by id), '[]') from public.sale_items where sale_id = s.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('method', p.method, 'amount', a.amount, 'status', p.status, 'reference', p.reference, 'paid_at', p.paid_at) order by p.paid_at), '[]')
                 from public.payment_allocations a join public.payments p on p.id = a.payment_id
                 where (a.sale_id = s.id or (s.order_id is not null and a.order_id = s.order_id)) and p.status <> 'reversed'),
    'paid', public.sale_paid_total(s.id, array['confirmed']),
    'pending', public.sale_paid_total(s.id, array['pending']),
    'balance', case when s.status = 'voided' then 0 else s.total - public.sale_paid_total(s.id, array['confirmed']) end,
    'customer', (select jsonb_build_object('name', name, 'phone', phone) from public.customers where id = s.customer_id));
end $$;

-- ---------------------------------------------------------------- creating orders
-- Shared by the website (anon) and staff entry. Locks each stock row, refuses more than available, reserves.
create or replace function public.create_order_internal(p jsonb, p_source text, p_staff uuid) returns public.online_orders
language plpgsql security definer set search_path = public as $$
declare
  o public.online_orders; cust public.customers; it jsonb; v public.product_variants; pr public.products; q numeric; lvl public.stock_levels;
  sub numeric := 0; oi public.order_items; maxq int := (select max_order_qty from public.business_settings where id = 1);
  fee numeric; ful text := coalesce(nullif(p->>'fulfilment', ''), 'pickup'); pay text := coalesce(nullif(p->>'payment_option', ''), 'momo');
  ph text := nullif(regexp_replace(coalesce(p->>'phone', ''), '[^0-9+]', '', 'g'), ''); disc numeric; settings public.business_settings;
begin
  select * into settings from public.business_settings where id = 1;
  if nullif(p->>'client_ref', '') is not null then
    select * into o from public.online_orders where client_ref = p->>'client_ref';
    if o.id is not null then return o; end if;
  end if;
  if coalesce(length(trim(p->>'customer_name')), 0) < 2 then raise exception 'Enter your name.'; end if;
  if ph is null or length(regexp_replace(ph, '\D', '', 'g')) < 9 then raise exception 'Enter a valid phone number.'; end if;
  if ful not in ('delivery', 'pickup') then raise exception 'Choose delivery or pickup.'; end if;
  if ful = 'delivery' and coalesce(length(trim(p->>'delivery_address')), 0) < 3 then raise exception 'Enter the delivery address.'; end if;
  if pay not in ('momo', 'card', 'bank', 'pay_on_delivery', 'pay_on_pickup') then raise exception 'Choose how you will pay.'; end if;
  if pay in ('pay_on_delivery', 'pay_on_pickup') and not settings.allow_pay_on_delivery then raise exception 'Payment on delivery is not available. Please pay by Mobile Money.'; end if;
  if pay = 'pay_on_delivery' and ful <> 'delivery' then pay := 'pay_on_pickup'; end if;
  if pay = 'pay_on_pickup' and ful <> 'pickup' then pay := 'pay_on_delivery'; end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then raise exception 'Your cart is empty.'; end if;
  if jsonb_array_length(p->'items') > 30 then raise exception 'Too many different items in one order.'; end if;
  -- limits stock being tied up by repeated unpaid website orders from one number
  if p_staff is null and (select count(*) from public.online_orders where status = 'new' and source = 'website'
        and regexp_replace(phone, '\D', '', 'g') = regexp_replace(ph, '\D', '', 'g') and created_at > now() - interval '24 hours') >= 3 then
    raise exception 'You already have 3 unpaid orders today. Please pay for or cancel one, or contact us on WhatsApp.';
  end if;

  cust := public.upsert_customer_internal(jsonb_build_object('name', p->>'customer_name', 'phone', ph, 'email', p->>'email', 'address', p->>'delivery_address', 'landmark', p->>'landmark'));
  -- website orders use the shop's delivery fee; staff may set their own
  fee := case when ful = 'pickup' then 0 when p_staff is not null and nullif(p->>'delivery_fee', '') is not null then (p->>'delivery_fee')::numeric else settings.default_delivery_fee end;
  if fee < 0 then raise exception 'Delivery fee cannot be negative.'; end if;

  insert into public.online_orders (client_ref, source, customer_id, customer_name, phone, email, fulfilment, delivery_address, landmark, delivery_fee, total, payment_option,
    status, customer_note, staff_note, created_by, assigned_to, hold_until)
  values (nullif(p->>'client_ref', ''), p_source, cust.id, trim(p->>'customer_name'), ph, nullif(trim(p->>'email'), ''), ful,
    case when ful = 'delivery' then trim(p->>'delivery_address') end, nullif(trim(p->>'landmark'), ''), fee, fee, pay,
    (case when p_staff is null then 'new' else 'confirmed' end)::public.order_status, nullif(trim(p->>'customer_note'), ''), nullif(trim(p->>'staff_note'), ''), p_staff, p_staff,
    case when p_staff is null then now() + make_interval(hours => settings.order_hold_hours) end)
  returning * into o;

  for it in select * from jsonb_array_elements(p->'items') loop
    select * into v from public.product_variants where id = (it->>'variant_id')::uuid;
    select * into pr from public.products where id = v.product_id;
    if v.id is null or not v.active or not pr.active or (p_staff is null and not pr.show_online) then raise exception 'A product in the cart is no longer available.'; end if;
    q := (it->>'qty')::numeric;
    if q is null or q <= 0 or q <> trunc(q) then raise exception 'Choose a quantity for %.', pr.name; end if;
    if p_staff is null and q > maxq then raise exception 'You can order at most % of %. Contact us for larger orders.', maxq, pr.name; end if;
    disc := case when p_staff is not null then coalesce(nullif(it->>'discount', '')::numeric, 0) else 0 end;
    if disc < 0 or disc > q * v.retail_price then raise exception 'Discount on % is not valid.', pr.name; end if;
    if disc > 0 and not public.has_perm('sales.discount') then raise exception 'You are not allowed to give discounts.' using errcode = '42501'; end if;
    insert into public.order_items (order_id, variant_id, product_id, product_name, variant_name, qty, unit_price, discount, line_total)
    values (o.id, v.id, pr.id, pr.name, v.name, q, v.retail_price, disc, q * v.retail_price - disc) returning * into oi;
    -- reserve (apply_stock_movement locks the stock row and refuses more than is available)
    begin
      perform public.apply_stock_movement(o.branch_id, v.id, 'reservation', 0, 'order', o.id, o.order_no, 'Reserved for order', q);
    exception when sqlstate 'P0001' then
      select * into lvl from public.stock_levels where branch_id = o.branch_id and variant_id = v.id;
      raise exception 'Sorry, only % left of %.', trim_scale(greatest(coalesce(lvl.on_hand - lvl.reserved, 0), 0)), pr.name || case when v.is_default then '' else ' (' || v.name || ')' end using errcode = 'P0001';
    end;
    insert into public.stock_reservations (order_id, order_item_id, branch_id, variant_id, qty) values (o.id, oi.id, o.branch_id, v.id, q);
    sub := sub + q * v.retail_price; 
  end loop;
  update public.online_orders set subtotal = sub, discount = (select coalesce(sum(discount), 0) from public.order_items where order_id = o.id),
    total = sub - (select coalesce(sum(discount), 0) from public.order_items where order_id = o.id) + fee where id = o.id returning * into o;
  insert into public.order_status_history (order_id, from_status, to_status, note, changed_by, changed_by_name)
  values (o.id, null, o.status, case when p_staff is null then 'Placed on the website' else 'Entered from ' || p_source end, p_staff, public.current_user_name());
  if o.fulfilment = 'delivery' then
    insert into public.deliveries (order_id, address, landmark, fee) values (o.id, o.delivery_address, o.landmark, o.delivery_fee);
  end if;
  perform public.notify_perm('orders.manage', 'new_order', 'New order ' || o.order_no || ' (' || o.source || ')',
    format('%s · GHS %s · %s', o.customer_name, o.total, case when o.fulfilment = 'delivery' then 'delivery' else 'pickup' end), '/manage/orders/' || o.id);
  return o;
end $$;
revoke execute on function public.create_order_internal(jsonb, text, uuid) from public, anon, authenticated;

-- customer creation without permission checks (used by the website order flow)
create or replace function public.upsert_customer_internal(p jsonb) returns public.customers
language plpgsql security definer set search_path = public as $$
declare c public.customers; ph text := nullif(trim(p->>'phone'), '');
begin
  if ph is not null then
    select * into c from public.customers where active and regexp_replace(phone, '[^0-9]', '', 'g') = regexp_replace(ph, '[^0-9]', '', 'g') limit 1;
    if c.id is not null then
      update public.customers set email = coalesce(email, nullif(trim(p->>'email'), '')), address = coalesce(nullif(trim(p->>'address'), ''), address),
        landmark = coalesce(nullif(trim(p->>'landmark'), ''), landmark) where id = c.id returning * into c;
      return c;
    end if;
  end if;
  insert into public.customers (name, phone, email, address, landmark, created_by)
  values (trim(p->>'name'), ph, nullif(trim(p->>'email'), ''), nullif(trim(p->>'address'), ''), nullif(trim(p->>'landmark'), ''), auth.uid())
  returning * into c;
  return c;
end $$;
revoke execute on function public.upsert_customer_internal(jsonb) from public, anon, authenticated;

-- Website checkout (no login). Returns only what the confirmation page needs.
create or replace function public.place_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.online_orders;
begin
  o := public.create_order_internal(p, 'website', null);
  return jsonb_build_object('order_no', o.order_no, 'token', o.tracking_token, 'total', o.total, 'payment_option', o.payment_option, 'status', o.status, 'hold_until', o.hold_until);
end $$;

-- Staff entry (WhatsApp / Facebook / Instagram / phone).
create or replace function public.enter_order(p jsonb) returns public.online_orders
language plpgsql security definer set search_path = public as $$
declare src text := coalesce(nullif(p->>'source', ''), 'whatsapp'); o public.online_orders; pay jsonb; pm public.payments;
begin
  if not public.has_perm('orders.enter') then raise exception 'You are not allowed to enter orders.' using errcode = '42501'; end if;
  if src not in ('whatsapp', 'facebook', 'instagram', 'phone', 'other') then raise exception 'Choose where the order came from.'; end if;
  o := public.create_order_internal(p, src, auth.uid());
  for pay in select * from jsonb_array_elements(coalesce(p->'payments', '[]'::jsonb)) loop
    continue when coalesce((pay->>'amount')::numeric, 0) <= 0;
    perform public.record_order_payment(o.id, (pay->>'amount')::numeric, pay->>'method', pay->>'reference', coalesce((pay->>'received')::boolean, true));
  end loop;
  return o;
end $$;

-- Public order tracking (order number + secret token from the confirmation page).
create or replace function public.track_order(p_order_no text, p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('order_no', o.order_no, 'status', o.status, 'created_at', o.created_at, 'total', o.total, 'paid', public.order_paid(o),
    'pending', public.order_pending(o), 'fulfilment', o.fulfilment, 'payment_option', o.payment_option, 'delivery_fee', o.delivery_fee,
    'delivery_status', (select status from public.deliveries where order_id = o.id),
    'items', (select jsonb_agg(jsonb_build_object('name', product_name, 'variant', variant_name, 'qty', qty, 'unit_price', unit_price, 'line_total', line_total)) from public.order_items where order_id = o.id),
    'history', (select jsonb_agg(jsonb_build_object('status', to_status, 'at', at) order by at) from public.order_status_history where order_id = o.id))
  from public.online_orders o where o.order_no = upper(trim(p_order_no)) and o.tracking_token = p_token
$$;

-- Customer tells us they paid by MoMo / bank (pending until staff confirm the money arrived).
create or replace function public.submit_payment_reference(p_order_no text, p_token text, p_method text, p_reference text, p_amount numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.online_orders; pm public.payments;
begin
  select * into o from public.online_orders where order_no = upper(trim(p_order_no)) and tracking_token = p_token for update;
  if o.id is null then raise exception 'Order not found.'; end if;
  if o.status in ('cancelled', 'returned') then raise exception 'This order was cancelled.'; end if;
  if public.clean_method(p_method) not in ('momo', 'bank') then raise exception 'Choose Mobile Money or bank transfer.'; end if;
  if coalesce(length(trim(p_reference)), 0) < 4 then raise exception 'Enter the transaction ID from your payment message.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > o.total - public.order_paid(o) - public.order_pending(o) then raise exception 'Enter the amount you paid (at most GHS %).', o.total - public.order_paid(o) - public.order_pending(o); end if;
  if (select count(*) from public.payments p join public.payment_allocations a on a.payment_id = p.id where a.order_id = o.id and p.status = 'pending') >= 3 then
    raise exception 'We already have payment details waiting for this order. We will confirm shortly.';
  end if;
  insert into public.payments (direction, kind, method, amount, status, customer_id, reference, note, recorded_by, recorded_by_name, branch_id)
  values ('in', 'order', public.clean_method(p_method), p_amount, 'pending', o.customer_id, trim(p_reference), 'Submitted by customer on the website', null, 'Customer (website)', o.branch_id)
  returning * into pm;
  insert into public.payment_allocations (payment_id, order_id, amount) values (pm.id, o.id, p_amount);
  if o.status = 'new' then
    update public.online_orders set status = 'awaiting_confirmation' where id = o.id;
    insert into public.order_status_history (order_id, from_status, to_status, note) values (o.id, 'new', 'awaiting_confirmation', 'Customer sent payment details');
  end if;
  perform public.notify_perm('orders.verify_payment', 'order_payment', 'Check payment for ' || o.order_no,
    format('%s says they paid GHS %s by %s (ref %s). Confirm it arrived.', o.customer_name, p_amount, pm.method, pm.reference), '/manage/orders/' || o.id);
  return jsonb_build_object('ok', true);
exception when unique_violation then
  raise exception 'That transaction ID has already been used.';
end $$;

-- Staff record a payment for an order (customer paid by MoMo to the shop, cash on delivery, etc.).
create or replace function public.record_order_payment(p_order uuid, p_amount numeric, p_method text, p_reference text default null, p_received boolean default true) returns public.payments
language plpgsql security definer set search_path = public as $$
declare o public.online_orders; pm public.payments;
begin
  if not (public.has_perm('orders.manage') or public.has_perm('orders.enter')) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  select * into o from public.online_orders where id = p_order for update;
  if o.id is null or o.status in ('cancelled', 'returned') then raise exception 'Order not found or cancelled.'; end if;
  if o.sale_id is not null then raise exception 'This order is complete. Record further payments on the customer.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > o.total - public.order_paid(o) - public.order_pending(o) then raise exception 'Amount must be between 0 and GHS %.', o.total - public.order_paid(o) - public.order_pending(o); end if;
  if public.clean_method(p_method) not in ('cash', 'momo', 'bank', 'card') then raise exception 'Choose how they paid.'; end if;
  -- only people allowed to verify payments may mark non-cash money as received
  if p_received and public.clean_method(p_method) <> 'cash' and not public.has_perm('orders.verify_payment') then p_received := false; end if;
  insert into public.payments (direction, kind, method, amount, status, customer_id, reference, recorded_by_name, confirmed_by, confirmed_at, branch_id)
  values ('in', 'order', public.clean_method(p_method), p_amount, case when p_received then 'confirmed' else 'pending' end, o.customer_id, nullif(trim(p_reference), ''),
          public.current_user_name(), case when p_received then auth.uid() end, case when p_received then now() end, o.branch_id)
  returning * into pm;
  insert into public.payment_allocations (payment_id, order_id, amount) values (pm.id, o.id, p_amount);
  return pm;
end $$;

-- Verified gateway payment (called by the server-side webhook with the service role only). Duplicate events are ignored.
create or replace function public.record_gateway_payment(p_order_no text, p_amount numeric, p_external_ref text, p_method text default 'card') returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.online_orders; pm public.payments;
begin
  if exists (select 1 from public.payments where external_ref = p_external_ref) then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  select * into o from public.online_orders where order_no = p_order_no for update;
  if o.id is null then raise exception 'Order % not found', p_order_no; end if;
  insert into public.payments (direction, kind, method, amount, status, customer_id, reference, external_ref, note, recorded_by_name, confirmed_at, branch_id)
  values ('in', 'order', public.clean_method(p_method), p_amount, 'confirmed', o.customer_id, p_external_ref, p_external_ref, 'Verified by payment provider', 'Payment gateway', now(), o.branch_id)
  returning * into pm;
  insert into public.payment_allocations (payment_id, order_id, amount) values (pm.id, o.id, p_amount);
  if o.status in ('new', 'awaiting_confirmation') then
    update public.online_orders set status = 'confirmed', hold_until = null where id = o.id;
    insert into public.order_status_history (order_id, from_status, to_status, note) values (o.id, o.status, 'confirmed', 'Payment verified by provider');
  end if;
  perform public.notify_perm('orders.manage', 'order_paid', 'Paid online: ' || o.order_no, format('GHS %s received from %s.', p_amount, o.customer_name), '/manage/orders/' || o.id);
  return jsonb_build_object('ok', true, 'payment_no', pm.payment_no);
end $$;
revoke execute on function public.record_gateway_payment(text, numeric, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- status changes
create or replace function public.release_order_reservations(o public.online_orders, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.stock_reservations;
begin
  for r in select * from public.stock_reservations where order_id = o.id and status = 'active' for update loop
    perform public.apply_stock_movement(r.branch_id, r.variant_id, 'reservation_release', 0, 'order', o.id, o.order_no, p_reason, -r.qty);
    update public.stock_reservations set status = 'released', closed_at = now() where id = r.id;
  end loop;
end $$;
revoke execute on function public.release_order_reservations(public.online_orders, text) from public, anon, authenticated;

create or replace function public.set_order_status(p_order uuid, p_status public.order_status, p_note text default null) returns public.online_orders
language plpgsql security definer set search_path = public as $$
declare o public.online_orders; s public.sales; allowed public.order_status[]; it public.order_items; items jsonb;
begin
  if not public.has_perm('orders.manage') then raise exception 'You are not allowed to update orders.' using errcode = '42501'; end if;
  select * into o from public.online_orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found.'; end if;
  allowed := case o.status
    when 'new' then array['awaiting_confirmation', 'confirmed', 'cancelled']
    when 'awaiting_confirmation' then array['confirmed', 'cancelled']
    when 'confirmed' then array['processing', 'ready_for_pickup', 'dispatched', 'delivered', 'cancelled']
    when 'processing' then array['ready_for_pickup', 'dispatched', 'delivered', 'cancelled']
    when 'ready_for_pickup' then array['delivered', 'cancelled']
    when 'dispatched' then array['delivered', 'cancelled', 'returned']
    when 'delivered' then array['returned']
    else array[]::text[] end::public.order_status[];
  if not (p_status = any(allowed)) then raise exception 'An order that is % cannot be changed to %.', replace(o.status::text, '_', ' '), replace(p_status::text, '_', ' '); end if;
  if p_status = 'ready_for_pickup' and o.fulfilment <> 'pickup' then raise exception 'This order is for delivery.'; end if;
  if p_status = 'dispatched' and o.fulfilment <> 'delivery' then raise exception 'This order is for pickup.'; end if;
  if p_status in ('cancelled', 'returned') and coalesce(length(trim(p_note)), 0) < 3 then raise exception 'Give a reason.'; end if;

  if p_status = 'cancelled' then
    perform public.release_order_reservations(o, 'Order cancelled: ' || trim(p_note));
    update public.payments set status = 'reversed', reversed_by = auth.uid(), reversed_at = now(), reverse_reason = 'Order ' || o.order_no || ' cancelled'
      where status = 'pending' and id in (select payment_id from public.payment_allocations where order_id = o.id);
    if public.order_paid(o) > 0 then
      perform public.notify_perm('reports.financial', 'refund_needed', 'Refund needed: ' || o.order_no,
        format('Cancelled order had GHS %s paid. Refund the customer and reverse the payment.', public.order_paid(o)), '/manage/orders/' || o.id);
    end if;
    update public.deliveries set status = 'returned', updated_by = auth.uid() where order_id = o.id and status not in ('delivered');
  elsif p_status = 'delivered' then
    -- convert to one sale; stock reserved for the order is deducted once (order_fulfilment movement)
    select jsonb_agg(jsonb_build_object('variant_id', variant_id, 'qty', qty, 'unit_price', unit_price, 'discount', discount)) into items from public.order_items where order_id = o.id;
    s := public.complete_sale(jsonb_build_object('customer_id', o.customer_id, 'channel', 'online', 'order_id', o.id, 'delivery_fee', o.delivery_fee,
                                                 'items', items, 'payments', '[]'::jsonb, 'notes', 'Online order ' || o.order_no), true);
    update public.stock_reservations set status = 'fulfilled', closed_at = now() where order_id = o.id and status = 'active';
    update public.online_orders set sale_id = s.id where id = o.id;
    update public.deliveries set status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_by = auth.uid() where order_id = o.id;
    perform public.notify_perm('deliveries.manage', 'order_delivered', 'Delivered: ' || o.order_no, format('%s · sale %s', o.customer_name, s.sale_no), '/manage/orders/' || o.id);
  elsif p_status = 'returned' then
    if o.sale_id is not null then raise exception 'Record the return on the sale (Returns) so stock and money are handled correctly.'; end if;
    perform public.release_order_reservations(o, 'Order returned: ' || trim(p_note));
    update public.deliveries set status = 'returned', updated_by = auth.uid() where order_id = o.id;
  elsif p_status = 'dispatched' then
    update public.deliveries set status = 'dispatched', dispatched_at = coalesce(dispatched_at, now()), updated_by = auth.uid() where order_id = o.id;
  end if;

  update public.online_orders set status = p_status, hold_until = case when p_status in ('new', 'awaiting_confirmation') then hold_until end,
    assigned_to = coalesce(assigned_to, auth.uid()) where id = o.id returning * into o;
  insert into public.order_status_history (order_id, from_status, to_status, note, changed_by, changed_by_name)
  values (o.id, (select to_status from public.order_status_history where order_id = o.id order by at desc, id desc limit 1), p_status, nullif(trim(p_note), ''), auth.uid(), public.current_user_name());
  return o;
end $$;

create or replace function public.update_delivery(p_order uuid, p jsonb) returns public.deliveries
language plpgsql security definer set search_path = public as $$
declare d public.deliveries; o public.online_orders; st text := nullif(p->>'status', '');
begin
  if not public.has_perm('deliveries.manage') then raise exception 'You are not allowed to manage deliveries.' using errcode = '42501'; end if;
  select * into d from public.deliveries where order_id = p_order for update;
  select * into o from public.online_orders where id = p_order;
  if d.id is null then raise exception 'This order has no delivery.'; end if;
  if st is not null and st not in ('awaiting_dispatch', 'dispatched', 'in_transit', 'failed') then raise exception 'Use the order status to mark delivered or returned.'; end if;
  if st = 'failed' and coalesce(length(trim(p->>'failure_reason')), 0) < 3 then raise exception 'Say why the delivery failed.'; end if;
  update public.deliveries set
    delivery_person = case when p ? 'delivery_person' then nullif(trim(p->>'delivery_person'), '') else delivery_person end,
    delivery_phone = case when p ? 'delivery_phone' then nullif(trim(p->>'delivery_phone'), '') else delivery_phone end,
    notes = case when p ? 'notes' then nullif(trim(p->>'notes'), '') else notes end,
    proof_path = case when p ? 'proof_path' then nullif(p->>'proof_path', '') else proof_path end,
    status = coalesce(st, status),
    dispatched_at = case when st in ('dispatched', 'in_transit') then coalesce(dispatched_at, now()) else dispatched_at end,
    failure_reason = case when st = 'failed' then trim(p->>'failure_reason') else failure_reason end,
    updated_by = auth.uid()
  where id = d.id returning * into d;
  if st in ('dispatched', 'in_transit') and o.status in ('confirmed', 'processing') then
    perform public.set_order_status(p_order, 'dispatched', 'Delivery ' || st);
  end if;
  if st = 'failed' then
    perform public.notify_perm('deliveries.manage', 'delivery_failed', 'Delivery failed: ' || o.order_no, d.failure_reason, '/manage/orders/' || o.id);
  end if;
  return d;
end $$;

-- Unpaid website orders that were never confirmed release their stock after the hold period (daily/hourly cron).
create or replace function public.expire_unconfirmed_orders() returns int
language plpgsql security definer set search_path = public as $$
declare o public.online_orders; n int := 0;
begin
  for o in select * from public.online_orders where status = 'new' and hold_until < now() and public.order_paid(online_orders) = 0 and public.order_pending(online_orders) = 0 for update skip locked loop
    perform public.release_order_reservations(o, 'Not confirmed in time');
    update public.online_orders set status = 'cancelled', hold_until = null where id = o.id;
    insert into public.order_status_history (order_id, from_status, to_status, note) values (o.id, 'new', 'cancelled', 'Automatically cancelled: not confirmed or paid in time');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.expire_unconfirmed_orders() from public, anon, authenticated;

-- ---------------------------------------------------------------- storefront catalogue (no login, no costs)
create or replace function public.storefront_catalogue() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'business', public.get_business_info(),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'slug', slug, 'parent_id', parent_id, 'description', description) order by sort_order, name), '[]')
                   from public.product_categories where active and show_online),
    'products', (select coalesce(jsonb_agg(x order by x->>'name'), '[]') from (
      select jsonb_build_object('id', p.id, 'name', p.name, 'brand', p.brand, 'description', p.description, 'category_id', p.category_id, 'subcategory_id', p.subcategory_id,
        'images', (select coalesce(jsonb_agg(jsonb_build_object('path', i.storage_path, 'variant_id', i.variant_id) order by i.is_primary desc, i.sort_order), '[]') from public.product_images i where i.product_id = p.id),
        'variants', (select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'size', v.size, 'colour', v.colour, 'age_group', v.age_group, 'price', v.retail_price,
                       'available', greatest(coalesce(s.on_hand - s.reserved, 0), 0)) order by v.sort_order)
                     from public.product_variants v left join public.stock_levels s on s.variant_id = v.id and s.branch_id = public.main_branch_id() where v.product_id = p.id and v.active)) as x
      from public.products p join public.product_categories c on c.id = p.category_id
      where p.active and p.show_online and c.active and c.show_online and exists (select 1 from public.product_variants v where v.product_id = p.id and v.active)) t))
$$;

-- ---------------------------------------------------------------- dashboard: orders
create or replace function public.order_counts() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_object_agg(status, n) from (select status::text, count(*) n from public.online_orders
    where (created_at > now() - interval '90 days' or status not in ('delivered', 'cancelled', 'returned'))
      and (public.has_perm('orders.manage') or public.has_perm('orders.enter') or public.has_perm('deliveries.manage') or public.has_perm('reports.sales'))
    group by status) t
$$;

-- ---------------------------------------------------------------- triggers, RLS, grants
create trigger trg_touch_orders before update on public.online_orders for each row execute function public.touch_updated_at();
create trigger trg_touch_deliveries before update on public.deliveries for each row execute function public.touch_updated_at();
create trigger trg_audit_orders after insert or update on public.online_orders for each row execute function public.audit_trigger();
create trigger trg_audit_deliveries after insert or update on public.deliveries for each row execute function public.audit_trigger();
create trigger trg_order_items_immutable before update or delete on public.order_items for each row execute function public.block_change();
create trigger trg_order_history_immutable before update or delete on public.order_status_history for each row execute function public.block_change();
create trigger trg_orders_nodelete before delete on public.online_orders for each row execute function public.block_delete();

alter table public.online_orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_status_history enable row level security;
alter table public.stock_reservations enable row level security;
alter table public.deliveries enable row level security;
alter table public.delivery_items enable row level security;
revoke all on public.online_orders, public.order_items, public.order_status_history, public.stock_reservations, public.deliveries, public.delivery_items from anon, authenticated;

create policy orders_read on public.online_orders for select to authenticated using (public.has_perm('orders.manage') or public.has_perm('orders.enter') or public.has_perm('deliveries.manage') or public.has_perm('reports.sales'));
create policy order_items_read on public.order_items for select to authenticated using (exists (select 1 from public.online_orders o where o.id = order_id));
create policy order_history_read on public.order_status_history for select to authenticated using (exists (select 1 from public.online_orders o where o.id = order_id));
create policy reservations_read on public.stock_reservations for select to authenticated using (public.has_perm('inventory.view') or public.has_perm('orders.manage'));
create policy deliveries_read on public.deliveries for select to authenticated using (exists (select 1 from public.online_orders o where o.id = order_id));
create policy delivery_items_read on public.delivery_items for select to authenticated using (exists (select 1 from public.deliveries d where d.id = delivery_id));
grant select on public.online_orders, public.order_items, public.order_status_history, public.stock_reservations, public.deliveries, public.delivery_items to authenticated;

drop policy if exists payments_read on public.payments;
create policy payments_read on public.payments for select to authenticated using (
  public.has_perm('reports.financial') or public.has_perm('orders.verify_payment') or recorded_by = auth.uid()
  or (direction = 'in' and (public.has_perm('customers.payments') or public.has_perm('sales.view_all') or (kind = 'order' and public.has_perm('orders.manage'))))
  or (direction = 'out' and public.has_perm('suppliers.payments')));

-- delivery proof photos: private bucket, staff only
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('delivery-proofs', 'delivery-proofs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']) on conflict (id) do nothing;
create policy delivery_proofs_read on storage.objects for select to authenticated using (bucket_id = 'delivery-proofs' and public.has_perm('deliveries.manage'));
create policy delivery_proofs_upload on storage.objects for insert to authenticated with check (bucket_id = 'delivery-proofs' and public.has_perm('deliveries.manage'));

revoke execute on all functions in schema public from public, anon;
grant execute on function public.enter_order(jsonb), public.record_order_payment(uuid, numeric, text, text, boolean), public.set_order_status(uuid, public.order_status, text),
  public.update_delivery(uuid, jsonb), public.order_paid(public.online_orders), public.order_pending(public.online_orders), public.order_balance(public.online_orders),
  public.order_counts(), public.sale_paid_total(uuid, text[]), public.sale_receipt(uuid), public.amount_paid(public.sales), public.sale_balance(uuid),
  public.update_business_settings(jsonb) to authenticated;
-- the storefront (no login)
grant execute on function public.get_business_info(), public.storefront_catalogue(), public.place_order(jsonb), public.track_order(text, text),
  public.submit_payment_reference(text, text, text, text, numeric) to anon, authenticated;
