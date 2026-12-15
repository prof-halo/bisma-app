-- BISMA — Phase 2: products, variations, photos, stock ledger, alerts and inventory valuation.
-- Rules:
--  * Every product has at least one variant. Stock, price and barcode live on the variant.
--  * Stock only changes through public.apply_stock_movement(), which locks the row, refuses negative stock
--    and writes a permanent ledger line. Nobody can update stock_levels or the ledger directly.
--  * Costs (moving weighted-average) live in variant_costs / stock_movement_costs, readable only with products.view_cost.

-- ---------------------------------------------------------------- suppliers (managed fully in Phase 3)
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 2 and 100),
  contact_person text,
  phone text,
  email text,
  address text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users(id) default auth.uid()
);

-- ---------------------------------------------------------------- products and variants
create sequence public.product_sku_seq start 1001;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique check (sku ~ '^[A-Z0-9][A-Z0-9-]{1,30}$'),
  name text not null check (length(trim(name)) between 2 and 120),
  category_id uuid not null references public.product_categories(id),
  subcategory_id uuid references public.product_categories(id),
  brand text,
  description text,
  supplier_id uuid references public.suppliers(id),
  tracks_expiry boolean not null default false,
  active boolean not null default true,
  show_online boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users(id) default auth.uid(),
  updated_by uuid references public.users(id)
);
create index products_category on public.products(category_id);
create index products_name_trgm on public.products using gin (to_tsvector('simple', name || ' ' || coalesce(brand, '') || ' ' || sku));

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id),
  sku text not null unique check (sku ~ '^[A-Z0-9][A-Z0-9-]{1,40}$'),
  name text not null default 'Standard',            -- e.g. "0–3 months / Pink"
  size text, colour text, age_group text, variant_type text,
  barcode text unique,
  retail_price numeric(12,2) not null check (retail_price >= 0),
  wholesale_price numeric(12,2) check (wholesale_price >= 0),
  min_stock numeric(12,2) not null default 0 check (min_stock >= 0),
  expiry_date date,
  is_default boolean not null default false,
  active boolean not null default true,
  sort_order int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, name)
);
create index product_variants_product on public.product_variants(product_id);

-- Weighted-average cost per variant (all branches). Sensitive.
create table public.variant_costs (
  variant_id uuid primary key references public.product_variants(id),
  avg_cost numeric(14,4) not null default 0 check (avg_cost >= 0),
  last_cost numeric(14,4) check (last_cost >= 0),
  updated_at timestamptz not null default now()
);

-- Retail price history (price changes never alter past sales; sales store their own price).
create table public.price_history (
  id bigint generated always as identity primary key,
  variant_id uuid not null references public.product_variants(id),
  old_retail numeric(12,2), new_retail numeric(12,2),
  old_wholesale numeric(12,2), new_wholesale numeric(12,2),
  changed_by uuid references public.users(id),
  changed_by_name text,
  changed_at timestamptz not null default now()
);
create index price_history_variant on public.price_history(variant_id, changed_at desc);

create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id),
  variant_id uuid references public.product_variants(id),
  storage_path text not null unique,                 -- path inside the product-images bucket
  is_primary boolean not null default false,
  sort_order int not null default 100,
  width int, height int,
  created_at timestamptz not null default now(),
  created_by uuid references public.users(id) default auth.uid()
);
create index product_images_product on public.product_images(product_id, sort_order);
create unique index product_images_one_primary on public.product_images(product_id) where is_primary;

-- ---------------------------------------------------------------- stock
create table public.stock_levels (
  branch_id uuid not null references public.branches(id),
  variant_id uuid not null references public.product_variants(id),
  on_hand numeric(12,2) not null default 0 check (on_hand >= 0),      -- sellable units physically in the shop
  reserved numeric(12,2) not null default 0 check (reserved >= 0),    -- held for confirmed online orders
  damaged numeric(12,2) not null default 0 check (damaged >= 0),      -- not sellable
  updated_at timestamptz not null default now(),
  primary key (branch_id, variant_id),
  check (reserved <= on_hand)
);

create type public.stock_movement_type as enum (
  'opening_stock', 'purchase_receipt', 'sale', 'sale_reversal',
  'reservation', 'reservation_release', 'order_fulfilment',
  'customer_return_resalable', 'customer_return_damaged', 'supplier_return',
  'damage', 'damaged_write_off', 'adjustment_in', 'adjustment_out'
);

