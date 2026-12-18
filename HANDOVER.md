# Entrega y reporte ejecutivo

## Resumen
El MVP de Tu Box Chile está completo y probado en **modo demo** y **contra el proyecto Supabase de desarrollo** (base aplicada, RLS, Storage privado y flujo completo verificados con cuentas ficticias).

Código: rama `develop` de `carletif/tu-box-chile`.

## Estado por módulo
| Módulo | Estado |
|---|---|
| Página pública, calculadora, FAQ, términos (borrador) | ✅ Hecho y probado |
| Registro, ingreso, recuperación de contraseña | ✅ Demo probado · ⚠️ en Supabase depende de la configuración de Auth/SMTP |
| Reservas, pagos CLP/ARS, comprobantes, validación | ✅ Hecho y probado |
| Compras, recepción, categoría automática, etiqueta QR | ✅ Hecho y probado |
| Inventario, renovaciones, vencimientos, retiros, entrega | ✅ Hecho y probado |
| Panel admin, notificaciones (cola manual), auditoría | ✅ Hecho y probado |
| Base de datos Supabase (tablas, RLS, RPC, Storage privado) | ✅ Aplicada y verificada por SQL |
| App contra Supabase en vivo | ✅ Flujo completo probado (`npm run test:supabase`) e interfaz de admin verificada |

## Lo que tiene que configurar Oty
1. Las cuentas ficticias `*@tubox.test` y sus datos de prueba quedan en el proyecto de desarrollo; se pueden borrar cuando ya no sirvan.
2. **Supabase → Authentication → URL Configuration**: Site URL y Redirect URLs (`/mi-box`, `/restablecer`) del dominio donde se publique.
3. **Supabase → Authentication → SMTP**: un SMTP propio antes de abrir el registro a clientes (el SMTP por defecto tiene límites estrictos).
4. **Primer administrador real**: registrarse y ejecutar `update public.profiles set role='admin' where email='…';`.
5. **Datos del negocio** en Admin → Configuración: cuentas bancarias CLP/ARS, tipo de cambio, WhatsApp, email, dirección; ubicaciones del depósito.
6. **Revisión legal** de términos y privacidad.

## Riesgos
- Si el cliente sube un comprobante a un pago ajeno, el archivo queda huérfano en su propia carpeta (la RPC lo rechaza). Sin riesgo de acceso, pero ocupa espacio.
- El tipo de cambio es manual: si no se actualiza, los montos en ARS quedan desfasados.
- Los vencimientos se recalculan al ejecutar el chequeo (botón del admin o al consultar); conviene programarlo con pg_cron.
- `rls_auto_enable()` es una función preexistente del proyecto ejecutable por anon (aviso del linter); no se tocó.

## Próximos pasos sugeridos
2. Publicar una versión de prueba (por ejemplo en Lovable o Vercel) apuntando al proyecto de desarrollo.
3. Programar el chequeo de vencimientos, generar tipos de Supabase y dividir el bundle.
