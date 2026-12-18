-- Pruebas de las correcciones de la auditoría independiente (migración 1100).
-- Corre después de 10_flows_and_rls.sql sobre la misma base (usuarios y ubicación A-01 ya creados).
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = notice;

\set admin '00000000-0000-0000-0000-0000000000a1'
\set ana '00000000-0000-0000-0000-0000000000c1'
\set bruno '00000000-0000-0000-0000-0000000000c2'
select id as loc from public.storage_locations where code = 'A-01' \gset
insert into public.storage_locations (code, zone, capacity_liters) values ('B-01', 'B', 30);
select id as loc_small from public.storage_locations where code = 'B-01' \gset

-- Ayudante: Ana reserva y paga; el admin aprueba con el importe exacto. Devuelve la reserva.
create function tests.paid_reservation(p_category text) returns uuid language plpgsql as $$
declare v_res uuid; v_pay uuid; v_amount numeric;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
  select id into v_res from public.create_reservation(p_category, 'CLP');
  select id, amount into v_pay, v_amount from public.payments where reservation_id = v_res;
  perform public.attach_receipt(v_pay, '00000000-0000-0000-0000-0000000000c1/t.pdf', 't.pdf', 'application/pdf', 10);
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
  perform public.admin_review_payment(v_pay, true, null, v_amount);
  return v_res;
end $$;

-- ═══ 1. Pagos: no se aprueba un importe menor al exigido ═══
select set_config('request.jwt.claim.sub', :'ana', false);
set role authenticated;
select id as r1 from public.create_reservation('MEDIANO', 'ARS') \gset
select id as p1, amount as p1_amount from public.payments where reservation_id = :'r1' \gset
select public.attach_receipt(:'p1', :'ana' || '/c.pdf', 'c.pdf', 'application/pdf', 10);
reset role;
select set_config('request.jwt.claim.sub', :'admin', false);
set role authenticated;
select tests.expect_error(format('select public.admin_review_payment(%L, true, null, %s)', :'p1', :'p1_amount'::numeric - 1), '22023',
  '1. no se aprueba un pago con 1 peso menos que lo exigido');
select tests.expect_error(format('select public.admin_review_payment(%L, true)', :'p1'), '22023',
  '1. no se aprueba un pago sin registrar el importe recibido');
select tests.ok((select status = 'en_revision' and reviewed_at is null from public.payments where id = :'p1'), '1. el pago sigue en revisión tras los intentos fallidos');
select public.admin_review_payment(:'p1', true, 'Monto exacto', :'p1_amount');
select tests.ok((select status = 'aprobado' and received_amount = amount from public.payments where id = :'p1'), '1. se aprueba con el importe exacto');
reset role;

-- ═══ 8. Dirección de envío sólo con el pago aprobado ═══
select set_config('request.jwt.claim.sub', :'ana', false);
set role authenticated;
select tests.ok((select count(*) from public.settings where key = 'shipping') = 0, '8. el cliente no lee la dirección de envío desde la configuración');
select tests.ok(public.get_shipping_info(:'r1') ->> 'addressLine' is not null, '8. con el pago aprobado el cliente recibe dirección e instrucciones');
select tests.ok(jsonb_array_length(public.get_shipping_info(:'r1') -> 'instructions') >= 3, '8. las instrucciones de compra vienen incluidas');
select id as r_unpaid from public.create_reservation('CHICO', 'CLP') \gset
select tests.expect_error(format('select public.get_shipping_info(%L)', :'r_unpaid'), '55000', '8. sin pago aprobado no se muestra la dirección');
reset role;
select set_config('request.jwt.claim.sub', :'bruno', false);
set role authenticated;
select tests.expect_error(format('select public.get_shipping_info(%L)', :'r1'), '42501', '8. otro cliente no obtiene la dirección de una reserva ajena');
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select tests.expect_error(format('select public.get_shipping_info(%L)', :'r1'), '42501', '8. un visitante no obtiene la dirección');
select tests.ok((select count(*) from public.settings where key = 'shipping') = 0, '8. un visitante no lee la dirección de envío');
reset role;

