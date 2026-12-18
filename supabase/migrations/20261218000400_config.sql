-- Tu Box Chile — configuración inicial (tarifas del modelo comercial definido)
insert into public.service_categories (code, name, max_liters, max_weight_kg, price_clp, sort_order, description) values
  ('CHICO', 'Chico', 20, 5, 3000, 1, 'Hasta 20 litros y 5 kg. Ideal para ropa, calzado o electrónica chica.'),
  ('MEDIANO', 'Mediano', 80, 10, 6000, 2, 'Hasta 80 litros y 10 kg. Para cajas medianas o varias compras juntas.'),
  ('GRANDE', 'Grande', null, 25, 9000, 3, 'Más de 80 litros o más de 10 kg, hasta 25 kg.')
on conflict (code) do nothing;

insert into public.settings (key, value, visibility) values
  ('limits', '{"maxWeightKg": 25, "maxSideCm": 100, "maxSumCm": 200}', 'public'),
  ('periods', '{"periodDays": 30, "maxStorageDays": 120, "expiryNoticeDays": 5}', 'public'),
  ('exchange_rate', jsonb_build_object('arsPerClp', 1.5, 'updatedAt', now()), 'public'),
  ('pickup_hours', '[
    {"weekday":0,"enabled":true,"slots":["11:00-12:00","12:00-13:00"]},
    {"weekday":1,"enabled":true,"slots":["10:00-11:00","11:00-12:00","12:00-13:00","15:00-16:00","16:00-17:00","17:00-18:00"]},
    {"weekday":2,"enabled":true,"slots":["10:00-11:00","11:00-12:00","12:00-13:00","15:00-16:00","16:00-17:00","17:00-18:00"]},
    {"weekday":3,"enabled":true,"slots":["10:00-11:00","11:00-12:00","12:00-13:00","15:00-16:00","16:00-17:00","17:00-18:00"]},
    {"weekday":4,"enabled":true,"slots":["10:00-11:00","11:00-12:00","12:00-13:00","15:00-16:00","16:00-17:00","17:00-18:00"]},
    {"weekday":5,"enabled":true,"slots":["10:00-11:00","11:00-12:00","12:00-13:00","15:00-16:00","16:00-17:00","17:00-18:00"]},
    {"weekday":6,"enabled":true,"slots":["10:00-11:00","11:00-12:00","12:00-13:00","15:00-16:00","16:00-17:00","17:00-18:00"]}
  ]', 'public'),
  ('contact', '{"whatsapp": "56900000000", "email": "hola@ejemplo.cl", "addressLine": "Dirección exacta a confirmar al coordinar el retiro", "commune": "Las Condes", "city": "Santiago de Chile", "mapsNote": "Te enviamos la dirección exacta por WhatsApp al confirmar el retiro."}', 'public'),
  ('bank_accounts', '[
    {"currency":"CLP","bankName":"Banco de ejemplo (Chile)","accountHolder":"Tu Box Chile SpA (dato de prueba)","accountType":"Cuenta corriente","accountNumber":"00-000-00000-00","taxId":"RUT 00.000.000-0","email":"pagos@ejemplo.cl","isPlaceholder":true},
    {"currency":"ARS","bankName":"Banco de ejemplo (Argentina)","accountHolder":"Titular de prueba","accountType":"Caja de ahorro en pesos","accountNumber":"CBU 0000000000000000000000","taxId":"CUIT 00-00000000-0","alias":"TUBOX.EJEMPLO.ARS","isPlaceholder":true}
  ]', 'authenticated'),
  ('warehouse', '{"capacityLiters": 6000}', 'admin')
on conflict (key) do nothing;
