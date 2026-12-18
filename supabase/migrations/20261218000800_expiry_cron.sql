-- Tu Box Chile — chequeo diario de vencimientos (avisos previos y renovaciones pendientes).
-- 12:00 UTC = 09:00 en Santiago (09:00 en verano chileno, 08:00 en invierno).
-- Si pg_cron no está disponible (p. ej. Postgres local de pruebas), no hace nada.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('tubox-expiry-check', '0 12 * * *', 'select public.admin_run_expiry_check()');
  end if;
end $$;
