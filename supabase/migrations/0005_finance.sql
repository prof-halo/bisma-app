-- Phase 5: expenses, debts and liabilities, cost of goods sold, gross and net profit, financial reports.
-- All money figures come from recorded transactions. Nothing here is estimated or hardcoded.

alter table public.business_settings add column if not exists expense_approval_limit numeric(12,2) check (expense_approval_limit is null or expense_approval_limit >= 0);

create or replace function public.accra_date(t timestamptz) returns date language sql immutable as $$ select (t at time zone 'Africa/Accra')::date $$;

-- ---------------------------------------------------------------- expenses
create sequence public.expense_seq start 1001;
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  expense_no text not null unique default ('EX-' || nextval('public.expense_seq')),
  client_ref text unique,
  branch_id uuid not null references public.branches(id) default public.main_branch_id(),
  category_id uuid not null references public.expense_categories(id),
  expense_date date not null default public.accra_date(now()),
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('cash', 'momo', 'bank', 'card')),
  payee text,
  description text not null check (length(trim(description)) >= 3),
  reference text,
  receipt_path text,                           -- photo in the private expense-receipts bucket
  status text not null default 'approved' check (status in ('pending', 'approved', 'rejected', 'voided')),
  recorded_by uuid not null references public.users(id) default auth.uid(),
  recorded_by_name text,
  decided_by uuid references public.users(id),
  decided_at timestamptz,
  decision_note text,
  voided_by uuid references public.users(id),
  voided_at timestamptz,
  void_reason text,
  created_at timestamptz not null default now()
);
create index expenses_date on public.expenses(expense_date desc);
create index expenses_status on public.expenses(status) where status = 'pending';

create or replace function public.record_expense(p jsonb) returns public.expenses
language plpgsql security definer set search_path = public as $$
declare e public.expenses; amt numeric := (p->>'amount')::numeric; lim numeric; approver boolean := public.has_perm('expenses.approve'); d date;
begin
  if not public.has_perm('expenses.record') then raise exception 'You are not allowed to record expenses.' using errcode = '42501'; end if;
  if nullif(p->>'client_ref', '') is not null then
    select * into e from public.expenses where client_ref = p->>'client_ref';
    if e.id is not null then return e; end if;
  end if;
  if amt is null or amt <= 0 then raise exception 'Enter the amount.'; end if;
  if not exists (select 1 from public.expense_categories where id = (p->>'category_id')::uuid and active) then raise exception 'Choose a category.'; end if;
  if coalesce(length(trim(p->>'description')), 0) < 3 then raise exception 'Say what the expense was for.'; end if;
  d := coalesce(nullif(p->>'expense_date', '')::date, public.accra_date(now()));
  if d > public.accra_date(now()) then raise exception 'The expense date cannot be in the future.'; end if;
  if d < public.accra_date(now()) - 31 and not approver then raise exception 'Only the CEO can record expenses older than a month.'; end if;
  select expense_approval_limit into lim from public.business_settings where id = 1;
  insert into public.expenses (client_ref, category_id, expense_date, amount, method, payee, description, reference, receipt_path, status, recorded_by_name, decided_by, decided_at)
  values (nullif(p->>'client_ref', ''), (p->>'category_id')::uuid, d, amt, public.clean_method(coalesce(p->>'method', 'cash')), nullif(trim(p->>'payee'), ''), trim(p->>'description'),
          nullif(trim(p->>'reference'), ''), nullif(p->>'receipt_path', ''),
          case when approver or lim is null or amt <= lim then 'approved' else 'pending' end, public.current_user_name(),
          case when approver then auth.uid() end, case when approver then now() end)
  returning * into e;
  if e.status = 'pending' then
    perform public.notify_perm('expenses.approve', 'expense_pending', 'Expense to approve: ' || e.expense_no,
      format('%s · GHS %s · %s', e.recorded_by_name, e.amount, e.description), '/manage/expenses');
  end if;
  return e;
end $$;

create or replace function public.decide_expense(p_expense uuid, p_approve boolean, p_note text default null) returns public.expenses
language plpgsql security definer set search_path = public as $$
declare e public.expenses;
begin
  if not public.has_perm('expenses.approve') then raise exception 'Only the CEO can approve expenses.' using errcode = '42501'; end if;
  select * into e from public.expenses where id = p_expense for update;
  if e.id is null or e.status <> 'pending' then raise exception 'This expense is not waiting for approval.'; end if;
  if not p_approve and coalesce(length(trim(p_note)), 0) < 3 then raise exception 'Give a reason for rejecting.'; end if;
  update public.expenses set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '')
  where id = e.id returning * into e;
  insert into public.notifications (user_id, kind, title, body, link)
  values (e.recorded_by, 'expense_decided', 'Expense ' || e.expense_no || ' ' || e.status, e.decision_note, '/manage/expenses');
  return e;
end $$;

