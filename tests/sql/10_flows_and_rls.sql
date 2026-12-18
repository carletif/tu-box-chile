-- Pruebas de flujo y de seguridad (RLS) sobre Postgres local.
-- Se ejecuta con: npm run test:sql
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = notice;

-- ── utilidades de prueba ──
create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.expect_error(p_sql text, p_code text, p_label text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate <> p_code then
      raise exception 'FALLO %: esperaba % y obtuve % (%)', p_label, p_code, sqlstate, sqlerrm;
    end if;
    raise notice 'OK  %  [% %]', p_label, sqlstate, sqlerrm;
    return;
  end;
  raise exception 'FALLO %: la sentencia debía fallar con %', p_label, p_code;
end $$;
create function tests.ok(p_cond boolean, p_label text) returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'FALLO %', p_label; end if;
  raise notice 'OK  %', p_label;
end $$;
grant execute on all functions in schema tests to anon, authenticated;

-- ── usuarios ficticios ──
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@tubox.test', '{"first_name":"Admin","last_name":"Tu Box","phone":"+56900000000","whatsapp":"+56900000000","country":"Chile","city":"Santiago"}'),
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.com', '{"first_name":"Ana","last_name":"Prueba","phone":"+5492615550000","whatsapp":"+5492615550000","country":"Argentina","city":"Mendoza","role":"admin"}'),
  ('00000000-0000-0000-0000-0000000000c2', 'bruno@test.com', '{"first_name":"Bruno","last_name":"Prueba","phone":"+5492615550001","whatsapp":"+5492615550001","country":"Argentina","city":"Mendoza"}');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a1';
insert into public.storage_locations (code, zone, capacity_liters) values ('A-01', 'A', 500);
select id as loc from public.storage_locations where code = 'A-01' \gset

select tests.ok((select role from public.profiles where email = 'ana@test.com') = 'customer',
  'registro: el perfil se crea como customer aunque los metadatos pidan admin');

-- ── Ana reserva un paquete chico en ARS ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
select id as res, code as res_code from public.create_reservation('CHICO', 'ARS') \gset
select tests.ok((select status from public.reservations where id = :'res') = 'pago_pendiente', 'reserva chica creada en pago_pendiente');
select id as pay from public.payments where reservation_id = :'res' \gset
select tests.ok((select amount = 4500 and amount_clp = 3000 and exchange_rate = 1.5 from public.payments where id = :'pay'),
  'importe ARS calculado con tipo de cambio (3000 CLP x 1,5 = 4500 ARS)');
select tests.expect_error(format('select public.attach_receipt(%L, %L, %L, %L, 100)', :'pay', '00000000-0000-0000-0000-0000000000c2/x.pdf', 'x.pdf', 'application/pdf'),
  '42501', 'no se puede adjuntar un archivo de la carpeta de otro cliente');
select public.attach_receipt(:'pay', '00000000-0000-0000-0000-0000000000c1/comprobante.pdf', 'comprobante.pdf', 'application/pdf', 2048);
select tests.ok((select status from public.payments where id = :'pay') = 'en_revision', 'comprobante cargado: pago en revisión');
select tests.expect_error(format('select public.register_purchase(%L, %L, %L, null, %L, 100, %L)', :'res', 'Falabella', '1', 'x', 'CLP'),
  '55000', 'no se registra la compra antes de aprobar el pago');

-- ── Ana no puede hacer tareas de administración ──
select tests.expect_error(format('select public.admin_review_payment(%L, true)', :'pay'), '42501', 'cliente no puede aprobar pagos');
select tests.expect_error(format('select public.admin_receive_package(%L, 1, 10, 10, 10)', :'res'), '42501', 'cliente no puede recibir paquetes');
select tests.expect_error('select public.admin_run_expiry_check()', '42501', 'cliente no puede correr el control de vencimientos');
select tests.expect_error('update public.profiles set role = ''admin'' where id = auth.uid()', '42501', 'cliente no puede cambiarse el rol');
select tests.expect_error('select public.set_reservation_status(gen_random_uuid(), ''finalizada'', ''x'')', '42501',
  'funciones internas no son ejecutables por clientes');
select tests.expect_error('insert into public.payments (customer_id, reservation_id, concept, amount_clp, currency, amount, exchange_rate) values (auth.uid(), gen_random_uuid(), ''reserva'', 1, ''CLP'', 1, 1)',
  '42501', 'cliente no puede insertar pagos directamente');
update public.service_categories set price_clp = 1 where code = 'CHICO';
select tests.ok((select price_clp from public.service_categories where code = 'CHICO') = 3000, 'cliente no puede cambiar tarifas (RLS filtra el update)');
select tests.ok((select count(*) from public.audit_logs) = 0, 'cliente no ve la auditoría');
select tests.ok((select count(*) from public.settings where key = 'bank_accounts') = 1, 'cliente con sesión ve los datos bancarios');
select tests.ok((select count(*) from public.settings where key = 'warehouse') = 0, 'cliente no ve configuración interna');
reset role;

-- ── Admin aprueba ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
set role authenticated;
select public.admin_review_payment(:'pay', true, 'OK', 4500);
select tests.ok((select status from public.reservations where id = :'res') = 'pago_aprobado', 'admin aprueba: reserva en pago_aprobado');
select tests.ok((select count(*) from public.notifications where type = 'pago_aprobado') = 1, 'notificación de pago aprobado en cola');
reset role;

-- ── Ana registra la compra ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
select public.register_purchase(:'res', 'Paris.cl', 'PA-123', 'TRK-1', 'Zapatillas', 45990, 'CLP', '00000000-0000-0000-0000-0000000000c1/factura.pdf', 'factura.pdf', '2026-12-20');
select public.mark_in_transit(:'res');
select tests.ok((select status from public.reservations where id = :'res') = 'paquete_en_camino', 'compra registrada y paquete en camino');
reset role;

-- ── Bruno intenta acceder a datos de Ana ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
set role authenticated;
select tests.ok((select count(*) from public.reservations) = 0, 'otro cliente no ve reservas ajenas');
select tests.ok((select count(*) from public.payments) = 0, 'otro cliente no ve pagos ajenos');
select tests.ok((select count(*) from public.purchases) = 0, 'otro cliente no ve compras ajenas');
select tests.ok((select count(*) from public.profiles) = 1, 'otro cliente sólo ve su propio perfil');
select tests.expect_error(format('select public.attach_receipt(%L, %L, %L, %L, 100)', :'pay', '00000000-0000-0000-0000-0000000000c2/x.pdf', 'x.pdf', 'application/pdf'),
  '42501', 'otro cliente no puede cargar comprobantes en un pago ajeno');
select tests.expect_error(format('select public.cancel_reservation(%L)', :'res'), '42501', 'otro cliente no puede cancelar reservas ajenas');
update public.profiles set city = 'Hackeado' where email = 'ana@test.com';
reset role;
select tests.ok((select city from public.profiles where email = 'ana@test.com') = 'Mendoza', 'otro cliente no puede editar perfiles ajenos');

-- ── Storage: carpetas por cliente ──
set role authenticated;
select tests.expect_error('insert into storage.objects (bucket_id, name) values (''receipts'', ''00000000-0000-0000-0000-0000000000c1/robo.pdf'')',
  '42501', 'no se puede subir a la carpeta de otro cliente');
insert into storage.objects (bucket_id, name) values ('receipts', '00000000-0000-0000-0000-0000000000c2/propio.pdf');
select tests.expect_error('insert into storage.objects (bucket_id, name) values (''package-photos'', ''00000000-0000-0000-0000-0000000000c2/foto.jpg'')',
  '42501', 'un cliente no puede subir fotos de paquetes');
reset role;
insert into storage.objects (bucket_id, name) values ('receipts', '00000000-0000-0000-0000-0000000000c1/comprobante.pdf');
set role authenticated;
select tests.ok((select count(*) from storage.objects) = 1, 'cada cliente sólo ve sus archivos');
reset role;

-- ── Anónimo ──
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select tests.ok((select count(*) from public.service_categories) = 3, 'visitante ve tarifas');
select tests.ok((select count(*) from public.settings where key = 'bank_accounts') = 0, 'visitante no ve datos bancarios');
select tests.expect_error('select count(*) from public.reservations', '42501', 'visitante no accede a reservas');
select tests.expect_error('select public.create_reservation(''CHICO'', ''CLP'')', '42501', 'visitante no puede reservar');
reset role;

-- ── Recepción: paquete que supera la categoría contratada ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
set role authenticated;
select id as pkg_bad, storage_status as st_bad from public.admin_receive_package(:'res', 30, 120, 50, 50, :'loc') \gset
select tests.ok(:'st_bad' = 'rechazado', 'paquete que supera los límites generales queda rechazado');
select tests.ok((select cardinality(rejection_reasons) = 3 and location_id is null from public.packages where id = :'pkg_bad'), 'motivos de rechazo registrados y sin ubicación');
select id as pkg, actual_category as cat, volume_liters as vol from public.admin_receive_package(:'res', 12, 50, 40, 30, :'loc', 'EDI-1', 'Caja con golpe leve', null, '00000000-0000-0000-0000-0000000000c1/foto.jpg') \gset
select tests.ok(:'cat' = 'GRANDE' and :'vol'::numeric = 60, 'categoría real calculada: GRANDE (12 kg, 60 L)');
select tests.ok((select amount_clp = 6000 and amount = 9000 and status = 'pendiente' from public.payments where package_id = :'pkg' and concept = 'diferencia_categoria'),
  'diferencia CHICO→GRANDE: 6000 CLP (9000 ARS) pendiente');
select tests.expect_error(format('select public.admin_receive_package(%L, 1, 10, 10, 10)', :'res'), '55000', 'no se recibe un segundo paquete para la misma reserva');
select tests.ok((select count(*) from public.storage_periods where package_id = :'pkg' and status = 'pagado' and number = 1) = 1, 'período 1 pagado desde la recepción');
reset role;

-- ── Retiro bloqueado por saldo ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
select tests.expect_error(format('select public.create_pickup_request(array[%L]::uuid[], %L::date, %L)', :'pkg', ((now() at time zone 'America/Santiago')::date - 1), '11:00-12:00'),
  '22023', 'no se agenda retiro para un día pasado');
select id as pk from public.create_pickup_request(array[:'pkg']::uuid[], ((now() at time zone 'America/Santiago')::date + 2), '11:00-12:00', 'Paso con mi hermana') \gset
select tests.expect_error(format('select public.create_pickup_request(array[%L]::uuid[], %L::date, %L)', :'pkg', ((now() at time zone 'America/Santiago')::date + 3), '11:00-12:00'),
  '55000', 'no se duplica una solicitud de retiro en curso');
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
set role authenticated;
select public.admin_confirm_pickup(:'pk');
select tests.expect_error(format('select public.admin_register_delivery(%L, %L, %L)', :'pk', 'Ana', '30111222'), '55000', 'bloqueo de entrega con diferencia pendiente');
reset role;
-- Ana paga la diferencia
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
select id as dif from public.payments where package_id = :'pkg' and concept = 'diferencia_categoria' \gset
select public.attach_receipt(:'dif', '00000000-0000-0000-0000-0000000000c1/dif.pdf', 'dif.pdf', 'application/pdf', 2048);
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
set role authenticated;
select public.admin_review_payment(:'dif', true, null, 9000);

-- ── Vencimiento y renovación después de 30 días ──
reset role;
update public.storage_periods set starts_at = starts_at - interval '31 days', ends_at = ends_at - interval '31 days' where package_id = :'pkg';
set role authenticated;
select tests.ok(public.admin_run_expiry_check() = 1, 'control de vencimientos genera aviso de renovación');
select tests.ok(public.admin_run_expiry_check() = 0, 'control de vencimientos es idempotente');
select tests.expect_error(format('select public.admin_register_delivery(%L, %L, %L)', :'pk', 'Ana', '30111222'), '55000', 'bloqueo de entrega con almacenamiento vencido');
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
select id as ren, amount_clp as ren_clp from public.request_renewal(:'pkg', 'CLP') \gset
select tests.ok(:'ren_clp'::int = 9000, 'renovación cobrada según categoría real (GRANDE 9000 CLP) de la tarifa congelada');
select tests.expect_error(format('select public.request_renewal(%L, %L)', :'pkg', 'CLP'), '55000', 'no se duplica una renovación pendiente');
select public.attach_receipt(:'ren', '00000000-0000-0000-0000-0000000000c1/ren.pdf', 'ren.pdf', 'application/pdf', 2048);
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
set role authenticated;
select public.admin_review_payment(:'ren', true, null, 9000);
select tests.ok((select count(*) from public.storage_periods where package_id = :'pkg' and status = 'pagado') = 2, 'renovación aprobada: 2 períodos pagados');
select tests.ok((select p2.starts_at = p1.ends_at from public.storage_periods p1, public.storage_periods p2
  where p1.package_id = :'pkg' and p2.package_id = :'pkg' and p1.number = 1 and p2.number = 2), 'el período 2 empieza donde terminó el 1');
select tests.ok(cardinality(public.package_block_reasons(:'pkg')) = 0, 'sin saldos pendientes');

-- ── Entrega ──
select tests.expect_error(format('select public.admin_register_delivery(%L, %L, %L)', :'pk', 'Ana Prueba', '30111222'), '55000',
  'entrega anticipada (turno en 2 días) bloqueada sin autorización');
select public.admin_register_delivery(:'pk', 'Ana Prueba', '30111222', 'Viaja antes de lo previsto, autorizado por la encargada');
select tests.ok((select early_delivery_reason is not null and early_delivery_by is not null from public.pickup_requests where id = :'pk'),
  'entrega anticipada con autorización registrada (motivo y responsable)');
select tests.ok((select storage_status from public.packages where id = :'pkg') = 'entregado', 'paquete entregado');
select tests.ok((select status from public.reservations where id = :'res') = 'finalizada', 'reserva finalizada');
select tests.ok((select count(*) from public.package_events where reservation_id = :'res') >= 10, 'historial de movimientos registrado');
select tests.ok((select count(distinct action) from public.audit_logs) >= 8, 'auditoría registra las acciones');

-- ── Tarifas no retroactivas ──
update public.service_categories set price_clp = 4000 where code = 'CHICO';
select tests.ok((select price_clp from public.reservations where id = :'res') = 3000, 'cambio de tarifa no modifica reservas existentes');
select tests.ok((select count(*) from public.audit_logs where entity = 'service_categories' and action = 'update' and details -> 'before' ->> 'price_clp' = '3000') = 1, 'cambio de tarifa auditado con valor anterior');
reset role;

-- ── Máximo 120 días ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
select id as res2 from public.create_reservation('MEDIANO', 'CLP') \gset
select tests.ok((select price_clp from public.reservations where id = :'res2') = 6000, 'nueva reserva usa la tarifa vigente');
select id as pay2 from public.payments where reservation_id = :'res2' \gset
select public.attach_receipt(:'pay2', '00000000-0000-0000-0000-0000000000c1/c2.pdf', 'c2.pdf', 'application/pdf', 10);
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
set role authenticated;
select public.admin_review_payment(:'pay2', true, null, 6000);
select id as pkg2 from public.admin_receive_package(:'res2', 3, 30, 30, 30, :'loc', null, null, null, '00000000-0000-0000-0000-0000000000c1/foto2.jpg') \gset
reset role;
do $$
declare v_pay uuid; v_pkg uuid;
begin
  select id into v_pkg from public.packages where storage_status = 'en_almacenamiento';
  for i in 1..3 loop
    perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
    select id into v_pay from public.request_renewal(v_pkg, 'CLP');
    perform public.attach_receipt(v_pay, '00000000-0000-0000-0000-0000000000c1/r.pdf', 'r.pdf', 'application/pdf', 10);
    perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
    perform public.admin_review_payment(v_pay, true, null, (select amount from public.payments where id = v_pay));
  end loop;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
set role authenticated;
select tests.ok((select count(*) from public.storage_periods where package_id = :'pkg2') = 4, '4 períodos = 120 días');
select tests.expect_error(format('select public.request_renewal(%L, %L)', :'pkg2', 'CLP'), '55000', 'no se supera el máximo de 120 días');
reset role;

-- ── clasificación: casos límite ──
select tests.ok((select category from public.classify_package(1, 27.1, 27.1, 27.24, (select jsonb_build_object('categories', jsonb_agg(jsonb_build_object('code', code, 'maxWeightKg', max_weight_kg, 'maxLiters', max_liters, 'priceClp', price_clp))) from public.service_categories), '{"maxWeightKg":25,"maxSideCm":100,"maxSumCm":200}')) = 'MEDIANO', 'clasificación: 20,0046 L no entra en Chico');
select tests.ok((select category from public.classify_package(1, 20, 20, 50, (select jsonb_build_object('categories', jsonb_agg(jsonb_build_object('code', code, 'maxWeightKg', max_weight_kg, 'maxLiters', max_liters, 'priceClp', price_clp))) from public.service_categories), '{"maxWeightKg":25,"maxSideCm":100,"maxSumCm":200}')) = 'CHICO', 'clasificación: exactamente 20 L es Chico');
select tests.ok((select cardinality(violations) from public.classify_package(null, 20, 20, 50, '{"categories":[]}', '{"maxWeightKg":25,"maxSideCm":100,"maxSumCm":200}')) = 1, 'clasificación: peso nulo se rechaza');

\echo 'PRUEBAS SQL DE FLUJO Y RLS: OK'