create sequence public.stock_movement_seq;
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  movement_no text not null unique default ('SM-' || lpad(nextval('public.stock_movement_seq')::text, 7, '0')),
  branch_id uuid not null references public.branches(id),
  variant_id uuid not null references public.product_variants(id),
  product_id uuid not null references public.products(id),
  movement_type public.stock_movement_type not null,
  prev_on_hand numeric(12,2) not null,
  qty_change numeric(12,2) not null,                 -- change to on_hand (+ in, - out)
  new_on_hand numeric(12,2) not null,
  reserved_change numeric(12,2) not null default 0,
  new_reserved numeric(12,2) not null,
  damaged_change numeric(12,2) not null default 0,
  new_damaged numeric(12,2) not null,
  reference_type text not null,                      -- 'adjustment', 'purchase', 'sale', 'order', 'return', 'product'
  reference_id uuid,
  reference_no text not null,
  reason text,
  created_by uuid references public.users(id),
  created_by_name text,
  created_at timestamptz not null default now(),
  check (qty_change <> 0 or reserved_change <> 0 or damaged_change <> 0)
);
create index stock_movements_variant on public.stock_movements(variant_id, created_at desc);
create index stock_movements_ref on public.stock_movements(reference_type, reference_id);
create index stock_movements_at on public.stock_movements(created_at desc);

-- Cost side of each movement (for COGS and valuation). Sensitive.
create table public.stock_movement_costs (
  movement_id uuid primary key references public.stock_movements(id),
  unit_cost numeric(14,4) not null check (unit_cost >= 0),
  total_cost numeric(14,2) not null
);

-- Ledger rows are permanent.
create or replace function public.block_change() returns trigger language plpgsql as $$
begin raise exception '% records are permanent and cannot be changed or deleted. Record a reversal instead.', tg_table_name; end $$;
create trigger trg_movements_immutable before update or delete on public.stock_movements for each row execute function public.block_change();
create trigger trg_movement_costs_immutable before update or delete on public.stock_movement_costs for each row execute function public.block_change();
create trigger trg_price_history_immutable before update or delete on public.price_history for each row execute function public.block_change();
create trigger trg_audit_immutable before update or delete on public.audit_logs for each row execute function public.block_change();

-- ---------------------------------------------------------------- stock status helpers
create or replace function public.stock_status(p_available numeric, p_min numeric) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p_available <= 0 then 'out_of_stock'
    when p_min > 0 and p_available <= p_min * (select critical_stock_ratio from public.business_settings where id = 1) then 'critical'
    when p_min > 0 and p_available <= p_min then 'low'
    else 'in_stock' end
$$;

-- ---------------------------------------------------------------- the one place stock changes
-- p_qty: change to on_hand; p_reserved / p_damaged: change to those buckets.
-- p_unit_cost: cost per unit for incoming stock (purchase/opening) — updates the weighted average.
-- For outgoing stock the current average cost is recorded (COGS) and returned.
create or replace function public.apply_stock_movement(
  p_branch uuid, p_variant uuid, p_type public.stock_movement_type, p_qty numeric,
  p_ref_type text, p_ref_id uuid, p_ref_no text, p_reason text default null,
  p_reserved numeric default 0, p_damaged numeric default 0, p_unit_cost numeric default null
) returns public.stock_movements
language plpgsql security definer set search_path = public as $$
declare
  lvl public.stock_levels; v public.product_variants; c public.variant_costs; m public.stock_movements;
  total_on_hand numeric; cost numeric; new_avg numeric; prev_status text; new_status text; pname text;