-- ═══ 3. Factura o comprobante de compra obligatorio ═══
select set_config('request.jwt.claim.sub', :'ana', false);
set role authenticated;
select tests.expect_error(format('select public.register_purchase(%L, %L, %L, null, %L, 100, %L)', :'r1', 'Falabella', 'F-1', 'Campera', 'CLP'), '22023',
  '3. no se registra la compra sin factura');
select public.register_purchase(:'r1', 'Falabella', 'F-1', 'T-1', 'Campera', 100, 'CLP', :'ana' || '/factura.pdf', 'factura.pdf');
select tests.ok((select invoice_path is not null from public.purchases where reservation_id = :'r1'), '3. compra registrada con factura');
select public.register_purchase(:'r1', 'Falabella', 'F-1', 'T-2', 'Campera azul', 100, 'CLP');
select tests.ok((select invoice_path = :'ana' || '/factura.pdf' and tracking_number = 'T-2' from public.purchases where reservation_id = :'r1'),
  '3. al editar la compra se conserva la factura ya cargada');
reset role;

-- ═══ 4. Foto exterior y ubicación obligatorias (con excepción justificada) ═══
select set_config('request.jwt.claim.sub', :'admin', false);
set role authenticated;
select tests.expect_error(format('select public.admin_receive_package(%L, 5, 40, 30, 30, %L)', :'r1', :'loc'), '22023',
  '4. no se admite un paquete sin foto ni justificación');
select tests.expect_error(format('select public.admin_receive_package(%L, 5, 40, 30, 30, null, null, null, null, %L)', :'r1', :'ana' || '/f.jpg'), '22023',
  '4. no se admite un paquete sin ubicación ni justificación');
select tests.expect_error(format('select public.admin_receive_package(%L, 5, 40, 30, 30, %L, null, null, null, null, %L)', :'r1', :'loc', 'corta'), '22023',
  '4. una justificación de menos de 10 caracteres no alcanza');
select tests.expect_error(format('select public.admin_receive_package(%L, 5, 40, 30, 30, %L, null, null, null, %L)', :'r1', :'loc', :'bruno' || '/f.jpg'), '42501',
  '4. la foto tiene que estar en la carpeta del cliente dueño');
select id as k1, photo_exception as k1_pe from public.admin_receive_package(:'r1', 5, 40, 30, 30, :'loc', 'edi 777', null, null, null,
  'Cámara de bodega sin batería, se carga mañana') \gset
select tests.ok(:'k1_pe' like 'Cámara%', '4. admitido sin foto con excepción justificada registrada');
select tests.ok((select count(*) from public.audit_logs where action = 'package.receive' and entity_id = :'k1' and details ->> 'photoException' is not null) = 1,
  '4. la excepción queda en la auditoría');
select public.admin_set_package_photo(:'k1', :'ana' || '/foto-tarde.jpg');
select tests.ok((select photo_path is not null and photo_exception is null from public.packages where id = :'k1'), '4. al cargar la foto después se cierra la excepción');
-- Un paquete rechazado (excede límites) se registra sin exigir foto ni ubicación.
select tests.ok((select storage_status from public.admin_receive_package(tests.paid_reservation('CHICO'), 26, 10, 10, 10)) = 'rechazado',
  '4. un paquete rechazado se registra sin exigir foto ni ubicación');
reset role;

-- ═══ 7. EdiPro sin duplicados ═══
select set_config('request.jwt.claim.sub', :'admin', false);
set role authenticated;
select tests.ok((select edipro_id from public.packages where id = :'k1') = 'EDI777', '7. el EdiPro se guarda normalizado (sin espacios, mayúsculas)');
select tests.expect_error(format('select public.admin_receive_package(%L, 2, 20, 20, 20, %L, %L, null, null, %L)', tests.paid_reservation('CHICO'), :'loc', 'edi777', :'ana' || '/f.jpg'), '23505',
  '7. no se repite un EdiPro entre paquetes (aunque cambie mayúsculas)');
select tests.expect_error(format('select public.admin_receive_package(%L, 2, 20, 20, 20, %L, %L, null, null, %L)', tests.paid_reservation('CHICO'), :'loc', '$$', :'ana' || '/f.jpg'), '22023',
  '7. formato de EdiPro inválido rechazado');
