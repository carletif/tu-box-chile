-- Tu Box Chile — la fecha de recepción no puede ser futura ni anterior a la reserva.
create or replace function public.check_package_received_at() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.received_at > now() + interval '10 minutes' then
    raise exception 'La fecha de recepción no puede ser futura.' using errcode = '22023';
  end if;
  if new.received_at < (select created_at from public.reservations where id = new.reservation_id) then
    raise exception 'La fecha de recepción no puede ser anterior a la reserva.' using errcode = '22023';
  end if;
  return new;
end $$;
revoke execute on function public.check_package_received_at() from public, anon, authenticated;

create trigger packages_received_at_check before insert or update of received_at on public.packages
  for each row execute function public.check_package_received_at();
