# Tareas

## Hecho (probado)
- [x] P0 Infraestructura, autenticación, esquema, RLS, Storage privado, auditoría
- [x] P0 Migraciones aplicadas en Supabase (desarrollo) y endurecidas
- [x] P0 App probada contra Supabase con cuentas ficticias
- [x] P1 Página pública, calculadora, FAQ, términos provisorios, registro e ingreso
- [x] P2 Reserva, instrucciones de transferencia, comprobante, validación de pagos (CLP/ARS)
- [x] P3 Registro de compra y recepción de paquetes con categoría automática, foto y etiqueta QR
- [x] P4 Inventario, ubicaciones y línea de tiempo
- [x] P5 Renovaciones, avisos y vencimientos (máx. 120 días)
- [x] P6 Retiros con agenda, confirmación, reprogramación, bloqueo por saldo y entrega
- [x] P7 Panel admin con indicadores
- [x] P8 Notificaciones (plantillas + cola manual de WhatsApp)
- [x] P9 Documentación

## Hecho en la fase 2
- [x] Auditoría contra el prompt maestro, casos extremos y revisión de seguridad
- [x] Clasificación exacta, validación de configuración y de fecha de recepción
- [x] Chequeo diario de vencimientos (pg_cron)
- [x] Mejoras de UX en español y celular
- [x] Demo portátil con guía sencilla (GUIA_DEMO.md)

## Pendiente
- [ ] Configurar Authentication en Supabase (URL del sitio, redirecciones, SMTP) — Oty
- [ ] Cargar datos reales: cuentas bancarias, WhatsApp, dirección, ubicaciones — Oty
- [ ] Revisión legal de términos y privacidad — Oty
- [ ] Generar tipos TypeScript desde Supabase y reemplazar `Row = any` en el adaptador
- [ ] Code splitting del bundle (aviso de tamaño de Vite)
