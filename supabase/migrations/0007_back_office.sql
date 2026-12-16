-- 0007: back-office features carried over from the Leo-Ahema Ventures app.
--   * Other income: money received that is not from selling products (services, commission, rent received...).
--     It counts in profit and loss and in the daily cash-up.
--   * Daily cash-up: staff count the cash and Mobile Money at closing; the database works out what the
--     records say should be there and flags short / over days for the CEO.
--   * Monthly sales targets with progress and the daily pace needed.
--   * Staff clock-in / clock-out.

-- ---------------------------------------------------------------- permissions
insert into public.permissions (key, module, label, description, sensitive, sort_order) values
  ('income.record',       'Income',   'Record other income', 'Money received that is not from selling products, e.g. services, commission, rent received.', false, 84),
  ('income.view_all',     'Income',   'See all other income and totals', 'Not just the income this user recorded.', true, 85),
  ('cashup.submit',       'Cash-up',  'Do the daily cash-up', 'Count the cash and Mobile Money at closing.', false, 86),
  ('cashup.review',       'Cash-up',  'Review cash-ups', 'See what the records say should be in the drawer, and every short or over day.', true, 87),
  ('targets.manage',      'Reports',  'Set monthly sales targets', null, true, 93),
  ('attendance.view_all', 'Admin',    'See everyone''s clock-in times', null, true, 114)
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key) values ('employee', 'cashup.submit') on conflict do nothing;

-- ---------------------------------------------------------------- other income
create table public.income_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 2 and 60),
  active boolean not null default true,
  sort_order int not null default 100,
  created_at timestamptz not null default now()
);
insert into public.income_categories (name, sort_order) values
  ('Services', 10), ('Commission', 20), ('Rent received', 30), ('Interest and bank income', 40), ('Gifts and grants', 50),
  ('Owner capital added', 60), ('Other income', 100);

create sequence public.income_seq start 1001;
create table public.other_income (
  id uuid primary key default gen_random_uuid(),
  income_no text not null unique default ('IN-' || nextval('public.income_seq')),
  client_ref text unique,
  branch_id uuid not null references public.branches(id) default public.main_branch_id(),
  category_id uuid not null references public.income_categories(id),
  income_date date not null default public.accra_date(now()),
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('cash', 'momo', 'bank', 'card')),
  payer text,
  description text not null check (length(trim(description)) >= 3),
  reference text,
  counts_as_profit boolean not null default true,   -- false for owner capital: it is cash in, not earnings
  status text not null default 'recorded' check (status in ('recorded', 'voided')),
  recorded_by uuid not null references public.users(id) default auth.uid(),
  recorded_by_name text,
  voided_by uuid references public.users(id),
  voided_at timestamptz,
  void_reason text,
  created_at timestamptz not null default now()
);
create index other_income_date on public.other_income(income_date desc);

create or replace function public.record_income(p jsonb) returns public.other_income
language plpgsql security definer set search_path = public as $$
declare r public.other_income; amt numeric := (p->>'amount')::numeric; d date; cat public.income_categories;
begin
  if not public.has_perm('income.record') then raise exception 'You are not allowed to record income.' using errcode = '42501'; end if;
  if nullif(p->>'client_ref', '') is not null then
    select * into r from public.other_income where client_ref = p->>'client_ref';
    if r.id is not null then return r; end if;
  end if;
  if amt is null or amt <= 0 then raise exception 'Enter the amount.'; end if;
  select * into cat from public.income_categories where id = nullif(p->>'category_id', '')::uuid and active;
  if cat.id is null then raise exception 'Choose a category.'; end if;
  if coalesce(length(trim(p->>'description')), 0) < 3 then raise exception 'Say what the money was for.'; end if;
  if public.clean_method(coalesce(p->>'method', 'cash')) not in ('cash', 'momo', 'bank', 'card') then raise exception 'Unknown payment method.'; end if;
  d := coalesce(nullif(p->>'income_date', '')::date, public.accra_date(now()));
  if d > public.accra_date(now()) then raise exception 'The date cannot be in the future.'; end if;
  if d < public.accra_date(now()) - 31 and not public.has_perm('reports.financial') then raise exception 'Only the CEO can record income older than a month.'; end if;
  insert into public.other_income (client_ref, category_id, income_date, amount, method, payer, description, reference, counts_as_profit, recorded_by_name)
  values (nullif(p->>'client_ref', ''), cat.id, d, amt, public.clean_method(coalesce(p->>'method', 'cash')), nullif(trim(p->>'payer'), ''), trim(p->>'description'),
          nullif(trim(p->>'reference'), ''), cat.name <> 'Owner capital added', public.current_user_name())
  returning * into r;
  return r;
