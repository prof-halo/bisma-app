-- Platform-level checks: every table has RLS, internal functions are not callable from the app, anon sees only the storefront.
select tests.as_admin();
select tests.ok(not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity), 'every public table has row level security: ' ||
  coalesce((select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and not rowsecurity), 'none missing'));

create or replace function tests.callable(fn text, role text) returns boolean language sql as $$
  select has_function_privilege(role, fn, 'execute') $$;
select tests.ok(not tests.callable(f, 'authenticated'), 'internal function not callable by app users: ' || f) from unnest(array[
  'public.apply_stock_movement(uuid,uuid,public.stock_movement_type,numeric,text,uuid,text,text,numeric,numeric,numeric)',
  'public.notify_perm(text,text,text,text,text)', 'public.log_action(text,text,text,text,jsonb)',
  'public.apply_adjustment(public.inventory_adjustments)', 'public.check_expiry_alerts()', 'public.check_supplier_due_alerts()',
  'public.complete_sale(jsonb,boolean)', 'public.create_order_internal(jsonb,text,uuid)', 'public.upsert_customer_internal(jsonb)',
  'public.record_gateway_payment(text,numeric,text,text)', 'public.cash_expected(date,uuid)', 'public.release_order_reservations(public.online_orders,text)', 'public.expire_unconfirmed_orders()']) f;
select tests.ok(not tests.callable(f, 'anon'), 'anon cannot call: ' || f) from unnest(array[
  'public.record_sale(jsonb)', 'public.create_product(jsonb)', 'public.my_permissions()', 'public.inventory_valuation(uuid)', 'public.dashboard_summary(date,date)',
  'public.enter_order(jsonb)', 'public.set_order_status(uuid,public.order_status,text)', 'public.record_order_payment(uuid,numeric,text,text,boolean)', 'public.update_delivery(uuid,jsonb)', 'public.delete_product(uuid,text)', 'public.restore_product(uuid)']) f;
select tests.ok(not has_table_privilege('authenticated', 'public.' || t, 'INSERT') and not has_table_privilege('authenticated', 'public.' || t, 'UPDATE')
  and not has_table_privilege('authenticated', 'public.' || t, 'DELETE'), 'no direct writes to ' || t) from unnest(array[
  'stock_levels', 'stock_movements', 'stock_movement_costs', 'variant_costs', 'sales', 'sale_items', 'payments', 'payment_allocations',
  'purchases', 'purchase_items', 'audit_logs', 'notifications', 'inventory_adjustments', 'user_permissions', 'products', 'product_variants',
  'online_orders', 'order_items', 'stock_reservations', 'deliveries', 'order_status_history',
  'other_income', 'cash_ups', 'sales_targets', 'attendance']) t;
select tests.ok((select count(*) from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' and privilege_type = 'SELECT') =
  (select count(*) from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' and privilege_type = 'SELECT' and table_name in ('product_categories')),
  'anon can only read storefront tables: ' || coalesce((select string_agg(table_name, ', ') from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' and privilege_type = 'SELECT'), '-'));
