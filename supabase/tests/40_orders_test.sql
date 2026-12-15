\set ceo '''00000000-0000-0000-0000-0000000000c1'''
\set emp '''00000000-0000-0000-0000-0000000000e1'''

-- product with 3 units
select tests.as_user(:ceo);
select public.update_business_settings('{"default_delivery_fee": 15, "momo_number": "024 000 0000"}');
select set_config('t.p', public.create_product(jsonb_build_object('name', 'Nursing Pillow', 'category_id', (select id from public.product_categories where slug = 'mother-care'),
  'variants', '[{"retail_price": 150, "min_stock": 1, "opening_qty": 3, "opening_cost": 90}]'::jsonb))::text, false);
select set_config('t.v', (select id::text from public.product_variants where product_id = current_setting('t.p')::uuid), false);

-- anonymous website shopper
select tests.as_user(null);
select tests.ok(jsonb_array_length(public.storefront_catalogue()->'products') >= 1, 'storefront lists products without login');
select tests.ok(not (public.storefront_catalogue()::text like '%avg_cost%' or public.storefront_catalogue()::text like '%"cost%'), 'storefront exposes no cost data');
select tests.ok((select (v->>'available')::numeric from jsonb_array_elements(public.storefront_catalogue()->'products') p, jsonb_array_elements(p->'variants') v where v->>'id' = current_setting('t.v')) = 3, 'storefront shows 3 available');
select set_config('t.o1', (public.place_order(jsonb_build_object('client_ref', 'web-1', 'customer_name', 'Efua Boateng', 'phone', '0551234567', 'fulfilment', 'delivery',
  'delivery_address', 'Adenta, near the market', 'payment_option', 'momo', 'items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 2)))))::text, false);
select tests.ok((current_setting('t.o1')::jsonb->>'total')::numeric = 315, 'order total 2×150 + 15 delivery (fee from settings)');
select tests.ok((current_setting('t.o1')::jsonb->>'order_no') like 'ORD-%', 'unique order number');
-- double submit is idempotent
select tests.ok((public.place_order(jsonb_build_object('client_ref', 'web-1', 'customer_name', 'Efua Boateng', 'phone', '0551234567', 'fulfilment', 'delivery', 'delivery_address', 'Adenta', 'payment_option', 'momo',
  'items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 2))))->>'order_no') = current_setting('t.o1')::jsonb->>'order_no', 'double submit returns the same order');
-- second customer cannot take more than the 1 left
do $$ begin
  perform public.place_order(jsonb_build_object('customer_name', 'Kofi', 'phone', '0201112222', 'fulfilment', 'pickup', 'payment_option', 'pay_on_pickup',
    'items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 2))));
  raise exception 'FAIL: oversold';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - second shopper refused: %', sqlerrm; end $$;
-- price cannot be set by the browser
select set_config('t.o2', (public.place_order(jsonb_build_object('customer_name', 'Kofi', 'phone', '0201112222', 'fulfilment', 'pickup', 'payment_option', 'pay_on_pickup',
  'items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 1, 'unit_price', 1, 'discount', 100)))))::text, false);
select tests.ok((current_setting('t.o2')::jsonb->>'total')::numeric = 150, 'website price and discount come from the database');
-- tracking needs the token
select tests.ok(public.track_order(current_setting('t.o1')::jsonb->>'order_no', 'wrong') is null, 'tracking refuses wrong token');
select tests.ok((public.track_order(current_setting('t.o1')::jsonb->>'order_no', current_setting('t.o1')::jsonb->>'token')->>'status') = 'new', 'tracking works with token');
-- customer submits momo reference → pending, not paid
select public.submit_payment_reference(current_setting('t.o1')::jsonb->>'order_no', current_setting('t.o1')::jsonb->>'token', 'momo', 'TX-778899', 315);
select tests.ok((public.track_order(current_setting('t.o1')::jsonb->>'order_no', current_setting('t.o1')::jsonb->>'token')->>'paid')::numeric = 0, 'customer-submitted payment is not counted as paid');
select tests.ok((public.track_order(current_setting('t.o1')::jsonb->>'order_no', current_setting('t.o1')::jsonb->>'token')->>'status') = 'awaiting_confirmation', 'order awaits confirmation');
do $$ begin perform count(*) from public.online_orders; raise exception 'FAIL';
exception when insufficient_privilege then raise notice 'ok - anon cannot list orders'; end $$;
do $$ begin perform public.record_gateway_payment('ORD-1001', 315, 'x'); raise exception 'FAIL';
exception when insufficient_privilege then raise notice 'ok - browser cannot record gateway payments'; end $$;

select tests.as_admin();
select tests.ok((select reserved from public.stock_levels where variant_id = current_setting('t.v')::uuid) = 3 and (select on_hand from public.stock_levels where variant_id = current_setting('t.v')::uuid) = 3, 'all 3 reserved, none deducted');
select set_config('t.oid1', (select id::text from public.online_orders where order_no = current_setting('t.o1')::jsonb->>'order_no'), false);
select set_config('t.oid2', (select id::text from public.online_orders where order_no = current_setting('t.o2')::jsonb->>'order_no'), false);
select tests.ok((select count(*) from public.notifications where kind = 'new_order' and user_id = :emp) = 2, 'staff notified of new orders');
select tests.ok((select count(*) from public.customers where phone = '0551234567') = 1, 'website shopper saved as customer');

-- employee: confirm payment not allowed; CEO confirms
select tests.as_user(:emp);
do $$ begin perform public.confirm_payment((select payment_id from public.payment_allocations where order_id = current_setting('t.oid1')::uuid)); raise exception 'FAIL';
exception when insufficient_privilege then raise notice 'ok - employee cannot confirm order payments'; end $$;
select tests.as_user(:ceo);
select public.confirm_payment((select payment_id from public.payment_allocations where order_id = current_setting('t.oid1')::uuid));
select tests.ok((select public.order_balance(o) from public.online_orders o where id = current_setting('t.oid1')::uuid) = 0, 'order fully paid after confirmation');

-- employee processes: confirm → dispatch via delivery → delivered
select tests.as_user(:emp);
select public.set_order_status(current_setting('t.oid1')::uuid, 'confirmed', null);
select public.update_delivery(current_setting('t.oid1')::uuid, '{"delivery_person": "Yaw", "delivery_phone": "0244", "status": "dispatched"}');
select tests.ok((select status from public.online_orders where id = current_setting('t.oid1')::uuid) = 'dispatched', 'dispatching the delivery moves the order to dispatched');
select public.set_order_status(current_setting('t.oid1')::uuid, 'delivered', null);
select tests.as_admin();
select tests.ok((select on_hand = 1 and reserved = 1 from public.stock_levels where variant_id = current_setting('t.v')::uuid), 'delivered: 2 deducted once (3→1), 1 still reserved for order 2');
select tests.ok((select count(*) from public.sales where order_id = current_setting('t.oid1')::uuid) = 1, 'exactly one sale for the order');
select tests.ok((select delivery_fee = 15 and total = 315 and channel = 'online' from public.sales where order_id = current_setting('t.oid1')::uuid), 'sale keeps delivery fee separate from product revenue');
select tests.ok((select public.balance(s) from public.sales s where order_id = current_setting('t.oid1')::uuid) = 0, 'order payment counts toward the sale');
select tests.ok((select count(*) from public.stock_movements where reference_id = current_setting('t.oid1')::uuid or reference_no = (select sale_no from public.sales where order_id = current_setting('t.oid1')::uuid)) = 2, 'one reservation + one fulfilment movement (no double deduction)');
select tests.ok((select status from public.deliveries where order_id = current_setting('t.oid1')::uuid) = 'delivered', 'delivery marked delivered');
select tests.ok((select count(*) from public.notifications where kind = 'order_delivered' and user_id = :ceo) = 1, 'CEO notified of delivery');
-- cannot deliver twice
select tests.as_user(:ceo);
do $$ begin perform public.set_order_status(current_setting('t.oid1')::uuid, 'delivered', null); raise exception 'FAIL';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - cannot deliver twice'; end $$;

-- cancel order 2 releases reservation
select public.set_order_status(current_setting('t.oid2')::uuid, 'cancelled', 'Customer did not come');
select tests.as_admin();
select tests.ok((select on_hand = 1 and reserved = 0 from public.stock_levels where variant_id = current_setting('t.v')::uuid), 'cancel releases reservation');
select tests.ok((select count(*) from public.stock_reservations where order_id = current_setting('t.oid2')::uuid and status = 'released') = 1, 'reservation marked released');

-- staff-entered WhatsApp order with cash on delivery, then auto-expiry of an unconfirmed web order
select tests.as_user(:emp);
select set_config('t.o3', ((public.enter_order(jsonb_build_object('source', 'whatsapp', 'customer_name', 'Abena', 'phone', '0277000000', 'fulfilment', 'pickup', 'payment_option', 'pay_on_pickup',
  'items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 1))))).id)::text, false);
select tests.ok((select status from public.online_orders where id = current_setting('t.o3')::uuid) = 'confirmed', 'staff order is confirmed and reserved');
select public.set_order_status(current_setting('t.o3')::uuid, 'cancelled', 'Changed mind');
select tests.as_user(null);
select set_config('t.o4', (public.place_order(jsonb_build_object('customer_name', 'Late', 'phone', '0209999999', 'fulfilment', 'pickup', 'payment_option', 'momo',
  'items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 1)))))::text, false);
select tests.as_admin();
update public.online_orders set hold_until = now() - interval '1 minute' where order_no = current_setting('t.o4')::jsonb->>'order_no';
select tests.ok(public.expire_unconfirmed_orders() = 1, 'unconfirmed unpaid web order expires');
select tests.ok((select reserved from public.stock_levels where variant_id = current_setting('t.v')::uuid) = 0, 'expired order released its stock');
-- gateway webhook dedupe
select tests.ok((public.record_gateway_payment(current_setting('t.o4')::jsonb->>'order_no', 150, 'PSK-1'))->>'ok' = 'true', 'gateway payment recorded');
select tests.ok((public.record_gateway_payment(current_setting('t.o4')::jsonb->>'order_no', 150, 'PSK-1'))->>'duplicate' = 'true', 'duplicate webhook ignored');
select tests.ok((select count(*) from public.payments where external_ref = 'PSK-1') = 1, 'only one payment for duplicate confirmations');

-- one phone cannot tie up stock with many unpaid website orders
select tests.as_admin();
select set_config('t.vx', (select variant_id::text from public.stock_levels where on_hand - reserved >= 4 limit 1), false);
select tests.as_user(null);
do $$ declare i int; v uuid := current_setting('t.vx')::uuid; begin
  for i in 1..3 loop perform public.place_order(jsonb_build_object('customer_name', 'Spam Test', 'phone', '0209998881', 'fulfilment', 'pickup', 'payment_option', 'momo', 'items', jsonb_build_array(jsonb_build_object('variant_id', v, 'qty', 1)))); end loop;
  begin perform public.place_order(jsonb_build_object('customer_name', 'Spam Test', 'phone', '020 999 8881', 'fulfilment', 'pickup', 'payment_option', 'momo', 'items', jsonb_build_array(jsonb_build_object('variant_id', v, 'qty', 1))));
    raise exception 'FAIL: 4th unpaid order allowed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - 4th unpaid order from the same phone refused'; end;
end $$;
select tests.as_admin();