begin
  if p_ref_no is null or length(trim(p_ref_no)) = 0 then raise exception 'Every stock movement needs a reference.'; end if;
  select * into v from public.product_variants where id = p_variant;
  if v.id is null then raise exception 'Product variant not found.'; end if;

  insert into public.stock_levels (branch_id, variant_id) values (p_branch, p_variant) on conflict do nothing;
  select * into lvl from public.stock_levels where branch_id = p_branch and variant_id = p_variant for update;
  insert into public.variant_costs (variant_id) values (p_variant) on conflict do nothing;
  select * into c from public.variant_costs where variant_id = p_variant for update;

  if lvl.on_hand + p_qty < 0 then
    select name into pname from public.products where id = v.product_id;
    raise exception 'Not enough stock for % (%): % available.', pname, v.name, trim_scale(lvl.on_hand - lvl.reserved) using errcode = 'P0001';
  end if;
  if lvl.reserved + p_reserved < 0 then raise exception 'Cannot release more stock than is reserved.'; end if;
  if lvl.reserved + p_reserved > lvl.on_hand + p_qty then
    select name into pname from public.products where id = v.product_id;
    raise exception 'Not enough available stock for % (%): % available.', pname, v.name, trim_scale(lvl.on_hand - lvl.reserved) using errcode = 'P0001';
  end if;
  if lvl.damaged + p_damaged < 0 then raise exception 'Cannot remove more damaged stock than is recorded.'; end if;

  prev_status := public.stock_status(lvl.on_hand - lvl.reserved, v.min_stock);

  -- cost
  if p_qty > 0 and p_type in ('opening_stock', 'purchase_receipt') then
    if p_unit_cost is null or p_unit_cost < 0 then raise exception 'Enter the unit cost for incoming stock.'; end if;
    select coalesce(sum(on_hand + damaged), 0) into total_on_hand from public.stock_levels where variant_id = p_variant;
    new_avg := case when total_on_hand + p_qty > 0 then (total_on_hand * c.avg_cost + p_qty * p_unit_cost) / (total_on_hand + p_qty) else p_unit_cost end;
    update public.variant_costs set avg_cost = round(new_avg, 4), last_cost = p_unit_cost, updated_at = now() where variant_id = p_variant;
    cost := p_unit_cost;
  else
    cost := coalesce(p_unit_cost, c.avg_cost);   -- returns/reversals pass the original cost
  end if;

  update public.stock_levels set on_hand = on_hand + p_qty, reserved = reserved + p_reserved, damaged = damaged + p_damaged, updated_at = now()
  where branch_id = p_branch and variant_id = p_variant returning * into lvl;

  insert into public.stock_movements (branch_id, variant_id, product_id, movement_type, prev_on_hand, qty_change, new_on_hand,
    reserved_change, new_reserved, damaged_change, new_damaged, reference_type, reference_id, reference_no, reason, created_by, created_by_name)
  values (p_branch, p_variant, v.product_id, p_type, lvl.on_hand - p_qty, p_qty, lvl.on_hand, p_reserved, lvl.reserved, p_damaged, lvl.damaged,
    p_ref_type, p_ref_id, p_ref_no, nullif(trim(p_reason), ''), auth.uid(), public.current_user_name())
  returning * into m;
  insert into public.stock_movement_costs (movement_id, unit_cost, total_cost) values (m.id, cost, round(abs(p_qty + p_damaged) * cost, 2));

  -- alerts when the status gets worse
  new_status := public.stock_status(lvl.on_hand - lvl.reserved, v.min_stock);
  if new_status <> prev_status and new_status in ('low', 'critical', 'out_of_stock')
     and (prev_status = 'in_stock' or (prev_status = 'low' and new_status <> 'low') or (prev_status = 'critical' and new_status = 'out_of_stock')) then
    select name into pname from public.products where id = v.product_id;
    perform public.notify_perm('inventory.view', 'stock_' || new_status,
      case new_status when 'out_of_stock' then 'Out of stock: ' when 'critical' then 'Critical stock: ' else 'Low stock: ' end || pname || case when v.is_default then '' else ' (' || v.name || ')' end,
      format('%s left (minimum %s).', lvl.on_hand - lvl.reserved, v.min_stock), '/manage/inventory/low-stock');
  end if;
  return m;
end $$;
revoke execute on function public.apply_stock_movement(uuid, uuid, public.stock_movement_type, numeric, text, uuid, text, text, numeric, numeric, numeric) from public, anon, authenticated;

-- ---------------------------------------------------------------- price history trigger
create or replace function public.track_price_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.retail_price is distinct from old.retail_price or new.wholesale_price is distinct from old.wholesale_price then
    insert into public.price_history (variant_id, old_retail, new_retail, old_wholesale, new_wholesale, changed_by, changed_by_name)
    values (new.id, case when tg_op = 'UPDATE' then old.retail_price end, new.retail_price,
            case when tg_op = 'UPDATE' then old.wholesale_price end, new.wholesale_price, auth.uid(), public.current_user_name());
  end if;
  return new;
end $$;
create trigger trg_price_history after insert or update on public.product_variants for each row execute function public.track_price_change();

-- ---------------------------------------------------------------- product functions
create or replace function public.clean_sku(p text) returns text language sql immutable as $$
  select nullif(regexp_replace(upper(trim(coalesce(p, ''))), '[^A-Z0-9-]+', '-', 'g'), '')
$$;

