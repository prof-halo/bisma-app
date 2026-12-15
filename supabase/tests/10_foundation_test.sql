\set ceo '''00000000-0000-0000-0000-0000000000c1'''
\set emp '''00000000-0000-0000-0000-0000000000e1'''
set client_min_messages = notice;

-- CEO has everything, employee only defaults
select tests.as_user(:ceo);
select tests.ok(public.has_perm('reports.financial'), 'CEO has financial reports');
select tests.ok(public.is_ceo(), 'is_ceo for CEO');
select tests.as_user(:emp);
select tests.ok(public.has_perm('sales.record'), 'employee can record sales');
select tests.ok(not public.has_perm('products.view_cost'), 'employee cannot see cost prices');
select tests.ok(not public.has_perm('reports.financial'), 'employee cannot see financial reports');
select tests.ok(not public.has_perm('users.manage'), 'employee cannot manage users');
select tests.ok(not ('dashboard.financial' = any(public.my_permissions())), 'employee my_permissions excludes financial');

-- employee cannot read audit log or change permissions or settings
select tests.ok((select count(*) from public.audit_logs) = 0, 'employee sees no audit rows (RLS)');
do $$ begin
  perform public.set_user_permission('00000000-0000-0000-0000-0000000000e1', 'reports.financial', true);
  raise exception 'FAIL: employee granted themselves a permission';
exception when insufficient_privilege then raise notice 'ok - employee cannot grant permissions'; end $$;
do $$ begin
  perform public.update_business_settings('{"phone":"000"}');
  raise exception 'FAIL: employee changed settings';
exception when insufficient_privilege then raise notice 'ok - employee cannot change settings'; end $$;
do $$ begin
  update public.users set role_id = 'ceo' where id = '00000000-0000-0000-0000-0000000000e1';
  raise exception 'FAIL: employee promoted self';
exception when insufficient_privilege then raise notice 'ok - employee cannot change own role'; end $$;
-- employee can edit own phone
update public.users set phone = '0240000000' where id = '00000000-0000-0000-0000-0000000000e1';
select tests.ok((select phone from public.users where id = :emp) = '0240000000', 'employee can update own phone');
select tests.ok((select count(*) from public.business_settings) = 0, 'employee cannot read raw settings row');
select tests.ok((public.get_business_info()->>'short_name') = 'BISMA', 'employee can read public business info');

-- CEO grants then revokes a permission
select tests.as_user(:ceo);
select public.set_user_permission(:emp, 'purchases.record', true);
select tests.ok(public.has_perm('purchases.record', :emp), 'CEO granted purchases.record');
select public.set_user_permission(:emp, 'sales.record', false);
select tests.ok(not public.has_perm('sales.record', :emp), 'CEO revoked default sales.record');
select public.set_user_permission(:emp, 'sales.record', true);
select tests.ok((select count(*) from public.user_permissions where user_id = :emp and permission_key = 'sales.record') = 0, 'restoring default removes override row');
select tests.ok((select count(*) from public.audit_logs where action like 'permission.%') = 3, 'permission changes audited');
select tests.ok((select count(*) from public.audit_logs where action like 'permission.%' and user_id = :ceo) = 3, 'audit names the responsible CEO');
select tests.ok((select count(*) from public.notifications where user_id = :ceo and kind = 'permission') = 3, 'CEO notified of permission changes');
do $$ begin
  update public.users set active = false where id = '00000000-0000-0000-0000-0000000000c1';
  raise exception 'FAIL: CEO deactivated self';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - CEO cannot deactivate self'; end $$;

-- settings update + audit
select public.update_business_settings('{"phone":"0244 000 000","whatsapp":"+233 24 400 0000"}');
select tests.ok((public.get_business_info()->>'whatsapp') = '+233244000000', 'whatsapp normalised');
select tests.ok(exists(select 1 from public.audit_logs where table_name = 'business_settings' and not (new_data ? 'setup_code_hash')), 'settings audited without secrets');

-- login events
select public.record_login_event('sign_in', 'test-agent');
select tests.ok((select last_login_at is not null from public.users where id = :ceo), 'last_login_at set');

-- deactivated employee loses all permissions
select tests.as_admin();
update public.users set active = false where id = :emp;
select tests.ok(not public.has_perm('sales.record', :emp), 'deactivated user has no permissions');
update public.users set active = true where id = :emp;

-- anon (storefront) sees online categories only and nothing else
select tests.as_user(null);
select tests.ok((select count(*) from public.product_categories) = 12, 'anon reads 12 storefront categories');
do $$ begin
  perform count(*) from public.users;
  raise exception 'FAIL: anon read users';
exception when insufficient_privilege then raise notice 'ok - anon cannot read users'; end $$;
select tests.as_admin();
