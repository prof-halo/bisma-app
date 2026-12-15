\set ceo '''00000000-0000-0000-0000-0000000000c1'''
\set emp '''00000000-0000-0000-0000-0000000000e1'''

select tests.as_user(:ceo);
select set_config('t.before', public.profit_and_loss(public.accra_date(now()), public.accra_date(now()))::text, false);
select set_config('t.p', public.create_product(jsonb_build_object('name', 'Finance Test Lotion', 'category_id', (select id from public.product_categories where slug = 'baby-toiletries'),
  'variants', '[{"retail_price": 100, "min_stock": 1, "opening_qty": 10, "opening_cost": 40}]'::jsonb))::text, false);
select set_config('t.v', (select id::text from public.product_variants where product_id = current_setting('t.p')::uuid), false);
-- 3 sold for cash, 1 sold on credit
select public.record_sale(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 3)), 'payments', '[{"method":"cash","amount":300}]'::jsonb));
select set_config('t.cust', (public.upsert_customer('{"name": "Finance Credit Customer", "phone": "0270009999"}'::jsonb)).id::text, false);
select public.record_sale(jsonb_build_object('customer_id', current_setting('t.cust'), 'items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 1)), 'payments', '[]'::jsonb));
-- a voided sale does not count
select set_config('t.sv', (public.record_sale(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 2)), 'payments', '[{"method":"cash","amount":200}]'::jsonb))).id::text, false);
select public.void_sale(current_setting('t.sv')::uuid, 'Test void');

-- employee records an expense
select tests.as_user(:emp);
do $$ begin perform public.record_expense(jsonb_build_object('category_id', (select id from public.expense_categories limit 1), 'amount', 50, 'description', 'Fuel'));
  raise exception 'FAIL: expense without permission'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - employee without expenses.record refused'; end $$;
select tests.as_user(:ceo);
select public.set_user_permission(:emp, 'expenses.record', true);
select public.update_expense_settings(100);
select tests.as_user(:emp);
select set_config('t.e1', (public.record_expense(jsonb_build_object('client_ref', 'ex-1', 'category_id', (select id from public.expense_categories where name = 'Transportation'), 'amount', 30, 'method', 'cash', 'description', 'Taxi to supplier'))).id::text, false);
select tests.ok((select status from public.expenses where id = current_setting('t.e1')::uuid) = 'approved', 'small expense approved at once');
select public.record_expense(jsonb_build_object('client_ref', 'ex-1', 'category_id', (select id from public.expense_categories where name = 'Transportation'), 'amount', 30, 'description', 'Taxi to supplier'));
select tests.ok((select count(*) from public.expenses where client_ref = 'ex-1') = 1, 'expense retry is idempotent');
select set_config('t.e2', (public.record_expense(jsonb_build_object('category_id', (select id from public.expense_categories where name = 'Rent'), 'amount', 500, 'method', 'momo', 'description', 'Shop rent'))).id::text, false);
select tests.ok((select status from public.expenses where id = current_setting('t.e2')::uuid) = 'pending', 'expense above the limit waits for approval');
do $$ begin perform public.decide_expense(current_setting('t.e2')::uuid, true);
  raise exception 'FAIL: employee approved'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - employee cannot approve'; end $$;
do $$ begin perform public.profit_and_loss(current_date, current_date);
  raise exception 'FAIL: employee saw profit'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - employee cannot see profit report'; end $$;
select tests.ok(public.today_summary() is null or not (public.today_summary() ? 'profit'), 'employee dashboard has no profit');
do $$ begin perform public.record_expense(jsonb_build_object('category_id', (select id from public.expense_categories limit 1), 'amount', 5, 'description', 'Future', 'expense_date', current_date + 2));
  raise exception 'FAIL: future'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - future-dated expense refused'; end $$;
select tests.ok((select count(*) from public.expenses) >= 2, 'employee sees own expenses');

select tests.as_user(:ceo);
select tests.ok(public.today_summary()->>'pending_expenses' = '1', 'CEO dashboard shows 1 expense to approve');
select public.decide_expense(current_setting('t.e2')::uuid, true, 'ok');
select tests.ok((select status from public.expenses where id = current_setting('t.e2')::uuid) = 'approved', 'CEO approved the rent');
select set_config('t.e3', (public.record_expense(jsonb_build_object('category_id', (select id from public.expense_categories where name = 'Electricity'), 'amount', 80, 'description', 'Prepaid units'))).id::text, false);
select public.void_expense(current_setting('t.e3')::uuid, 'Entered twice');

-- one unit written off as expired (cost 40)
select public.request_stock_adjustment(current_setting('t.v')::uuid, 'expired', 1, 'Expired on shelf');

select set_config('t.after', public.profit_and_loss(public.accra_date(now()), public.accra_date(now()))::text, false);
create temp table d as select key, (current_setting('t.after')::jsonb->>key)::numeric - (current_setting('t.before')::jsonb->>key)::numeric as delta
  from unnest(array['revenue', 'cogs', 'gross_profit', 'expenses', 'stock_losses', 'net_profit', 'credit_given', 'receivables_now', 'sales_count']) key;
grant select on d to authenticated;
select tests.ok((select delta from d where key = 'revenue') = 400, 'revenue +400 (3 cash + 1 credit; void excluded)');
select tests.ok((select delta from d where key = 'cogs') = 160, 'COGS +160 at weighted-average cost 40');
select tests.ok((select delta from d where key = 'gross_profit') = 240, 'gross profit +240');
select tests.ok((select delta from d where key = 'expenses') = 530, 'expenses +530 (voided one excluded)');
select tests.ok((select delta from d where key = 'stock_losses') = 40, 'expired stock loss 40 at cost');
select tests.ok((select delta from d where key = 'net_profit') = 240 - 530 - 40, 'net profit = gross − expenses − losses');
select tests.ok((select delta from d where key = 'credit_given') = 100 and (select delta from d where key = 'receivables_now') = 100, 'credit sale shows as receivable');
select tests.ok((select delta from d where key = 'sales_count') = 2, 'two completed sales counted');

select tests.ok(exists (select 1 from jsonb_array_elements(public.receivables_aging()) x where x->>'name' = 'Finance Credit Customer' and (x->>'balance')::numeric = 100), 'debt aging lists the credit customer');
select tests.ok(exists (select 1 from jsonb_array_elements(public.sales_report(current_date, current_date, 'product')->'rows') x where x->>'key' = 'Finance Test Lotion' and (x->>'qty')::numeric = 4 and (x->>'profit')::numeric = 240), 'sales by product with profit');
select tests.ok(jsonb_typeof(public.payables_list()) = 'array', 'payables list for CEO');

-- employee with sales reports sees no cost
select public.set_user_permission(:emp, 'reports.sales', true);
select tests.as_user(:emp);
select tests.ok((select bool_and(x->'cogs' = 'null'::jsonb and x->'profit' = 'null'::jsonb) from jsonb_array_elements(public.sales_report(current_date, current_date, 'product')->'rows') x), 'sales report hides cost from employee');
select tests.ok(public.payables_list() is null, 'employee without supplier payments cannot list what the shop owes');
do $$ begin update public.expenses set amount = 1; raise exception 'FAIL: direct update'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - expenses cannot be edited directly'; end $$;
select tests.as_admin();