reset role;

-- ═══ 7. Paquetes recibidos sin registro previo ═══
select set_config('request.jwt.claim.sub', :'admin', false);
set role authenticated;
select id as u1, code as u1_code from public.admin_register_unregistered('ANA GARCIA', 2, 20, 20, 20, 'EDI-SR-1', 'TRK-X', 'Paris', 'Caja chica',
  null, :'loc', null, 'sin-registro/foto.jpg') \gset
select tests.ok(:'u1_code' like 'SRG-%', '7. paquete sin registro ingresado con código SRG');
select tests.expect_error(format('select public.admin_register_unregistered(%L, 1, 10, 10, 10, %L, null, null, null, null, %L, null, %L)', 'Otro', 'edi-sr-1', :'loc', 'sin-registro/x.jpg'), '23505',
  '7. un sin registro no puede repetir el EdiPro de otro pendiente');
select tests.expect_error(format('select public.admin_register_unregistered(%L, 1, 10, 10, 10, %L, null, null, null, null, %L, null, %L)', 'Otro', 'EDI777', :'loc', 'sin-registro/x.jpg'), '23505',
  '7. un sin registro no puede repetir el EdiPro de un paquete');
select tests.expect_error(format('select public.admin_register_unregistered(%L, 1, 10, 10, 10, null, null, null, null, null, %L)', 'Otro', :'loc'), '22023',
  '7. el sin registro también exige foto o justificación');
select tests.expect_error(format('select public.admin_receive_package(%L, 2, 20, 20, 20, %L, %L, null, null, %L)', tests.paid_reservation('CHICO'), :'loc', 'EDI-SR-1', :'ana' || '/f.jpg'), '23505',
  '7. un paquete no puede usar el EdiPro de un sin registro pendiente');
select tests.paid_reservation('CHICO') as r_assign \gset
select tests.expect_error(format('select public.admin_assign_unregistered(%L, %L)', :'u1', :'r_assign'), '22023',
  '7. al asignar hace falta la copia de la foto en la carpeta del cliente');
select id as k_assigned, edipro_id as k_assigned_edi from public.admin_assign_unregistered(:'u1', :'r_assign', :'ana' || '/sr-foto.jpg') \gset
select tests.ok(:'k_assigned_edi' = 'EDI-SR-1', '7. al asignar, el paquete conserva el EdiPro del sin registro');
select tests.ok((select status = 'asignado' and package_id = :'k_assigned' from public.unregistered_packages where id = :'u1'), '7. el sin registro queda asignado y vinculado');
select tests.ok((select status from public.reservations where id = :'r_assign') = 'paquete_recibido', '7. la reserva pasa a paquete recibido');
select tests.expect_error(format('select public.admin_close_unregistered(%L, %L, %L)', :'u1', 'devuelto', 'Se devolvió al courier'), '55000',
  '7. un sin registro resuelto no se puede volver a cerrar');
select id as u2 from public.admin_register_unregistered('DESCONOCIDO', 1, 10, 10, 10, null, null, null, null, null, null, null, null,
  'Paquete mojado, no se fotografía', 'Queda en recepción hasta devolverlo') \gset
select tests.expect_error(format('select public.admin_close_unregistered(%L, %L, %L)', :'u2', 'devuelto', 'corto'), '22023',
  '7. cerrar un sin registro exige detallar la resolución');
select public.admin_close_unregistered(:'u2', 'devuelto', 'Devuelto al courier con guía 123');
select tests.ok((select status from public.unregistered_packages where id = :'u2') = 'devuelto', '7. sin registro devuelto con motivo');
reset role;
select set_config('request.jwt.claim.sub', :'ana', false);
set role authenticated;
select tests.ok((select count(*) from public.unregistered_packages) = 0, '7. los clientes no ven paquetes sin registro');
select tests.expect_error(format('select public.admin_register_unregistered(%L, 1, 10, 10, 10)', 'X'), '42501', '7. un cliente no puede registrar sin registro');
reset role;

