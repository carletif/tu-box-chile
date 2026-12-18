# Base de datos (Supabase / PostgreSQL)

Migraciones en `supabase/migrations/` (aplicar en orden):

| Archivo | Contenido |
|---|---|
| `…0100_schema.sql` | Tablas, restricciones, índices, `pgcrypto` en el esquema `extensions` |
| `…0200_functions.sql` | Lógica de negocio en funciones (RPC `SECURITY DEFINER`), triggers de perfil y auditoría |
| `…0300_rls_storage.sql` | Permisos mínimos, RLS en todas las tablas, buckets privados y políticas de Storage |
| `…0400_config.sql` | Categorías con las tarifas oficiales y configuración inicial (datos bancarios de prueba) |
| `…0500_hardening.sql` | `search_path` fijo en funciones auxiliares, `is_admin()` sin acceso anónimo |
| `…0600_classify_exact.sql` | Clasificación con volumen exacto y por tamaño de categoría |
| `…0700_received_at_check.sql` | La fecha de recepción no puede ser futura ni anterior a la reserva |
| `…0800_expiry_cron.sql` | Activa pg_cron y crea el job de vencimientos (reemplazado por la 1000); se omite si pg_cron no existe |
| `…0900_rls_initplan.sql` | Rendimiento: las políticas evalúan `auth.uid()` una vez por consulta; mismas reglas de acceso. Reversión en `supabase/rollback/` |
| `…1000_expiry_cron_santiago.sql` | El chequeo de vencimientos corre a las 9:00 hora de Santiago (America/Santiago), también con cambio de horario |

## Tablas

| Tabla | Para qué |
|---|---|
| `profiles` | Perfil 1:1 con `auth.users`; `role` = `customer` \| `admin` (siempre `customer` al registrarse) |
| `customer_addresses` | Direcciones del cliente |
| `service_categories` | Chico / Mediano / Grande, límites y precio CLP |
| `settings` | Clave/valor JSON con visibilidad `public` / `authenticated` / `admin` |
| `storage_locations` | Ubicaciones del depósito (zona, capacidad en litros) |
| `reservations` | Reserva (código `TBX-…`), categoría contratada, **foto de la tarifa** (`tariff_snapshot`) congelada |
| `purchases` | Compra registrada por el cliente (tienda, pedido, tracking, factura) |
| `packages` | Bulto recibido: medidas, peso, volumen, categoría real, foto, ubicación, estado. Índice único parcial: una reserva tiene a lo sumo un paquete no rechazado |
| `storage_periods` | Períodos de 30 días (n+1 empieza donde termina n), pagado o no |
| `payments` | Pagos por concepto: `reserva`, `renovacion`, `diferencia_categoria`; moneda, monto, tipo de cambio |
| `payment_receipts` | Comprobantes subidos (ruta en Storage privado) |
| `pickup_requests` / `pickup_request_packages` | Solicitudes de retiro y sus paquetes |
| `notifications` | Cola de avisos (plantilla + payload, clave de deduplicación), sin envío real |
| `package_events` | Línea de tiempo del paquete |
| `audit_logs` | Auditoría (antes/después) de acciones relevantes |

## Funciones RPC (cliente)
`create_reservation`, `cancel_reservation`, `change_payment_currency`, `attach_receipt`, `register_purchase`, `mark_in_transit`, `request_renewal`, `create_pickup_request`, `cancel_pickup_request`, `package_block_reasons`.

## Funciones RPC (administración; verifican el rol con `require_admin()`)
`admin_review_payment`, `admin_receive_package`, `admin_move_package`, `admin_confirm_pickup`, `admin_reject_pickup`, `admin_register_delivery`, `admin_run_expiry_check`, `admin_set_notification_status`.

## Funciones puras (calculadora pública)
`classify_package`, `convert_from_clp` (ARS redondeado hacia arriba).

## Storage
Buckets **privados** `receipts`, `invoices`, `package-photos` (≤10 MB; JPG/PNG/WebP y PDF salvo fotos). Rutas `<customer_id>/<uuid>.<ext>`; el cliente sólo sube y lee en su carpeta; el admin lee todo y sube fotos. Acceso por URL firmada temporal.

## Estado en el proyecto de desarrollo
Proyecto "Tu Box Chile" (`jembijrsjnszfehxmrjx`): las 10 migraciones están aplicadas (18-dic-2026), con el job `tubox-expiry-check` activo en pg_cron (corre cada hora y actúa sólo a las 9:00 de Santiago). 16 tablas con RLS, 3 buckets privados, 4 políticas de Storage, 3 categorías y 7 claves de configuración. Cuentas ficticias de prueba: `admin@tubox.test`, `ana@tubox.test`, `bruno@tubox.test` (contraseña sólo en `.env.local` local, no versionada).

## Migración 1100 (auditoría, 18-dic)
- Columnas nuevas: `packages.photo_exception`, `packages.location_exception`, `pickup_requests.early_delivery_reason`, `pickup_requests.early_delivery_by`.
- Tabla `unregistered_packages` (código SRG-…, foto o justificación obligatoria, estado pendiente/asignado/devuelto/descartado).
- EdiPro normalizado y único (índices parciales + trigger `check_edipro`).
- Funciones: `reserve_liters`, `warehouse_usage`, `location_used_liters`, `check_placement`, `check_warehouse_room`, `get_shipping_info`,
  `admin_set_package_photo`, `admin_register_unregistered`, `admin_assign_unregistered`, `admin_close_unregistered`; redefinidas
  `create_reservation`, `admin_review_payment`, `register_purchase`, `validate_pickup_slot`, `admin_confirm_pickup`,
  `admin_register_delivery`, `admin_receive_package`, `admin_move_package`.
- Configuración `shipping` (visibilidad admin) con datos de prueba.
