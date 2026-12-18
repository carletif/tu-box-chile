# Reporte de pruebas — 18 de diciembre de 2026 (cierre de la fase 2)

Resultados reales de la última corrida en el entorno de desarrollo.

| Suite | Comando | Resultado |
|---|---|---|
| Unitarias + integración (dominio y modo demo) | `npm test` | **64 pasadas**, 1 omitida (la de Supabase, que se corre aparte) |
| SQL: migraciones + flujos + RLS en Postgres 16 local | `npm run test:sql` | **62 verificaciones OK** — "TODAS LAS PRUEBAS SQL PASARON" |
| E2E Playwright (Chrome, escritorio y Pixel 7) | `npm run test:e2e` | **5 pasadas**, 3 omitidas por diseño (cada prueba corre sólo en su perfil) |
| Typecheck | `npx tsc -b` | Sin errores |
| Supabase (desarrollo), verificación por SQL | MCP de Supabase | RLS y RPC verificados (ver abajo) |
| Adaptador contra Supabase (desarrollo, cuentas ficticias) | `npm run test:supabase` | **1 prueba de flujo completo pasada** (≈27 s, más de 40 aserciones) |
| Interfaz en modo Supabase | Chrome contra build con `.env.local` | Login de admin, dashboard y pagos cargan datos reales del proyecto de desarrollo, sin errores de consola |

## Pruebas obligatorias del prompt

| Prueba | Dónde | Estado |
|---|---|---|
| Registro de cliente | DemoApi.test, E2E flujo completo | ✅ |
| Inicio y cierre de sesión | DemoApi.test, E2E | ✅ |
| Reserva de paquete chico | DemoApi.test, SQL, E2E, Supabase (SQL) | ✅ |
| Carga de comprobante | DemoApi.test, E2E | ✅ |
| Aprobación por admin | DemoApi.test, SQL, E2E | ✅ |
| Registro de compra | DemoApi.test, SQL, E2E | ✅ |
| Recepción del paquete | DemoApi.test, SQL, E2E | ✅ |
| Cálculo de categoría | pricing.test (16 casos), SQL | ✅ |
| Paquete que supera la categoría contratada | DemoApi.test, SQL | ✅ |
| Paquete que supera los límites generales | DemoApi.test, SQL | ✅ |
| Renovación después de 30 días | DemoApi.test, SQL, E2E | ✅ |
| Solicitud de retiro | DemoApi.test, SQL, E2E | ✅ |
| Bloqueo de retiro por saldo | DemoApi.test, SQL | ✅ |
| Confirmación de entrega | DemoApi.test, SQL, E2E | ✅ |
| Intento de acceso a datos de otro cliente | DemoApi.test, SQL (RLS), E2E por URL, Supabase (SQL) | ✅ |
| Acceso no autorizado a admin | DemoApi.test, SQL, E2E, Supabase (SQL) | ✅ |
| Visualización móvil | E2E móvil (sin desbordes en público, Mi Box y admin) | ✅ |

## Verificación en el proyecto Supabase de desarrollo
En una transacción revertida (no quedaron datos):
- Ana (cliente ficticia) crea una reserva Chico en ARS → pago de **4.500 ARS** (3.000 CLP × 1,5).
- Ana ve 1 reserva, 0 registros de auditoría y los datos bancarios.
- Bruno (otro cliente) ve **0** reservas y **0** pagos de Ana, y sólo su propio perfil.
- Anónimo ve sólo `contact, exchange_rate, limits, periods, pickup_hours` y las 3 categorías.
- Ana llamando `admin_run_expiry_check()` → error "Acceso restringido al administrador".

