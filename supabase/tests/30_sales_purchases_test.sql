\set ceo '''00000000-0000-0000-0000-0000000000c1'''
\set emp '''00000000-0000-0000-0000-0000000000e1'''

-- setup: a product with 20 units @ cost 10, price 25
select tests.as_user(:ceo);
select public.set_user_permission(:emp, 'purchases.record', false);   -- granted in the foundation test
select set_config('t.cat', (select id::text from public.product_categories where slug = 'diapers-wipes'), false);
select set_config('t.p', public.create_product(jsonb_build_object('name', 'Baby Wipes 80s', 'category_id', current_setting('t.cat'),
  'variants', '[{"retail_price": 25, "wholesale_price": 22, "min_stock": 3, "opening_qty": 20, "opening_cost": 10}]'::jsonb))::text, false);
select set_config('t.v', (select id::text from public.product_variants where product_id = current_setting('t.p')::uuid), false);
insert into public.suppliers (name, phone) values ('Accra Baby Wholesale', '0300000000');
select set_config('t.sup', (select id::text from public.suppliers where name = 'Accra Baby Wholesale'), false);

-- employee: cash sale
select tests.as_user(:emp);
select set_config('t.s1', (public.record_sale(jsonb_build_object('client_ref', 'dev1-1', 'items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 2)),
  'payments', '[{"method":"cash","amount":50}]'::jsonb))).id::text, false);
select tests.ok((select total from public.sales where id = current_setting('t.s1')::uuid) = 50, 'cash sale total 50 (price from database)');
select tests.ok((select balance from public.sale_balances where sale_id = current_setting('t.s1')::uuid) = 0, 'cash sale fully paid');
select tests.ok((select on_hand from public.stock_levels where variant_id = current_setting('t.v')::uuid) = 18, 'stock 20 → 18');
-- retry with same client_ref returns the same sale, no double deduction
select public.record_sale(jsonb_build_object('client_ref', 'dev1-1', 'items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 2)), 'payments', '[{"method":"cash","amount":50}]'::jsonb));
select tests.ok((select count(*) from public.sales where client_ref = 'dev1-1') = 1 and (select on_hand from public.stock_levels where variant_id = current_setting('t.v')::uuid) = 18, 'retry is idempotent');
-- employee cannot discount
do $$ begin
  perform public.record_sale(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 1, 'discount', 5)), 'payments', '[{"method":"cash","amount":20}]'::jsonb));
  raise exception 'FAIL: employee discounted';
exception when insufficient_privilege then raise notice 'ok - employee cannot give discounts without permission'; end $$;
-- credit without customer refused
do $$ begin
  perform public.record_sale(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 1)), 'payments', '[]'::jsonb));
  raise exception 'FAIL: unpaid sale without customer';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - unpaid sale needs a customer'; end $$;
select tests.ok((select on_hand from public.stock_levels where variant_id = current_setting('t.v')::uuid) = 18, 'failed sale rolled back stock');
-- overpayment refused
do $$ begin
  perform public.record_sale(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 1)), 'payments', '[{"method":"cash","amount":100}]'::jsonb));
  raise exception 'FAIL: overpayment';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - payments above total refused'; end $$;
-- split payment with credit (spec example: 200 = 50 cash + 100 momo + 50 credit) → 8 units × 25 = 200
select set_config('t.cust', (public.upsert_customer('{"name": "Ama Mensah", "phone": "024 111 2222"}')).id::text, false);
select tests.ok((public.upsert_customer('{"name": "Ama M.", "phone": "0241112222"}')).id::text = current_setting('t.cust'), 'same phone finds existing customer');
select set_config('t.s2', (public.record_sale(jsonb_build_object('customer_id', current_setting('t.cust'), 'items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 8)),
  'payments', '[{"method":"cash","amount":50},{"method":"Mobile Money","amount":100,"reference":"MP123456"}]'::jsonb))).id::text, false);
