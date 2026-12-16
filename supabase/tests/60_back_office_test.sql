-- 0007: other income, daily cash-up, sales targets, attendance.
\set ceo '''00000000-0000-0000-0000-0000000000c1'''
\set emp '''00000000-0000-0000-0000-0000000000e1'''

-- ---------------------------------------------------------------- other income
select tests.as_user(:emp);
do $$ begin perform public.record_income(jsonb_build_object('category_id', (select id from public.income_categories limit 1), 'amount', 50, 'description', 'Gift wrapping'));
  raise exception 'FAIL: income without permission'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - employee without income.record refused'; end $$;
select tests.as_user(:ceo);
select set_config('t.before', public.profit_and_loss(public.accra_date(now()), public.accra_date(now()))::text, false);
select public.set_user_permission(:emp, 'income.record', true);
select tests.as_user(:emp);
select set_config('t.i1', (public.record_income(jsonb_build_object('client_ref', 'in-1', 'category_id', (select id from public.income_categories where name = 'Services'),
  'amount', 70, 'method', 'cash', 'description', 'Gift wrapping service'))).id::text, false);
select public.record_income(jsonb_build_object('client_ref', 'in-1', 'category_id', (select id from public.income_categories where name = 'Services'), 'amount', 70, 'description', 'Gift wrapping service'));
select tests.ok((select count(*) from public.other_income where client_ref = 'in-1') = 1, 'income retry is idempotent');
select tests.ok((select income_no from public.other_income where id = current_setting('t.i1')::uuid) like 'IN-%', 'income gets a number');
do $$ begin perform public.record_income(jsonb_build_object('category_id', (select id from public.income_categories limit 1), 'amount', 5, 'description', 'Future', 'income_date', current_date + 2));
  raise exception 'FAIL: future'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - future-dated income refused'; end $$;
do $$ begin perform public.void_income(current_setting('t.i1')::uuid, 'Mistake');
  raise exception 'FAIL: employee voided'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - employee cannot void income'; end $$;
do $$ begin insert into public.other_income (category_id, amount, method, description) values ((select id from public.income_categories limit 1), 1, 'cash', 'Direct');
  raise exception 'FAIL: direct insert'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - no direct insert into other_income'; end $$;
select tests.as_user(:ceo);
select public.record_income(jsonb_build_object('category_id', (select id from public.income_categories where name = 'Commission'), 'amount', 30, 'method', 'momo', 'description', 'Supplier commission'));
select set_config('t.i3', (public.record_income(jsonb_build_object('category_id', (select id from public.income_categories where name = 'Commission'), 'amount', 999, 'method', 'cash', 'description', 'Typed wrong'))).id::text, false);
select public.void_income(current_setting('t.i3')::uuid, 'Typed wrong');
select public.record_income(jsonb_build_object('category_id', (select id from public.income_categories where name = 'Owner capital added'), 'amount', 500, 'method', 'bank', 'description', 'Owner top-up'));
select set_config('t.after', public.profit_and_loss(public.accra_date(now()), public.accra_date(now()))::text, false);
select tests.ok((current_setting('t.after')::jsonb->>'other_income')::numeric - (current_setting('t.before')::jsonb->>'other_income')::numeric = 100, 'other income +100 (voided and owner capital left out)');
select tests.ok((current_setting('t.after')::jsonb->>'capital_added')::numeric = 500, 'owner capital shown separately');
select tests.ok((current_setting('t.after')::jsonb->>'net_profit')::numeric - (current_setting('t.before')::jsonb->>'net_profit')::numeric = 100, 'net profit +100 from other income');

-- ---------------------------------------------------------------- cash-up
-- today so far (from earlier tests and above): compute what the records say, then count 10 short
select set_config('t.exp', public.cash_expected_today()::text, false);
select tests.ok((current_setting('t.exp')::jsonb->'cash'->>'other_income')::numeric = 70, 'cash-up counts cash other income');
select tests.as_user(:emp);
do $$ begin perform public.cash_expected_today();
  raise exception 'FAIL: employee saw expected'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - employee cannot see the expected figure before counting'; end $$;
