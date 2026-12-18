# Seguridad

## Principios aplicados
- **Cada cliente ve sólo sus datos**: RLS en las 16 tablas (`customer_id = auth.uid() or is_admin()`). Las escrituras de negocio no se hacen sobre tablas sino por funciones RPC que validan dueño, estado y reglas.
- **Sin claves administrativas en el frontend**: la app sólo usa la clave pública (anon/publishable). La `service_role` no se usa ni se guarda en el repo.
- **Archivos privados**: comprobantes, facturas y fotos en buckets no públicos, con carpeta por cliente y URLs firmadas de corta duración.
- **Rol protegido**: al registrarse el rol es siempre `customer`; un trigger impide que un cliente cambie su rol o email.
- **Permisos mínimos**: se revoca `EXECUTE` de todas las funciones propias y `ALL` sobre tablas para `anon`/`authenticated`, y se otorga sólo lo necesario.
- **Auditoría**: cambios de tarifas, pagos, recepciones, retiros y entregas quedan en `audit_logs` (sólo visible para admin).
- **Validación de archivos**: tipo (JPG/PNG/WebP/PDF) y tamaño (≤10 MB) en el cliente y en el bucket.
- **Sin mensajes reales**: las notificaciones son una cola; el admin las envía a mano (enlace wa.me) y las marca como enviadas.
- **Secretos**: `.env` y `.env.*` (salvo `.env.example`) en `.gitignore`. Se verificó que ningún commit contiene claves ni contraseñas.
- **Redirecciones**: el parámetro `next` del login sólo acepta rutas internas.

## Verificaciones hechas
- Pruebas SQL (59 aserciones) de RLS, acceso cruzado, acceso anónimo y funciones de admin en Postgres local.
- En el proyecto Supabase de desarrollo: un cliente ve sólo su reserva/pagos, otro cliente ve 0; anónimo ve sólo configuración pública y categorías; un cliente que llama una RPC de admin recibe "Acceso restringido al administrador" (pruebas en transacción revertida).
- Linter de seguridad de Supabase: corregidos `function_search_path_mutable` y `is_admin` ejecutable por anon.

## Avisos del linter que quedan (justificados)
- `authenticated_security_definer_function_executable` en las RPC: es intencional; cada función valida usuario, dueño o rol admin internamente.
- `rls_auto_enable()`: función preexistente del proyecto, de tipo *event trigger* (activa RLS en tablas nuevas). No se puede invocar por la API aunque el linter la marque; no se modificó.
- `auth_leaked_password_protection`: protección contra contraseñas filtradas apagada; se activa en Authentication (ver HANDOVER.md).

## Revisión de la fase 2
- Funciones de admin con verificación de rol también en el cliente (el servidor ya lo exigía).
- Prueba en vivo: escalada de rol por API directa rechazada (42501); un cliente sólo ve su perfil; otro cliente no accede a comprobantes, fotos ni retiros ajenos.
- La fecha de recepción y la configuración se validan en el servidor o antes de guardar.
- Las cuentas de prueba usan dominio `.test` y se crearon sin enviar emails.

## Mejora de rendimiento de RLS (18-dic, autorizada por Oty)
- 13 políticas pasaron de `auth.uid()` / `is_admin()` a `(select auth.uid())` / `(select public.is_admin())`. Antes y después: mismas tablas, acciones (`SELECT`, `UPDATE`, `ALL`), roles (`authenticated`) y condiciones.
- Verificado después de aplicarla: 62 pruebas SQL locales, prueba en vivo completa y una revisión directa en Supabase (Ana ve sólo lo suyo; Bruno ve 0 reservas, pagos y retiros ajenos; nadie ve archivos ajenos; el admin ve todo; anónimo sólo la configuración pública). Sin regresiones, no hubo que revertir.
- Reversión disponible: `supabase/rollback/20261218000900_rls_initplan_revert.sql`.
- La función del job de vencimientos (`cron_expiry_check_santiago`) no es ejecutable por `anon` ni `authenticated`.

## Pendiente antes de producción
- Revisar en Supabase → Authentication: confirmación de email activada, URL del sitio y redirecciones, SMTP propio, protección contra contraseñas filtradas, límites de tasa.
- Revisión legal de términos y política de privacidad.
- Activar backups y revisar retención de archivos.

## Correcciones de la auditoría (18-dic)
- `unregistered_packages`: RLS sólo para administración; fotos en Storage privado (`sin-registro/`), copiadas a la carpeta del cliente al asignar.
- La dirección de envío es una configuración con visibilidad `admin`; el cliente la obtiene sólo por `get_shipping_info` para su propia reserva con pago aprobado.
- Nuevas funciones SECURITY DEFINER con `search_path` fijo, `require_admin()` en las de administración y permisos revocados a `anon`/`public`.
- No se modificó ninguna política existente.
