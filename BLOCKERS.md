# Bloqueos

| Fecha | Tema | Estado | Detalle / qué hace falta |
|---|---|---|---|
| 2026-12-18 | Red del entorno hacia `jembijrsjnszfehxmrjx.supabase.co` | **Resuelto** (Oty permitió el host) | El proxy del entorno de desarrollo rechaza el host del proyecto. Por eso la app y `npm run test:supabase` no pudieron probarse contra Supabase desde aquí. La base sí se verificó por SQL (migraciones, RLS, RPC). Hace falta permitir el host en la configuración de red del entorno. |
| 2026-12-18 | Configuración de Auth de Supabase | Pendiente de Oty | La herramienta disponible no permite cambiar la configuración de Authentication (URL del sitio, redirecciones, SMTP, confirmación de email). Ver HANDOVER.md. |
| 2026-12-18 | Datos reales del negocio | Pendiente de Oty | Cuentas bancarias, WhatsApp, email y dirección son placeholders. |
| 2026-12-18 | Revisión legal | Pendiente de Oty | Términos y privacidad son un borrador. |