end $$;

create or replace function public.void_income(p_id uuid, p_reason text) returns public.other_income
language plpgsql security definer set search_path = public as $$
declare r public.other_income;
begin
  if not public.has_perm('reports.financial') then raise exception 'Only the CEO can void income.' using errcode = '42501'; end if;
  if coalesce(length(trim(p_reason)), 0) < 3 then raise exception 'Give a reason.'; end if;
  select * into r from public.other_income where id = p_id for update;
  if r.id is null or r.status = 'voided' then raise exception 'Income not found or already voided.'; end if;
  update public.other_income set status = 'voided', voided_by = auth.uid(), voided_at = now(), void_reason = trim(p_reason) where id = r.id returning * into r;
  return r;
end $$;

create trigger trg_audit_other_income after insert or update on public.other_income for each row execute function public.audit_trigger();
create trigger trg_no_delete_other_income before delete on public.other_income for each row execute function public.block_change();
create trigger trg_audit_income_categories after insert or update or delete on public.income_categories for each row execute function public.audit_trigger();
alter table public.income_categories enable row level security;
alter table public.other_income enable row level security;
create policy income_categories_read on public.income_categories for select to authenticated using (public.is_active_user());
create policy income_categories_write on public.income_categories for all to authenticated using (public.is_ceo()) with check (public.is_ceo());
create policy other_income_read on public.other_income for select to authenticated
  using (public.has_perm('income.view_all') or public.has_perm('reports.financial') or recorded_by = auth.uid());
revoke all on public.income_categories, public.other_income from anon, authenticated;
grant select, insert, update on public.income_categories to authenticated;
grant select on public.other_income to authenticated;
revoke all on sequence public.income_seq from anon, authenticated;

