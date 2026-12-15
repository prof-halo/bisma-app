-- BISMA — Phase 3: customers, POS sales, receipts, payments (split / credit), purchases with partial receipts, suppliers.
-- Money rules:
--  * Revenue (sale total) and money received (confirmed payments) are separate. Balance = total − confirmed allocations.
--  * "Credit" is not a payment method; it is whatever is left unpaid. A credit sale needs a customer.
--  * A payment marked pending (e.g. MoMo not yet seen) does not reduce the balance until confirmed.
--  * Each payment's external reference is unique, so a provider confirmation can never be recorded twice.
--  * Sales store the price charged and link to the stock movement that holds the cost (COGS) at the time of sale.

-- ---------------------------------------------------------------- customers
create sequence public.customer_seq start 101;
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  customer_no text not null unique default ('C-' || nextval('public.customer_seq')),
  name text not null check (length(trim(name)) between 2 and 100),
  phone text,
  email text,
  address text,
  landmark text,
  notes text,
  credit_limit numeric(12,2) check (credit_limit >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users(id) default auth.uid()
);
create unique index customers_phone on public.customers (regexp_replace(phone, '[^0-9]', '', 'g')) where phone is not null and active;
create index customers_name on public.customers (lower(name));

-- ---------------------------------------------------------------- sales
create sequence public.sale_seq start 1001;
create table public.sales (
  id uuid primary key default gen_random_uuid(),
  sale_no text not null unique default ('S-' || nextval('public.sale_seq')),
  client_ref text unique,                                   -- idempotency key from the device (double-tap / retry safe)
  branch_id uuid not null references public.branches(id) default public.main_branch_id(),
  channel text not null default 'shop' check (channel in ('shop', 'online')),
  order_id uuid,                                             -- set when an online order is converted (Phase 4)
  customer_id uuid references public.customers(id),
  customer_name text,
  status text not null default 'completed' check (status in ('completed', 'voided')),
  subtotal numeric(12,2) not null check (subtotal >= 0),     -- before discounts
  discount_total numeric(12,2) not null default 0 check (discount_total >= 0),
  delivery_fee numeric(12,2) not null default 0 check (delivery_fee >= 0),   -- delivery income, kept apart from product revenue
  total numeric(12,2) not null check (total >= 0),           -- subtotal − discount + delivery_fee
  notes text,
  sold_by uuid not null references public.users(id) default auth.uid(),
  sold_by_name text,
  sold_at timestamptz not null default now(),
  voided_by uuid references public.users(id),
  voided_at timestamptz,
  void_reason text,
  check (total = subtotal - discount_total + delivery_fee)
);
create index sales_sold_at on public.sales(sold_at desc);
create index sales_customer on public.sales(customer_id);
create index sales_sold_by on public.sales(sold_by, sold_at desc);

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id),
  variant_id uuid not null references public.product_variants(id),
  product_id uuid not null references public.products(id),
  product_name text not null,
  variant_name text not null,
  sku text not null,
  qty numeric(12,2) not null check (qty > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),          -- price charged at the time (never changes)
  price_type text not null default 'retail' check (price_type in ('retail', 'wholesale')),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  line_total numeric(12,2) not null check (line_total >= 0),
  movement_id uuid references public.stock_movements(id),            -- cost of goods sold lives on this movement
  check (line_total = qty * unit_price - discount)
);
create index sale_items_sale on public.sale_items(sale_id);
create index sale_items_variant on public.sale_items(variant_id);

-- ---------------------------------------------------------------- payments
create sequence public.payment_seq start 1001;
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  payment_no text not null unique default ('P-' || nextval('public.payment_seq')),
  direction text not null check (direction in ('in', 'out')),        -- in: from customers; out: to suppliers / refunds
  kind text not null check (kind in ('sale', 'customer_repayment', 'order', 'supplier_payment', 'refund')),
  method text not null check (method in ('cash', 'momo', 'bank', 'card')),
  amount numeric(12,2) not null check (amount > 0),
  status text not null default 'confirmed' check (status in ('pending', 'confirmed', 'reversed')),
  customer_id uuid references public.customers(id),
  supplier_id uuid references public.suppliers(id),
  reference text,                                                    -- MoMo transaction ID, bank ref, etc.
  external_ref text unique,                                          -- provider reference (Paystack) — dedupes confirmations
  note text,
  paid_at timestamptz not null default now(),
  recorded_by uuid references public.users(id) default auth.uid(),
  recorded_by_name text,
  confirmed_by uuid references public.users(id),
  confirmed_at timestamptz,
  reversed_by uuid references public.users(id),
  reversed_at timestamptz,
  reverse_reason text,
  branch_id uuid not null references public.branches(id) default public.main_branch_id(),
  created_at timestamptz not null default now()
);
create index payments_paid_at on public.payments(paid_at desc);
create index payments_customer on public.payments(customer_id);
create index payments_supplier on public.payments(supplier_id);
create unique index payments_momo_ref on public.payments (method, lower(reference)) where method in ('momo', 'bank') and reference is not null and status <> 'reversed';

