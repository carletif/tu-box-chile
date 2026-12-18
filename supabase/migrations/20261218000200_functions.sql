-- Tu Box Chile — funciones de negocio (RPC)
-- Todas las transiciones de estado pasan por funciones SECURITY DEFINER que validan
-- identidad (auth.uid()), rol y estado. Los clientes no escriben directamente en las tablas.

-- ───────────────────────── utilidades ─────────────────────────
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.require_user() returns uuid
language plpgsql stable as $$
begin
  if auth.uid() is null then
    raise exception 'Tenés que iniciar sesión.' using errcode = '28000';
  end if;
  return auth.uid();
end $$;

create or replace function public.require_admin() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_user();
  if not public.is_admin() then
    raise exception 'Acceso restringido al administrador.' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

create or replace function public.log_audit(p_action text, p_entity text, p_entity_id text, p_details jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (actor_id, action, entity, entity_id, details)
  values (auth.uid(), p_action, p_entity, p_entity_id, p_details);
$$;

create or replace function public.add_event(p_reservation uuid, p_type text, p_message text, p_package uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into public.package_events (customer_id, reservation_id, package_id, type, message, actor_id)
  select r.customer_id, r.id, p_package, p_type, p_message, auth.uid() from public.reservations r where r.id = p_reservation;
$$;

create or replace function public.enqueue_notification(
  p_customer uuid, p_type text, p_payload jsonb, p_reservation uuid default null, p_package uuid default null, p_dedupe text default null
) returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (customer_id, type, payload, reservation_id, package_id, dedupe_key)
  values (p_customer, p_type, p_payload, p_reservation, p_package, p_dedupe)
  on conflict (dedupe_key) do nothing;
  return found;
end $$;

create or replace function public.gen_code(p_prefix text) returns text
language plpgsql volatile as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  result text := p_prefix || '-';
  b bytea := extensions.gen_random_bytes(6);
begin
  for i in 0..5 loop
    result := result || substr(alphabet, (get_byte(b, i) % length(alphabet)) + 1, 1);
  end loop;
  return result;
end $$;

create or replace function public.setting(p_key text) returns jsonb
language sql stable security definer set search_path = public as $$
  select value from public.settings where key = p_key;
$$;

create or replace function public.ars_rate() returns numeric
language sql stable security definer set search_path = public as $$
  select (value ->> 'arsPerClp')::numeric from public.settings where key = 'exchange_rate';
$$;

-- ARS se redondea hacia arriba al peso entero (misma regla que src/domain/pricing.ts).
create or replace function public.convert_from_clp(p_amount_clp integer, p_currency text, p_rate numeric)
returns numeric language sql immutable as $$
  select case when p_currency = 'CLP' then p_amount_clp::numeric
              else ceil(round(p_amount_clp * p_rate, 2)) end;
$$;

create or replace function public.tariff_snapshot() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'takenAt', now(),
    'periodDays', (setting('periods') ->> 'periodDays')::int,
    'maxStorageDays', (setting('periods') ->> 'maxStorageDays')::int,
    'limits', setting('limits'),
    'categories', (select jsonb_agg(jsonb_build_object(
        'code', code, 'name', name, 'maxLiters', max_liters, 'maxWeightKg', max_weight_kg, 'priceClp', price_clp)
        order by sort_order) from public.service_categories where active)
  );
$$;

create or replace function public.snapshot_price(p_tariff jsonb, p_category text) returns integer
language sql immutable as $$
  select (c ->> 'priceClp')::int from jsonb_array_elements(p_tariff -> 'categories') c where c ->> 'code' = p_category;
$$;

-- Categoría más chica que admite peso y volumen; violaciones si excede los límites generales.
create or replace function public.classify_package(
  p_weight numeric, p_l numeric, p_w numeric, p_h numeric, p_tariff jsonb, p_limits jsonb,
  out category text, out volume_liters numeric, out violations text[]
) language plpgsql immutable as $$
declare
  c jsonb;
begin
  volume_liters := round(p_l * p_w * p_h / 1000.0, 2);
  violations := array[]::text[];
  if p_weight <= 0 or p_l <= 0 or p_w <= 0 or p_h <= 0 then
    violations := array['El peso y las tres medidas deben ser mayores que cero.'];
    return;
  end if;
  if p_weight > (p_limits ->> 'maxWeightKg')::numeric then
    violations := violations || format('Supera el peso máximo de %s kg.', p_limits ->> 'maxWeightKg');
  end if;
  if greatest(p_l, p_w, p_h) > (p_limits ->> 'maxSideCm')::numeric then
    violations := violations || format('Un lado mide %s cm y el máximo es %s cm.', greatest(p_l, p_w, p_h), p_limits ->> 'maxSideCm');
  end if;
  if p_l + p_w + p_h > (p_limits ->> 'maxSumCm')::numeric then
    violations := violations || format('Largo + ancho + alto suman %s cm y el máximo es %s cm.', p_l + p_w + p_h, p_limits ->> 'maxSumCm');
  end if;
  if cardinality(violations) > 0 then return; end if;
  for c in select value from jsonb_array_elements(p_tariff -> 'categories') order by (value ->> 'priceClp')::int loop
    if p_weight <= (c ->> 'maxWeightKg')::numeric
       and (c -> 'maxLiters' = 'null'::jsonb or c ->> 'maxLiters' is null or volume_liters <= (c ->> 'maxLiters')::numeric) then
      category := c ->> 'code';
      return;
    end if;
  end loop;
  violations := array['Ninguna categoría admite este paquete.'];
end $$;

create or replace function public.paid_until(p_package uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select max(ends_at) from public.storage_periods where package_id = p_package and status = 'pagado';
$$;

-- Motivos que impiden entregar un paquete (vacío = se puede entregar).
create or replace function public.package_block_reasons(p_package uuid) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare
  reasons text[] := array[]::text[];
  v_until timestamptz;
  v_status text;
  v_owner uuid;
begin
  select storage_status, customer_id into v_status, v_owner from public.packages where id = p_package;
  if auth.uid() is not null and v_owner is distinct from auth.uid() and not public.is_admin() then
    raise exception 'Paquete no encontrado.' using errcode = '42501';
  end if;
  if v_status is distinct from 'en_almacenamiento' then return reasons; end if;
  if exists (select 1 from public.payments where package_id = p_package and concept = 'diferencia_categoria'
             and status in ('pendiente', 'en_revision', 'rechazado')) then
    reasons := reasons || 'Diferencia de categoría pendiente de pago.'::text;
  end if;
  if exists (select 1 from public.payments where package_id = p_package and concept = 'renovacion'
             and status in ('pendiente', 'en_revision', 'rechazado')) then
    reasons := reasons || 'Renovación pendiente de pago.'::text;
  else
    v_until := public.paid_until(p_package);
    if v_until is null or v_until < now() then
      reasons := reasons || 'El período de almacenamiento venció y falta renovar.'::text;
    end if;
  end if;
  return reasons;
end $$;

create or replace function public.set_reservation_status(p_reservation uuid, p_status text, p_message text, p_package uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_from text;
begin
  select status into v_from from public.reservations where id = p_reservation for update;
  update public.reservations set status = p_status, updated_at = now() where id = p_reservation;
  perform public.add_event(p_reservation, p_status, p_message, p_package);
  perform public.log_audit('reservation.status', 'reservations', p_reservation::text, jsonb_build_object('from', v_from, 'to', p_status));
end $$;

-- ───────────────────────── alta de usuarios ─────────────────────────
-- Crea el perfil a partir de los metadatos del registro. El rol siempre es 'customer'.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, first_name, last_name, phone, whatsapp, country, city, role)
  values (
    new.id, lower(new.email),
    coalesce(nullif(new.raw_user_meta_data ->> 'first_name', ''), 'Sin nombre'),
    coalesce(nullif(new.raw_user_meta_data ->> 'last_name', ''), 'Sin apellido'),
    coalesce(nullif(new.raw_user_meta_data ->> 'phone', ''), '00000000'),
    coalesce(nullif(new.raw_user_meta_data ->> 'whatsapp', ''), coalesce(nullif(new.raw_user_meta_data ->> 'phone', ''), '00000000')),
    coalesce(nullif(new.raw_user_meta_data ->> 'country', ''), 'Argentina'),
    coalesce(nullif(new.raw_user_meta_data ->> 'city', ''), 'Mendoza'),
    'customer'
  );
  perform public.log_audit('profile.create', 'profiles', new.id::text, null);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Un cliente no puede cambiar su rol ni su email desde la tabla de perfiles.
create or replace function public.protect_profile_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.role is distinct from old.role or new.email is distinct from old.email or new.id is distinct from old.id)
     and not public.is_admin() and auth.uid() is not null then
    raise exception 'No podés modificar el rol ni el email.' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_fields();

-- ───────────────────────── cliente ─────────────────────────
create or replace function public.create_reservation(p_category text, p_currency text)
returns public.reservations language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public.require_user();
  v_tariff jsonb;
  v_price int;
  v_rate numeric;
  r public.reservations;
  v_code text;
begin
  if (select role from public.profiles where id = v_uid) <> 'customer' then
    raise exception 'Sólo los clientes pueden reservar.' using errcode = '42501';
  end if;
  if p_currency not in ('CLP', 'ARS') then raise exception 'Moneda inválida.' using errcode = '22023'; end if;
  v_tariff := public.tariff_snapshot();
  v_price := public.snapshot_price(v_tariff, p_category);
  if v_price is null then raise exception 'Categoría inválida.' using errcode = '22023'; end if;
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

create or replace function public.cancel_reservation(p_reservation uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.reservations; v_admin boolean := public.is_admin();
begin
  perform public.require_user();
  select * into r from public.reservations where id = p_reservation for update;
  if not found or (r.customer_id <> auth.uid() and not v_admin) then
    raise exception 'Reserva no encontrada.' using errcode = '42501';
  end if;
  if not v_admin and r.status not in ('reserva_creada', 'pago_pendiente', 'pago_rechazado') then
    raise exception 'Sólo podés cancelar reservas sin pago en revisión o aprobado.' using errcode = '55000';
  end if;
  if exists (select 1 from public.packages where reservation_id = r.id and storage_status = 'en_almacenamiento') then
    raise exception 'La reserva tiene un paquete guardado.' using errcode = '55000';
  end if;
  update public.payments set status = 'anulado' where reservation_id = r.id and status <> 'aprobado';
  update public.reservations set cancelled_reason = case when v_admin then 'Cancelada por administración' else 'Cancelada por el cliente' end
   where id = r.id;
  perform public.set_reservation_status(r.id, 'cancelada', 'Reserva cancelada.');
end $$;

create or replace function public.change_payment_currency(p_payment uuid, p_currency text) returns public.payments
language plpgsql security definer set search_path = public as $$
declare p public.payments; v_rate numeric;
begin
  perform public.require_user();
  select * into p from public.payments where id = p_payment for update;
  if not found or (p.customer_id <> auth.uid() and not public.is_admin()) then
    raise exception 'Pago no encontrado.' using errcode = '42501';
  end if;
  if p.status not in ('pendiente', 'rechazado') then
    raise exception 'No se puede cambiar la moneda de un pago en revisión o aprobado.' using errcode = '55000';
  end if;
  if p_currency not in ('CLP', 'ARS') then raise exception 'Moneda inválida.' using errcode = '22023'; end if;
  v_rate := case when p_currency = 'ARS' then public.ars_rate() else 1 end;
  update public.payments set currency = p_currency, exchange_rate = v_rate,
    amount = public.convert_from_clp(amount_clp, p_currency, v_rate) where id = p.id returning * into p;
  if p.concept = 'reserva' then update public.reservations set currency = p_currency where id = p.reservation_id; end if;
  perform public.log_audit('payment.currency', 'payments', p.id::text, jsonb_build_object('currency', p_currency, 'rate', v_rate));
  return p;
end $$;

-- El archivo ya fue subido al bucket privado "receipts" en la carpeta <uid>/...
create or replace function public.attach_receipt(
  p_payment uuid, p_path text, p_file_name text, p_mime text, p_size integer, p_note text default null
) returns void language plpgsql security definer set search_path = public as $$
declare p public.payments;
begin
  perform public.require_user();
  select * into p from public.payments where id = p_payment for update;
  if not found or p.customer_id <> auth.uid() then
    raise exception 'Pago no encontrado.' using errcode = '42501';
  end if;
  if p.status in ('aprobado', 'anulado') then
    raise exception 'Este pago ya no admite comprobantes.' using errcode = '55000';
  end if;
  if split_part(p_path, '/', 1) <> auth.uid()::text then
    raise exception 'Ruta de archivo inválida.' using errcode = '42501';
  end if;
  insert into public.payment_receipts (payment_id, customer_id, storage_path, file_name, mime_type, size_bytes, note)
  values (p.id, p.customer_id, p_path, left(p_file_name, 120), p_mime, p_size, left(p_note, 500));
  update public.payments set status = 'en_revision' where id = p.id;
  perform public.log_audit('payment.receipt_uploaded', 'payments', p.id::text, jsonb_build_object('file', p_file_name));
  if p.concept = 'reserva' then
    perform public.set_reservation_status(p.reservation_id, 'pago_en_revision', 'Comprobante cargado. Lo estamos revisando.');
  else
    perform public.add_event(p.reservation_id, 'comprobante', 'Comprobante cargado.', p.package_id);
  end if;
end $$;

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

create or replace function public.mark_in_transit(p_reservation uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.reservations;
begin
  perform public.require_user();
  select * into r from public.reservations where id = p_reservation for update;
  if not found or r.customer_id <> auth.uid() then raise exception 'Reserva no encontrada.' using errcode = '42501'; end if;
  if r.status <> 'compra_registrada' then raise exception 'Primero registrá la compra.' using errcode = '55000'; end if;
  update public.purchases set in_transit_at = now() where reservation_id = r.id;
  perform public.set_reservation_status(r.id, 'paquete_en_camino', 'El paquete está en camino a nuestra bodega.');
end $$;

create or replace function public.request_renewal(p_package uuid, p_currency text) returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  k public.packages; r public.reservations; last public.storage_periods;
  v_cat text; v_price int; v_rate numeric; v_period uuid; p public.payments; v_count int;
begin
  perform public.require_user();
  select * into k from public.packages where id = p_package for update;
  if not found or (k.customer_id <> auth.uid() and not public.is_admin()) then
    raise exception 'Paquete no encontrado.' using errcode = '42501';
  end if;
  if k.storage_status <> 'en_almacenamiento' then raise exception 'El paquete no está en almacenamiento.' using errcode = '55000'; end if;
  if p_currency not in ('CLP', 'ARS') then raise exception 'Moneda inválida.' using errcode = '22023'; end if;
  select * into r from public.reservations where id = k.reservation_id;
  if exists (select 1 from public.payments where package_id = k.id and concept = 'renovacion' and status in ('pendiente', 'en_revision', 'rechazado')) then
    raise exception 'Ya hay una renovación pendiente de pago.' using errcode = '55000';
  end if;
  select count(*) into v_count from public.storage_periods where package_id = k.id and status <> 'anulado';
  if v_count >= ((r.tariff_snapshot ->> 'maxStorageDays')::int / (r.tariff_snapshot ->> 'periodDays')::int) then
    raise exception 'Se alcanzó el máximo de % días de almacenamiento.', r.tariff_snapshot ->> 'maxStorageDays' using errcode = '55000';
  end if;
  select * into last from public.storage_periods where package_id = k.id and status <> 'anulado' order by number desc limit 1;
  v_cat := coalesce(k.actual_category, k.contracted_category);
  v_price := public.snapshot_price(r.tariff_snapshot, v_cat);
  v_rate := case when p_currency = 'ARS' then public.ars_rate() else 1 end;
  insert into public.storage_periods (package_id, customer_id, number, starts_at, ends_at, category_code, price_clp, status)
  values (k.id, k.customer_id, last.number + 1, last.ends_at,
          last.ends_at + make_interval(days => (r.tariff_snapshot ->> 'periodDays')::int), v_cat, v_price, 'pendiente_pago')
  returning id into v_period;
  insert into public.payments (customer_id, reservation_id, package_id, storage_period_id, concept, amount_clp, currency, amount, exchange_rate)
  values (k.customer_id, r.id, k.id, v_period, 'renovacion', v_price, p_currency, public.convert_from_clp(v_price, p_currency, v_rate), v_rate)
  returning * into p;
  update public.storage_periods set payment_id = p.id where id = v_period;
  perform public.add_event(r.id, 'renovacion_solicitada', format('Renovación solicitada: período %s.', last.number + 1), k.id);
  perform public.log_audit('payment.create', 'payments', p.id::text, jsonb_build_object('concept', 'renovacion', 'amountClp', v_price));
  return p;
end $$;

create or replace function public.validate_pickup_slot(p_date date, p_slot text) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone 'America/Santiago')::date; h jsonb;
begin
  if p_date <= v_today then raise exception 'Elegí una fecha a partir de mañana.' using errcode = '22023'; end if;
  if p_date > v_today + 60 then raise exception 'Podés agendar hasta 60 días hacia adelante.' using errcode = '22023'; end if;
  select e into h from jsonb_array_elements(public.setting('pickup_hours')) e
   where (e ->> 'weekday')::int = extract(dow from p_date)::int;
  if h is null or not (h ->> 'enabled')::boolean or not (h -> 'slots') ? p_slot then
    raise exception 'Ese horario no está disponible.' using errcode = '22023';
  end if;
end $$;

create or replace function public.create_pickup_request(p_packages uuid[], p_date date, p_slot text, p_notes text default null)
returns public.pickup_requests language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public.require_user(); pr public.pickup_requests; k public.packages; v_id uuid;
begin
  if coalesce(cardinality(p_packages), 0) = 0 then raise exception 'Elegí al menos un paquete.' using errcode = '22023'; end if;
  foreach v_id in array p_packages loop
    select * into k from public.packages where id = v_id;
    if not found or k.customer_id <> v_uid then raise exception 'Paquete inválido.' using errcode = '42501'; end if;
    if k.storage_status <> 'en_almacenamiento' then
      raise exception 'El paquete % no está disponible para retiro.', k.code using errcode = '55000';
    end if;
    if exists (select 1 from public.pickup_request_packages x join public.pickup_requests q on q.id = x.pickup_id
               where x.package_id = v_id and q.status in ('solicitado', 'confirmado')) then
      raise exception 'El paquete % ya tiene un retiro en curso.', k.code using errcode = '55000';
    end if;
  end loop;
  perform public.validate_pickup_slot(p_date, p_slot);
  insert into public.pickup_requests (customer_id, requested_date, requested_slot, customer_notes)
  values (v_uid, p_date, p_slot, left(p_notes, 500)) returning * into pr;
  insert into public.pickup_request_packages (pickup_id, package_id) select pr.id, unnest(array(select distinct unnest(p_packages)));
  for k in select * from public.packages where id = any (p_packages) loop
    perform public.add_event(k.reservation_id, 'retiro_solicitado', format('Retiro solicitado para el %s (%s).', to_char(p_date, 'DD/MM/YYYY'), p_slot), k.id);
  end loop;
  perform public.log_audit('pickup.create', 'pickup_requests', pr.id::text, jsonb_build_object('date', p_date, 'slot', p_slot));
  return pr;
end $$;

create or replace function public.cancel_pickup_request(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare pr public.pickup_requests;
begin
  perform public.require_user();
  select * into pr from public.pickup_requests where id = p_id for update;
  if not found or (pr.customer_id <> auth.uid() and not public.is_admin()) then
    raise exception 'Solicitud no encontrada.' using errcode = '42501';
  end if;
  if pr.status not in ('solicitado', 'confirmado') then raise exception 'La solicitud ya no se puede cancelar.' using errcode = '55000'; end if;
  update public.pickup_requests set status = 'cancelado', updated_at = now() where id = p_id;
  perform public.log_audit('pickup.cancel', 'pickup_requests', p_id::text, null);
end $$;

-- ───────────────────────── administración ─────────────────────────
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
    update public.payments set status = 'aprobado', received_amount = coalesce(p_received, amount), admin_notes = left(p_notes, 500),
      reviewed_by = auth.uid(), reviewed_at = now() where id = p.id;
    if p.concept = 'reserva' then
      perform public.set_reservation_status(r.id, 'pago_aprobado', 'Pago aprobado. Ya podés registrar tu compra.');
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
    jsonb_build_object('notes', p_notes, 'received', p_received, 'currency', p.currency, 'exchangeRate', p.exchange_rate));
end $$;

create or replace function public.admin_receive_package(
  p_reservation uuid, p_weight numeric, p_l numeric, p_w numeric, p_h numeric,
  p_location uuid default null, p_edipro text default null, p_notes text default null,
  p_received_at timestamptz default null, p_photo_path text default null
) returns public.packages language plpgsql security definer set search_path = public as $$
declare
  r public.reservations; k public.packages; cls record; v_code text; v_at timestamptz := coalesce(p_received_at, now());
  v_pay uuid; v_diff int; v_rate numeric; v_amount numeric; v_period_end timestamptz;
begin
  perform public.require_admin();
  select * into r from public.reservations where id = p_reservation for update;
  if not found then raise exception 'Reserva no encontrada.' using errcode = 'P0002'; end if;
  if r.status not in ('pago_aprobado', 'compra_registrada', 'paquete_en_camino') then
    raise exception 'La reserva no tiene el pago aprobado o ya tiene un paquete recibido.' using errcode = '55000';
  end if;
  if p_location is not null and not exists (select 1 from public.storage_locations where id = p_location and active) then
    raise exception 'Ubicación inválida.' using errcode = '22023';
  end if;
  select * into cls from public.classify_package(p_weight, p_l, p_w, p_h, r.tariff_snapshot, public.setting('limits'));
  loop
    v_code := public.gen_code('PKG');
    exit when not exists (select 1 from public.packages where code = v_code);
  end loop;
  insert into public.packages (code, customer_id, reservation_id, edipro_id, received_at, received_by, weight_kg, length_cm, width_cm, height_cm,
    contracted_category, actual_category, photo_path, location_id, notes, storage_status, rejection_reasons)
  values (v_code, r.customer_id, r.id, nullif(trim(p_edipro), ''), v_at, auth.uid(), p_weight, p_l, p_w, p_h,
    r.category_code, cls.category, p_photo_path, case when cls.category is null then null else p_location end, left(p_notes, 1000),
    case when cls.category is null then 'rechazado' else 'en_almacenamiento' end,
    case when cls.category is null then cls.violations else null end)
  returning * into k;
  perform public.log_audit('package.receive', 'packages', k.id::text,
    jsonb_build_object('admitted', cls.category is not null, 'category', cls.category, 'volume', cls.volume_liters, 'weight', p_weight));
  if cls.category is null then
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

create or replace function public.admin_move_package(p_package uuid, p_location uuid) returns void
language plpgsql security definer set search_path = public as $$
declare k public.packages; v_code text;
begin
  perform public.require_admin();
  select code into v_code from public.storage_locations where id = p_location and active;
  if v_code is null then raise exception 'Ubicación inválida.' using errcode = '22023'; end if;
  select * into k from public.packages where id = p_package for update;
  if not found then raise exception 'Paquete no encontrado.' using errcode = 'P0002'; end if;
  update public.packages set location_id = p_location where id = k.id;
  perform public.add_event(k.reservation_id, 'movimiento', 'Paquete ubicado en ' || v_code || '.', k.id);
  perform public.log_audit('package.move', 'packages', k.id::text, jsonb_build_object('from', k.location_id, 'to', p_location));
end $$;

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
  perform public.validate_pickup_slot(v_date, v_slot);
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

create or replace function public.admin_reject_pickup(p_id uuid, p_notes text) returns void
language plpgsql security definer set search_path = public as $$
declare pr public.pickup_requests;
begin
  perform public.require_admin();
  select * into pr from public.pickup_requests where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.' using errcode = 'P0002'; end if;
  if pr.status not in ('solicitado', 'confirmado') then raise exception 'La solicitud no está pendiente.' using errcode = '55000'; end if;
  if coalesce(trim(p_notes), '') = '' then raise exception 'Indicá el motivo.' using errcode = '22023'; end if;
  update public.pickup_requests set status = 'rechazado', admin_notes = left(p_notes, 500), updated_at = now() where id = p_id;
  perform public.enqueue_notification(pr.customer_id, 'retiro_rechazado', jsonb_build_object('motivo', p_notes));
  perform public.log_audit('pickup.reject', 'pickup_requests', p_id::text, jsonb_build_object('notes', p_notes));
end $$;

-- No se entrega si algún paquete tiene saldo pendiente o el almacenamiento venció.
create or replace function public.admin_register_delivery(p_id uuid, p_receiver text, p_document text) returns void
language plpgsql security definer set search_path = public as $$
declare pr public.pickup_requests; k public.packages; v_reasons text[] := array[]::text[];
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
  update public.pickup_requests set status = 'entregado', delivered_at = now(), delivered_by = auth.uid(),
    receiver_name = trim(p_receiver), receiver_document = trim(p_document), updated_at = now() where id = p_id;
  for k in select p.* from public.packages p join public.pickup_request_packages x on x.package_id = p.id where x.pickup_id = p_id loop
    update public.packages set storage_status = 'entregado', delivered_at = now(), delivered_to = trim(p_receiver) where id = k.id;
    perform public.set_reservation_status(k.reservation_id, 'finalizada', format('Paquete %s entregado a %s.', k.code, trim(p_receiver)), k.id);
    perform public.enqueue_notification(k.customer_id, 'paquete_entregado', jsonb_build_object('paquete', k.code), k.reservation_id, k.id);
  end loop;
  perform public.log_audit('pickup.deliver', 'pickup_requests', p_id::text, jsonb_build_object('receiver', p_receiver));
end $$;

-- Avisos de vencimiento (idempotente). Puede programarse con pg_cron una vez por día.
create or replace function public.admin_run_expiry_check() returns integer
language plpgsql security definer set search_path = public as $$
declare k record; v_days int; v_notice int; v_created int := 0; v_until timestamptz;
begin
  if auth.uid() is not null then perform public.require_admin(); end if; -- pg_cron corre sin usuario
  v_notice := (public.setting('periods') ->> 'expiryNoticeDays')::int;
  for k in select p.*, r.code as res_code, r.tariff_snapshot from public.packages p join public.reservations r on r.id = p.reservation_id
           where p.storage_status = 'en_almacenamiento' loop
    v_until := public.paid_until(k.id);
    continue when v_until is null;
    v_days := ceil(extract(epoch from (v_until - now())) / 86400.0);
    if v_days > 0 and v_days <= v_notice then
      if public.enqueue_notification(k.customer_id, 'proximo_vencimiento',
           jsonb_build_object('paquete', k.code, 'fecha', v_until, 'dias', v_days), k.reservation_id, k.id,
           format('venc:%s:%s', k.id, v_until)) then
        v_created := v_created + 1;
      end if;
    elsif v_days <= 0 then
      if public.enqueue_notification(k.customer_id, 'renovacion_pendiente',
           jsonb_build_object('paquete', k.code,
             'amountClp', public.snapshot_price(k.tariff_snapshot, coalesce(k.actual_category, k.contracted_category))),
           k.reservation_id, k.id, format('renov:%s:%s', k.id, v_until)) then
        v_created := v_created + 1;
        perform public.add_event(k.reservation_id, 'vencido', 'El almacenamiento venció.', k.id);
      end if;
    end if;
  end loop;
  return v_created;
end $$;

create or replace function public.admin_set_notification_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_admin();
  update public.notifications set status = p_status,
    sent_at = case when p_status = 'enviada' then now() else null end,
    sent_by = case when p_status = 'enviada' then auth.uid() else null end
   where id = p_id;
  if not found then raise exception 'Notificación no encontrada.' using errcode = 'P0002'; end if;
  perform public.log_audit('notification.status', 'notifications', p_id::text, jsonb_build_object('status', p_status));
end $$;

-- ───────────────────────── auditoría genérica de configuración ─────────────────────────
create or replace function public.audit_row_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_logs (actor_id, action, entity, entity_id, details)
  values (auth.uid(), lower(tg_op), tg_table_name,
    coalesce(to_jsonb(new) ->> (tg_argv[0]), to_jsonb(old) ->> (tg_argv[0])),
    jsonb_build_object('before', case when tg_op <> 'INSERT' then to_jsonb(old) end,
                       'after', case when tg_op <> 'DELETE' then to_jsonb(new) end));
  return coalesce(new, old);
end $$;

create trigger audit_service_categories after insert or update or delete on public.service_categories
  for each row execute function public.audit_row_change('code');
create trigger audit_settings after insert or update or delete on public.settings
  for each row execute function public.audit_row_change('key');
create trigger audit_storage_locations after insert or update or delete on public.storage_locations
  for each row execute function public.audit_row_change('id');
