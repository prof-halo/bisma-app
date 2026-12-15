-- Scheduled jobs. Run once in the Supabase SQL editor after enabling the pg_cron extension
-- (Database > Extensions > pg_cron). Times are UTC, which is also Ghana time.
select cron.schedule('bisma-expire-orders', '15 * * * *', $$select public.expire_unconfirmed_orders()$$);
select cron.schedule('bisma-expiry-alerts', '0 6 * * *', $$select public.check_expiry_alerts()$$);
select cron.schedule('bisma-supplier-due', '5 6 * * *', $$select public.check_supplier_due_alerts()$$);
