\set ceo '''00000000-0000-0000-0000-0000000000c1'''
\set emp '''00000000-0000-0000-0000-0000000000e1'''

-- CEO registers a dress with 3 variations and opening stock at different costs
select tests.as_user(:ceo);
select set_config('t.cat', (select id::text from public.product_categories where slug = 'baby-clothing'), false);
select set_config('t.pid', public.create_product(jsonb_build_object(
  'name', 'Baby Girl Dress', 'category_id', current_setting('t.cat'), 'brand', 'Bisma Kids',
  'variants', jsonb_build_array(
    jsonb_build_object('age_group', '0-3 months', 'colour', 'Pink', 'retail_price', 120, 'min_stock', 4, 'opening_qty', 10, 'opening_cost', 60),
    jsonb_build_object('age_group', '3-6 months', 'colour', 'Pink', 'retail_price', 130, 'min_stock', 4, 'opening_qty', 5, 'opening_cost', 65),
    jsonb_build_object('age_group', '0-3 months', 'colour', 'White', 'retail_price', 120, 'min_stock', 2)
  )))::text, false);
select tests.ok((select count(*) from public.product_variants where product_id = current_setting('t.pid')::uuid) = 3, 'product has 3 variants');
select tests.ok((select sku from public.products where id = current_setting('t.pid')::uuid) like 'BIS-%', 'auto SKU assigned');
select tests.ok((select count(distinct sku) from public.product_variants where product_id = current_setting('t.pid')::uuid) = 3, 'variant SKUs unique');
select set_config('t.v1', (select id::text from public.product_variants where product_id = current_setting('t.pid')::uuid and sort_order = 1), false);
select set_config('t.v3', (select id::text from public.product_variants where product_id = current_setting('t.pid')::uuid and sort_order = 3), false);
select tests.ok((select name from public.product_variants where id = current_setting('t.v1')::uuid) = '0-3 months / Pink', 'variant name built from attributes');
select tests.ok((select on_hand from public.stock_levels where variant_id = current_setting('t.v1')::uuid) = 10, 'separate stock per variant (v1 = 10)');
select tests.ok((select on_hand from public.stock_levels where variant_id = current_setting('t.v3')::uuid) = 0, 'separate stock per variant (v3 = 0)');
select tests.ok((select count(*) from public.stock_movements where product_id = current_setting('t.pid')::uuid and movement_type = 'opening_stock') = 2, 'opening stock in ledger');
select tests.ok((select avg_cost from public.variant_costs where variant_id = current_setting('t.v1')::uuid) = 60, 'avg cost from opening stock');

-- duplicate SKU refused
do $$ begin
  perform public.create_product(jsonb_build_object('name', 'Dup', 'sku', (select sku from public.products limit 1), 'category_id', current_setting('t.cat'), 'variants', '[{"retail_price": 5}]'::jsonb));
  raise exception 'FAIL: duplicate SKU accepted';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - duplicate SKU refused'; end $$;

-- weighted average: receive 10 more at 90 via internal movement (as Phase 3 purchase will)
select tests.as_admin();
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
select public.apply_stock_movement(public.main_branch_id(), current_setting('t.v1')::uuid, 'purchase_receipt', 10, 'purchase', null, 'PUR-TEST', null, 0, 0, 90);
select tests.ok((select avg_cost from public.variant_costs where variant_id = current_setting('t.v1')::uuid) = 75, 'weighted average cost (10@60 + 10@90 = 75)');
select tests.ok((select last_cost from public.variant_costs where variant_id = current_setting('t.v1')::uuid) = 90, 'last cost kept');
-- sale-like deduction records COGS at average cost
select public.apply_stock_movement(public.main_branch_id(), current_setting('t.v1')::uuid, 'sale', -3, 'sale', null, 'S-TEST');
select tests.ok((select c.unit_cost from public.stock_movements m join public.stock_movement_costs c on c.movement_id = m.id where m.reference_no = 'S-TEST') = 75, 'sale records avg cost');
select tests.ok((select on_hand from public.stock_levels where variant_id = current_setting('t.v1')::uuid) = 17, 'stock decreased to 17');
select tests.ok((select prev_on_hand = 20 and new_on_hand = 17 from public.stock_movements where reference_no = 'S-TEST'), 'ledger shows previous and new qty');
-- never negative
do $$ begin
  perform public.apply_stock_movement(public.main_branch_id(), current_setting('t.v1')::uuid, 'sale', -100, 'sale', null, 'S-NEG');
  raise exception 'FAIL: negative stock allowed';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - negative stock refused: %', sqlerrm; end $$;
