-- Tu Box Chile — correcciones de la auditoría independiente (18-dic-2026).
-- 1. No se aprueban pagos con importe recibido menor al exigido.
-- 2. Retiros en el mismo día si quedan franjas futuras (hora de America/Santiago).
-- 3. Factura o comprobante de compra obligatorio.
-- 4. Foto exterior y ubicación obligatorias para paquetes admitidos, con excepción justificada.
-- 5. Sin entregas antes del turno confirmado salvo reprogramación o autorización registrada.
-- 6. Control de capacidad de bodega (paquetes guardados + reservas activas) y por ubicación.
-- 7. EdiPro sin duplicados y circuito para paquetes recibidos sin registro previo.
-- 8. Dirección de envío e instrucciones de compra visibles sólo con el pago aprobado.
-- No cambia tarifas, categorías ni condiciones comerciales, ni las políticas RLS existentes.

-- ───────────────────────── columnas nuevas ─────────────────────────
alter table public.packages
  add column if not exists photo_exception text check (char_length(photo_exception) <= 500),
  add column if not exists location_exception text check (char_length(location_exception) <= 500);

alter table public.pickup_requests
  add column if not exists early_delivery_reason text check (char_length(early_delivery_reason) <= 500),
  add column if not exists early_delivery_by uuid references public.profiles (id);

-- ───────────────────────── paquetes sin registro previo ─────────────────────────
create table if not exists public.unregistered_packages (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  edipro_id text,
  tracking_number text check (char_length(tracking_number) <= 120),
  sender text check (char_length(sender) <= 120),
  label_name text not null check (char_length(label_name) between 1 and 120),
  description text check (char_length(description) <= 500),
  received_at timestamptz not null default now(),
  received_by uuid references public.profiles (id),
  weight_kg numeric(6, 2) not null check (weight_kg > 0),
  length_cm numeric(6, 1) not null check (length_cm > 0),
  width_cm numeric(6, 1) not null check (width_cm > 0),
  height_cm numeric(6, 1) not null check (height_cm > 0),
  volume_liters numeric(10, 2) generated always as (round(length_cm * width_cm * height_cm / 1000.0, 2)) stored,
  photo_path text,
  photo_exception text check (char_length(photo_exception) <= 500),
  location_id uuid references public.storage_locations (id),
  location_exception text check (char_length(location_exception) <= 500),
  notes text check (char_length(notes) <= 1000),
  status text not null default 'pendiente' check (status in ('pendiente', 'asignado', 'devuelto', 'descartado')),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id),
  resolution_notes text check (char_length(resolution_notes) <= 500),
  reservation_id uuid references public.reservations (id),
  package_id uuid references public.packages (id),
  check (photo_path is not null or char_length(trim(photo_exception)) >= 10),
  check (location_id is not null or char_length(trim(location_exception)) >= 10)
);
create index if not exists unregistered_packages_status_idx on public.unregistered_packages (status);
alter table public.unregistered_packages enable row level security;
-- Sólo administración: los clientes no ven paquetes ajenos ni sin dueño.
grant select on public.unregistered_packages to authenticated;
create policy unregistered_admin_read on public.unregistered_packages for select to authenticated
  using ((select public.is_admin()));

-- ───────────────────────── EdiPro: normalizado y único ─────────────────────────
update public.packages set edipro_id = nullif(upper(regexp_replace(edipro_id, '\s', '', 'g')), '')
 where edipro_id is not null and edipro_id is distinct from nullif(upper(regexp_replace(edipro_id, '\s', '', 'g')), '');
create unique index if not exists packages_edipro_unique on public.packages (edipro_id) where edipro_id is not null;
create unique index if not exists unregistered_edipro_unique on public.unregistered_packages (edipro_id)
  where edipro_id is not null and status = 'pendiente';

-- Normaliza y valida; además impide repetir un EdiPro entre paquetes y paquetes sin registro pendientes.
create or replace function public.check_edipro() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_dup text;
begin
  new.edipro_id := nullif(upper(regexp_replace(coalesce(new.edipro_id, ''), '\s', '', 'g')), '');
  if new.edipro_id is null then return new; end if;
  if new.edipro_id !~ '^[A-Z0-9][A-Z0-9._/-]{2,39}$' then
    raise exception 'El identificador EdiPro debe tener entre 3 y 40 letras, números o - . / _.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('tubox_edipro:' || new.edipro_id));
  if tg_table_name = 'packages' then
    select 'paquete ' || code into v_dup from public.packages where edipro_id = new.edipro_id and id <> new.id;
    if v_dup is null then
      select 'sin registro ' || code into v_dup from public.unregistered_packages where edipro_id = new.edipro_id and status = 'pendiente';
    end if;
  elsif new.status = 'pendiente' then
    select 'paquete ' || code into v_dup from public.packages where edipro_id = new.edipro_id;
    if v_dup is null then
      select 'sin registro ' || code into v_dup from public.unregistered_packages
       where edipro_id = new.edipro_id and status = 'pendiente' and id <> new.id;
    end if;
  end if;
  if v_dup is not null then
    raise exception 'El identificador EdiPro % ya está registrado (%).', new.edipro_id, v_dup using errcode = '23505';
  end if;
  return new;