select tests.ok((select total = 200 and paid = 150 and balance = 50 from public.sale_balances where sale_id = current_setting('t.s2')::uuid), 'split: 200 total, 150 paid, 50 credit');
select tests.ok((select balance from public.customer_balances where customer_id = current_setting('t.cust')::uuid) = 50, 'customer owes 50');
-- same MoMo reference twice refused
do $$ begin
  perform public.record_customer_payment(current_setting('t.cust')::uuid, 10, 'momo', 'mp123456');
  raise exception 'FAIL: duplicate momo ref';
exception when unique_violation then raise notice 'ok - duplicate MoMo reference refused'; end $$;
-- pending momo payment does not reduce balance until confirmed
select set_config('t.pay', (public.record_customer_payment(current_setting('t.cust')::uuid, 30, 'momo', 'MP999', null, null, false)).id::text, false);
select tests.ok((select balance from public.customer_balances where customer_id = current_setting('t.cust')::uuid) = 50, 'pending payment not counted as received');
do $$ begin
  perform public.record_customer_payment(current_setting('t.cust')::uuid, 30, 'cash');
  raise exception 'FAIL: over-collect';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - cannot collect more than owed (pending counted)'; end $$;
do $$ begin
  perform public.confirm_payment(current_setting('t.pay')::uuid);
  raise exception 'FAIL: employee confirmed payment';
exception when insufficient_privilege then raise notice 'ok - employee cannot confirm payments'; end $$;
-- receipt
select tests.ok((public.sale_receipt(current_setting('t.s2')::uuid)->>'balance')::numeric = 50, 'receipt shows outstanding balance');
select tests.ok(jsonb_array_length(public.sale_receipt(current_setting('t.s2')::uuid)->'payments') = 3, 'receipt lists payment breakdown');
-- employee cannot void, cannot record purchase
do $$ begin perform public.void_sale(current_setting('t.s1')::uuid, 'test'); raise exception 'FAIL';
exception when insufficient_privilege then raise notice 'ok - employee cannot void sales'; end $$;
do $$ begin perform public.create_purchase(jsonb_build_object('supplier_id', current_setting('t.sup'), 'items', '[]'::jsonb)); raise exception 'FAIL';
exception when insufficient_privilege then raise notice 'ok - employee cannot record purchases by default'; end $$;
select tests.ok((select count(*) from public.purchases) = 0, 'employee cannot read purchases');

-- CEO confirms momo → balance 20; repays rest
select tests.as_user(:ceo);
select public.confirm_payment(current_setting('t.pay')::uuid);
select tests.ok((select balance from public.customer_balances where customer_id = current_setting('t.cust')::uuid) = 20, 'confirmed payment reduces debt to 20');
select public.record_customer_payment(current_setting('t.cust')::uuid, 20, 'cash');
select tests.ok((select balance from public.customer_balances where customer_id = current_setting('t.cust')::uuid) = 0, 'customer debt cleared');
select tests.ok((select total_purchases from public.customer_balances where customer_id = current_setting('t.cust')::uuid) = 200, 'customer total purchases 200');

-- void the cash sale: stock returns, payment reversed, COGS reversed at original cost
select public.void_sale(current_setting('t.s1')::uuid, 'Customer changed mind');
select tests.ok((select on_hand from public.stock_levels where variant_id = current_setting('t.v')::uuid) = 12, 'void returns stock (10 + 2)');
select tests.ok((select status from public.payments p join public.payment_allocations a on a.payment_id = p.id where a.sale_id = current_setting('t.s1')::uuid) = 'reversed', 'void reverses payment');
select tests.ok((select c.unit_cost from public.stock_movements m join public.stock_movement_costs c on c.movement_id = m.id where m.movement_type = 'sale_reversal') = 10, 'reversal at original cost');
do $$ begin delete from public.sales; raise exception 'FAIL';
exception when insufficient_privilege or raise_exception then if sqlerrm = 'FAIL' then raise; end if; raise notice 'ok - sales cannot be deleted'; end $$;

