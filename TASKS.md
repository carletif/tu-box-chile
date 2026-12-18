# Tareas

## Hecho (probado)
- [x] P0 Infraestructura, autenticación, esquema, RLS, Storage privado, auditoría
- [x] P0 Migraciones aplicadas en Supabase (desarrollo) y endurecidas
- [x] P1 Página pública, calculadora, FAQ, términos provisorios, registro e ingreso
- [x] P2 Reserva, instrucciones de transferencia, comprobante, validación de pagos (CLP/ARS)
- [x] P3 Registro de compra y recepción de paquetes con categoría automática, foto y etiqueta QR
- [x] P4 Inventario, ubicaciones y línea de tiempo
- [x] P5 Renovaciones, avisos y vencimientos (máx. 120 días)
- [x] P6 Retiros con agenda, confirmación, reprogramación, bloqueo por saldo y entrega
- [x] P7 Panel admin con indicadores
- [x] P8 Notificaciones (plantillas + cola manual de WhatsApp)
- [x] P9 Documentación

## Pendiente
- [ ] Probar la app contra Supabase cuando la red del entorno permita el host (`npm run test:supabase`)
- [ ] Configurar Authentication en Supabase (URL del sitio, redirecciones, SMTP) — Oty
- [ ] Cargar datos reales: cuentas bancarias, WhatsApp, dirección, ubicaciones — Oty
- [ ] Revisión legal de términos y privacidad — Oty
- [ ] Generar tipos TypeScript desde Supabase y reemplazar `Row = any` en el adaptador
- [ ] Tarea programada para `admin_run_expiry_check` (pg_cron) en vez de ejecutarla a mano
- [ ] Code splitting del bundle (aviso de tamaño de Vite)