-- reservation then fulfilment deducts once
select public.apply_stock_movement(public.main_branch_id(), current_setting('t.v1')::uuid, 'reservation', 0, 'order', null, 'ORD-1', null, 2);
select tests.ok((select available from public.inventory_items where variant_id = current_setting('t.v1')::uuid) = 15, 'reservation lowers available (17-2)');
do $$ begin
  perform public.apply_stock_movement(public.main_branch_id(), current_setting('t.v1')::uuid, 'sale', -16, 'sale', null, 'S-OVER');
  raise exception 'FAIL: sold reserved stock';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - cannot sell stock reserved for an order'; end $$;
select public.apply_stock_movement(public.main_branch_id(), current_setting('t.v1')::uuid, 'order_fulfilment', -2, 'order', null, 'ORD-1', null, -2);
select tests.ok((select on_hand = 15 and reserved = 0 from public.stock_levels where variant_id = current_setting('t.v1')::uuid), 'fulfilment deducts reserved stock once');
-- ledger is permanent
do $$ begin
  delete from public.stock_movements where reference_no = 'S-TEST';
  raise exception 'FAIL: ledger row deleted';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - ledger cannot be deleted'; end $$;

-- employee: can register product, cannot add opening stock, cannot see costs, cannot change price
select tests.as_user(:emp);
select set_config('t.p2', public.create_product(jsonb_build_object('name', 'Feeding Bottle 250ml', 'category_id', (select id from public.product_categories where slug = 'baby-feeding'),
  'variants', '[{"retail_price": 45, "min_stock": 5}]'::jsonb))::text, false);
select tests.ok(current_setting('t.p2') is not null, 'employee registered a product');
do $$ begin
  perform public.create_product(jsonb_build_object('name', 'Wipes', 'category_id', (select id from public.product_categories where slug = 'diapers-wipes'), 'variants', '[{"retail_price": 20, "opening_qty": 10, "opening_cost": 12}]'::jsonb));
  raise exception 'FAIL: employee set opening stock';
exception when insufficient_privilege then raise notice 'ok - employee cannot set opening stock'; end $$;
select tests.ok((select count(*) from public.variant_costs) = 0, 'employee sees no cost rows (RLS)');
select tests.ok((select count(*) from public.stock_movement_costs) = 0, 'employee sees no movement cost rows');
do $$ begin
  perform public.inventory_valuation();
  raise exception 'FAIL: employee saw valuation';
exception when insufficient_privilege then raise notice 'ok - employee cannot see valuation'; end $$;
select tests.ok(not (public.inventory_totals() ? 'value_at_cost'), 'inventory totals hide values from employee');
do $$ begin
  perform public.update_product(current_setting('t.pid')::uuid, jsonb_build_object('variants', jsonb_build_array(jsonb_build_object('id', current_setting('t.v1'), 'retail_price', 1))));
  raise exception 'FAIL: employee changed price';
exception when insufficient_privilege then raise notice 'ok - employee cannot change price'; end $$;
select public.update_product(current_setting('t.pid')::uuid, '{"description": "Soft cotton dress"}');
select tests.ok((select description from public.products where id = current_setting('t.pid')::uuid) = 'Soft cotton dress', 'employee can edit description');
do $$ begin
  update public.stock_levels set on_hand = 999;
  raise exception 'FAIL: direct stock overwrite';
