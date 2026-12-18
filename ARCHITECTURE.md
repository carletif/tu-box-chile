# Arquitectura técnica — Tu Box Chile (MVP)

## Resumen

Aplicación web SPA (React + TypeScript + Tailwind CSS, empaquetada con Vite) con una capa de datos
intercambiable:

- **Modo demo (por defecto):** todo corre en el navegador. Los datos se guardan en `localStorage`
  y los archivos (comprobantes, facturas, fotos) en `IndexedDB`. Incluye datos ficticios precargados
  y un reloj de demostración para simular el paso del tiempo (vencimientos, renovaciones).
- **Modo Supabase:** autenticación, base de datos Postgres con RLS, funciones RPC y Storage privado.
  El esquema completo está en `supabase/migrations/`. El adaptador del frontend está en
  `src/services/supabase/`.

```
┌──────────────────────── React SPA ────────────────────────┐
│ pages/public   pages/portal (Mi Box)   pages/admin         │
│        │              │                     │              │
│        └──────── components/ui (design system) ────────────┤
│                         │                                  │
│                 services/api.ts  (interfaz TuBoxApi)        │
│                 ┌───────┴────────┐                          │
│           DemoApi (local)   SupabaseApi (remoto)            │
│                 │                │                          │
│           domain/ (reglas de negocio puras y testeadas)     │
└───────────────────────────────────────────────────────────┘
                                   │
                   Supabase: Auth + Postgres (RLS + RPC) + Storage privado
```

## Capas

| Carpeta | Responsabilidad |
|---|---|
| `src/domain/` | Reglas de negocio puras, sin React ni I/O: cálculo de categoría, límites, conversión de moneda, períodos de almacenamiento, saldos, derivación del estado general, plantillas de notificación. 100% testeado con Vitest. |
| `src/services/api.ts` | Contrato `TuBoxApi` que consume la UI. Ninguna página llama a Supabase ni a `localStorage` directamente. |
| `src/services/demo/` | Implementación local. Replica los controles de acceso de las políticas RLS (un cliente sólo ve lo suyo, las operaciones administrativas exigen rol `admin`). |
| `src/services/supabase/` | Implementación sobre `@supabase/supabase-js` usando tablas con RLS y funciones RPC `security definer` para las transiciones de estado. |
| `src/components/` | Componentes reutilizables (botones, tarjetas, badges de estado, formularios, layout). |
| `src/pages/` | Pantallas agrupadas por módulo: `public`, `portal`, `admin`, `auth`. |
| `supabase/migrations/` | Esquema SQL, índices, restricciones, RLS, funciones y buckets privados. |
| `supabase/seed.sql` | Datos ficticios para un entorno Supabase local. |
| `tests/sql/` | Pruebas del esquema y de RLS sobre Postgres local (con *stubs* de `auth` y `storage`). |
| `e2e/` | Pruebas de punta a punta con Playwright (escritorio y móvil). |

## Compatibilidad con Lovable

Lovable genera proyectos Vite + React + TypeScript + Tailwind + Supabase. Se respetó esa misma base
(sin frameworks de servidor), con rutas en `react-router-dom`, variables `VITE_SUPABASE_URL` /
`VITE_SUPABASE_ANON_KEY` y migraciones en `supabase/migrations`, de modo que el repositorio pueda
importarse y continuar ahí.

## Seguridad (resumen; ver SECURITY.md)

- El frontend sólo usa la clave pública *anon*. Ninguna clave `service_role` se incluye en el código.
- Toda tabla tiene RLS activado. El rol de administrador se guarda en `profiles.role` y se verifica con
  la función `is_admin()`; el cliente no puede modificar su propio rol.
- Las transiciones sensibles (aprobar pagos, recibir paquetes, registrar entregas) se hacen por RPC que
  validan rol y estado en el servidor.
- Archivos en buckets privados con rutas `<user_id>/...`; acceso por URL firmada de corta duración.

## Tiempo y zona horaria

Fechas guardadas en UTC (`timestamptz`). La UI muestra la hora de Santiago (`America/Santiago`).

## Estado de Supabase (18-dic-2026)
Migraciones aplicadas en el proyecto de desarrollo; RLS y RPC verificados por SQL. La app en modo `supabase` no se probó en vivo porque la red del entorno bloquea el host (ver BLOCKERS.md).
