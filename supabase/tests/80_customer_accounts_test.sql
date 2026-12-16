-- Customer accounts on the online shop, linking orders, and item requests.
\set ceo '''00000000-0000-0000-0000-0000000000c1'''
\set emp '''00000000-0000-0000-0000-0000000000e1'''
\set ama '''00000000-0000-0000-0000-00000000a001'''
\set yaw '''00000000-0000-0000-0000-00000000a002'''

select tests.as_admin();
select tests.ok(public.phone_key('024 123 4567') = '233241234567', 'phone 024… normalised');
select tests.ok(public.phone_key('+233 24 123 4567') = '233241234567', 'phone +233… normalised');
select tests.ok(public.phone_key('0233241234567') = '233241234567', 'phone 0233… normalised');
select tests.ok(public.phone_key('12345') is null, 'short phone refused');

-- the edge function creates the login, then registers the account (service role)
insert into auth.users (id, email) values (:ama, '233241234567@customers.bisma.app'), (:yaw, '233209998888@customers.bisma.app');
select public.register_customer_account(:ama, '{"full_name": "Ama  Mensah", "phone": "024 123 4567", "address": "Madina"}');
select public.register_customer_account(:yaw, '{"full_name": "Yaw Asare", "phone": "020 999 8888"}');
select tests.ok((select full_name from public.customer_accounts where id = :ama) = 'Ama Mensah', 'account created, name tidied');
select tests.ok((select customer_id is not null from public.customer_accounts where id = :ama), 'account linked to a customer record for staff');
do $$ begin
  perform public.register_customer_account(gen_random_uuid(), '{"full_name": "Someone", "phone": "+233241234567"}');
  raise exception 'FAIL: duplicate phone accepted';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - one account per phone number: %', sqlerrm; end $$;
do $$ begin
  perform public.register_customer_account('00000000-0000-0000-0000-0000000000e1', '{"full_name": "Staff", "phone": "0277777777"}');
  raise exception 'FAIL: staff login became customer';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - staff login cannot be a customer account'; end $$;
select tests.ok(not has_function_privilege('authenticated', 'public.register_customer_account(uuid,jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.register_customer_account(uuid,jsonb)', 'execute'), 'only the server can register accounts');

-- a customer login has no staff powers
select tests.as_user(:ama);
select tests.ok(not public.has_perm('orders.manage') and not public.is_active_user(), 'customer has no staff permissions');
select tests.ok((select count(*) from public.customers) = 0, 'customer cannot read the customer list');
select tests.ok((select count(*) from public.customer_accounts) = 0, 'customer cannot read the accounts table');
select tests.ok((select count(*) from public.online_orders) = 0, 'customer cannot read the orders table');
select tests.ok((public.my_account()->>'phone') = '024 123 4567', 'customer reads own account');
select public.update_my_account('{"full_name": "Ama Mensah", "email": "ama@example.com", "address": "Madina, Accra", "landmark": "Zongo junction"}');
select tests.ok((public.my_account()->>'address') = 'Madina, Accra', 'customer updates own details');
do $$ begin perform public.update_my_account('{"full_name": "Ama", "email": "not-an-email"}'); raise exception 'FAIL';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - bad email refused'; end $$;

-- staff set up a product; a guest-style order is placed, then claimed into the account
select tests.as_user(:ceo);
select set_config('t.p', public.create_product(jsonb_build_object('name', 'Baby Carrier', 'category_id', (select id from public.product_categories where slug = 'mother-care'),
  'variants', '[{"retail_price": 200, "min_stock": 1, "opening_qty": 5, "opening_cost": 120}]'::jsonb))::text, false);