/*
  create_product(p) — p = {
    name, category_id, subcategory_id?, brand?, description?, supplier_id?, sku?, tracks_expiry?, show_online?,
    variants: [{ name?, size?, colour?, age_group?, variant_type?, barcode?, retail_price, wholesale_price?, min_stock?, expiry_date?,
                 opening_qty?, opening_cost? }]
  }
  Opening stock needs inventory.adjust + products.view_cost (it sets the cost basis).
*/
create or replace function public.create_product(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pid uuid; psku text; vs jsonb; v jsonb; i int := 0; vid uuid; vname text; qty numeric; branch uuid := public.main_branch_id();
  cat public.product_categories; sub public.product_categories;
begin
  if not public.has_perm('products.create') then raise exception 'You are not allowed to register products.' using errcode = '42501'; end if;
  select * into cat from public.product_categories where id = (p->>'category_id')::uuid and parent_id is null;
  if cat.id is null then raise exception 'Choose a category.'; end if;
  if p->>'subcategory_id' is not null and p->>'subcategory_id' <> '' then
    select * into sub from public.product_categories where id = (p->>'subcategory_id')::uuid and parent_id = cat.id;
    if sub.id is null then raise exception 'That subcategory does not belong to the chosen category.'; end if;
  end if;
  vs := coalesce(p->'variants', '[]'::jsonb);
  if jsonb_typeof(vs) <> 'array' or jsonb_array_length(vs) = 0 then raise exception 'Add at least one price / variation.'; end if;
  if jsonb_array_length(vs) > 100 then raise exception 'Too many variations (max 100).'; end if;

  psku := coalesce(public.clean_sku(p->>'sku'), 'BIS-' || nextval('public.product_sku_seq'));
  if exists (select 1 from public.products where sku = psku) or exists (select 1 from public.product_variants where sku = psku) then
    raise exception 'SKU % is already used.', psku;
  end if;

  insert into public.products (sku, name, category_id, subcategory_id, brand, description, supplier_id, tracks_expiry, show_online, created_by, updated_by)
  values (psku, trim(p->>'name'), cat.id, sub.id, nullif(trim(p->>'brand'), ''), nullif(trim(p->>'description'), ''),
          nullif(p->>'supplier_id', '')::uuid, coalesce((p->>'tracks_expiry')::boolean, false), coalesce((p->>'show_online')::boolean, true), auth.uid(), auth.uid())
  returning id into pid;

  for v in select * from jsonb_array_elements(vs) loop
    i := i + 1;
    vname := coalesce(nullif(trim(v->>'name'), ''),
               nullif(concat_ws(' / ', nullif(trim(v->>'age_group'), ''), nullif(trim(v->>'size'), ''), nullif(trim(v->>'colour'), ''), nullif(trim(v->>'variant_type'), '')), ''),
               'Standard');
    if (v->>'retail_price') is null or (v->>'retail_price')::numeric < 0 then raise exception 'Enter a selling price for %.', vname; end if;
    insert into public.product_variants (product_id, sku, name, size, colour, age_group, variant_type, barcode, retail_price, wholesale_price, min_stock, expiry_date, is_default, sort_order)
    values (pid, coalesce(public.clean_sku(v->>'sku'), case when jsonb_array_length(vs) = 1 then psku else psku || '-' || i end), vname,
            nullif(trim(v->>'size'), ''), nullif(trim(v->>'colour'), ''), nullif(trim(v->>'age_group'), ''), nullif(trim(v->>'variant_type'), ''),
            nullif(trim(v->>'barcode'), ''), (v->>'retail_price')::numeric, nullif(v->>'wholesale_price', '')::numeric,
            coalesce(nullif(v->>'min_stock', '')::numeric, 0), nullif(v->>'expiry_date', '')::date, i = 1, i)
    returning id into vid;
    insert into public.variant_costs (variant_id) values (vid);
    insert into public.stock_levels (branch_id, variant_id) values (branch, vid);
    qty := coalesce(nullif(v->>'opening_qty', '')::numeric, 0);
    if qty < 0 then raise exception 'Opening quantity cannot be negative.'; end if;
    if qty > 0 then
      if not (public.has_perm('inventory.adjust') and public.has_perm('products.view_cost')) then
        raise exception 'Only the CEO (or someone allowed to adjust stock and see costs) can enter opening stock. Save the product with 0 and record a purchase.' using errcode = '42501';
      end if;
      perform public.apply_stock_movement(branch, vid, 'opening_stock', qty, 'product', pid, psku, 'Opening stock when product was registered',
                                          0, 0, coalesce(nullif(v->>'opening_cost', '')::numeric, -1));
    end if;
  end loop;
  return pid;
end $$;

/* update_product(id, p) — descriptive fields need products.edit; prices need products.prices. Variants: list of
   { id?, name, size?, colour?, ..., retail_price, wholesale_price?, min_stock?, expiry_date?, barcode?, active? } — new ones are added. */
create or replace function public.update_product(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare pr public.products; v jsonb; old public.product_variants; vid uuid; n int; vname text; branch uuid := public.main_branch_id();
begin
  if not public.has_perm('products.edit') then raise exception 'You are not allowed to edit products.' using errcode = '42501'; end if;
  select * into pr from public.products where id = p_id for update;
  if pr.id is null then raise exception 'Product not found.'; end if;
  if p ? 'subcategory_id' and nullif(p->>'subcategory_id', '') is not null and not exists (
       select 1 from public.product_categories where id = (p->>'subcategory_id')::uuid and parent_id = coalesce(nullif(p->>'category_id', '')::uuid, pr.category_id)) then
    raise exception 'That subcategory does not belong to the chosen category.';
  end if;
  update public.products set
    name = coalesce(nullif(trim(p->>'name'), ''), name),
    category_id = coalesce(nullif(p->>'category_id', '')::uuid, category_id),
    subcategory_id = case when p ? 'subcategory_id' then nullif(p->>'subcategory_id', '')::uuid else subcategory_id end,
    brand = case when p ? 'brand' then nullif(trim(p->>'brand'), '') else brand end,
    description = case when p ? 'description' then nullif(trim(p->>'description'), '') else description end,
    supplier_id = case when p ? 'supplier_id' then nullif(p->>'supplier_id', '')::uuid else supplier_id end,
    tracks_expiry = coalesce((p->>'tracks_expiry')::boolean, tracks_expiry),
    show_online = coalesce((p->>'show_online')::boolean, show_online),
    active = coalesce((p->>'active')::boolean, active),
    updated_by = auth.uid()
  where id = p_id;

  for v in select * from jsonb_array_elements(coalesce(p->'variants', '[]'::jsonb)) loop
    vname := nullif(trim(v->>'name'), '');
    if nullif(v->>'id', '') is not null then
      select * into old from public.product_variants where id = (v->>'id')::uuid and product_id = p_id for update;
      if old.id is null then raise exception 'Variation not found.'; end if;
      if ((v ? 'retail_price' and (v->>'retail_price')::numeric is distinct from old.retail_price)
          or (v ? 'wholesale_price' and nullif(v->>'wholesale_price', '')::numeric is distinct from old.wholesale_price))
         and not public.has_perm('products.prices') then
        raise exception 'You are not allowed to change prices. Ask the CEO.' using errcode = '42501';
      end if;
      if v ? 'min_stock' and nullif(v->>'min_stock', '')::numeric is distinct from old.min_stock and not public.has_perm('inventory.adjust') and not public.is_ceo() then
        raise exception 'Only the CEO can change minimum stock levels.' using errcode = '42501';
      end if;
      update public.product_variants set
        name = coalesce(vname, name),
        size = case when v ? 'size' then nullif(trim(v->>'size'), '') else size end,
        colour = case when v ? 'colour' then nullif(trim(v->>'colour'), '') else colour end,
        age_group = case when v ? 'age_group' then nullif(trim(v->>'age_group'), '') else age_group end,
        variant_type = case when v ? 'variant_type' then nullif(trim(v->>'variant_type'), '') else variant_type end,
        barcode = case when v ? 'barcode' then nullif(trim(v->>'barcode'), '') else barcode end,
        retail_price = coalesce(nullif(v->>'retail_price', '')::numeric, retail_price),
        wholesale_price = case when v ? 'wholesale_price' then nullif(v->>'wholesale_price', '')::numeric else wholesale_price end,
        min_stock = coalesce(nullif(v->>'min_stock', '')::numeric, min_stock),
        expiry_date = case when v ? 'expiry_date' then nullif(v->>'expiry_date', '')::date else expiry_date end,
        active = coalesce((v->>'active')::boolean, active)
      where id = old.id;
    else
      if not public.has_perm('products.create') then raise exception 'You are not allowed to add variations.' using errcode = '42501'; end if;
      vname := coalesce(vname, nullif(concat_ws(' / ', nullif(trim(v->>'age_group'), ''), nullif(trim(v->>'size'), ''), nullif(trim(v->>'colour'), ''), nullif(trim(v->>'variant_type'), '')), ''));
      if vname is null then raise exception 'Give the new variation a name, size or colour.'; end if;
      select count(*) + 1 into n from public.product_variants where product_id = p_id;
      insert into public.product_variants (product_id, sku, name, size, colour, age_group, variant_type, barcode, retail_price, wholesale_price, min_stock, expiry_date, sort_order)
      values (p_id, coalesce(public.clean_sku(v->>'sku'), pr.sku || '-' || n), vname, nullif(trim(v->>'size'), ''), nullif(trim(v->>'colour'), ''),
              nullif(trim(v->>'age_group'), ''), nullif(trim(v->>'variant_type'), ''), nullif(trim(v->>'barcode'), ''),
              coalesce(nullif(v->>'retail_price', '')::numeric, (select retail_price from public.product_variants where product_id = p_id and is_default)),
              nullif(v->>'wholesale_price', '')::numeric, coalesce(nullif(v->>'min_stock', '')::numeric, 0), nullif(v->>'expiry_date', '')::date, n)
      returning id into vid;
      insert into public.variant_costs (variant_id) values (vid);
      insert into public.stock_levels (branch_id, variant_id) values (branch, vid);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- inventory adjustments
create sequence public.adjustment_seq;
create table public.inventory_adjustments (
  id uuid primary key default gen_random_uuid(),
  adjustment_no text not null unique default ('ADJ-' || lpad(nextval('public.adjustment_seq')::text, 6, '0')),
  branch_id uuid not null references public.branches(id) default public.main_branch_id(),
  variant_id uuid not null references public.product_variants(id),
  kind text not null check (kind in ('count', 'increase', 'decrease', 'damage', 'write_off_damaged', 'expired')),
  quantity numeric(12,2) not null check (quantity >= 0),   -- for 'count': the number counted; otherwise units
  reason text not null check (length(trim(reason)) >= 3),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by uuid not null references public.users(id) default auth.uid(),
  requested_by_name text,
  requested_at timestamptz not null default now(),
  decided_by uuid references public.users(id),
  decided_at timestamptz,
  decision_note text,
  movement_id uuid references public.stock_movements(id)
);
create index inventory_adjustments_status on public.inventory_adjustments(status, requested_at desc);

create or replace function public.apply_adjustment(a public.inventory_adjustments) returns uuid
language plpgsql security definer set search_path = public as $$
declare lvl public.stock_levels; m public.stock_movements; diff numeric;
begin
  insert into public.stock_levels (branch_id, variant_id) values (a.branch_id, a.variant_id) on conflict do nothing;
  select * into lvl from public.stock_levels where branch_id = a.branch_id and variant_id = a.variant_id;
  if a.kind = 'count' then
    diff := a.quantity - lvl.on_hand;
    if diff = 0 then return null; end if;
    m := public.apply_stock_movement(a.branch_id, a.variant_id, case when diff > 0 then 'adjustment_in' else 'adjustment_out' end::public.stock_movement_type,
                                     diff, 'adjustment', a.id, a.adjustment_no, 'Stock count: ' || a.reason);
  elsif a.kind = 'increase' then
    m := public.apply_stock_movement(a.branch_id, a.variant_id, 'adjustment_in', a.quantity, 'adjustment', a.id, a.adjustment_no, a.reason);
  elsif a.kind in ('decrease', 'expired') then
    m := public.apply_stock_movement(a.branch_id, a.variant_id, 'adjustment_out', -a.quantity, 'adjustment', a.id, a.adjustment_no, a.reason);
  elsif a.kind = 'damage' then   -- sellable -> damaged
    m := public.apply_stock_movement(a.branch_id, a.variant_id, 'damage', -a.quantity, 'adjustment', a.id, a.adjustment_no, a.reason, 0, a.quantity);
  elsif a.kind = 'write_off_damaged' then
    m := public.apply_stock_movement(a.branch_id, a.variant_id, 'damaged_write_off', 0, 'adjustment', a.id, a.adjustment_no, a.reason, 0, -a.quantity);
  end if;
  return m.id;
end $$;
revoke execute on function public.apply_adjustment(public.inventory_adjustments) from public, anon, authenticated;

-- Users with inventory.adjust apply immediately; others create a request for the CEO.
create or replace function public.request_stock_adjustment(p_variant uuid, p_kind text, p_qty numeric, p_reason text) returns public.inventory_adjustments
language plpgsql security definer set search_path = public as $$
declare a public.inventory_adjustments; pname text; big boolean;
begin
  if not public.is_active_user() then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not (public.has_perm('inventory.adjust') or public.has_perm('inventory.view')) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_qty is null or p_qty < 0 or (p_kind <> 'count' and p_qty = 0) then raise exception 'Enter a quantity above 0.'; end if;
  insert into public.inventory_adjustments (variant_id, kind, quantity, reason, requested_by_name)
  values (p_variant, p_kind, p_qty, trim(coalesce(p_reason, '')), public.current_user_name()) returning * into a;
  select p.name || case when v.is_default then '' else ' (' || v.name || ')' end into pname
    from public.product_variants v join public.products p on p.id = v.product_id where v.id = p_variant;
  if public.has_perm('inventory.adjust') then
    update public.inventory_adjustments set status = 'approved', decided_by = auth.uid(), decided_at = now(), movement_id = public.apply_adjustment(a)
    where id = a.id returning * into a;
    big := p_kind <> 'count' and p_qty >= 10;
    if big or p_kind in ('damage', 'expired') then
      perform public.notify_perm('inventory.adjust', 'stock_adjustment', 'Stock adjustment: ' || pname,
        format('%s recorded %s × %s (%s). Reason: %s', public.current_user_name(), p_qty, p_kind, a.adjustment_no, a.reason), '/manage/inventory/adjustments');
    end if;
  else
    perform public.notify_perm('inventory.adjust', 'stock_adjustment_request', 'Stock adjustment needs approval',
      format('%s asks to record %s × %s for %s. Reason: %s', public.current_user_name(), p_qty, p_kind, pname, a.reason), '/manage/inventory/adjustments');
  end if;
  return a;
end $$;

create or replace function public.decide_stock_adjustment(p_id uuid, p_approve boolean, p_note text default null) returns public.inventory_adjustments
language plpgsql security definer set search_path = public as $$
declare a public.inventory_adjustments;
begin
  if not public.has_perm('inventory.adjust') then raise exception 'Only the CEO can approve stock adjustments.' using errcode = '42501'; end if;
  select * into a from public.inventory_adjustments where id = p_id for update;
  if a.id is null or a.status <> 'pending' then raise exception 'This request has already been decided.'; end if;
  if p_approve then
    update public.inventory_adjustments set status = 'approved', decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), ''),
      movement_id = public.apply_adjustment(a) where id = p_id returning * into a;
  else
    if coalesce(trim(p_note), '') = '' then raise exception 'Give a reason for rejecting.'; end if;
    update public.inventory_adjustments set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = trim(p_note) where id = p_id returning * into a;
  end if;
  insert into public.notifications (user_id, kind, title, body, link)
  values (a.requested_by, 'stock_adjustment_decided', 'Stock adjustment ' || a.status, a.adjustment_no || coalesce(': ' || a.decision_note, ''), '/manage/inventory/adjustments');
  return a;