exception when insufficient_privilege then raise notice 'ok - stock cannot be overwritten directly'; end $$;
-- employee adjustment becomes a pending request
select set_config('t.adj', (public.request_stock_adjustment(current_setting('t.v1')::uuid, 'damage', 1, 'Torn seam')).id::text, false);
select tests.ok((select status from public.inventory_adjustments where id = current_setting('t.adj')::uuid) = 'pending', 'employee adjustment waits for approval');
select tests.ok((select on_hand from public.stock_levels where variant_id = current_setting('t.v1')::uuid) = 15, 'pending adjustment does not change stock');

-- CEO approves; stock moves to damaged; price change recorded in history
select tests.as_user(:ceo);
select public.decide_stock_adjustment(current_setting('t.adj')::uuid, true, 'ok');
select tests.ok((select on_hand = 14 and damaged = 1 from public.stock_levels where variant_id = current_setting('t.v1')::uuid), 'approved damage: 14 sellable, 1 damaged');
select tests.as_admin();
select tests.ok((select count(*) from public.notifications where user_id = :emp and kind = 'stock_adjustment_decided') = 1, 'employee told about decision');
select tests.as_user(:ceo);
select public.update_product(current_setting('t.pid')::uuid, jsonb_build_object('variants', jsonb_build_array(jsonb_build_object('id', current_setting('t.v1'), 'retail_price', 135))));
select tests.ok((select count(*) from public.price_history where variant_id = current_setting('t.v1')::uuid and old_retail = 120 and new_retail = 135) = 1, 'price change in history');
-- stock count correction
select public.request_stock_adjustment(current_setting('t.v1')::uuid, 'count', 12, 'Monthly count');
select tests.ok((select on_hand from public.stock_levels where variant_id = current_setting('t.v1')::uuid) = 12, 'count adjusts to counted quantity');
select tests.ok((select count(*) from public.stock_movements where variant_id = current_setting('t.v1')::uuid and movement_type = 'adjustment_out' and qty_change = -2) = 1, 'count difference in ledger');

-- valuation: v1 12 @75 retail 135; v2 5 @65 retail 130
select tests.ok((select value_at_cost from public.inventory_valuation() where variant_id = current_setting('t.v1')::uuid) = 900, 'value at cost 12×75');
select tests.ok((select value_at_retail from public.inventory_valuation() where variant_id = current_setting('t.v1')::uuid) = 1620, 'value at retail 12×135');
select tests.ok((public.inventory_totals()->>'value_at_cost')::numeric = 900 + 325, 'total value at cost');
select tests.ok((public.inventory_totals()->>'potential_profit')::numeric = (1620 + 650) - (900 + 325), 'potential profit = retail - cost');
select tests.ok((public.inventory_totals()->>'damaged_value_at_cost')::numeric = 75, 'damaged stock valued separately');

-- low-stock alerts: v2 has 5, min 4, ratio 0.5 → sell 2 → 3 (low)
select tests.as_admin(); select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
select public.apply_stock_movement(public.main_branch_id(), (select id from public.product_variants where product_id = current_setting('t.pid')::uuid and sort_order = 2), 'sale', -2, 'sale', null, 'S-LOW');
select tests.ok((select count(*) from public.notifications where kind = 'stock_low' and user_id = :emp) = 1, 'low stock notice to employee');
select public.apply_stock_movement(public.main_branch_id(), (select id from public.product_variants where product_id = current_setting('t.pid')::uuid and sort_order = 2), 'sale', -3, 'sale', null, 'S-OUT');
select tests.ok((select count(*) from public.notifications where kind = 'stock_out_of_stock' and user_id = :ceo) = 1, 'out of stock notice to CEO');
select tests.ok((select stock_status from public.inventory_items where variant_id = (select id from public.product_variants where product_id = current_setting('t.pid')::uuid and sort_order = 2)) = 'out_of_stock', 'status out of stock');
select tests.as_admin();
