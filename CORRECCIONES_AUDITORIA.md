# Correcciones de la auditoría independiente (18-dic-2026)

Se corrigieron los 9 puntos en la demo (modo local) y en la aplicación conectada a Supabase (migración
`supabase/migrations/20261218001100_audit_fixes.sql` + `SupabaseApi`). Las tarifas (Chico $3.000,
Mediano $6.000, Grande $9.000 CLP por 30 días) y las condiciones comerciales no cambiaron. Nada se publicó en producción.

| # | Corrección | Cómo quedó | Dónde se controla |
|---|---|---|---|
| 1 | Pagos con importe menor | Para aprobar hay que registrar el importe recibido; si es menor al exigido, "Aprobar" se desactiva y se muestra cuánto falta. El backend lo rechaza igual. | UI de Pagos, `DemoApi.reviewPayment`, RPC `admin_review_payment` |
| 2 | Retiros el mismo día | Se puede pedir para hoy cualquier franja que todavía no empezó (hora de Santiago). Administración puede usar la franja en curso al confirmar o reprogramar. | `domain/operations.ts`, `validate_pickup_slot` |
| 3 | Factura obligatoria | Sin factura o comprobante no se registra la compra; al editar se conserva la ya cargada. | Mi Box, `register_purchase` |
| 4 | Foto y ubicación | Un paquete admitido exige foto exterior y ubicación. Si falta alguna, hace falta una justificación (mín. 10 caracteres) que queda registrada y visible; al cargar la foto o asignar ubicación después, la excepción se cierra. Los paquetes rechazados no lo exigen. | Recepción, `admin_receive_package`, `admin_set_package_photo`, `admin_move_package` |
| 5 | Entregas anticipadas | Antes del inicio del turno confirmado no se entrega, salvo que se reprograme o se registre la autorización con motivo. Queda el admin que autorizó, en auditoría e historial. | Retiros, `admin_register_delivery` |
| 6 | Capacidad de bodega | Capacidad comprometida = paquetes almacenados + sin registro pendientes + reservas activas sin paquete (cada una por el máximo de su categoría; Grande = 296,3 L). Se controla al reservar, al recibir (bodega y ubicación) y al mover. El dashboard la muestra. | `create_reservation`, `check_warehouse_room`, `check_placement` |
| 7 | EdiPro y paquetes sin registro | EdiPro normalizado (mayúsculas, sin espacios), con formato válido y único entre paquetes y sin registro (índices únicos + trigger). Nueva sección **Recepción → Paquetes sin registro**: se registra con foto y ubicación (código SRG-…), se sugieren coincidencias (seguimiento, nombre o código en la etiqueta, tienda) y se asigna a una reserva pagada o se cierra como devuelto/descartado con detalle. Plazo de retención sugerido: 15 días. Sólo administración lo ve. | `AdminUnregistered.tsx`, tabla `unregistered_packages` |
| 8 | Dirección de envío | Con el pago aprobado (y hasta que llega el paquete), el cliente ve dirección, teléfono, referencia, destinatario "Nombre Apellido – código" y los pasos para comprar. Antes no se muestra; nunca es pública. Se edita en Configuración. Hoy tiene datos de prueba marcados como tales. | Detalle de reserva, RPC `get_shipping_info` |
| 9 | Texto de la portada | "Para quienes viajan de Argentina a Chile". | `Landing.tsx` |

## Pruebas
- Unitarias de reglas (`src/domain/operations.test.ts`, 13) y de la demo por cada punto (`src/services/demo/auditFixes.test.ts`, 19).
- SQL contra Postgres local (`tests/sql/20_audit_fixes.sql`, ~51 casos nuevos) más la batería anterior adaptada.
- E2E (`e2e/auditoria.spec.ts`): asignación de un paquete sin registro, recepción bloqueada sin foto/ubicación, entrega anticipada con autorización; además montos insuficientes y dirección de envío en `flujo-completo`, y el texto nuevo en `smoke`.
- Integración en vivo (`npm run test:supabase`) ampliada con los 9 puntos; se ejecuta una vez aplicada la migración.

Resultados de la regresión completa: TypeScript sin errores; Vitest 94 pasan (1 omitida: la prueba en vivo);
SQL todas pasan; Playwright 8 pasan (6 omitidas a propósito por dispositivo).

## Notas
- La prueba SQL de "mismo día" agrega franjas 00:00–00:01 y 23:58–23:59: no correrla entre las 23:58 y las 00:01 de Santiago.
- Antes de operar hay que cargar la dirección real de envío en Configuración y destildar "datos de prueba".