-- ---------------------------------------------------------------- profit and loss now includes other income
create or replace function public.profit_and_loss(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; sales_rev numeric; disc numeric; gross numeric; deliv numeric; cogs numeric; exp numeric; loss numeric; gain numeric; n int; oth numeric; capital numeric;
begin
  if not public.has_perm('reports.financial') then raise exception 'Only the CEO can see profit reports.' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose a valid date range.'; end if;
  select coalesce(sum(subtotal), 0), coalesce(sum(discount_total), 0), coalesce(sum(delivery_fee), 0), count(*)
    into gross, disc, deliv, n from public.sales where status = 'completed' and public.accra_date(sold_at) between p_from and p_to;
  sales_rev := gross - disc;
  select coalesce(sum(c.total_cost), 0) into cogs
    from public.sales s join public.sale_items i on i.sale_id = s.id join public.stock_movement_costs c on c.movement_id = i.movement_id
    where s.status = 'completed' and public.accra_date(s.sold_at) between p_from and p_to;
  select coalesce(sum(amount), 0) into exp from public.expenses where status = 'approved' and expense_date between p_from and p_to;
  select coalesce(sum(amount) filter (where counts_as_profit), 0), coalesce(sum(amount) filter (where not counts_as_profit), 0)
    into oth, capital from public.other_income where status = 'recorded' and income_date between p_from and p_to;
  select coalesce(sum(c.total_cost) filter (where m.movement_type in ('adjustment_out', 'damaged_write_off', 'customer_return_damaged')), 0),
         coalesce(sum(c.total_cost) filter (where m.movement_type = 'adjustment_in'), 0)
    into loss, gain
    from public.stock_movements m join public.stock_movement_costs c on c.movement_id = m.id
    where public.accra_date(m.created_at) between p_from and p_to;
  r := jsonb_build_object(
    'from', p_from, 'to', p_to, 'sales_count', n,
    'gross_sales', gross, 'discounts', disc, 'revenue', sales_rev, 'cogs', cogs,
    'gross_profit', sales_rev - cogs, 'gross_margin_pct', case when sales_rev > 0 then round((sales_rev - cogs) / sales_rev * 100, 1) end,
    'delivery_income', deliv, 'other_income', oth, 'capital_added', capital, 'expenses', exp, 'stock_losses', loss, 'stock_gains', gain,
    'net_profit', sales_rev - cogs + deliv + oth - exp - loss + gain,
    'expenses_by_category', (select coalesce(jsonb_agg(jsonb_build_object('category', c.name, 'amount', t.amt) order by t.amt desc), '[]')
       from (select category_id, sum(amount) amt from public.expenses where status = 'approved' and expense_date between p_from and p_to group by category_id) t
       join public.expense_categories c on c.id = t.category_id),
    'income_by_category', (select coalesce(jsonb_agg(jsonb_build_object('category', c.name, 'amount', t.amt) order by t.amt desc), '[]')
       from (select category_id, sum(amount) amt from public.other_income where status = 'recorded' and income_date between p_from and p_to group by category_id) t
       join public.income_categories c on c.id = t.category_id),
    'cash_in', (select coalesce(jsonb_object_agg(method, amt), '{}') from (select method, sum(amount) amt from public.payments
       where direction = 'in' and status = 'confirmed' and public.accra_date(paid_at) between p_from and p_to group by method) t),
    'cash_out_suppliers', (select coalesce(sum(amount), 0) from public.payments where direction = 'out' and kind = 'supplier_payment' and status = 'confirmed' and public.accra_date(paid_at) between p_from and p_to),
    'refunds', (select coalesce(sum(amount), 0) from public.payments where direction = 'out' and kind = 'refund' and status = 'confirmed' and public.accra_date(paid_at) between p_from and p_to),
    'credit_given', (select coalesce(sum(b.balance), 0) from public.sales s join public.sale_balances b on b.sale_id = s.id where public.accra_date(s.sold_at) between p_from and p_to),
    'receivables_now', (select coalesce(sum(balance), 0) from public.sale_balances where balance > 0),
    'payables_now', (select coalesce(sum(balance), 0) from public.purchase_balances where balance > 0),
    'purchases', (select coalesce(sum(total), 0) from public.purchases where status <> 'cancelled' and public.accra_date(created_at) between p_from and p_to),
    'inventory_now', public.inventory_totals()
  );
  return r;
end $$;

-- ---------------------------------------------------------------- daily cash-up
create table public.cash_ups (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) default public.main_branch_id(),
  cashup_date date not null,
  counted_cash numeric(12,2) not null check (counted_cash >= 0),
  counted_momo numeric(12,2) not null check (counted_momo >= 0),
  expected_cash numeric(12,2) not null,
  expected_momo numeric(12,2) not null,
  difference numeric(12,2) not null,            -- counted − expected (negative = short)
  status text not null check (status in ('balanced', 'short', 'over')),
  breakdown jsonb not null default '{}',        -- where the expected figure came from
  note text,
  submitted_by uuid not null references public.users(id) default auth.uid(),
  submitted_by_name text,
  submitted_at timestamptz not null default now(),
  ceo_note text,
  reviewed_by uuid references public.users(id),
  reviewed_at timestamptz,
  unique (branch_id, cashup_date)
);
create index cash_ups_date on public.cash_ups(cashup_date desc);

