# Tu Box Chile — MVP

Plataforma para recibir y guardar temporalmente compras online hechas en Chile por clientes argentinos (principalmente de Mendoza), con retiro presencial en Las Condes, Santiago.

> Lema: **Comprá en Chile. Nosotros guardamos tu pedido.**

Incluye: página pública (tarifas, calculadora, FAQ, términos provisorios), portal del cliente **Mi Box** y **panel de administración**. Funciona en dos modos:

| Modo | Cuándo | Datos |
|---|---|---|
| `demo` (por defecto) | Sin configurar nada | Ficticios, guardados sólo en el navegador (localStorage + IndexedDB) |
| `supabase` | `VITE_DATA_MODE=supabase` + URL + clave pública | Proyecto Supabase con RLS, RPC y Storage privado |

## Requisitos

- Node.js 20 o superior (probado con Node 22) y npm.
- Opcional para pruebas: PostgreSQL 16 (`npm run test:sql`) y Google Chrome (`npm run test:e2e`).

## Correr en local (modo demo)

```bash
npm install
npm run dev          # http://localhost:5173
```

Cuentas de demostración (ficticias):

| Rol | Email | Contraseña |
|---|---|---|
| Administrador | admin@tubox.demo | Admin1234 |
| Cliente | ana@demo.com | Demo1234 |
| Cliente | bruno@demo.com | Demo1234 |
| Cliente | carla@demo.com | Demo1234 |

En **Admin → Configuración** hay un "reloj de demostración" para adelantar días (simular vencimientos) y un botón para restablecer los datos.

## Conectar con Supabase

1. Aplicar las migraciones de `supabase/migrations/` en orden (ya aplicadas en el proyecto de desarrollo "Tu Box Chile").
2. Copiar `.env.example` a `.env.local` y completar:
   ```
   VITE_DATA_MODE=supabase
   VITE_SUPABASE_URL=https://<proyecto>.supabase.co
   VITE_SUPABASE_ANON_KEY=<clave publishable o anon>
   ```
   Sólo se usa la clave **pública**. Nunca pongas la `service_role` en el frontend. `.env.local` está en `.gitignore`.
3. Crear el primer administrador: registrarse normalmente y luego, desde el SQL editor de Supabase,
   `update public.profiles set role = 'admin' where email = '<tu email>';`
4. Cargar ubicaciones del depósito (tabla `storage_locations`) y reemplazar los datos bancarios de prueba en Admin → Configuración.

Ver [HANDOVER.md](HANDOVER.md) para la lista completa de lo que hay que configurar.

## Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Typecheck + build de producción en `dist/` |
| `npm test` | Pruebas unitarias y de integración del dominio y del modo demo (Vitest) |
| `npm run test:sql` | Levanta un Postgres temporal, aplica migraciones y prueba flujos + RLS |
| `npm run test:e2e` | Pruebas de interfaz con Playwright (escritorio y móvil), siempre en modo demo |
| `npm run build:demo` | Build de la demo portátil (sin Supabase, navegación en memoria) |
| `npm run build:single` | Demo en un único HTML autocontenido: `dist-single/tu-box-chile-demo.html` (JS, CSS y fuentes incrustados, sin red) |
| `npm run test:supabase` | Prueba el adaptador contra el proyecto Supabase de desarrollo (requiere `.env.local` con `SUPABASE_TEST_PASSWORD`; detrás de un proxy, anteponer `NODE_USE_ENV_PROXY=1`) |

## Probar sin programar
Ver [GUIA_DEMO.md](GUIA_DEMO.md). Para generar la demo portátil: `npm run build:demo` (carpeta `dist-demo/`, rutas relativas, navegación en memoria). Para un solo archivo descargable que se abre con doble clic y no usa la red: `npm run build:single`.

## Documentación

[PROJECT_SPEC](PROJECT_SPEC.md) · [ARCHITECTURE](ARCHITECTURE.md) · [DATABASE](DATABASE.md) · [SECURITY](SECURITY.md) · [DECISIONS](DECISIONS.md) · [TASKS](TASKS.md) · [PROGRESS](PROGRESS.md) · [TEST_REPORT](TEST_REPORT.md) · [BLOCKERS](BLOCKERS.md) · [HANDOVER](HANDOVER.md)
