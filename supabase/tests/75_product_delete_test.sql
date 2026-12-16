-- 0010: deleting (removing) and restoring products.
\set adm '''00000000-0000-0000-0000-0000000000c1'''
\set emp '''00000000-0000-0000-0000-0000000000e1'''
\set boss '''00000000-0000-0000-0000-0000000000b1'''

select tests.as_user(:boss);
select set_config('t.dp', public.create_product(jsonb_build_object(
  'name', 'Old Baby Lotion', 'category_id', (select id from public.product_categories where parent_id is null order by sort_order limit 1),
  'variants', jsonb_build_array(jsonb_build_object('retail_price', 30, 'opening_qty', 8, 'opening_cost', 15))))::text, false);
select set_config('t.dv', (select id::text from public.product_variants where product_id = current_setting('t.dp')::uuid), false);

-- CEO changes the quantity directly (stock count sets the number)
select public.request_stock_adjustment(current_setting('t.dv')::uuid, 'count', 12, 'Recounted shelf');
select tests.ok((select on_hand from public.stock_levels where variant_id = current_setting('t.dv')::uuid) = 12, 'CEO sets quantity in stock directly');
select public.request_stock_adjustment(current_setting('t.dv')::uuid, 'damage', 2, 'Leaking');

-- employees cannot delete
select tests.as_user(:emp);
do $$ begin perform public.delete_product(current_setting('t.dp')::uuid, 'not selling');
  raise exception 'FAIL: employee deleted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - employee cannot delete products'; end $$;

select tests.as_user(:boss);
do $$ begin perform public.delete_product(current_setting('t.dp')::uuid, '');
  raise exception 'FAIL: no reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - a reason is required'; end $$;
select public.delete_product(current_setting('t.dp')::uuid, 'Supplier stopped making it');
select tests.ok((select deleted_at is not null and not active and not show_online from public.products where id = current_setting('t.dp')::uuid), 'CEO deletes product: hidden and off the shop');
select tests.ok((select on_hand = 0 and damaged = 0 from public.stock_levels where variant_id = current_setting('t.dv')::uuid), 'remaining stock is written off');
select tests.ok((select count(*) from public.stock_movements where variant_id = current_setting('t.dv')::uuid) >= 4, 'stock ledger kept with the write-off lines');
select tests.ok((select bool_and(deleted and not active) from public.inventory_items where product_id = current_setting('t.dp')::uuid), 'inventory list marks it deleted');
select tests.as_admin();
do $$ begin update public.products set active = true where id = current_setting('t.dp')::uuid;
  raise exception 'FAIL: reactivated'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - a deleted product cannot be switched back on by editing'; end $$;
select tests.as_user('00000000-0000-0000-0000-0000000000b1');
do $$ begin perform public.delete_product(current_setting('t.dp')::uuid, 'again');
  raise exception 'FAIL: deleted twice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - cannot delete twice'; end $$;

-- restore
select public.restore_product(current_setting('t.dp')::uuid);
select tests.ok((select deleted_at is null and active from public.products where id = current_setting('t.dp')::uuid), 'CEO can restore a deleted product');

-- Administrator can delete too
select tests.as_user(:adm);
select public.delete_product(current_setting('t.dp')::uuid, 'Removing again');
select tests.ok((select deleted_at is not null from public.products where id = current_setting('t.dp')::uuid), 'Administrator can delete products');
select tests.ok((select count(*) from public.audit_logs where record_id = current_setting('t.dp') and action in ('product.delete', 'product.restore')) = 3, 'deletes and restores are in the audit log');
select tests.as_admin();