-- purchase: 10 units @ 12 + 30 delivery (landed 15), partial receipt 4 then 6, partial payment
select set_config('t.po', (public.create_purchase(jsonb_build_object('supplier_id', current_setting('t.sup'), 'supplier_invoice_no', 'INV-77', 'delivery_cost', 30, 'due_date', current_date + 2,
  'items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 10, 'unit_cost', 12))))).id::text, false);
select tests.ok((select total from public.purchases where id = current_setting('t.po')::uuid) = 150, 'purchase total 120 + 30 delivery');
select tests.ok((select landed_unit_cost from public.purchase_items where purchase_id = current_setting('t.po')::uuid) = 15, 'landed unit cost 15');
select tests.ok((select on_hand from public.stock_levels where variant_id = current_setting('t.v')::uuid) = 12, 'ordering does not change stock');
select public.receive_purchase(current_setting('t.po')::uuid, jsonb_build_array(jsonb_build_object('purchase_item_id', (select id from public.purchase_items where purchase_id = current_setting('t.po')::uuid), 'qty', 4)));
select tests.ok((select on_hand from public.stock_levels where variant_id = current_setting('t.v')::uuid) = 16 and (select status from public.purchases where id = current_setting('t.po')::uuid) = 'partially_received', 'partial delivery: +4, status partial');
-- avg cost: 12 units @10 + 4 @15 = 180/16 = 11.25
select tests.ok((select avg_cost from public.variant_costs where variant_id = current_setting('t.v')::uuid) = 11.25, 'weighted average after partial receipt = 11.25');
do $$ begin
  perform public.receive_purchase(current_setting('t.po')::uuid, jsonb_build_array(jsonb_build_object('purchase_item_id', (select id from public.purchase_items where purchase_id = current_setting('t.po')::uuid), 'qty', 7)));
  raise exception 'FAIL: over-receipt';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - cannot receive more than ordered'; end $$;
select public.receive_purchase(current_setting('t.po')::uuid, jsonb_build_array(jsonb_build_object('purchase_item_id', (select id from public.purchase_items where purchase_id = current_setting('t.po')::uuid), 'qty', 6)));
select tests.ok((select status from public.purchases where id = current_setting('t.po')::uuid) = 'received' and (select on_hand from public.stock_levels where variant_id = current_setting('t.v')::uuid) = 22, 'fully received: stock 22');
select public.record_supplier_payment(current_setting('t.po')::uuid, 100, 'momo', 'SUP-1');
select tests.ok((select balance from public.supplier_balances where supplier_id = current_setting('t.sup')::uuid) = 50, 'supplier balance 150 − 100 = 50');
do $$ begin perform public.record_supplier_payment(current_setting('t.po')::uuid, 60, 'cash'); raise exception 'FAIL';
exception when others then if sqlerrm = 'FAIL' then raise; end if; raise notice 'ok - cannot overpay supplier'; end $$;
select tests.as_admin();
select tests.ok(public.check_supplier_due_alerts() = 1, 'supplier due alert raised (daily job)');
select tests.ok(public.check_supplier_due_alerts() = 0, 'supplier due alert not repeated');
select tests.as_user(:ceo);

-- CEO discount + wholesale sale
select set_config('t.s3', (public.record_sale(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('variant_id', current_setting('t.v'), 'qty', 2, 'price_type', 'wholesale', 'discount', 4)),
  'payments', '[{"method":"bank","amount":40,"reference":"GCB-1"}]'::jsonb))).id::text, false);
select tests.ok((select subtotal = 44 and discount_total = 4 and total = 40 from public.sales where id = current_setting('t.s3')::uuid), 'wholesale with discount 2×22−4 = 40');
-- price change does not alter history
select public.update_product(current_setting('t.p')::uuid, jsonb_build_object('variants', jsonb_build_array(jsonb_build_object('id', current_setting('t.v'), 'retail_price', 30))));
select tests.ok((select unit_price from public.sale_items where sale_id = current_setting('t.s2')::uuid) = 25, 'old sale keeps its price after price change');
select tests.as_admin();
select tests.as_user('00000000-0000-0000-0000-0000000000c1');
select tests.ok((select public.balance(s) from public.sales s where id = current_setting('t.s2')::uuid) = 0 and (select public.amount_paid(s) from public.sales s where id = current_setting('t.s2')::uuid) = 200, 'computed balance / amount_paid on sales');
select tests.ok((select public.balance(p) from public.purchases p where id = current_setting('t.po')::uuid) = 50, 'computed balance on purchases');
select tests.as_admin();
