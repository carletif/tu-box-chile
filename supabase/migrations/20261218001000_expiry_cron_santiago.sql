-- Tu Box Chile — el chequeo diario de vencimientos corre a las 9:00 hora de Santiago (America/Santiago),
-- también cuando Chile cambia de horario. pg_cron usa GMT en Supabase, así que el job corre cada hora
-- y esta función sólo actúa cuando en Santiago son las 9.
create or replace function public.cron_expiry_check_santiago() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if extract(hour from (now() at time zone 'America/Santiago')) <> 9 then
    return 0;
  end if;
  return public.admin_run_expiry_check();
end $$;
revoke execute on function public.cron_expiry_check_santiago() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('tubox-expiry-check', '0 * * * *', 'select public.cron_expiry_check_santiago()');
  end if;
end $$;