-- ═══ 6. Capacidad de bodega y de ubicación ═══
select set_config('request.jwt.claim.sub', :'admin', false);
set role authenticated;
select tests.expect_error(format('select public.admin_receive_package(%L, 2, 40, 30, 30, %L, null, null, null, %L)', tests.paid_reservation('MEDIANO'), :'loc_small', :'ana' || '/f.jpg'), '55000',
  '6. no se ubica un paquete de 36 L en una ubicación de 30 L');
select tests.expect_error(format('select public.admin_move_package(%L, %L)', :'k1', :'loc_small'), '55000',
  '6. no se mueve un paquete a una ubicación sin lugar');
reset role;
select stored_liters + reserved_liters as committed from public.warehouse_usage() \gset
update public.settings set value = jsonb_build_object('capacityLiters', :'committed'::numeric + 25) where key = 'warehouse';
select set_config('request.jwt.claim.sub', :'ana', false);
set role authenticated;
select tests.ok((select count(*) from public.create_reservation('CHICO', 'CLP')) = 1, '6. con 25 L libres se puede reservar un Chico (20 L)');
select tests.expect_error('select public.create_reservation(''CHICO'', ''CLP'')', '55000',
  '6. sin lugar (5 L libres) no se puede reservar: cuentan paquetes guardados + reservas activas');
reset role;
select tests.ok(public.reserve_liters('GRANDE', public.tariff_snapshot()) = 296.3, '6. una reserva Grande compromete 296,3 L (máximo de los límites generales)');
update public.settings set value = '{"capacityLiters": 6000}' where key = 'warehouse';

-- ═══ 2. Retiro en el mismo día con hora de Santiago ═══
-- Franjas de prueba para hoy: una ya pasada (00:00-00:01) y una futura (23:58-23:59).
update public.settings set value = (
  select jsonb_agg(case when (e ->> 'weekday')::int = extract(dow from (now() at time zone 'America/Santiago'))::int
                        then jsonb_set(e, '{slots}', (e -> 'slots') || '["00:00-00:01","23:58-23:59"]') else e end)
  from jsonb_array_elements(value) e) where key = 'pickup_hours';
select set_config('request.jwt.claim.sub', :'ana', false);
set role authenticated;
select tests.expect_error(format('select public.create_pickup_request(array[%L]::uuid[], %L::date, %L)', :'k1', (now() at time zone 'America/Santiago')::date, '00:00-00:01'),
  '22023', '2. no se agenda hoy en una franja que ya pasó (hora de Santiago)');
select id as pk_today from public.create_pickup_request(array[:'k1']::uuid[], (now() at time zone 'America/Santiago')::date, '23:58-23:59') \gset
select tests.ok((select requested_date = (now() at time zone 'America/Santiago')::date from public.pickup_requests where id = :'pk_today'),
  '2. se agenda un retiro para hoy en una franja futura');
reset role;

-- ═══ 5. Sin entregas anticipadas sin reprogramación o autorización ═══
select set_config('request.jwt.claim.sub', :'admin', false);
set role authenticated;
select public.admin_confirm_pickup(:'pk_today');
select tests.expect_error(format('select public.admin_register_delivery(%L, %L, %L)', :'pk_today', 'Ana', '30111222'), '55000',
  '5. no se entrega antes del turno confirmado (23:58) sin autorización');
select tests.expect_error(format('select public.admin_register_delivery(%L, %L, %L, %L)', :'pk_today', 'Ana', '30111222', 'urgente'), '55000',
  '5. una autorización sin motivo suficiente no alcanza');
reset role;
-- Turno ya iniciado (confirmado para ayer): la entrega no es anticipada y no pide autorización.
update public.pickup_requests set confirmed_date = (now() at time zone 'America/Santiago')::date - 1 where id = :'pk_today';
set role authenticated;
select public.admin_register_delivery(:'pk_today', 'Ana Prueba', '30111222');
select tests.ok((select status = 'entregado' and early_delivery_reason is null from public.pickup_requests where id = :'pk_today'),
  '5. en horario se entrega sin autorización extra');
reset role;

\echo 'TODAS LAS PRUEBAS SQL PASARON'
