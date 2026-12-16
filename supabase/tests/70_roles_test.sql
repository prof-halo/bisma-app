-- 0008: Administrator vs CEO.
\set adm '''00000000-0000-0000-0000-0000000000c1'''
\set emp '''00000000-0000-0000-0000-0000000000e1'''
select tests.as_admin();
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000b1', 'boss@test');
insert into public.users (id, login_code, full_name, role_id) values ('00000000-0000-0000-0000-0000000000b1', 'BOSS', 'Test Business CEO', 'ceo');
\set boss '''00000000-0000-0000-0000-0000000000b1'''

select tests.as_user(:boss);
select tests.ok(public.has_perm('reports.financial') and public.has_perm('products.view_cost') and public.has_perm('expenses.approve')
  and public.has_perm('income.record') and public.has_perm('cashup.review') and public.has_perm('audit.view'), 'CEO sees and runs the whole business');
select tests.ok(not public.has_perm('users.manage') and not public.has_perm('permissions.manage') and not public.has_perm('settings.manage'), 'CEO does not manage users, permissions or settings');
select tests.ok((public.profit_and_loss(current_date, current_date)->>'net_profit') is not null, 'CEO can see profit and loss');
select tests.ok(public.is_ceo() and not public.is_admin(), 'CEO counts as CEO for business decisions but is not Administrator');
do $$ begin perform public.set_user_permission('00000000-0000-0000-0000-0000000000e1', 'reports.sales', true);
  raise exception 'FAIL: CEO changed permissions'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - CEO cannot change permissions'; end $$;
do $$ begin update public.users set role_id = 'admin' where id = '00000000-0000-0000-0000-0000000000b1';
  raise exception 'FAIL: CEO made self admin'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - CEO cannot make self Administrator'; end $$;

select tests.as_user(:adm);
select tests.ok(public.is_admin() and public.is_ceo() and public.has_perm('users.manage'), 'Administrator has full control');
select public.set_user_permission(:boss, 'settings.manage', true);
select tests.as_user(:boss);
select tests.ok(public.has_perm('settings.manage'), 'Administrator can grant the CEO an extra permission');
select tests.as_user(:adm);
select public.set_user_permission(:boss, 'settings.manage', false);
do $$ begin perform public.set_user_permission('00000000-0000-0000-0000-0000000000c1', 'reports.sales', false);
  raise exception 'FAIL: admin limited'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - Administrator always keeps every permission'; end $$;
do $$ begin update public.users set role_id = 'ceo' where id = '00000000-0000-0000-0000-0000000000c1';
  raise exception 'FAIL: last admin demoted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok - there is always one active Administrator'; end $$;
select tests.as_admin();
