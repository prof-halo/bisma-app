-- BISMA — delete products (CEO and Administrator).
-- A product can never be erased from the database: every product has price history, and most have stock
-- movements, sales or purchases that reports and receipts depend on. "Delete" therefore removes it from the
-- app everywhere (products list, POS, online shop, stock alerts) and writes its remaining stock off through
-- normal stock adjustments, so the stock ledger and inventory value stay correct. It can be restored.

insert into public.permissions (key, module, label, description, sensitive, sort_order) values
  ('products.delete', 'Products', 'Delete products', 'Remove a product from the app. Its remaining stock is written off; past sales and reports are kept.', true, 22)
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key) values ('ceo', 'products.delete') on conflict do nothing;

alter table public.products add column deleted_at timestamptz, add column deleted_by uuid references public.users(id), add column delete_reason text;

-- A deleted product cannot be switched back on by editing it; use restore_product().
create or replace function public.guard_deleted_product() returns trigger language plpgsql as $$
begin
  if new.deleted_at is not null and (new.active or new.show_online) then
    raise exception 'This product was deleted. Restore it first.';
  end if;
  return new;
end $$;
create trigger trg_guard_deleted_product before update on public.products for each row execute function public.guard_deleted_product();

create or replace function public.delete_product(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare p public.products; r record; reserved numeric; why text := trim(coalesce(p_reason, ''));
begin
  if not public.has_perm('products.delete') then raise exception 'Only the CEO or Administrator can delete products.' using errcode = '42501'; end if;
  if length(why) < 3 then raise exception 'Give a reason for deleting this product.'; end if;
  select * into p from public.products where id = p_id for update;
  if p.id is null then raise exception 'Product not found.'; end if;
  if p.deleted_at is not null then raise exception 'This product is already deleted.'; end if;
  select coalesce(sum(s.reserved), 0) into reserved from public.stock_levels s join public.product_variants v on v.id = s.variant_id where v.product_id = p_id;
  if reserved > 0 then raise exception 'There are % unit(s) of this product reserved for online orders. Finish or cancel those orders first.', reserved; end if;

  -- write off what is left (sellable stock, then damaged stock), one adjustment per variant
  for r in select s.variant_id, s.on_hand, s.damaged from public.stock_levels s join public.product_variants v on v.id = s.variant_id
           where v.product_id = p_id and (s.on_hand > 0 or s.damaged > 0) loop
    if r.on_hand > 0 then perform public.request_stock_adjustment(r.variant_id, 'decrease', r.on_hand, 'Product deleted: ' || why); end if;
    if r.damaged > 0 then perform public.request_stock_adjustment(r.variant_id, 'write_off_damaged', r.damaged, 'Product deleted: ' || why); end if;
  end loop;

  update public.product_variants set active = false where product_id = p_id;
  update public.products set active = false, show_online = false, deleted_at = now(), deleted_by = auth.uid(), delete_reason = why, updated_by = auth.uid()
  where id = p_id;
  perform public.log_action('product.delete', 'products', p_id::text, format('Deleted product %s (%s). Reason: %s', p.name, p.sku, why));
end $$;

create or replace function public.restore_product(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p public.products;
begin
  if not public.has_perm('products.delete') then raise exception 'Only the CEO or Administrator can restore products.' using errcode = '42501'; end if;
  select * into p from public.products where id = p_id for update;
  if p.id is null or p.deleted_at is null then raise exception 'This product is not deleted.'; end if;
  update public.products set deleted_at = null, deleted_by = null, delete_reason = null, active = true, updated_by = auth.uid() where id = p_id;
  update public.product_variants set active = true where product_id = p_id;
  perform public.log_action('product.restore', 'products', p_id::text, format('Restored product %s (%s). Stock is 0: add stock with an adjustment or a purchase.', p.name, p.sku));
end $$;

revoke execute on function public.delete_product(uuid, text), public.restore_product(uuid) from public, anon;
grant execute on function public.delete_product(uuid, text), public.restore_product(uuid) to authenticated;

-- inventory_items: add "deleted" at the end so the products list can hide deleted products.
create or replace view public.inventory_items with (security_invoker = true) as
select v.id as variant_id, p.id as product_id, p.sku as product_sku, v.sku, p.name as product_name, v.name as variant_name, v.is_default,
       p.brand, p.category_id, c.name as category_name, p.subcategory_id, sc.name as subcategory_name, p.supplier_id,
       v.size, v.colour, v.age_group, v.variant_type, v.barcode, v.retail_price, v.wholesale_price, v.min_stock, v.expiry_date,
       p.active and v.active as active, p.show_online, s.branch_id,
       coalesce(s.on_hand, 0) as on_hand, coalesce(s.reserved, 0) as reserved, coalesce(s.damaged, 0) as damaged,
       coalesce(s.on_hand, 0) - coalesce(s.reserved, 0) as available,
       public.stock_status(coalesce(s.on_hand, 0) - coalesce(s.reserved, 0), v.min_stock) as stock_status,
       (select i.storage_path from public.product_images i where i.product_id = p.id and (i.variant_id = v.id or i.variant_id is null)
          order by (i.variant_id = v.id) desc nulls last, i.is_primary desc, i.sort_order limit 1) as image_path,
       p.updated_at,
       p.deleted_at is not null as deleted
from public.product_variants v
join public.products p on p.id = v.product_id
join public.product_categories c on c.id = p.category_id
left join public.product_categories sc on sc.id = p.subcategory_id
left join public.stock_levels s on s.variant_id = v.id and s.branch_id = public.main_branch_id();