create or replace function public.void_expense(p_expense uuid, p_reason text) returns public.expenses
language plpgsql security definer set search_path = public as $$
declare e public.expenses;
begin
  if not public.has_perm('expenses.approve') then raise exception 'Only the CEO can void expenses.' using errcode = '42501'; end if;
  if coalesce(length(trim(p_reason)), 0) < 3 then raise exception 'Give a reason.'; end if;
  select * into e from public.expenses where id = p_expense for update;
  if e.id is null or e.status = 'voided' then raise exception 'Expense not found or already voided.'; end if;
  update public.expenses set status = 'voided', voided_by = auth.uid(), voided_at = now(), void_reason = trim(p_reason) where id = e.id returning * into e;
  return e;
end $$;

-- ---------------------------------------------------------------- reports
-- Profit and loss for a date range (Accra dates, inclusive).
-- revenue = product sales after discounts; delivery fees are shown separately as delivery income.
-- COGS = weighted-average cost recorded on each sale's stock movement at the moment of sale.
-- Voided sales are excluded entirely (their stock came back at the same cost).
create or replace function public.profit_and_loss(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; sales_rev numeric; disc numeric; gross numeric; deliv numeric; cogs numeric; exp numeric; loss numeric; gain numeric; n int;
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
  select coalesce(sum(c.total_cost) filter (where m.movement_type in ('adjustment_out', 'damaged_write_off', 'customer_return_damaged')), 0),
         coalesce(sum(c.total_cost) filter (where m.movement_type = 'adjustment_in'), 0)
    into loss, gain
    from public.stock_movements m join public.stock_movement_costs c on c.movement_id = m.id
    where public.accra_date(m.created_at) between p_from and p_to;
  r := jsonb_build_object(
    'from', p_from, 'to', p_to, 'sales_count', n,
    'gross_sales', gross, 'discounts', disc, 'revenue', sales_rev, 'cogs', cogs,
    'gross_profit', sales_rev - cogs, 'gross_margin_pct', case when sales_rev > 0 then round((sales_rev - cogs) / sales_rev * 100, 1) end,
    'delivery_income', deliv, 'expenses', exp, 'stock_losses', loss, 'stock_gains', gain,
    'net_profit', sales_rev - cogs + deliv - exp - loss + gain,
    'expenses_by_category', (select coalesce(jsonb_agg(jsonb_build_object('category', c.name, 'amount', t.amt) order by t.amt desc), '[]')
       from (select category_id, sum(amount) amt from public.expenses where status = 'approved' and expense_date between p_from and p_to group by category_id) t
       join public.expense_categories c on c.id = t.category_id),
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

-- Sales report. Cost and profit columns appear only for people allowed to see costs.
create or replace function public.sales_report(p_from date, p_to date, p_group text default 'day') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cost boolean := public.has_perm('reports.financial') or public.has_perm('products.view_cost'); res jsonb;
begin
  if not (public.has_perm('reports.sales') or public.has_perm('reports.financial')) then raise exception 'You are not allowed to see sales reports.' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose a valid date range.'; end if;
  if p_to - p_from > 400 then raise exception 'Choose at most about a year at a time.'; end if;
  with li as (
    select s.id sale_id, public.accra_date(s.sold_at) d, s.channel, s.sold_by_name, i.product_id, i.product_name, i.variant_name, i.qty, i.line_total, coalesce(c.total_cost, 0) cogs,
           p.category_id
    from public.sales s join public.sale_items i on i.sale_id = s.id left join public.stock_movement_costs c on c.movement_id = i.movement_id
    join public.products p on p.id = i.product_id
    where s.status = 'completed' and public.accra_date(s.sold_at) between p_from and p_to
  ), g as (
    select case p_group
             when 'day' then d::text when 'month' then to_char(d, 'YYYY-MM') when 'product' then product_name
             when 'category' then (select name from public.product_categories where id = category_id)
             when 'staff' then coalesce(sold_by_name, '—') when 'channel' then channel else d::text end as key,
           count(distinct sale_id) sales, sum(qty) qty, sum(line_total) revenue, sum(cogs) cogs
    from li group by 1
  )
  select jsonb_build_object('group', p_group, 'show_cost', cost,
    'rows', coalesce(jsonb_agg(jsonb_build_object('key', key, 'sales', sales, 'qty', qty, 'revenue', revenue,
              'cogs', case when cost then cogs end, 'profit', case when cost then revenue - cogs end)
            order by case when p_group in ('day', 'month') then key end, revenue desc), '[]'),
    'totals', jsonb_build_object('revenue', coalesce(sum(revenue), 0), 'qty', coalesce(sum(qty), 0),
              'sales', (select count(*) from public.sales where status = 'completed' and public.accra_date(sold_at) between p_from and p_to),
              'cogs', case when cost then coalesce(sum(cogs), 0) end, 'profit', case when cost then coalesce(sum(revenue - cogs), 0) end))
  into res from g;
  if p_group = 'payment' then
    select jsonb_build_object('group', 'payment', 'show_cost', false, 'rows', coalesce(jsonb_agg(jsonb_build_object('key', method, 'sales', n, 'revenue', amt) order by amt desc), '[]'),
      'totals', jsonb_build_object('revenue', coalesce(sum(amt), 0)))
    into res from (select p.method, count(*) n, sum(p.amount) amt from public.payments p where p.direction = 'in' and p.status = 'confirmed' and public.accra_date(p.paid_at) between p_from and p_to group by p.method) t;
  end if;
  return res;
end $$;

-- Customers who owe, with the age of the oldest unpaid sale.
create or replace function public.receivables_aging() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.has_perm('customers.payments') or public.has_perm('reports.financial') then
    (select coalesce(jsonb_agg(x order by (x->>'balance')::numeric desc), '[]') from (
      select jsonb_build_object('customer_id', c.id, 'name', c.name, 'phone', c.phone, 'balance', sum(b.balance),
        'oldest', min(s.sold_at), 'days', (current_date - public.accra_date(min(s.sold_at))),
        'b0_30', sum(b.balance) filter (where s.sold_at > now() - interval '30 days'),
        'b31_60', sum(b.balance) filter (where s.sold_at <= now() - interval '30 days' and s.sold_at > now() - interval '60 days'),
        'b61_90', sum(b.balance) filter (where s.sold_at <= now() - interval '60 days' and s.sold_at > now() - interval '90 days'),
        'b90', sum(b.balance) filter (where s.sold_at <= now() - interval '90 days')) x
      from public.sale_balances b join public.sales s on s.id = b.sale_id join public.customers c on c.id = s.customer_id
      where b.balance > 0 group by c.id) t)
  else null end
$$;

create or replace function public.payables_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.has_perm('suppliers.payments') or public.has_perm('reports.financial') then
    (select coalesce(jsonb_agg(jsonb_build_object('purchase_id', pu.id, 'purchase_no', pu.purchase_no, 'supplier_id', su.id, 'supplier', su.name, 'total', b.total, 'paid', b.paid,
        'balance', b.balance, 'due_date', pu.due_date, 'overdue', pu.due_date < public.accra_date(now())) order by pu.due_date nulls last), '[]')
     from public.purchase_balances b join public.purchases pu on pu.id = b.purchase_id join public.suppliers su on su.id = pu.supplier_id where b.balance > 0)
  else null end
$$;

-- Dashboard: today's trading for people who may see it.
create or replace function public.today_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := public.accra_date(now()); fin boolean := public.has_perm('dashboard.financial') or public.has_perm('reports.financial'); r jsonb;
begin
  if not (fin or public.has_perm('reports.sales') or public.has_perm('sales.view_all')) then return null; end if;
  select jsonb_build_object('date', d, 'sales_count', count(*), 'revenue', coalesce(sum(total - delivery_fee), 0),
    'cash_in', (select coalesce(sum(amount), 0) from public.payments where direction = 'in' and status = 'confirmed' and public.accra_date(paid_at) = d),
    'pending_payments', (select count(*) from public.payments where status = 'pending'),
    'pending_expenses', case when public.has_perm('expenses.approve') then (select count(*) from public.expenses where status = 'pending') end)
  into r from public.sales where status = 'completed' and public.accra_date(sold_at) = d;
  if public.has_perm('reports.financial') then r := r || jsonb_build_object('profit', public.profit_and_loss(d, d) - array['expenses_by_category', 'cash_in', 'inventory_now']); end if;
  return r;
end $$;

-- ---------------------------------------------------------------- triggers, RLS, grants
create trigger trg_audit_expenses after insert or update on public.expenses for each row execute function public.audit_trigger();
create trigger trg_no_delete_expenses before delete on public.expenses for each row execute function public.block_change();
alter table public.expenses enable row level security;
create policy expenses_read on public.expenses for select to authenticated
  using (public.has_perm('expenses.view_all') or public.has_perm('reports.financial') or public.has_perm('expenses.approve') or recorded_by = auth.uid());
revoke all on public.expenses from anon, authenticated;
grant select on public.expenses to authenticated;
revoke all on sequence public.expense_seq from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expense-receipts', 'expense-receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']) on conflict (id) do nothing;
create policy expense_receipts_read on storage.objects for select to authenticated
  using (bucket_id = 'expense-receipts' and (public.has_perm('expenses.view_all') or public.has_perm('expenses.approve') or owner = auth.uid()));
create policy expense_receipts_upload on storage.objects for insert to authenticated with check (bucket_id = 'expense-receipts' and public.has_perm('expenses.record'));

create or replace function public.update_expense_settings(p_limit numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('settings.manage') then raise exception 'Only the CEO can change this.' using errcode = '42501'; end if;
  if p_limit is not null and p_limit < 0 then raise exception 'The limit cannot be negative.'; end if;
  update public.business_settings set expense_approval_limit = p_limit where id = 1;
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.get_business_info(), public.storefront_catalogue(), public.place_order(jsonb), public.track_order(text, text),
  public.submit_payment_reference(text, text, text, text, numeric) to anon;
grant execute on function public.record_expense(jsonb), public.decide_expense(uuid, boolean, text), public.void_expense(uuid, text), public.profit_and_loss(date, date),
  public.sales_report(date, date, text), public.receivables_aging(), public.payables_list(), public.today_summary(), public.update_expense_settings(numeric), public.accra_date(timestamptz) to authenticated;