-- Which sale / purchase a payment settles.
create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id),
  sale_id uuid references public.sales(id),
  purchase_id uuid,                                                  -- FK added below
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  check ((sale_id is not null) <> (purchase_id is not null))
);
create index payment_allocations_sale on public.payment_allocations(sale_id);
create index payment_allocations_purchase on public.payment_allocations(purchase_id);
create index payment_allocations_payment on public.payment_allocations(payment_id);

-- ---------------------------------------------------------------- purchases
create sequence public.purchase_seq start 1001;
create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  purchase_no text not null unique default ('PO-' || nextval('public.purchase_seq')),
  supplier_id uuid not null references public.suppliers(id),
  branch_id uuid not null references public.branches(id) default public.main_branch_id(),
  supplier_invoice_no text,
  invoice_date date,
  due_date date,
  status text not null default 'ordered' check (status in ('ordered', 'partially_received', 'received', 'cancelled')),
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  delivery_cost numeric(12,2) not null default 0 check (delivery_cost >= 0),
  other_costs numeric(12,2) not null default 0 check (other_costs >= 0),
  total numeric(12,2) not null default 0 check (total >= 0),
  notes text,
  created_by uuid references public.users(id) default auth.uid(),
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_by uuid references public.users(id),
  cancel_reason text,
  check (total = subtotal - discount + delivery_cost + other_costs)
);
create index purchases_supplier on public.purchases(supplier_id, created_at desc);
alter table public.payment_allocations add constraint payment_allocations_purchase_fk foreign key (purchase_id) references public.purchases(id);

create table public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id),
  variant_id uuid not null references public.product_variants(id),
  qty_ordered numeric(12,2) not null check (qty_ordered > 0),
  qty_received numeric(12,2) not null default 0 check (qty_received >= 0),
  unit_cost numeric(12,4) not null check (unit_cost >= 0),          -- supplier price per unit
  line_discount numeric(12,2) not null default 0 check (line_discount >= 0),
  line_total numeric(12,2) not null check (line_total >= 0),
  landed_unit_cost numeric(14,4) not null default 0,                -- incl. share of delivery/other costs and header discount
  check (qty_received <= qty_ordered),
  unique (purchase_id, variant_id)
);

create sequence public.receipt_seq start 1001;
create table public.purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique default ('GRN-' || nextval('public.receipt_seq')),
  purchase_id uuid not null references public.purchases(id),
  received_at timestamptz not null default now(),
  received_by uuid references public.users(id) default auth.uid(),
  received_by_name text,
  note text
);
create table public.purchase_receipt_items (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.purchase_receipts(id),
  purchase_item_id uuid not null references public.purchase_items(id),
  qty numeric(12,2) not null check (qty > 0),
  movement_id uuid not null references public.stock_movements(id)
);

-- ---------------------------------------------------------------- balances (read models)
create or replace view public.sale_balances with (security_invoker = true) as
select s.id as sale_id, s.total,
       coalesce((select sum(a.amount) from public.payment_allocations a join public.payments p on p.id = a.payment_id where a.sale_id = s.id and p.status = 'confirmed'), 0) as paid,
       coalesce((select sum(a.amount) from public.payment_allocations a join public.payments p on p.id = a.payment_id where a.sale_id = s.id and p.status = 'pending'), 0) as pending,
       s.total - coalesce((select sum(a.amount) from public.payment_allocations a join public.payments p on p.id = a.payment_id where a.sale_id = s.id and p.status = 'confirmed'), 0) as balance
from public.sales s where s.status = 'completed';

create or replace view public.purchase_balances with (security_invoker = true) as
select pu.id as purchase_id, pu.supplier_id, pu.total,
       coalesce((select sum(a.amount) from public.payment_allocations a join public.payments p on p.id = a.payment_id where a.purchase_id = pu.id and p.status = 'confirmed'), 0) as paid,
       pu.total - coalesce((select sum(a.amount) from public.payment_allocations a join public.payments p on p.id = a.payment_id where a.purchase_id = pu.id and p.status = 'confirmed'), 0) as balance
from public.purchases pu where pu.status <> 'cancelled';

create or replace view public.customer_balances with (security_invoker = true) as
select c.id as customer_id, c.name, c.phone,
       coalesce(sum(b.total), 0) as total_purchases, coalesce(sum(b.paid), 0) as total_paid, coalesce(sum(b.balance), 0) as balance,
       count(b.sale_id) as sales_count, max(s.sold_at) as last_purchase_at
from public.customers c
left join public.sales s on s.customer_id = c.id and s.status = 'completed'
left join public.sale_balances b on b.sale_id = s.id
group by c.id;

create or replace view public.supplier_balances with (security_invoker = true) as
select su.id as supplier_id, su.name, coalesce(sum(b.total), 0) as total_purchases, coalesce(sum(b.paid), 0) as total_paid, coalesce(sum(b.balance), 0) as balance,
       min(pu.due_date) filter (where b.balance > 0) as next_due
from public.suppliers su
left join public.purchases pu on pu.supplier_id = su.id and pu.status <> 'cancelled'
left join public.purchase_balances b on b.purchase_id = pu.id
group by su.id;