end $$;
revoke execute on function public.check_edipro() from public, anon, authenticated;
drop trigger if exists packages_edipro_check on public.packages;
create trigger packages_edipro_check before insert or update of edipro_id on public.packages
  for each row execute function public.check_edipro();
drop trigger if exists unregistered_edipro_check on public.unregistered_packages;
create trigger unregistered_edipro_check before insert or update of edipro_id, status on public.unregistered_packages
  for each row execute function public.check_edipro();

create or replace function public.check_unregistered_received_at() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.received_at > now() + interval '10 minutes' then
    raise exception 'La fecha de recepción no puede ser futura.' using errcode = '22023';
  end if;
  return new;
end $$;
revoke execute on function public.check_unregistered_received_at() from public, anon, authenticated;
drop trigger if exists unregistered_received_at_check on public.unregistered_packages;
create trigger unregistered_received_at_check before insert or update of received_at on public.unregistered_packages
  for each row execute function public.check_unregistered_received_at();

-- ───────────────────────── capacidad ─────────────────────────
-- Litros que reserva una reserva sin paquete: tope de su categoría; Grande (sin tope) usa el máximo
-- que permiten los límites generales (lado ≤ 100 cm y suma ≤ 200 cm → 296,3 L).
create or replace function public.reserve_liters(p_category text, p_tariff jsonb) returns numeric
language sql immutable set search_path = public, pg_temp as $$
  select coalesce(
    (select (c ->> 'maxLiters')::numeric from jsonb_array_elements(p_tariff -> 'categories') c
      where c ->> 'code' = p_category and jsonb_typeof(c -> 'maxLiters') = 'number'),
    round(power(least((p_tariff -> 'limits' ->> 'maxSideCm')::numeric, (p_tariff -> 'limits' ->> 'maxSumCm')::numeric / 3), 3) / 1000.0, 2)
  );
$$;
revoke execute on function public.reserve_liters(text, jsonb) from public, anon, authenticated;

create or replace function public.warehouse_usage(p_exclude_reservation uuid default null, out stored_liters numeric, out reserved_liters numeric, out capacity_liters numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select
    coalesce((select sum(volume_liters) from public.packages where storage_status = 'en_almacenamiento'), 0)
      + coalesce((select sum(volume_liters) from public.unregistered_packages where status = 'pendiente'), 0),
    coalesce((select sum(public.reserve_liters(r.category_code, r.tariff_snapshot)) from public.reservations r
       where r.status in ('reserva_creada', 'pago_pendiente', 'pago_en_revision', 'pago_rechazado', 'pago_aprobado', 'compra_registrada', 'paquete_en_camino')
         and r.id is distinct from p_exclude_reservation
         and not exists (select 1 from public.packages k where k.reservation_id = r.id and k.storage_status <> 'rechazado')), 0),
    coalesce((public.setting('warehouse') ->> 'capacityLiters')::numeric, 0);
$$;
revoke execute on function public.warehouse_usage(uuid) from public, anon, authenticated;

create or replace function public.location_used_liters(p_location uuid) returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select sum(volume_liters) from public.packages where location_id = p_location and storage_status = 'en_almacenamiento'), 0)
       + coalesce((select sum(volume_liters) from public.unregistered_packages where location_id = p_location and status = 'pendiente'), 0);
$$;
revoke execute on function public.location_used_liters(uuid) from public, anon, authenticated;

-- Ubicación activa y con lugar, o excepción justificada (≥ 10 caracteres).
create or replace function public.check_placement(p_volume numeric, p_location uuid, p_exception text) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare l public.storage_locations;
begin
  if p_location is null then
    if char_length(trim(coalesce(p_exception, ''))) < 10 then
      raise exception 'Asigná la ubicación física del paquete o justificá por qué no se puede (mínimo 10 caracteres).' using errcode = '22023';
    end if;
    return;
  end if;
  select * into l from public.storage_locations where id = p_location and active;
  if not found then raise exception 'Ubicación inválida.' using errcode = '22023'; end if;
  if public.location_used_liters(l.id) + p_volume > l.capacity_liters then
    raise exception 'La ubicación % no tiene lugar para % L. Elegí otra ubicación.', l.code, p_volume using errcode = '55000';
  end if;
end $$;
revoke execute on function public.check_placement(numeric, uuid, text) from public, anon, authenticated;

create or replace function public.check_warehouse_room(p_volume numeric, p_exclude_reservation uuid default null) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare u record;
begin
  select * into u from public.warehouse_usage(p_exclude_reservation);
  if u.stored_liters + p_volume > u.capacity_liters then
    raise exception 'La bodega no tiene lugar para % L (ocupados % de % L).', p_volume, round(u.stored_liters), u.capacity_liters using errcode = '55000';
  end if;
end $$;
revoke execute on function public.check_warehouse_room(numeric, uuid) from public, anon, authenticated;

create or replace function public.create_reservation(p_category text, p_currency text)
returns public.reservations language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public.require_user();
  v_tariff jsonb;
  v_price int;
  v_rate numeric;
  r public.reservations;
  v_code text;
  u record;
