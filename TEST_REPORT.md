# Reporte de pruebas — 18 de diciembre de 2026

Resultados reales de la última corrida en el entorno de desarrollo.

| Suite | Comando | Resultado |
|---|---|---|
| Unitarias + integración (dominio y modo demo) | `npm test` | **36 pasadas**, 1 omitida (la de Supabase, que es opcional) |
| SQL: migraciones + flujos + RLS en Postgres 16 local | `npm run test:sql` | **59 aserciones OK** — "TODAS LAS PRUEBAS SQL PASARON" |
| E2E Playwright (Chrome, escritorio y Pixel 7) | `npm run test:e2e` | **5 pasadas**, 3 omitidas por diseño (cada prueba corre sólo en su perfil) |
| Typecheck | `npx tsc -b` | Sin errores |
| Supabase (desarrollo), verificación por SQL | MCP de Supabase | RLS y RPC verificados (ver abajo) |
| Adaptador contra Supabase | `npm run test:supabase` | **No ejecutada**: la red del entorno bloquea el host (ver BLOCKERS.md) |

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

## Problemas encontrados y corregidos en esta iteración
- Semilla demo incompleta si se recargaba la página durante la carga → login fallaba. Corregido con marca de finalización.
- Las E2E tomaban `.env.local` y compilaban en modo Supabase → ahora fuerzan modo demo.
- Avisos del linter de Supabase (search_path, is_admin anónimo) → migración de endurecimiento.