-- Computed fields for the API: select("*, amount_paid, balance") on sales / purchases.
create or replace function public.amount_paid(s public.sales) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(a.amount), 0) from public.payment_allocations a join public.payments p on p.id = a.payment_id where a.sale_id = s.id and p.status = 'confirmed' $$;
create or replace function public.balance(s public.sales) returns numeric language sql stable security definer set search_path = public as $$
  select case when s.status = 'voided' then 0 else s.total - public.amount_paid(s) end $$;
create or replace function public.amount_paid(pu public.purchases) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(a.amount), 0) from public.payment_allocations a join public.payments p on p.id = a.payment_id where a.purchase_id = pu.id and p.status = 'confirmed' $$;
create or replace function public.balance(pu public.purchases) returns numeric language sql stable security definer set search_path = public as $$
  select case when pu.status = 'cancelled' then 0 else pu.total - public.amount_paid(pu) end $$;

-- ---------------------------------------------------------------- helpers
create or replace function public.sale_balance(p_sale uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select s.total - coalesce((select sum(a.amount) from public.payment_allocations a join public.payments p on p.id = a.payment_id
                             where a.sale_id = s.id and p.status in ('confirmed', 'pending')), 0)
  from public.sales s where s.id = p_sale
$$;   -- open amount that can still take payments (pending counts so we never over-collect)

create or replace function public.purchase_open(p_purchase uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select pu.total - coalesce((select sum(a.amount) from public.payment_allocations a join public.payments p on p.id = a.payment_id
                              where a.purchase_id = pu.id and p.status in ('confirmed', 'pending')), 0)
  from public.purchases pu where pu.id = p_purchase
$$;

create or replace function public.clean_method(p text) returns text language sql immutable as $$
  select case lower(trim(coalesce(p, ''))) when 'mobile money' then 'momo' when 'mobile_money' then 'momo' when 'bank transfer' then 'bank' else lower(trim(coalesce(p, ''))) end
$$;

-- ---------------------------------------------------------------- customers
create or replace function public.upsert_customer(p jsonb) returns public.customers
language plpgsql security definer set search_path = public as $$
declare c public.customers; ph text := nullif(trim(p->>'phone'), '');
begin
  if not (public.has_perm('customers.manage') or public.has_perm('sales.record') or public.has_perm('orders.enter')) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if nullif(p->>'id', '') is not null then
    if not public.has_perm('customers.manage') then raise exception 'Not allowed to edit customers.' using errcode = '42501'; end if;
    update public.customers set name = coalesce(nullif(trim(p->>'name'), ''), name), phone = case when p ? 'phone' then ph else phone end,
      email = case when p ? 'email' then nullif(trim(p->>'email'), '') else email end, address = case when p ? 'address' then nullif(trim(p->>'address'), '') else address end,
      landmark = case when p ? 'landmark' then nullif(trim(p->>'landmark'), '') else landmark end, notes = case when p ? 'notes' then nullif(trim(p->>'notes'), '') else notes end,
      credit_limit = case when p ? 'credit_limit' and public.is_ceo() then nullif(p->>'credit_limit', '')::numeric else credit_limit end,
      active = coalesce((p->>'active')::boolean, active)
    where id = (p->>'id')::uuid returning * into c;
    if c.id is null then raise exception 'Customer not found.'; end if;
    return c;
  end if;
  if ph is not null then
    select * into c from public.customers where active and regexp_replace(phone, '[^0-9]', '', 'g') = regexp_replace(ph, '[^0-9]', '', 'g');
    if c.id is not null then return c; end if;   -- same phone = same customer
  end if;
  insert into public.customers (name, phone, email, address, landmark, notes)
  values (trim(p->>'name'), ph, nullif(trim(p->>'email'), ''), nullif(trim(p->>'address'), ''), nullif(trim(p->>'landmark'), ''), nullif(trim(p->>'notes'), ''))
  returning * into c;
  return c;
end $$;

-- ---------------------------------------------------------------- POS: complete a sale
/*
  p = { client_ref, customer_id?, notes?, channel?, order_id?, delivery_fee?,
        items: [{ variant_id, qty, price_type?: 'retail'|'wholesale', discount? }],
        payments: [{ method: cash|momo|bank|card, amount, reference?, received?: bool }] }
  Prices always come from the database (current price), never from the device.
*/
create or replace function public.complete_sale(p jsonb, p_from_order boolean default false) returns public.sales
language plpgsql security definer set search_path = public as $$
declare
  me public.users; s public.sales; it jsonb; v public.product_variants; pr public.products; qty numeric; price numeric; disc numeric;
  sub numeric := 0; dsum numeric := 0; paid numeric := 0; pay jsonb; pm public.payments; m public.stock_movements; cust public.customers;
  ptype text; fee numeric := coalesce(nullif(p->>'delivery_fee', '')::numeric, 0); status text; n int := 0;
begin
  select * into me from public.users where id = auth.uid() and active;
  if me.id is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not p_from_order and not public.has_perm('sales.record') then raise exception 'You are not allowed to record sales.' using errcode = '42501'; end if;
  if nullif(p->>'client_ref', '') is not null then
    select * into s from public.sales where client_ref = p->>'client_ref';
    if s.id is not null then return s; end if;   -- already saved (retry / double tap)
  end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then raise exception 'The cart is empty.'; end if;
  if nullif(p->>'customer_id', '') is not null then
    select * into cust from public.customers where id = (p->>'customer_id')::uuid;
    if cust.id is null then raise exception 'Customer not found.'; end if;
  end if;

  insert into public.sales (client_ref, channel, order_id, customer_id, customer_name, subtotal, discount_total, delivery_fee, total, notes, sold_by, sold_by_name)
  values (nullif(p->>'client_ref', ''), coalesce(nullif(p->>'channel', ''), 'shop'), nullif(p->>'order_id', '')::uuid, cust.id, cust.name, 0, 0, 0, 0, nullif(trim(p->>'notes'), ''), me.id, me.full_name)
  returning * into s;

  for it in select * from jsonb_array_elements(p->'items') loop
    n := n + 1;
    select * into v from public.product_variants where id = (it->>'variant_id')::uuid;
    select * into pr from public.products where id = v.product_id;
    if v.id is null or not v.active or not pr.active then raise exception 'A product in the cart is no longer available.'; end if;
    qty := (it->>'qty')::numeric;
    if qty is null or qty <= 0 or qty <> trunc(qty) then raise exception 'Enter a whole quantity for %.', pr.name; end if;
    ptype := coalesce(nullif(it->>'price_type', ''), 'retail');
    price := case when ptype = 'wholesale' then v.wholesale_price else v.retail_price end;
    if p_from_order and it ? 'unit_price' then price := (it->>'unit_price')::numeric; end if;   -- order keeps the price the customer was quoted
    if price is null then raise exception '% has no wholesale price.', pr.name; end if;
    disc := coalesce(nullif(it->>'discount', '')::numeric, 0);
    if disc < 0 or disc > qty * price then raise exception 'Discount on % is not valid.', pr.name; end if;
    if (disc > 0 or ptype = 'wholesale') and not p_from_order and not public.has_perm('sales.discount') then
      raise exception 'You are not allowed to give discounts or wholesale prices.' using errcode = '42501';
    end if;
    if p_from_order then
      -- stock was reserved by the order: release the reservation and deduct in one movement
      m := public.apply_stock_movement(s.branch_id, v.id, 'order_fulfilment', -qty, 'sale', s.id, s.sale_no, 'Online order fulfilled', -qty);
    else
      m := public.apply_stock_movement(s.branch_id, v.id, 'sale', -qty, 'sale', s.id, s.sale_no, null);
    end if;
    insert into public.sale_items (sale_id, variant_id, product_id, product_name, variant_name, sku, qty, unit_price, price_type, discount, line_total, movement_id)
    values (s.id, v.id, pr.id, pr.name, v.name, v.sku, qty, price, ptype, disc, qty * price - disc, m.id);
    sub := sub + qty * price; dsum := dsum + disc;
  end loop;
  if fee < 0 then raise exception 'Delivery fee cannot be negative.'; end if;
  update public.sales set subtotal = sub, discount_total = dsum, delivery_fee = fee, total = sub - dsum + fee where id = s.id returning * into s;

  for pay in select * from jsonb_array_elements(coalesce(p->'payments', '[]'::jsonb)) loop
    if coalesce((pay->>'amount')::numeric, 0) <= 0 then continue; end if;
    if public.clean_method(pay->>'method') not in ('cash', 'momo', 'bank', 'card') then raise exception 'Unknown payment method %.', pay->>'method'; end if;
    paid := paid + (pay->>'amount')::numeric;
    if paid > s.total then raise exception 'Payments (%) are more than the total (%). Enter only the amount applied; give change separately.', paid, s.total; end if;
    status := case when coalesce((pay->>'received')::boolean, true) then 'confirmed' else 'pending' end;
    insert into public.payments (direction, kind, method, amount, status, customer_id, reference, recorded_by_name, confirmed_by, confirmed_at, branch_id)
    values ('in', case when p_from_order then 'order' else 'sale' end, public.clean_method(pay->>'method'), (pay->>'amount')::numeric, status, cust.id,
            nullif(trim(pay->>'reference'), ''), me.full_name, case when status = 'confirmed' then me.id end, case when status = 'confirmed' then now() end, s.branch_id)
    returning * into pm;
    insert into public.payment_allocations (payment_id, sale_id, amount) values (pm.id, s.id, pm.amount);
  end loop;
  if paid < s.total and cust.id is null then
    raise exception 'GHS % is unpaid. Choose a customer to record it as credit, or record full payment.', s.total - paid;
  end if;
  if paid < s.total and cust.credit_limit is not null and not p_from_order then
    if (select coalesce(sum(balance), 0) from public.sale_balances b join public.sales x on x.id = b.sale_id where x.customer_id = cust.id) > cust.credit_limit then
      raise exception '% would go over their credit limit of GHS %.', cust.name, cust.credit_limit;
    end if;
  end if;
  return s;
end $$;

-- ---------------------------------------------------------------- void a sale (reversal, nothing deleted)
create or replace function public.void_sale(p_sale uuid, p_reason text) returns public.sales
language plpgsql security definer set search_path = public as $$
declare s public.sales; it public.sale_items; c numeric;
begin
  if not public.has_perm('sales.void') then raise exception 'Only the CEO can void sales.' using errcode = '42501'; end if;
  if coalesce(length(trim(p_reason)), 0) < 3 then raise exception 'Give a reason for voiding.'; end if;
  select * into s from public.sales where id = p_sale for update;
  if s.id is null then raise exception 'Sale not found.'; end if;
  if s.status = 'voided' then raise exception 'This sale is already voided.'; end if;
  if s.order_id is not null then raise exception 'This sale came from an online order. Record a return on the order instead.'; end if;
  for it in select * from public.sale_items where sale_id = s.id loop
    select unit_cost into c from public.stock_movement_costs where movement_id = it.movement_id;
    perform public.apply_stock_movement(s.branch_id, it.variant_id, 'sale_reversal', it.qty, 'sale', s.id, s.sale_no, 'Void: ' || trim(p_reason), 0, 0, c);
  end loop;
  update public.payments set status = 'reversed', reversed_by = auth.uid(), reversed_at = now(), reverse_reason = 'Sale ' || s.sale_no || ' voided: ' || trim(p_reason)
  where id in (select payment_id from public.payment_allocations where sale_id = s.id) and kind = 'sale' and status <> 'reversed';
  update public.sales set status = 'voided', voided_by = auth.uid(), voided_at = now(), void_reason = trim(p_reason) where id = s.id returning * into s;
  perform public.notify_perm('sales.void', 'sale_voided', 'Sale voided: ' || s.sale_no, format('%s voided %s (GHS %s). Reason: %s', public.current_user_name(), s.sale_no, s.total, s.void_reason), '/manage/sales/' || s.id);
  return s;
end $$;

-- ---------------------------------------------------------------- customer repayment (oldest debt first, or one sale)
create or replace function public.record_customer_payment(p_customer uuid, p_amount numeric, p_method text, p_reference text default null,
                                                           p_sale uuid default null, p_note text default null, p_received boolean default true) returns public.payments
language plpgsql security definer set search_path = public as $$
declare pm public.payments; left_ numeric := p_amount; r record; take numeric; cname text;
begin
  if not public.has_perm('customers.payments') then raise exception 'You are not allowed to record customer payments.' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount above 0.'; end if;
  if public.clean_method(p_method) not in ('cash', 'momo', 'bank', 'card') then raise exception 'Choose how they paid.'; end if;
  select name into cname from public.customers where id = p_customer;
  if cname is null then raise exception 'Customer not found.'; end if;
  if p_amount > (select coalesce(sum(public.sale_balance(s.id)), 0) from public.sales s where s.customer_id = p_customer and s.status = 'completed' and (p_sale is null or s.id = p_sale)) then
    raise exception 'That is more than % owes.', cname;
  end if;
  insert into public.payments (direction, kind, method, amount, status, customer_id, reference, note, recorded_by_name, confirmed_by, confirmed_at)
  values ('in', 'customer_repayment', public.clean_method(p_method), p_amount, case when p_received then 'confirmed' else 'pending' end, p_customer,
          nullif(trim(p_reference), ''), nullif(trim(p_note), ''), public.current_user_name(), case when p_received then auth.uid() end, case when p_received then now() end)
  returning * into pm;
  for r in select s.id from public.sales s where s.customer_id = p_customer and s.status = 'completed' and (p_sale is null or s.id = p_sale) order by s.sold_at loop
    exit when left_ <= 0;
    take := least(left_, public.sale_balance(r.id));
    if take > 0 then insert into public.payment_allocations (payment_id, sale_id, amount) values (pm.id, r.id, take); left_ := left_ - take; end if;
  end loop;
  perform public.notify_perm('reports.financial', 'customer_payment', 'Customer payment: ' || cname,
    format('GHS %s by %s recorded by %s (%s).', p_amount, pm.method, public.current_user_name(), pm.payment_no), '/manage/customers/' || p_customer);
  return pm;
end $$;

create or replace function public.confirm_payment(p_payment uuid) returns public.payments
language plpgsql security definer set search_path = public as $$
declare pm public.payments;
begin
  if not (public.has_perm('orders.verify_payment') or public.has_perm('reports.financial')) then raise exception 'Only the CEO can confirm payments.' using errcode = '42501'; end if;
  update public.payments set status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now() where id = p_payment and status = 'pending' returning * into pm;
  if pm.id is null then raise exception 'This payment is not waiting for confirmation.'; end if;
  return pm;
end $$;

create or replace function public.reverse_payment(p_payment uuid, p_reason text) returns public.payments
language plpgsql security definer set search_path = public as $$
declare pm public.payments;
begin
  if not public.is_ceo() then raise exception 'Only the CEO can reverse payments.' using errcode = '42501'; end if;
  if coalesce(length(trim(p_reason)), 0) < 3 then raise exception 'Give a reason.'; end if;
  update public.payments set status = 'reversed', reversed_by = auth.uid(), reversed_at = now(), reverse_reason = trim(p_reason)
  where id = p_payment and status <> 'reversed' returning * into pm;
  if pm.id is null then raise exception 'Payment not found or already reversed.'; end if;
  return pm;
end $$;

-- ---------------------------------------------------------------- purchases
/* p = { supplier_id, supplier_invoice_no?, invoice_date?, due_date?, discount?, delivery_cost?, other_costs?, notes?,
         items: [{ variant_id, qty, unit_cost, line_discount? }], receive_all?: bool, payment?: { method, amount, reference? } } */
create or replace function public.create_purchase(p jsonb) returns public.purchases
language plpgsql security definer set search_path = public as $$
declare pu public.purchases; it jsonb; sub numeric := 0; q numeric; uc numeric; ld numeric; rcv jsonb;
begin
  if not public.has_perm('purchases.record') then raise exception 'You are not allowed to record purchases.' using errcode = '42501'; end if;
  if not exists (select 1 from public.suppliers where id = nullif(p->>'supplier_id', '')::uuid and active) then raise exception 'Choose a supplier.'; end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then raise exception 'Add the products you bought.'; end if;
  insert into public.purchases (supplier_id, supplier_invoice_no, invoice_date, due_date, notes, created_by_name)
  values ((p->>'supplier_id')::uuid, nullif(trim(p->>'supplier_invoice_no'), ''), nullif(p->>'invoice_date', '')::date, nullif(p->>'due_date', '')::date,
          nullif(trim(p->>'notes'), ''), public.current_user_name())
  returning * into pu;
  for it in select * from jsonb_array_elements(p->'items') loop
    q := (it->>'qty')::numeric; uc := (it->>'unit_cost')::numeric; ld := coalesce(nullif(it->>'line_discount', '')::numeric, 0);
    if q is null or q <= 0 then raise exception 'Enter a quantity for every product.'; end if;
    if uc is null or uc < 0 then raise exception 'Enter the unit cost for every product.'; end if;
    if ld < 0 or ld > q * uc then raise exception 'A line discount is not valid.'; end if;
    insert into public.purchase_items (purchase_id, variant_id, qty_ordered, unit_cost, line_discount, line_total)
    values (pu.id, (it->>'variant_id')::uuid, q, uc, ld, round(q * uc - ld, 2));
    sub := sub + round(q * uc - ld, 2);
  end loop;
  update public.purchases set subtotal = sub, discount = coalesce(nullif(p->>'discount', '')::numeric, 0),
    delivery_cost = coalesce(nullif(p->>'delivery_cost', '')::numeric, 0), other_costs = coalesce(nullif(p->>'other_costs', '')::numeric, 0),
    total = sub - coalesce(nullif(p->>'discount', '')::numeric, 0) + coalesce(nullif(p->>'delivery_cost', '')::numeric, 0) + coalesce(nullif(p->>'other_costs', '')::numeric, 0)
  where id = pu.id returning * into pu;
  if pu.discount > pu.subtotal then raise exception 'The discount is more than the purchase value.'; end if;
  -- landed cost per unit: line value after discounts plus a share of extra costs, by value
  update public.purchase_items i set landed_unit_cost = round(
      (i.line_total + case when pu.subtotal > 0 then i.line_total / pu.subtotal * (pu.delivery_cost + pu.other_costs - pu.discount) else 0 end) / i.qty_ordered, 4)
  where i.purchase_id = pu.id;
  if coalesce((p->>'receive_all')::boolean, false) then
    select jsonb_agg(jsonb_build_object('purchase_item_id', id, 'qty', qty_ordered)) into rcv from public.purchase_items where purchase_id = pu.id;
    perform public.receive_purchase(pu.id, rcv, 'Received in full when recorded');
  end if;
  if p ? 'payment' and coalesce((p->'payment'->>'amount')::numeric, 0) > 0 then
    perform public.record_supplier_payment(pu.id, (p->'payment'->>'amount')::numeric, p->'payment'->>'method', p->'payment'->>'reference', null);
  end if;
  select * into pu from public.purchases where id = pu.id;
  return pu;
end $$;

-- Receive goods (full or partial). Only received goods increase stock and update the weighted-average cost.
create or replace function public.receive_purchase(p_purchase uuid, p_items jsonb, p_note text default null) returns public.purchase_receipts
language plpgsql security definer set search_path = public as $$
declare pu public.purchases; r public.purchase_receipts; it jsonb; pi public.purchase_items; q numeric; m public.stock_movements; any_ boolean := false;
begin
  if not public.has_perm('purchases.record') then raise exception 'You are not allowed to receive goods.' using errcode = '42501'; end if;
  select * into pu from public.purchases where id = p_purchase for update;
  if pu.id is null then raise exception 'Purchase not found.'; end if;
  if pu.status in ('received', 'cancelled') then raise exception 'This purchase is already %.', pu.status; end if;
  insert into public.purchase_receipts (purchase_id, received_by_name, note) values (pu.id, public.current_user_name(), nullif(trim(p_note), '')) returning * into r;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    q := coalesce(nullif(it->>'qty', '')::numeric, 0);
    continue when q = 0;
    select * into pi from public.purchase_items where id = (it->>'purchase_item_id')::uuid and purchase_id = pu.id for update;
    if pi.id is null then raise exception 'Item not on this purchase.'; end if;
    if q < 0 or pi.qty_received + q > pi.qty_ordered then raise exception 'You can receive at most % more of an item.', pi.qty_ordered - pi.qty_received; end if;
    m := public.apply_stock_movement(pu.branch_id, pi.variant_id, 'purchase_receipt', q, 'purchase', pu.id, pu.purchase_no || ' / ' || r.receipt_no,
                                     'Goods received', 0, 0, pi.landed_unit_cost);
    insert into public.purchase_receipt_items (receipt_id, purchase_item_id, qty, movement_id) values (r.id, pi.id, q, m.id);
    update public.purchase_items set qty_received = qty_received + q where id = pi.id;
    any_ := true;
  end loop;
  if not any_ then raise exception 'Enter the quantity received for at least one item.'; end if;
  update public.purchases set status = case when (select bool_and(qty_received = qty_ordered) from public.purchase_items where purchase_id = pu.id) then 'received' else 'partially_received' end
  where id = pu.id;
  return r;
end $$;

create or replace function public.cancel_purchase(p_purchase uuid, p_reason text) returns public.purchases
language plpgsql security definer set search_path = public as $$
declare pu public.purchases;
begin
  if not public.is_ceo() then raise exception 'Only the CEO can cancel purchases.' using errcode = '42501'; end if;
  select * into pu from public.purchases where id = p_purchase for update;
  if pu.status <> 'ordered' then raise exception 'Only purchases with nothing received can be cancelled. Use a supplier return instead.'; end if;
  if exists (select 1 from public.payment_allocations a join public.payments p on p.id = a.payment_id where a.purchase_id = pu.id and p.status <> 'reversed') then
    raise exception 'Reverse the payments on this purchase first.';
  end if;
  update public.purchases set status = 'cancelled', cancelled_by = auth.uid(), cancel_reason = trim(p_reason) where id = pu.id returning * into pu;
  return pu;
end $$;

create or replace function public.record_supplier_payment(p_purchase uuid, p_amount numeric, p_method text, p_reference text default null, p_note text default null) returns public.payments
language plpgsql security definer set search_path = public as $$
declare pu public.purchases; pm public.payments;
begin
  if not public.has_perm('suppliers.payments') then raise exception 'You are not allowed to record supplier payments.' using errcode = '42501'; end if;
  select * into pu from public.purchases where id = p_purchase for update;
  if pu.id is null or pu.status = 'cancelled' then raise exception 'Purchase not found.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount above 0.'; end if;
  if p_amount > public.purchase_open(pu.id) then raise exception 'That is more than the GHS % still owed on this purchase.', public.purchase_open(pu.id); end if;
  if public.clean_method(p_method) not in ('cash', 'momo', 'bank', 'card') then raise exception 'Choose how you paid.'; end if;
  insert into public.payments (direction, kind, method, amount, status, supplier_id, reference, note, recorded_by_name, confirmed_by, confirmed_at, branch_id)
  values ('out', 'supplier_payment', public.clean_method(p_method), p_amount, 'confirmed', pu.supplier_id, nullif(trim(p_reference), ''), nullif(trim(p_note), ''),
          public.current_user_name(), auth.uid(), now(), pu.branch_id)
  returning * into pm;
  insert into public.payment_allocations (payment_id, purchase_id, amount) values (pm.id, pu.id, p_amount);
  return pm;
end $$;

-- Supplier payment reminders (daily cron): purchases due within 3 days with a balance.
create or replace function public.check_supplier_due_alerts() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select pu.id, pu.purchase_no, pu.due_date, su.name, b.balance from public.purchases pu join public.suppliers su on su.id = pu.supplier_id
           join public.purchase_balances b on b.purchase_id = pu.id where b.balance > 0 and pu.due_date is not null and pu.due_date <= current_date + 3 loop
    insert into public.alert_log (kind, key) values ('supplier_due', r.id || ':' || r.due_date) on conflict do nothing;
    if found then
      perform public.notify_perm('suppliers.payments', 'supplier_due', 'Supplier payment due: ' || r.name,
        format('GHS %s on %s is due %s.', r.balance, r.purchase_no, to_char(r.due_date, 'DD Mon')), '/manage/purchases/' || r.id);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Receipt data for printing / sharing (anyone who can see the sale).
create or replace function public.sale_receipt(p_sale uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.sales;
begin
  select * into s from public.sales where id = p_sale;
  if s.id is null then raise exception 'Sale not found.'; end if;
  if not (public.has_perm('sales.view_all') or (s.sold_by = auth.uid() and public.is_active_user()) or public.has_perm('reports.sales')) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'sale', to_jsonb(s), 'business', public.get_business_info(),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', product_name, 'variant', variant_name, 'qty', qty, 'unit_price', unit_price, 'discount', discount, 'line_total', line_total) order by id), '[]') from public.sale_items where sale_id = s.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('method', p.method, 'amount', a.amount, 'status', p.status, 'reference', p.reference, 'paid_at', p.paid_at) order by p.paid_at), '[]')
                 from public.payment_allocations a join public.payments p on p.id = a.payment_id where a.sale_id = s.id and p.status <> 'reversed'),
    'paid', (select paid from public.sale_balances where sale_id = s.id),
    'pending', (select pending from public.sale_balances where sale_id = s.id),
    'balance', (select balance from public.sale_balances where sale_id = s.id),
    'customer', (select jsonb_build_object('name', name, 'phone', phone) from public.customers where id = s.customer_id));
end $$;

-- ---------------------------------------------------------------- triggers, RLS, grants
create trigger trg_touch_customers before update on public.customers for each row execute function public.touch_updated_at();
create trigger trg_touch_purchases before update on public.purchases for each row execute function public.touch_updated_at();
create trigger trg_audit_customers after insert or update or delete on public.customers for each row execute function public.audit_trigger();
create trigger trg_audit_sales after insert or update or delete on public.sales for each row execute function public.audit_trigger();
create trigger trg_audit_payments after insert or update or delete on public.payments for each row execute function public.audit_trigger();
create trigger trg_audit_purchases after insert or update or delete on public.purchases for each row execute function public.audit_trigger();
create trigger trg_audit_receipts after insert on public.purchase_receipts for each row execute function public.audit_trigger();
-- financial lines are permanent
create trigger trg_sale_items_immutable before update or delete on public.sale_items for each row execute function public.block_change();
create trigger trg_allocations_immutable before update or delete on public.payment_allocations for each row execute function public.block_change();
create trigger trg_receipt_items_immutable before update or delete on public.purchase_receipt_items for each row execute function public.block_change();
create or replace function public.block_delete() returns trigger language plpgsql as $$
begin raise exception '% records cannot be deleted. Void, cancel or reverse them instead.', tg_table_name; end $$;
create trigger trg_sales_nodelete before delete on public.sales for each row execute function public.block_delete();
create trigger trg_payments_nodelete before delete on public.payments for each row execute function public.block_delete();
create trigger trg_purchases_nodelete before delete on public.purchases for each row execute function public.block_delete();

alter table public.customers enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.payments enable row level security;
alter table public.payment_allocations enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.purchase_receipts enable row level security;
alter table public.purchase_receipt_items enable row level security;
revoke all on public.customers, public.sales, public.sale_items, public.payments, public.payment_allocations, public.purchases, public.purchase_items,
  public.purchase_receipts, public.purchase_receipt_items, public.sale_balances, public.purchase_balances, public.customer_balances, public.supplier_balances from anon, authenticated;

create policy customers_read on public.customers for select to authenticated using (public.has_perm('customers.manage') or public.has_perm('sales.record') or public.has_perm('orders.enter') or public.has_perm('reports.financial'));
grant select on public.customers, public.customer_balances to authenticated;

create policy sales_read on public.sales for select to authenticated using (public.has_perm('sales.view_all') or public.has_perm('reports.sales') or sold_by = auth.uid() or (customer_id is not null and public.has_perm('customers.payments')));
create policy sale_items_read on public.sale_items for select to authenticated using (exists (select 1 from public.sales s where s.id = sale_id));
grant select on public.sales, public.sale_items, public.sale_balances to authenticated;

create policy payments_read on public.payments for select to authenticated using (
  public.has_perm('reports.financial') or public.has_perm('orders.verify_payment') or recorded_by = auth.uid()
  or (direction = 'in' and (public.has_perm('customers.payments') or public.has_perm('sales.view_all')))
  or (direction = 'out' and public.has_perm('suppliers.payments')));
create policy allocations_read on public.payment_allocations for select to authenticated using (exists (select 1 from public.payments p where p.id = payment_id));
grant select on public.payments, public.payment_allocations to authenticated;

create policy purchases_read on public.purchases for select to authenticated using (public.has_perm('purchases.record') or public.has_perm('suppliers.payments') or public.has_perm('reports.financial'));
create policy purchase_items_read on public.purchase_items for select to authenticated using (exists (select 1 from public.purchases pu where pu.id = purchase_id));
create policy receipts_read on public.purchase_receipts for select to authenticated using (exists (select 1 from public.purchases pu where pu.id = purchase_id));
create policy receipt_items_read on public.purchase_receipt_items for select to authenticated using (exists (select 1 from public.purchase_receipts r where r.id = receipt_id));
grant select on public.purchases, public.purchase_items, public.purchase_receipts, public.purchase_receipt_items, public.purchase_balances, public.supplier_balances to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.upsert_customer(jsonb), public.void_sale(uuid, text),
  public.record_customer_payment(uuid, numeric, text, text, uuid, text, boolean), public.confirm_payment(uuid), public.reverse_payment(uuid, text),
  public.create_purchase(jsonb), public.receive_purchase(uuid, jsonb, text), public.cancel_purchase(uuid, text), public.record_supplier_payment(uuid, numeric, text, text, text),
  public.sale_receipt(uuid), public.sale_balance(uuid), public.amount_paid(public.sales), public.balance(public.sales),
  public.amount_paid(public.purchases), public.balance(public.purchases), public.purchase_open(uuid), public.clean_method(text) to authenticated;
revoke execute on function public.complete_sale(jsonb, boolean) from authenticated;
revoke execute on function public.check_supplier_due_alerts() from public, anon, authenticated;
-- the only sale entry point for the POS (orders call complete_sale internally)
create or replace function public.record_sale(p jsonb) returns public.sales
language sql security definer set search_path = public as $$ select public.complete_sale(p, false) $$;
grant execute on function public.record_sale(jsonb) to authenticated;
grant execute on function public.get_business_info() to anon, authenticated;
-- final sweep: nothing in public is callable without signing in, except the business info used by the storefront
revoke execute on all functions in schema public from public, anon;
grant execute on function public.get_business_info() to anon;