begin
  if (select role from public.profiles where id = v_uid) <> 'customer' then
    raise exception 'Sólo los clientes pueden reservar.' using errcode = '42501';
  end if;
  if p_currency not in ('CLP', 'ARS') then raise exception 'Moneda inválida.' using errcode = '22023'; end if;
  v_tariff := public.tariff_snapshot();
  v_price := public.snapshot_price(v_tariff, p_category);
  if v_price is null then raise exception 'Categoría inválida.' using errcode = '22023'; end if;
  -- Serializa las altas para que dos reservas simultáneas no superen la capacidad.
  perform pg_advisory_xact_lock(hashtext('tubox_capacity'));
  select * into u from public.warehouse_usage();
  if u.stored_liters + u.reserved_liters + public.reserve_liters(p_category, v_tariff) > u.capacity_liters then
    raise exception 'Por ahora no tenemos lugar en bodega para esa categoría. Probá con una categoría más chica o escribinos por WhatsApp.' using errcode = '55000';
  end if;
  loop
    v_code := public.gen_code('TBX');
    exit when not exists (select 1 from public.reservations where code = v_code);
  end loop;
  insert into public.reservations (code, customer_id, category_code, price_clp, currency, tariff_snapshot, status)
  values (v_code, v_uid, p_category, v_price, p_currency, v_tariff, 'reserva_creada') returning * into r;
  perform public.add_event(r.id, 'reserva_creada', format('Reserva %s creada (categoría %s).', r.code, p_category));
  perform public.log_audit('reservation.create', 'reservations', r.id::text, jsonb_build_object('category', p_category, 'priceClp', v_price));
  v_rate := case when p_currency = 'ARS' then public.ars_rate() else 1 end;
  insert into public.payments (customer_id, reservation_id, concept, amount_clp, currency, amount, exchange_rate)
  values (v_uid, r.id, 'reserva', v_price, p_currency, public.convert_from_clp(v_price, p_currency, v_rate), v_rate);
  perform public.set_reservation_status(r.id, 'pago_pendiente', 'Esperando la transferencia.');
  select * into r from public.reservations where id = r.id;
  return r;
end $$;