end $$;

-- ---------------------------------------------------------------- read models
-- Inventory list without costs (anyone with inventory.view / sales.record).
create or replace view public.inventory_items with (security_invoker = true) as
select v.id as variant_id, p.id as product_id, p.sku as product_sku, v.sku, p.name as product_name, v.name as variant_name, v.is_default,
       p.brand, p.category_id, c.name as category_name, p.subcategory_id, sc.name as subcategory_name, p.supplier_id,
       v.size, v.colour, v.age_group, v.variant_type, v.barcode, v.retail_price, v.wholesale_price, v.min_stock, v.expiry_date,
       p.active and v.active as active, p.show_online, s.branch_id,
       coalesce(s.on_hand, 0) as on_hand, coalesce(s.reserved, 0) as reserved, coalesce(s.damaged, 0) as damaged,
       coalesce(s.on_hand, 0) - coalesce(s.reserved, 0) as available,
       public.stock_status(coalesce(s.on_hand, 0) - coalesce(s.reserved, 0), v.min_stock) as stock_status,
       (select i.storage_path from public.product_images i where i.product_id = p.id and (i.variant_id = v.id or i.variant_id is null)
          order by (i.variant_id = v.id) desc nulls last, i.is_primary desc, i.sort_order limit 1) as image_path,
       p.updated_at