-- What the records say came in and went out by cash and by Mobile Money on one day.
create or replace function public.cash_expected(p_date date, p_branch uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  with b as (select coalesce(p_branch, public.main_branch_id()) id),
  pin as (select method, sum(amount) amt from public.payments, b where direction = 'in' and status = 'confirmed' and branch_id = b.id and public.accra_date(paid_at) = p_date group by method),
  pout as (select method, sum(amount) amt from public.payments, b where direction = 'out' and status = 'confirmed' and branch_id = b.id and public.accra_date(paid_at) = p_date group by method),
  ex as (select method, sum(amount) amt from public.expenses, b where status in ('approved', 'pending') and branch_id = b.id and expense_date = p_date group by method),
  oi as (select method, sum(amount) amt from public.other_income, b where status = 'recorded' and branch_id = b.id and income_date = p_date group by method),
  m(method) as (values ('cash'), ('momo'))
  select jsonb_object_agg(m.method, jsonb_build_object(
    'received', coalesce((select amt from pin where pin.method = m.method), 0),
    'other_income', coalesce((select amt from oi where oi.method = m.method), 0),
    'paid_out', coalesce((select amt from pout where pout.method = m.method), 0),
    'expenses', coalesce((select amt from ex where ex.method = m.method), 0),
    'expected', coalesce((select amt from pin where pin.method = m.method), 0) + coalesce((select amt from oi where oi.method = m.method), 0)
              - coalesce((select amt from pout where pout.method = m.method), 0) - coalesce((select amt from ex where ex.method = m.method), 0)))
  from m
$$;
revoke execute on function public.cash_expected(date, uuid) from public, anon, authenticated;

create or replace function public.submit_cash_up(p_date date, p_cash numeric, p_momo numeric, p_note text default null) returns public.cash_ups
language plpgsql security definer set search_path = public as $$
declare c public.cash_ups; e jsonb; ec numeric; em numeric; diff numeric; d date := coalesce(p_date, public.accra_date(now()));
begin
  if not public.has_perm('cashup.submit') then raise exception 'You are not allowed to do the cash-up.' using errcode = '42501'; end if;
  if d > public.accra_date(now()) then raise exception 'You cannot cash up a future day.'; end if;
  if d < public.accra_date(now()) - 3 and not public.has_perm('cashup.review') then raise exception 'Only the CEO can cash up a day more than 3 days ago.'; end if;
  if p_cash is null or p_cash < 0 or p_momo is null or p_momo < 0 then raise exception 'Enter the cash and Mobile Money you counted (0 if none).'; end if;
  if exists (select 1 from public.cash_ups where branch_id = public.main_branch_id() and cashup_date = d) then
    raise exception 'The cash-up for this day has already been done. Ask the CEO to reopen it if it needs counting again.';
  end if;
  e := public.cash_expected(d);
  ec := (e->'cash'->>'expected')::numeric; em := (e->'momo'->>'expected')::numeric;
  diff := round((p_cash + p_momo) - (ec + em), 2);
  insert into public.cash_ups (cashup_date, counted_cash, counted_momo, expected_cash, expected_momo, difference, status, breakdown, note, submitted_by_name)
  values (d, p_cash, p_momo, ec, em, diff, case when abs(diff) < 1 then 'balanced' when diff < 0 then 'short' else 'over' end, e,
          nullif(trim(p_note), ''), public.current_user_name())
  returning * into c;
  if c.status <> 'balanced' then
    perform public.notify_perm('cashup.review', 'cashup_gap', format('Cash-up %s: %s GHS %s', to_char(d, 'DD Mon'), c.status, abs(diff)),
      format('Counted %s, records say %s. By %s.', p_cash + p_momo, ec + em, c.submitted_by_name), '/manage/cash-up');
  end if;
  return c;
end $$;

create or replace function public.review_cash_up(p_id uuid, p_note text default null, p_reopen boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare c public.cash_ups;
begin
  if not public.has_perm('cashup.review') then raise exception 'Only the CEO can review cash-ups.' using errcode = '42501'; end if;
  select * into c from public.cash_ups where id = p_id for update;
  if c.id is null then raise exception 'Cash-up not found.'; end if;
  if p_reopen then
    perform public.log_action('cashup.reopen', 'cash_ups', c.id::text, format('Reopened cash-up for %s', c.cashup_date), to_jsonb(c));
    delete from public.cash_ups where id = c.id;
    insert into public.notifications (user_id, kind, title, body, link)
    values (c.submitted_by, 'cashup_reopened', 'Please count again: ' || to_char(c.cashup_date, 'DD Mon'), nullif(trim(p_note), ''), '/manage/cash-up');
  else
    update public.cash_ups set ceo_note = nullif(trim(p_note), ''), reviewed_by = auth.uid(), reviewed_at = now() where id = c.id;
  end if;
end $$;

-- Live figure for the CEO while the day is still open.
create or replace function public.cash_expected_today(p_date date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('cashup.review') then raise exception 'Only the CEO can see this.' using errcode = '42501'; end if;
  return public.cash_expected(coalesce(p_date, public.accra_date(now())));
end $$;

create trigger trg_audit_cash_ups after insert or update on public.cash_ups for each row execute function public.audit_trigger();
alter table public.cash_ups enable row level security;
create policy cash_ups_read on public.cash_ups for select to authenticated using (public.has_perm('cashup.review') or submitted_by = auth.uid());
revoke all on public.cash_ups from anon, authenticated;
grant select on public.cash_ups to authenticated;

-- ---------------------------------------------------------------- monthly sales targets
create table public.sales_targets (
  month date primary key check (extract(day from month) = 1),
  target numeric(12,2) not null check (target > 0),
  set_by uuid references public.users(id) default auth.uid(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_sales_target(p_month date, p_target numeric) returns void
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', p_month)::date;
begin
  if not public.has_perm('targets.manage') then raise exception 'Only the CEO can set sales targets.' using errcode = '42501'; end if;
  if p_month is null then raise exception 'Choose the month.'; end if;
  if p_target is null or p_target <= 0 then delete from public.sales_targets where month = m;
  else insert into public.sales_targets (month, target) values (m, p_target)
       on conflict (month) do update set target = excluded.target, set_by = auth.uid(), updated_at = now();
  end if;
end $$;

-- Sales this month against the target, with where you should be by today.
create or replace function public.target_progress(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m date := date_trunc('month', coalesce(p_month, public.accra_date(now())))::date; e date; t numeric; s numeric; dim int; day int;
begin
  if not (public.has_perm('targets.manage') or public.has_perm('dashboard.financial') or public.has_perm('reports.sales') or public.has_perm('reports.financial')) then return null; end if;
  e := (m + interval '1 month - 1 day')::date; dim := extract(day from e);
  day := case when public.accra_date(now()) > e then dim when public.accra_date(now()) < m then 0 else extract(day from public.accra_date(now())) end;
  select target into t from public.sales_targets where month = m;
  select coalesce(sum(total - delivery_fee), 0) into s from public.sales where status = 'completed' and public.accra_date(sold_at) between m and e;
  return jsonb_build_object('month', m, 'target', t, 'sales', s, 'days_in_month', dim, 'day', day,
    'pct', case when t > 0 then round(s / t * 100, 1) end,
    'pace_pct', round(day::numeric / dim * 100, 1),
    'needed_per_day', case when t > s and dim > day then round((t - s) / (dim - day), 2) when t > s then t - s else 0 end);
end $$;

create trigger trg_audit_sales_targets after insert or update or delete on public.sales_targets for each row execute function public.audit_trigger();
alter table public.sales_targets enable row level security;
create policy sales_targets_read on public.sales_targets for select to authenticated
  using (public.has_perm('targets.manage') or public.has_perm('dashboard.financial') or public.has_perm('reports.financial'));
revoke all on public.sales_targets from anon, authenticated;
grant select on public.sales_targets to authenticated;

-- ---------------------------------------------------------------- staff attendance
create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) default auth.uid(),
  user_name text,
  work_date date not null default public.accra_date(now()),
  clock_in timestamptz not null default now(),
  clock_out timestamptz,
  note text,
  unique (user_id, work_date),
  check (clock_out is null or clock_out >= clock_in)
);
create index attendance_date on public.attendance(work_date desc);

create or replace function public.clock_in(p_note text default null) returns public.attendance
language plpgsql security definer set search_path = public as $$
declare a public.attendance;
begin
  if not public.is_active_user() then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into a from public.attendance where user_id = auth.uid() and work_date = public.accra_date(now());
  if a.id is not null then raise exception 'You already clocked in today at %.', to_char(a.clock_in at time zone 'Africa/Accra', 'HH24:MI'); end if;
  insert into public.attendance (user_name, note) values (public.current_user_name(), nullif(trim(p_note), '')) returning * into a;
  return a;
end $$;

create or replace function public.clock_out(p_note text default null) returns public.attendance
language plpgsql security definer set search_path = public as $$
declare a public.attendance;
begin
  if not public.is_active_user() then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into a from public.attendance where user_id = auth.uid() and work_date = public.accra_date(now()) for update;
  if a.id is null then raise exception 'You have not clocked in today.'; end if;
  if a.clock_out is not null then raise exception 'You already clocked out today.'; end if;
  update public.attendance set clock_out = now(), note = coalesce(nullif(trim(p_note), ''), note) where id = a.id returning * into a;
  return a;
end $$;

create trigger trg_audit_attendance after insert or update on public.attendance for each row execute function public.audit_trigger();
create trigger trg_no_delete_attendance before delete on public.attendance for each row execute function public.block_change();
alter table public.attendance enable row level security;
create policy attendance_read on public.attendance for select to authenticated using (user_id = auth.uid() or public.has_perm('attendance.view_all'));
revoke all on public.attendance from anon, authenticated;
grant select on public.attendance to authenticated;

-- ---------------------------------------------------------------- grants
revoke execute on all functions in schema public from public, anon;
grant execute on function public.get_business_info(), public.storefront_catalogue(), public.place_order(jsonb), public.track_order(text, text),
  public.submit_payment_reference(text, text, text, text, numeric) to anon;
grant execute on function public.record_income(jsonb), public.void_income(uuid, text), public.submit_cash_up(date, numeric, numeric, text),
  public.review_cash_up(uuid, text, boolean), public.cash_expected_today(date), public.set_sales_target(date, numeric), public.target_progress(date),
  public.clock_in(text), public.clock_out(text) to authenticated;
revoke execute on function public.cash_expected(date, uuid) from authenticated;