-- ───────────────────────── pagos ─────────────────────────
create or replace function public.admin_review_payment(p_payment uuid, p_approve boolean, p_notes text default null, p_received numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare p public.payments; r public.reservations; v_until timestamptz;
begin
  perform public.require_admin();
  select * into p from public.payments where id = p_payment for update;
  if not found then raise exception 'Pago no encontrado.' using errcode = 'P0002'; end if;
  if p.status <> 'en_revision' then raise exception 'Sólo se pueden revisar pagos con comprobante cargado.' using errcode = '55000'; end if;
  select * into r from public.reservations where id = p.reservation_id;
  if p_approve then
    if p_received is null or p_received <= 0 then
      raise exception 'Registrá el importe efectivamente recibido.' using errcode = '22023';
    end if;
    if p_received < p.amount then
      raise exception 'El importe recibido (% %) es menor que el exigido (% %). Faltan % %: rechazá el pago indicando la diferencia.',
        p_received, p.currency, p.amount, p.currency, p.amount - p_received, p.currency using errcode = '22023';
    end if;
    update public.payments set status = 'aprobado', received_amount = p_received, admin_notes = left(p_notes, 500),
      reviewed_by = auth.uid(), reviewed_at = now() where id = p.id;
    if p.concept = 'reserva' then
      perform public.set_reservation_status(r.id, 'pago_aprobado', 'Pago aprobado. Ya podés ver la dirección de envío y registrar tu compra.');
    elsif p.concept = 'renovacion' then
      update public.storage_periods set status = 'pagado' where id = p.storage_period_id returning ends_at into v_until;
      perform public.add_event(r.id, 'renovacion_aprobada', format('Renovación aprobada. Nuevo vencimiento: %s.', to_char(v_until at time zone 'America/Santiago', 'DD/MM/YYYY')), p.package_id);
    else
      perform public.add_event(r.id, 'diferencia_pagada', 'Diferencia de categoría abonada.', p.package_id);
    end if;
    perform public.enqueue_notification(p.customer_id, 'pago_aprobado',
      jsonb_build_object('reserva', r.code, 'amount', p.amount, 'currency', p.currency), r.id, p.package_id);
  else
    if coalesce(trim(p_notes), '') = '' then raise exception 'Indicá el motivo del rechazo.' using errcode = '22023'; end if;
    update public.payments set status = 'rechazado', admin_notes = left(p_notes, 500), reviewed_by = auth.uid(), reviewed_at = now()
     where id = p.id;
    if p.concept = 'reserva' then
      perform public.set_reservation_status(r.id, 'pago_rechazado', 'Pago rechazado: ' || p_notes);
    else
      perform public.add_event(r.id, 'pago_rechazado', 'Comprobante rechazado: ' || p_notes, p.package_id);
    end if;
    perform public.enqueue_notification(p.customer_id, 'pago_rechazado', jsonb_build_object('reserva', r.code, 'motivo', p_notes), r.id, p.package_id);
  end if;
  perform public.log_audit(case when p_approve then 'payment.approve' else 'payment.reject' end, 'payments', p.id::text,
    jsonb_build_object('notes', p_notes, 'received', p_received, 'required', p.amount, 'currency', p.currency, 'exchangeRate', p.exchange_rate));
end $$;

-- ───────────────────────── compra: factura obligatoria ─────────────────────────
create or replace function public.register_purchase(
  p_reservation uuid, p_store text, p_order text, p_tracking text, p_description text,
  p_value numeric, p_value_currency text, p_invoice_path text default null, p_invoice_name text default null,
  p_eta date default null
) returns public.purchases language plpgsql security definer set search_path = public as $$
declare r public.reservations; pu public.purchases; v_existing boolean;
begin
  perform public.require_user();
  select * into r from public.reservations where id = p_reservation for update;
  if not found or r.customer_id <> auth.uid() then
    raise exception 'Reserva no encontrada.' using errcode = '42501';
  end if;
  if r.status not in ('pago_aprobado', 'compra_registrada') then
    raise exception 'Podés registrar la compra una vez aprobado el pago de la reserva.' using errcode = '55000';
  end if;
  if p_invoice_path is not null and split_part(p_invoice_path, '/', 1) <> auth.uid()::text then
    raise exception 'Ruta de archivo inválida.' using errcode = '42501';
  end if;
  if p_invoice_path is null and not exists (select 1 from public.purchases where reservation_id = r.id and invoice_path is not null) then
    raise exception 'Adjuntá la factura o el comprobante de compra (JPG, PNG, WEBP o PDF).' using errcode = '22023';
  end if;
  v_existing := exists (select 1 from public.purchases where reservation_id = r.id);
  insert into public.purchases (reservation_id, customer_id, store, order_number, tracking_number, description,
    declared_value, declared_currency, invoice_path, invoice_file_name, estimated_delivery)
  values (r.id, r.customer_id, trim(p_store), trim(p_order), nullif(trim(p_tracking), ''), trim(p_description),
    p_value, p_value_currency, p_invoice_path, p_invoice_name, p_eta)
  on conflict (reservation_id) do update set store = excluded.store, order_number = excluded.order_number,
    tracking_number = excluded.tracking_number, description = excluded.description,
    declared_value = excluded.declared_value, declared_currency = excluded.declared_currency,
    invoice_path = coalesce(excluded.invoice_path, purchases.invoice_path),
    invoice_file_name = coalesce(excluded.invoice_file_name, purchases.invoice_file_name),
    estimated_delivery = excluded.estimated_delivery, updated_at = now()
  returning * into pu;
  perform public.log_audit(case when v_existing then 'purchase.update' else 'purchase.create' end, 'purchases', pu.id::text,
    jsonb_build_object('store', pu.store));
  if r.status = 'pago_aprobado' then
    perform public.set_reservation_status(r.id, 'compra_registrada', format('Compra en %s registrada (pedido %s).', pu.store, pu.order_number));
  end if;
  return pu;
end $$;

-- ───────────────────────── dirección de envío ─────────────────────────
insert into public.settings (key, value, visibility) values
  ('shipping', jsonb_build_object(
    'addressLine', 'Av. de Ejemplo 1234, oficina 56 (dato de prueba)',
    'commune', 'Las Condes', 'city', 'Santiago', 'region', 'Región Metropolitana',
    'phone', '+56 9 0000 0000',
    'reference', 'Recepción de lunes a sábado de 9:00 a 18:00 (dato de prueba).',
    'instructions', jsonb_build_array(
      'En la tienda elegí despacho a domicilio (no retiro en tienda) y usá la dirección de envío de arriba.',
      'Como destinatario escribí tu nombre y apellido seguidos de tu código de reserva.',
      'Como teléfono de contacto para el despacho usá el nuestro.',
      'Comprá un solo paquete por reserva: si comprás en varias tiendas, hacé una reserva por cada paquete.',
      'Respetá los límites: hasta 25 kg, ningún lado mayor a 100 cm y largo + ancho + alto hasta 200 cm.',
      'Después de comprar, cargá en Mi Box la factura o boleta y el número de seguimiento.'),
    'isPlaceholder', true), 'admin')
on conflict (key) do nothing;

-- El cliente recibe la dirección sólo para su reserva con el pago aprobado y antes de recibir el paquete.
create or replace function public.get_shipping_info(p_reservation uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r public.reservations;
begin
  perform public.require_user();
  select * into r from public.reservations where id = p_reservation;
  if not found or (r.customer_id <> auth.uid() and not public.is_admin()) then
    raise exception 'Reserva no encontrada.' using errcode = '42501';
  end if;
  if r.status not in ('pago_aprobado', 'compra_registrada', 'paquete_en_camino') then
    raise exception 'La dirección de envío se muestra cuando aprobamos el pago de la reserva.' using errcode = '55000';
  end if;
  return public.setting('shipping');
end $$;
revoke execute on function public.get_shipping_info(uuid) from public, anon, authenticated;
grant execute on function public.get_shipping_info(uuid) to authenticated;

-- ───────────────────────── retiros (hora de Santiago) ─────────────────────────
drop function if exists public.validate_pickup_slot(date, text);
create or replace function public.validate_pickup_slot(p_date date, p_slot text, p_allow_current boolean default false) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_now timestamp := now() at time zone 'America/Santiago';
  v_today date := (now() at time zone 'America/Santiago')::date;
  h jsonb;
  v_start time;
  v_end time;
begin
  if p_date is null or p_slot is null then raise exception 'Fecha inválida.' using errcode = '22023'; end if;
  if p_date < v_today then raise exception 'Elegí un día a partir de hoy.' using errcode = '22023'; end if;
  if p_date > v_today + 60 then raise exception 'Podés agendar hasta 60 días hacia adelante.' using errcode = '22023'; end if;
  select e into h from jsonb_array_elements(public.setting('pickup_hours')) e
   where (e ->> 'weekday')::int = extract(dow from p_date)::int;
  if h is null or not (h ->> 'enabled')::boolean or not (h -> 'slots') ? p_slot then
    raise exception 'Ese horario no está disponible.' using errcode = '22023';
  end if;
  if p_date = v_today then
    v_start := split_part(p_slot, '-', 1)::time;
    v_end := split_part(p_slot, '-', 2)::time;
    if (not p_allow_current and v_start <= v_now::time) or (p_allow_current and v_end <= v_now::time) then
      raise exception 'Ese horario ya pasó. Elegí uno posterior a la hora actual de Santiago.' using errcode = '22023';
    end if;
  end if;
end $$;
revoke execute on function public.validate_pickup_slot(date, text, boolean) from public, anon, authenticated;

create or replace function public.admin_confirm_pickup(p_id uuid, p_date date default null, p_slot text default null, p_notes text default null)
returns void language plpgsql security definer set search_path = public as $$
declare pr public.pickup_requests; v_date date; v_slot text; v_re boolean; k record;
begin
  perform public.require_admin();
  select * into pr from public.pickup_requests where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.' using errcode = 'P0002'; end if;
  if pr.status not in ('solicitado', 'confirmado') then raise exception 'La solicitud no está pendiente.' using errcode = '55000'; end if;
  v_date := coalesce(p_date, pr.confirmed_date, pr.requested_date);
  v_slot := coalesce(p_slot, pr.confirmed_slot, pr.requested_slot);
  -- Administración puede usar la franja en curso (cliente presente).
  perform public.validate_pickup_slot(v_date, v_slot, true);
  v_re := pr.status = 'confirmado';
  update public.pickup_requests set status = 'confirmado', confirmed_date = v_date, confirmed_slot = v_slot,
    admin_notes = coalesce(left(p_notes, 500), admin_notes), updated_at = now() where id = p_id;
  for k in select p.* from public.packages p join public.pickup_request_packages x on x.package_id = p.id where x.pickup_id = p_id loop
    perform public.add_event(k.reservation_id, case when v_re then 'retiro_reprogramado' else 'retiro_confirmado' end,
      format('Retiro %s para el %s (%s).', case when v_re then 'reprogramado' else 'confirmado' end, to_char(v_date, 'DD/MM/YYYY'), v_slot), k.id);
  end loop;
  perform public.enqueue_notification(pr.customer_id, 'retiro_confirmado', jsonb_build_object('fecha', v_date, 'horario', v_slot));
  perform public.log_audit(case when v_re then 'pickup.reschedule' else 'pickup.confirm' end, 'pickup_requests', p_id::text,
    jsonb_build_object('date', v_date, 'slot', v_slot));
end $$;

drop function if exists public.admin_register_delivery(uuid, text, text);
create or replace function public.admin_register_delivery(p_id uuid, p_receiver text, p_document text, p_early_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  pr public.pickup_requests; k public.packages; v_reasons text[] := array[]::text[];
  v_now timestamp := now() at time zone 'America/Santiago';
  v_early boolean;
begin
  perform public.require_admin();
  select * into pr from public.pickup_requests where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.' using errcode = 'P0002'; end if;
  if pr.status <> 'confirmado' then raise exception 'El retiro tiene que estar confirmado.' using errcode = '55000'; end if;
  if coalesce(trim(p_receiver), '') = '' or coalesce(trim(p_document), '') = '' then
    raise exception 'Registrá nombre y documento de quien retira.' using errcode = '22023';
  end if;
  for k in select p.* from public.packages p join public.pickup_request_packages x on x.package_id = p.id where x.pickup_id = p_id for update loop
    v_reasons := v_reasons || public.package_block_reasons(k.id);
  end loop;
  if cardinality(v_reasons) > 0 then
    raise exception 'No se puede entregar: %', array_to_string(v_reasons, ' ') using errcode = '55000';
  end if;
  -- Antes del inicio del turno confirmado (hora de Santiago) hace falta reprogramar o una autorización registrada.
  v_early := v_now < (pr.confirmed_date + split_part(pr.confirmed_slot, '-', 1)::time);
  if v_early and char_length(trim(coalesce(p_early_reason, ''))) < 10 then
    raise exception 'El retiro está confirmado para el % (%). Para entregar antes, reprogramá el retiro o registrá la autorización con el motivo (mínimo 10 caracteres).',
      to_char(pr.confirmed_date, 'DD/MM/YYYY'), pr.confirmed_slot using errcode = '55000';
  end if;
  update public.pickup_requests set status = 'entregado', delivered_at = now(), delivered_by = auth.uid(),
    receiver_name = trim(p_receiver), receiver_document = trim(p_document), updated_at = now(),
    early_delivery_reason = case when v_early then left(trim(p_early_reason), 500) end,
    early_delivery_by = case when v_early then auth.uid() end
   where id = p_id;
  if v_early then
    perform public.log_audit('pickup.early_delivery_authorized', 'pickup_requests', p_id::text,
      jsonb_build_object('confirmedDate', pr.confirmed_date, 'confirmedSlot', pr.confirmed_slot, 'reason', trim(p_early_reason)));
  end if;
  for k in select p.* from public.packages p join public.pickup_request_packages x on x.package_id = p.id where x.pickup_id = p_id loop
    if v_early then
      perform public.add_event(k.reservation_id, 'entrega_anticipada', 'Entrega anticipada autorizada por administración: ' || left(trim(p_early_reason), 500), k.id);
    end if;
    update public.packages set storage_status = 'entregado', delivered_at = now(), delivered_to = trim(p_receiver) where id = k.id;
    perform public.set_reservation_status(k.reservation_id, 'finalizada', format('Paquete %s entregado a %s.', k.code, trim(p_receiver)), k.id);
    perform public.enqueue_notification(k.customer_id, 'paquete_entregado', jsonb_build_object('paquete', k.code), k.reservation_id, k.id);
  end loop;
  perform public.log_audit('pickup.deliver', 'pickup_requests', p_id::text, jsonb_build_object('receiver', p_receiver, 'early', v_early));
end $$;
revoke execute on function public.admin_register_delivery(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_register_delivery(uuid, text, text, text) to authenticated;

-- ───────────────────────── recepción ─────────────────────────
drop function if exists public.admin_receive_package(uuid, numeric, numeric, numeric, numeric, uuid, text, text, timestamptz, text);
create or replace function public.admin_receive_package(
  p_reservation uuid, p_weight numeric, p_l numeric, p_w numeric, p_h numeric,
  p_location uuid default null, p_edipro text default null, p_notes text default null,
  p_received_at timestamptz default null, p_photo_path text default null,
  p_photo_exception text default null, p_location_exception text default null
) returns public.packages language plpgsql security definer set search_path = public as $$
declare
  r public.reservations; k public.packages; cls record; v_code text; v_at timestamptz := coalesce(p_received_at, now());
  v_pay uuid; v_diff int; v_rate numeric; v_amount numeric; v_period_end timestamptz; v_admitted boolean;
begin
  perform public.require_admin();
  select * into r from public.reservations where id = p_reservation for update;
  if not found then raise exception 'Reserva no encontrada.' using errcode = 'P0002'; end if;
  if r.status not in ('pago_aprobado', 'compra_registrada', 'paquete_en_camino') then
    raise exception 'La reserva no tiene el pago aprobado o ya tiene un paquete recibido.' using errcode = '55000';
  end if;
  -- La foto queda en la carpeta del cliente para que pueda verla con su propia sesión.
  if p_photo_path is not null and split_part(p_photo_path, '/', 1) <> r.customer_id::text then
    raise exception 'Ruta de foto inválida.' using errcode = '42501';
  end if;
  select * into cls from public.classify_package(p_weight, p_l, p_w, p_h, r.tariff_snapshot, public.setting('limits'));
  v_admitted := cls.category is not null;
  if v_admitted then
    if p_photo_path is null and char_length(trim(coalesce(p_photo_exception, ''))) < 10 then
      raise exception 'Subí la foto exterior del paquete o justificá por qué no se puede (mínimo 10 caracteres).' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtext('tubox_capacity'));
    perform public.check_placement(cls.volume_liters, p_location, p_location_exception);
    perform public.check_warehouse_room(cls.volume_liters, r.id);
  elsif p_location is not null and not exists (select 1 from public.storage_locations where id = p_location and active) then
    raise exception 'Ubicación inválida.' using errcode = '22023';
  end if;
  loop
    v_code := public.gen_code('PKG');
    exit when not exists (select 1 from public.packages where code = v_code);
  end loop;
  insert into public.packages (code, customer_id, reservation_id, edipro_id, received_at, received_by, weight_kg, length_cm, width_cm, height_cm,
    contracted_category, actual_category, photo_path, photo_exception, location_id, location_exception, notes, storage_status, rejection_reasons)
  values (v_code, r.customer_id, r.id, nullif(trim(p_edipro), ''), v_at, auth.uid(), p_weight, p_l, p_w, p_h,
    r.category_code, cls.category, p_photo_path,
    case when v_admitted and p_photo_path is null then left(trim(p_photo_exception), 500) end,
    case when v_admitted then p_location end,
    case when v_admitted and p_location is null then left(trim(p_location_exception), 500) end,
    left(p_notes, 1000),
    case when v_admitted then 'en_almacenamiento' else 'rechazado' end,
    case when v_admitted then null else cls.violations end)
  returning * into k;
  perform public.log_audit('package.receive', 'packages', k.id::text,
    jsonb_build_object('admitted', v_admitted, 'category', cls.category, 'volume', cls.volume_liters, 'weight', p_weight,
      'ediproId', k.edipro_id, 'photoException', k.photo_exception, 'locationException', k.location_exception));
  if not v_admitted then
    perform public.add_event(r.id, 'paquete_rechazado', 'Paquete no admitido: ' || array_to_string(cls.violations, ' '), k.id);
    perform public.enqueue_notification(r.customer_id, 'paquete_rechazado',
      jsonb_build_object('reserva', r.code, 'motivo', array_to_string(cls.violations, ' ')), r.id, k.id);
    return k;
  end if;
  select id into v_pay from public.payments where reservation_id = r.id and concept = 'reserva' and status = 'aprobado' limit 1;
  v_period_end := v_at + make_interval(days => (r.tariff_snapshot ->> 'periodDays')::int);
  insert into public.storage_periods (package_id, customer_id, number, starts_at, ends_at, category_code, price_clp, payment_id, status)
  values (k.id, r.customer_id, 1, v_at, v_period_end, r.category_code, r.price_clp, v_pay, 'pagado');
  perform public.set_reservation_status(r.id, 'paquete_recibido', format('Recibimos tu paquete %s.', k.code), k.id);
  perform public.enqueue_notification(r.customer_id, 'paquete_recibido',
    jsonb_build_object('reserva', r.code, 'paquete', k.code, 'fecha', v_period_end), r.id, k.id);
  v_diff := public.snapshot_price(r.tariff_snapshot, cls.category) - r.price_clp;
  if v_diff > 0 then
    v_rate := case when r.currency = 'ARS' then public.ars_rate() else 1 end;
    v_amount := public.convert_from_clp(v_diff, r.currency, v_rate);
    insert into public.payments (customer_id, reservation_id, package_id, concept, amount_clp, currency, amount, exchange_rate)
    values (r.customer_id, r.id, k.id, 'diferencia_categoria', v_diff, r.currency, v_amount, v_rate);
    perform public.add_event(r.id, 'diferencia_pendiente',
      format('El paquete es categoría %s (contrataste %s). Diferencia: $%s CLP.', cls.category, r.category_code, v_diff), k.id);
    perform public.enqueue_notification(r.customer_id, 'diferencia_categoria',
      jsonb_build_object('paquete', k.code, 'categoria', cls.category, 'amount', v_amount, 'currency', r.currency), r.id, k.id);
  end if;
  return k;
end $$;
revoke execute on function public.admin_receive_package(uuid, numeric, numeric, numeric, numeric, uuid, text, text, timestamptz, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_receive_package(uuid, numeric, numeric, numeric, numeric, uuid, text, text, timestamptz, text, text, text) to authenticated;

create or replace function public.admin_move_package(p_package uuid, p_location uuid) returns void
language plpgsql security definer set search_path = public as $$
declare k public.packages; v_code text;
begin
  perform public.require_admin();
  select * into k from public.packages where id = p_package for update;
  if not found then raise exception 'Paquete no encontrado.' using errcode = 'P0002'; end if;
  if k.storage_status <> 'en_almacenamiento' then raise exception 'El paquete no está en bodega.' using errcode = '55000'; end if;
  if k.location_id is not distinct from p_location then raise exception 'El paquete ya está en esa ubicación.' using errcode = '22023'; end if;
  if p_location is null then raise exception 'Ubicación inválida.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('tubox_capacity'));
  perform public.check_placement(k.volume_liters, p_location, null);
  select code into v_code from public.storage_locations where id = p_location;
  update public.packages set location_id = p_location, location_exception = null where id = k.id;
  perform public.add_event(k.reservation_id, 'movimiento', 'Paquete ubicado en ' || v_code || '.', k.id);
  perform public.log_audit('package.move', 'packages', k.id::text,
    jsonb_build_object('from', k.location_id, 'to', p_location, 'resolvedException', k.location_exception));
end $$;

create or replace function public.admin_set_package_photo(p_package uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare k public.packages;
begin
  perform public.require_admin();
  select * into k from public.packages where id = p_package for update;
  if not found then raise exception 'Paquete no encontrado.' using errcode = 'P0002'; end if;
  if p_path is null or split_part(p_path, '/', 1) <> k.customer_id::text then
    raise exception 'Ruta de foto inválida.' using errcode = '42501';
  end if;
  update public.packages set photo_path = p_path, photo_exception = null where id = k.id;
  perform public.add_event(k.reservation_id, 'foto_agregada', 'Se agregó la foto exterior del paquete.', k.id);
  perform public.log_audit('package.photo', 'packages', k.id::text, jsonb_build_object('resolvedException', k.photo_exception));
end $$;
revoke execute on function public.admin_set_package_photo(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_set_package_photo(uuid, text) to authenticated;

-- ───────────────────────── circuito de paquetes sin registro ─────────────────────────
create or replace function public.admin_register_unregistered(
  p_label_name text, p_weight numeric, p_l numeric, p_w numeric, p_h numeric,
  p_edipro text default null, p_tracking text default null, p_sender text default null, p_description text default null,
  p_received_at timestamptz default null, p_location uuid default null, p_notes text default null,
  p_photo_path text default null, p_photo_exception text default null, p_location_exception text default null
) returns public.unregistered_packages language plpgsql security definer set search_path = public as $$
declare u public.unregistered_packages; v_code text; v_volume numeric;
begin
  perform public.require_admin();
  if coalesce(trim(p_label_name), '') = '' then
    raise exception 'Ingresá el nombre que figura en la etiqueta.' using errcode = '22023';
  end if;
  if p_weight is null or p_l is null or p_w is null or p_h is null or p_weight <= 0 or p_l <= 0 or p_w <= 0 or p_h <= 0 then
    raise exception 'Ingresá peso y medidas mayores que cero.' using errcode = '22023';
  end if;
  if p_photo_path is not null and split_part(p_photo_path, '/', 1) <> 'sin-registro' then
    raise exception 'Ruta de foto inválida.' using errcode = '42501';
  end if;
  if p_photo_path is null and char_length(trim(coalesce(p_photo_exception, ''))) < 10 then
    raise exception 'Subí la foto exterior o justificá por qué no se puede (mínimo 10 caracteres).' using errcode = '22023';
  end if;
  v_volume := round(p_l * p_w * p_h / 1000.0, 2);
  perform pg_advisory_xact_lock(hashtext('tubox_capacity'));
  perform public.check_placement(v_volume, p_location, p_location_exception);
  perform public.check_warehouse_room(v_volume);
  loop
    v_code := public.gen_code('SRG');
    exit when not exists (select 1 from public.unregistered_packages where code = v_code);
  end loop;
  insert into public.unregistered_packages (code, edipro_id, tracking_number, sender, label_name, description, received_at, received_by,
    weight_kg, length_cm, width_cm, height_cm, photo_path, photo_exception, location_id, location_exception, notes)
  values (v_code, nullif(trim(p_edipro), ''), nullif(trim(p_tracking), ''), nullif(trim(p_sender), ''), trim(p_label_name),
    nullif(left(trim(p_description), 500), ''), coalesce(p_received_at, now()), auth.uid(), p_weight, p_l, p_w, p_h,
    p_photo_path, case when p_photo_path is null then left(trim(p_photo_exception), 500) end,
    p_location, case when p_location is null then left(trim(p_location_exception), 500) end, left(p_notes, 1000))
  returning * into u;
  perform public.log_audit('unregistered.create', 'unregistered_packages', u.id::text,
    jsonb_build_object('code', u.code, 'ediproId', u.edipro_id, 'labelName', u.label_name));
  return u;
end $$;
revoke execute on function public.admin_register_unregistered(text, numeric, numeric, numeric, numeric, text, text, text, text, timestamptz, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_register_unregistered(text, numeric, numeric, numeric, numeric, text, text, text, text, timestamptz, uuid, text, text, text, text) to authenticated;

-- p_photo_path: copia de la foto en la carpeta del cliente (la hace la app antes de llamar).
create or replace function public.admin_assign_unregistered(p_id uuid, p_reservation uuid, p_photo_path text default null)
returns public.packages language plpgsql security definer set search_path = public as $$
declare u public.unregistered_packages; r public.reservations; k public.packages;
begin
  perform public.require_admin();
  select * into u from public.unregistered_packages where id = p_id for update;
  if not found then raise exception 'Paquete sin registro no encontrado.' using errcode = 'P0002'; end if;
  if u.status <> 'pendiente' then raise exception 'Este paquete ya fue resuelto.' using errcode = '55000'; end if;
  select * into r from public.reservations where id = p_reservation;
  if not found then raise exception 'Reserva no encontrada.' using errcode = 'P0002'; end if;
  if u.photo_path is not null and p_photo_path is null then
    raise exception 'Falta la copia de la foto en la carpeta del cliente.' using errcode = '22023';
  end if;
  -- Libera su EdiPro y su volumen; si la recepción falla, la transacción se revierte entera.
  update public.unregistered_packages set status = 'asignado', resolved_at = now(), resolved_by = auth.uid(),
    reservation_id = r.id, resolution_notes = 'Asignado a ' || r.code || '.' where id = u.id;
  k := public.admin_receive_package(r.id, u.weight_kg, u.length_cm, u.width_cm, u.height_cm, u.location_id, u.edipro_id,
    left(format('Ingresó sin registro previo (%s, etiqueta: %s). %s', u.code, u.label_name, coalesce(u.notes, '')), 1000),
    greatest(u.received_at, r.created_at), p_photo_path, u.photo_exception, u.location_exception);
  update public.unregistered_packages set package_id = k.id where id = u.id;
  perform public.log_audit('unregistered.assign', 'unregistered_packages', u.id::text,
    jsonb_build_object('reservation', r.code, 'package', k.code));
  return k;
end $$;
revoke execute on function public.admin_assign_unregistered(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_assign_unregistered(uuid, uuid, text) to authenticated;

create or replace function public.admin_close_unregistered(p_id uuid, p_status text, p_notes text) returns void
language plpgsql security definer set search_path = public as $$
declare u public.unregistered_packages;
begin
  perform public.require_admin();
  select * into u from public.unregistered_packages where id = p_id for update;
  if not found then raise exception 'Paquete sin registro no encontrado.' using errcode = 'P0002'; end if;
  if u.status <> 'pendiente' then raise exception 'Este paquete ya fue resuelto.' using errcode = '55000'; end if;
  if p_status not in ('devuelto', 'descartado') then raise exception 'Resolución inválida.' using errcode = '22023'; end if;
  if char_length(trim(coalesce(p_notes, ''))) < 10 then
    raise exception 'Detallá la resolución (mínimo 10 caracteres).' using errcode = '22023';
  end if;
  update public.unregistered_packages set status = p_status, resolved_at = now(), resolved_by = auth.uid(),
    resolution_notes = left(trim(p_notes), 500) where id = u.id;
  perform public.log_audit('unregistered.' || p_status, 'unregistered_packages', u.id::text, jsonb_build_object('notes', trim(p_notes)));
end $$;
revoke execute on function public.admin_close_unregistered(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_close_unregistered(uuid, text, text) to authenticated;