from public.product_variants v
join public.products p on p.id = v.product_id
join public.product_categories c on c.id = p.category_id
left join public.product_categories sc on sc.id = p.subcategory_id
left join public.stock_levels s on s.variant_id = v.id and s.branch_id = public.main_branch_id();

-- Valuation (CEO / inventory.valuation). Values use AVAILABLE + reserved sellable stock (on_hand); damaged is shown separately.
create or replace function public.inventory_valuation(p_category uuid default null)
returns table (variant_id uuid, product_name text, variant_name text, category_name text, on_hand numeric, damaged numeric,
               avg_cost numeric, retail_price numeric, value_at_cost numeric, value_at_retail numeric, potential_profit numeric, damaged_value_at_cost numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('inventory.valuation') then raise exception 'Only the CEO can see inventory valuation.' using errcode = '42501'; end if;
  return query
  select v.id, p.name, v.name, c.name, coalesce(sum(s.on_hand), 0), coalesce(sum(s.damaged), 0),
         round(coalesce(vc.avg_cost, 0), 2), v.retail_price,
         round(coalesce(sum(s.on_hand), 0) * coalesce(vc.avg_cost, 0), 2),
         round(coalesce(sum(s.on_hand), 0) * v.retail_price, 2),
         round(coalesce(sum(s.on_hand), 0) * (v.retail_price - coalesce(vc.avg_cost, 0)), 2),
         round(coalesce(sum(s.damaged), 0) * coalesce(vc.avg_cost, 0), 2)
  from public.product_variants v
  join public.products p on p.id = v.product_id
  join public.product_categories c on c.id = p.category_id
  left join public.stock_levels s on s.variant_id = v.id
  left join public.variant_costs vc on vc.variant_id = v.id
  where p.active and v.active and (p_category is null or p.category_id = p_category)
  group by v.id, p.name, v.name, c.name, vc.avg_cost, v.retail_price
  order by c.name, p.name, v.sort_order;
end $$;

create or replace function public.inventory_totals() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_active_user() then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select jsonb_build_object(
    'products', (select count(*) from public.products where active),
    'variants', count(*),
    'units', coalesce(sum(available), 0),
    'low', count(*) filter (where stock_status = 'low'),
    'critical', count(*) filter (where stock_status = 'critical'),
    'out', count(*) filter (where stock_status = 'out_of_stock'),
    'expiring', count(*) filter (where expiry_date is not null and expiry_date <= current_date + (select expiry_alert_days from public.business_settings where id = 1) and on_hand > 0)
  ) into r from public.inventory_items where active;
  if public.has_perm('inventory.valuation') then
    select r || jsonb_build_object('value_at_cost', coalesce(sum(value_at_cost), 0), 'value_at_retail', coalesce(sum(value_at_retail), 0),
           'potential_profit', coalesce(sum(potential_profit), 0), 'damaged_value_at_cost', coalesce(sum(damaged_value_at_cost), 0))
    into r from public.inventory_valuation();
  end if;
  return r;
end $$;

-- Expiry alerts: run daily (pg_cron) — one notice per variant per expiry date.
create table public.alert_log (kind text not null, key text not null, created_at timestamptz not null default now(), primary key (kind, key));
create or replace function public.check_expiry_alerts() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; days int := (select expiry_alert_days from public.business_settings where id = 1);
begin
  for r in select * from public.inventory_items where active and on_hand > 0 and expiry_date is not null and expiry_date <= current_date + days loop
    insert into public.alert_log (kind, key) values ('expiry', r.variant_id || ':' || r.expiry_date) on conflict do nothing;
    if found then
      perform public.notify_perm('inventory.view', 'expiry', case when r.expiry_date < current_date then 'Expired: ' else 'Expiring soon: ' end || r.product_name,
        format('%s %s in stock, expiry %s.', r.on_hand, case when r.is_default then 'units' else r.variant_name end, to_char(r.expiry_date, 'DD Mon YYYY')), '/manage/inventory?filter=expiring');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.check_expiry_alerts() from public, anon, authenticated;

-- dashboard summary now includes inventory
create or replace function public.dashboard_summary(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_active_user() then raise exception 'Sign in first.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'users_active', (select count(*) from public.users where active),
    'categories_active', (select count(*) from public.product_categories where active),
    'unread_notifications', (select count(*) from public.notifications where user_id = auth.uid() and read_at is null),
    'can_see_financial', public.has_perm('dashboard.financial'),
    'inventory', case when public.has_perm('inventory.view') or public.has_perm('inventory.valuation') then public.inventory_totals() end,
    'pending_adjustments', case when public.has_perm('inventory.adjust') then (select count(*) from public.inventory_adjustments where status = 'pending') end
  );
end $$;

-- ---------------------------------------------------------------- triggers, RLS, grants
create trigger trg_touch_products before update on public.products for each row execute function public.touch_updated_at();
create trigger trg_touch_variants before update on public.product_variants for each row execute function public.touch_updated_at();
create trigger trg_touch_suppliers before update on public.suppliers for each row execute function public.touch_updated_at();
create trigger trg_audit_products after insert or update or delete on public.products for each row execute function public.audit_trigger();
create trigger trg_audit_variants after insert or update or delete on public.product_variants for each row execute function public.audit_trigger();
create trigger trg_audit_suppliers after insert or update or delete on public.suppliers for each row execute function public.audit_trigger();
create trigger trg_audit_product_images after insert or delete on public.product_images for each row execute function public.audit_trigger();
create trigger trg_audit_adjustments after insert or update on public.inventory_adjustments for each row execute function public.audit_trigger();

alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.variant_costs enable row level security;
alter table public.price_history enable row level security;
alter table public.product_images enable row level security;
alter table public.stock_levels enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stock_movement_costs enable row level security;
alter table public.inventory_adjustments enable row level security;
alter table public.alert_log enable row level security;

revoke all on public.suppliers, public.products, public.product_variants, public.variant_costs, public.price_history, public.product_images,
  public.stock_levels, public.stock_movements, public.stock_movement_costs, public.inventory_adjustments, public.alert_log, public.inventory_items from anon, authenticated;

create policy suppliers_read on public.suppliers for select to authenticated using (public.is_active_user());
create policy suppliers_write on public.suppliers for all to authenticated using (public.has_perm('suppliers.manage')) with check (public.has_perm('suppliers.manage'));
grant select, insert, update on public.suppliers to authenticated;

create policy products_read on public.products for select to authenticated using (public.is_active_user());
create policy variants_read on public.product_variants for select to authenticated using (public.is_active_user());
grant select on public.products, public.product_variants, public.inventory_items to authenticated;

create policy costs_read on public.variant_costs for select to authenticated using (public.has_perm('products.view_cost'));
create policy movement_costs_read on public.stock_movement_costs for select to authenticated using (public.has_perm('products.view_cost'));
grant select on public.variant_costs, public.stock_movement_costs to authenticated;

create policy price_history_read on public.price_history for select to authenticated using (public.is_active_user());
grant select on public.price_history to authenticated;

create policy images_read on public.product_images for select to authenticated using (public.is_active_user());
create policy images_insert on public.product_images for insert to authenticated with check (public.has_perm('products.photos'));
create policy images_update on public.product_images for update to authenticated using (public.has_perm('products.photos')) with check (public.has_perm('products.photos'));
create policy images_delete on public.product_images for delete to authenticated using (public.has_perm('products.photos'));
grant select, insert, update, delete on public.product_images to authenticated;

create policy stock_read on public.stock_levels for select to authenticated using (public.has_perm('inventory.view') or public.has_perm('sales.record'));
create policy movements_read on public.stock_movements for select to authenticated using (public.has_perm('inventory.view'));
grant select on public.stock_levels, public.stock_movements to authenticated;

create policy adjustments_read on public.inventory_adjustments for select to authenticated using (requested_by = auth.uid() or public.has_perm('inventory.adjust'));
grant select on public.inventory_adjustments to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.create_product(jsonb), public.update_product(uuid, jsonb), public.request_stock_adjustment(uuid, text, numeric, text),
  public.decide_stock_adjustment(uuid, boolean, text), public.inventory_valuation(uuid), public.inventory_totals(), public.stock_status(numeric, numeric),
  public.dashboard_summary(date, date), public.clean_sku(text) to authenticated;
grant execute on function public.get_business_info() to anon, authenticated;
grant usage on sequence public.product_sku_seq to authenticated;

-- ---------------------------------------------------------------- photo storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
-- Public read (storefront needs the photos); only users with products.photos may upload, replace or delete.
create policy product_images_upload on storage.objects for insert to authenticated with check (bucket_id = 'product-images' and public.has_perm('products.photos'));
create policy product_images_change on storage.objects for update to authenticated using (bucket_id = 'product-images' and public.has_perm('products.photos'));
create policy product_images_remove on storage.objects for delete to authenticated using (bucket_id = 'product-images' and public.has_perm('products.photos'));