select set_config('t.v', (select id::text from public.product_variants where product_id = current_setting('t.p')::uuid), false);
select tests.as_user(null);
select set_config('t.o', public.place_order(jsonb_build_object('customer_name', 'Ama Mensah', 'phone', '0241234567', 'fulfilment', 'pickup', 'payment_option', 'momo',
  'items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 1))))::text, false);
do $$ begin perform public.claim_order(current_setting('t.o')::jsonb->>'order_no', current_setting('t.o')::jsonb->>'token'); raise exception 'FAIL';
exception when insufficient_privilege then raise notice 'ok - anon cannot claim orders'; end $$;
select tests.as_user(:ama);
do $$ begin perform public.claim_order(current_setting('t.o')::jsonb->>'order_no', 'wrong-token'); raise exception 'FAIL: claimed without token';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - claiming needs the tracking code'; end $$;
select tests.ok(jsonb_array_length(public.my_orders()) = 0, 'no orders before claiming');
select public.claim_order(lower(current_setting('t.o')::jsonb->>'order_no'), current_setting('t.o')::jsonb->>'token');
select public.claim_order(current_setting('t.o')::jsonb->>'order_no', current_setting('t.o')::jsonb->>'token');
select tests.ok(jsonb_array_length(public.my_orders()) = 1, 'claimed order shows in my orders (claiming twice is fine)');
select tests.ok((public.my_orders()->0->>'token') = current_setting('t.o')::jsonb->>'token', 'my orders gives the tracking link');
select tests.as_user(:yaw);
do $$ begin perform public.claim_order(current_setting('t.o')::jsonb->>'order_no', current_setting('t.o')::jsonb->>'token'); raise exception 'FAIL: stolen';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - order linked to another account cannot be taken'; end $$;
select tests.ok(jsonb_array_length(public.my_orders()) = 0, 'other customer sees none of Ama''s orders');
-- staff are not customers
select tests.as_user(:emp);
select tests.ok(public.my_account() is null and jsonb_array_length(public.my_orders()) = 0, 'staff login has no customer account');
do $$ begin perform public.submit_item_request('{"item": "Breast pump"}'); raise exception 'FAIL';
exception when insufficient_privilege then raise notice 'ok - staff login cannot make customer requests'; end $$;

-- item requests
select tests.as_user(null);
do $$ begin perform public.submit_item_request('{"item": "Breast pump"}'); raise exception 'FAIL';
exception when insufficient_privilege then raise notice 'ok - anon cannot make requests'; end $$;
select tests.as_user(:ama);
select set_config('t.r1', (public.submit_item_request('{"item": "Electric breast pump", "details": "Medela if possible", "qty": 1}')->>'id'), false);
select set_config('t.r2', (public.submit_item_request(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 3))->>'id'), false);
select tests.ok((public.my_item_requests()->0->>'item') = 'Baby Carrier', 'request for an existing product takes its name');
select tests.ok(jsonb_array_length(public.my_item_requests()) = 2, 'customer sees own requests');
do $$ begin perform public.submit_item_request('{"item": "x"}'); raise exception 'FAIL';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - empty request refused'; end $$;
do $$ begin perform public.submit_item_request('{"item": "Wipes", "qty": 0}'); raise exception 'FAIL';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - zero quantity refused'; end $$;
select public.submit_item_request('{"item": "Wipes"}'); select public.submit_item_request('{"item": "Diapers"}'); select public.submit_item_request('{"item": "Bibs"}');
do $$ begin perform public.submit_item_request('{"item": "Socks"}'); raise exception 'FAIL';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - at most 5 requests a day'; end $$;
do $$ begin perform public.update_item_request(current_setting('t.r1')::uuid, 'fulfilled'); raise exception 'FAIL';
exception when insufficient_privilege then raise notice 'ok - customer cannot change request status'; end $$;
select tests.as_user(:yaw);
select tests.ok(jsonb_array_length(public.my_item_requests()) = 0, 'other customer sees none of Ama''s requests');
do $$ begin perform public.cancel_my_item_request(current_setting('t.r2')::uuid); raise exception 'FAIL';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - cannot cancel someone else''s request'; end $$;

-- staff see and answer requests
select tests.as_admin();
select tests.ok((select count(*) from public.notifications where kind = 'item_request' and user_id = :emp) = 5, 'staff notified of each request');
select tests.as_user(:emp);
select tests.ok((select count(*) from public.item_requests) = 5, 'staff with orders permission list requests');
select tests.ok((select count(*) from public.customer_accounts) = 2, 'staff can see customer accounts');
select public.update_item_request(current_setting('t.r1')::uuid, 'available', 'We have it now: GHS 850. Order on the shop.', 'Bought 2 from supplier');
select tests.ok((select handled_by_name from public.item_requests where id = current_setting('t.r1')::uuid) = 'Test Employee', 'who handled it is recorded');
select tests.ok((public.item_request_counts()->>'available')::int = 1, 'request counts by status');
select tests.as_user(:ama);
select tests.ok((select r->>'response' from jsonb_array_elements(public.my_item_requests()) r where r->>'id' = current_setting('t.r1')) like 'We have it now%', 'customer sees the shop''s reply');
select tests.ok(not ((select r from jsonb_array_elements(public.my_item_requests()) r where r->>'id' = current_setting('t.r1')) ? 'staff_note'), 'internal staff note is hidden from the customer');
select public.cancel_my_item_request(current_setting('t.r2')::uuid);
select tests.ok((select r->>'status' from jsonb_array_elements(public.my_item_requests()) r where r->>'id' = current_setting('t.r2')) = 'cancelled', 'customer cancels own request');

-- deactivated account loses access
select tests.as_admin();
update public.customer_accounts set active = false where id = :yaw;
select tests.as_user(:yaw);
select tests.ok(public.my_account() is null, 'deactivated account cannot sign in to its data');
select tests.as_admin();
select tests.ok(not has_table_privilege('authenticated', 'public.' || t, 'INSERT') and not has_table_privilege('authenticated', 'public.' || t, 'UPDATE')
  and not has_table_privilege('authenticated', 'public.' || t, 'DELETE') and not has_table_privilege('anon', 'public.' || t, 'SELECT'), 'no direct writes to ' || t)
  from unnest(array['customer_accounts', 'item_requests']) t;