## Prueba en vivo contra Supabase (`npm run test:supabase`)
Con Ana, Bruno y Admin ficticios: lectura anónima de tarifas (3.000/6.000/9.000) sin datos bancarios; reserva Chico en ARS (4.500); comprobante en bucket privado con URL firmada; Bruno no puede ver la reserva, ni el comprobante, ni adjuntar a ese pago, ni cancelar el retiro de Ana; Ana no puede usar funciones de admin ni cambiarse el rol por la API directa (42501) y sólo ve su perfil; no se registra la compra antes de la aprobación; admin aprueba; compra con factura privada; recepción de 12 kg → Grande con diferencia de $6.000; retiro solicitado y confirmado pero entrega bloqueada por saldo; pago de diferencia → entrega; paquete de 30 kg / 120 cm rechazado; dashboard, notificaciones y auditoría con datos.

## Problemas encontrados y corregidos en esta iteración
- Funciones de lectura del panel admin en modo Supabase devolvían listas vacías a un cliente en vez de error → ahora exigen rol admin (el servidor ya lo protegía por RLS).
- Semilla demo incompleta si se recargaba la página durante la carga → login fallaba. Corregido con marca de finalización.
- Las E2E tomaban `.env.local` y compilaban en modo Supabase → ahora fuerzan modo demo.
- Avisos del linter de Supabase (search_path, is_admin anónimo) → migración de endurecimiento.

## Fase 2: casos extremos agregados (todos pasan)
- Clasificación: volumen 20,0046 L → Mediano; exactamente 20 L → Chico; 80 L y 10 kg → Mediano; 10,01 kg → Grande; 25 kg / lado 100 / suma 200 se admiten; 25,01 kg, lado 100,5 o suma 201 se rechazan; NaN e infinito se rechazan; orden por tamaño aunque cambien los precios.
- Configuración: se rechazan categorías incoherentes, peso de categoría mayor al límite general, horarios mal escritos, WhatsApp inválido y tipo de cambio cero (también en Supabase en vivo).
- Pagos: un pago aprobado no se revisa de nuevo ni recibe comprobantes ni cambia de moneda; no se aprueba sin comprobante; cambio de moneda recalcula con el tipo de cambio vigente; la diferencia se puede pagar en ARS.
- Reservas: no se cancela con el paquete recibido; no se recibe en una reserva cancelada ni un segundo paquete; la fecha de recepción no puede ser futura (también en Supabase en vivo).
- Renovación de un paquete reclasificado a Mediano cuesta $6.000.
- Retiros: día deshabilitado, más de 60 días o sin paquetes → rechazado; el cliente puede cancelar y volver a pedir; no se entrega dos veces ni se reconfirma un retiro entregado.
- Demo portátil: carga, ingreso y navegación con y sin localStorage, sin errores de consola.

## Después de la mejora de RLS (18-dic, 00:10 hora de Santiago)
- SQL local: 62 verificaciones OK. En vivo contra Supabase: flujo completo OK. Revisión directa de aislamiento en Supabase: OK. Unitarias: 64 OK. Interfaz: 5 OK.
- Error encontrado al re-correr: **la demo no arrancaba algunos días** porque los datos de ejemplo pedían un horario de retiro que no existe los domingos. Corregido y cubierto con una prueba nueva que carga la demo en los 7 días de la semana (falla sin la corrección, pasa con ella). La demo publicada se actualizó.
- Job de vencimientos: corre cada hora y actúa sólo cuando en America/Santiago son las 9:00 (verificado: 12:00 UTC en diciembre y 13:00 UTC en junio equivalen a las 9:00 de Santiago).

## Auditoría independiente (18-dic, 01:00 hora de Santiago)
Pruebas nuevas por cada uno de los 9 puntos: `src/domain/operations.test.ts` (13), `src/services/demo/auditFixes.test.ts` (19),
`tests/sql/20_audit_fixes.sql` (~51 casos), `e2e/auditoria.spec.ts` (3) y ampliaciones en `flujo-completo`, `smoke` y la prueba en vivo.
Regresión: tsc sin errores; Vitest 94 pasan, 1 omitida (en vivo); SQL local: todas pasan; Playwright 8 pasan, 6 omitidas por dispositivo.
La prueba en vivo contra Supabase se corre después de aplicar la migración 1100.