-- total the records expect = cash + MoMo; count 10 less, all as cash
select set_config('t.total', ((current_setting('t.exp')::jsonb->'cash'->>'expected')::numeric + (current_setting('t.exp')::jsonb->'momo'->>'expected')::numeric)::text, false);
select tests.ok(current_setting('t.total')::numeric >= 10, 'test day has takings to count');
select public.submit_cash_up(null, current_setting('t.total')::numeric - 10, 0, 'Closing count');
select tests.ok((select status from public.cash_ups where cashup_date = public.accra_date(now())) = 'short', 'cash-up 10 short is flagged short');
select tests.ok((select difference from public.cash_ups where cashup_date = public.accra_date(now())) = -10, 'gap is -10');
do $$ begin perform public.submit_cash_up(null, 1, 0, null);
  raise exception 'FAIL: double'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - one cash-up per day'; end $$;
do $$ begin perform public.submit_cash_up(public.accra_date(now()) - 10, 1, 0, null);
  raise exception 'FAIL: old'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - employee cannot cash up an old day'; end $$;
do $$ begin perform public.review_cash_up((select id from public.cash_ups limit 1), 'x', true);
  raise exception 'FAIL: employee reviewed'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - employee cannot reopen a cash-up'; end $$;
select tests.ok((select count(*) from public.cash_ups) = 1, 'employee sees own cash-up');
select tests.as_user(:ceo);
select tests.ok((select count(*) from public.notifications where kind = 'cashup_gap' and user_id = :ceo) >= 1, 'CEO told about the short cash-up');
select public.review_cash_up((select id from public.cash_ups where cashup_date = public.accra_date(now())), 'Count again please', true);
select tests.ok(not exists (select 1 from public.cash_ups where cashup_date = public.accra_date(now())), 'reopened cash-up removed');
select tests.ok(exists (select 1 from public.audit_logs where action = 'cashup.reopen'), 'reopen is in the audit log');
select tests.as_user(:emp);
select public.submit_cash_up(null, current_setting('t.total')::numeric, 0, null);
select tests.ok((select status from public.cash_ups where cashup_date = public.accra_date(now())) = 'balanced', 'recount balances');

-- ---------------------------------------------------------------- sales targets
do $$ begin perform public.set_sales_target(current_date, 1000);
  raise exception 'FAIL: employee set target'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - employee cannot set targets'; end $$;
select tests.as_user(:ceo);
select public.set_sales_target(public.accra_date(now()), 100000);
select tests.ok((public.target_progress()->>'target')::numeric = 100000, 'target saved for this month');
select tests.ok((public.target_progress()->>'sales')::numeric > 0, 'month sales counted against the target');
select tests.ok((public.target_progress()->>'needed_per_day')::numeric > 0, 'daily pace needed is worked out');
select public.set_sales_target(public.accra_date(now()), 0);
select tests.ok(public.target_progress()->>'target' is null, 'target cleared');

-- ---------------------------------------------------------------- attendance
select tests.as_user(:emp);
select public.clock_in('Opened shop');
do $$ begin perform public.clock_in(null);
  raise exception 'FAIL: twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - one clock-in per day'; end $$;
select public.clock_out(null);
select tests.ok((select clock_out is not null from public.attendance where user_id = :emp), 'employee clocked out');
do $$ begin perform public.clock_out(null);
  raise exception 'FAIL: out twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - one clock-out per day'; end $$;
select tests.as_user(:ceo);
select public.clock_in(null);
select tests.as_user(:emp);
select tests.ok((select count(*) from public.attendance) = 1, 'employee sees only own attendance');
select tests.as_user(:ceo);
select tests.ok((select count(*) from public.attendance) = 2, 'CEO sees everyone''s attendance');
select tests.as_admin();
