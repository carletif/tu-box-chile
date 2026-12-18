# Entrega y reporte ejecutivo

## Resumen
El MVP de Tu Box Chile está completo y probado en **modo demo** (sin credenciales) y la base de datos está **aplicada y verificada** en el proyecto Supabase de desarrollo. Falta sólo probar la app web contra Supabase en vivo, porque la red del entorno de desarrollo bloquea el host del proyecto.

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
| App contra Supabase en vivo | ⚠️ Parcial: adaptador escrito y prueba lista, no ejecutada (red bloqueada) |

## Lo que tiene que configurar Oty
1. **Red del entorno**: permitir `jembijrsjnszfehxmrjx.supabase.co` para poder correr `npm run test:supabase`.
2. **Supabase → Authentication → URL Configuration**: Site URL y Redirect URLs (`/mi-box`, `/restablecer`) del dominio donde se publique.
3. **Supabase → Authentication → SMTP**: un SMTP propio antes de abrir el registro a clientes (el SMTP por defecto tiene límites estrictos).
4. **Primer administrador real**: registrarse y ejecutar `update public.profiles set role='admin' where email='…';`.
5. **Datos del negocio** en Admin → Configuración: cuentas bancarias CLP/ARS, tipo de cambio, WhatsApp, email, dirección; ubicaciones del depósito.
6. **Revisión legal** de términos y privacidad.
7. Opcional: borrar las cuentas ficticias `*@tubox.test` cuando ya no se usen.

## Riesgos
- El adaptador Supabase no se ejecutó contra el servidor real; puede haber ajustes menores de mapeo cuando se pruebe.
- El tipo de cambio es manual: si no se actualiza, los montos en ARS quedan desfasados.
- Los vencimientos se recalculan al ejecutar el chequeo (botón del admin o al consultar); conviene programarlo con pg_cron.
- `rls_auto_enable()` es una función preexistente del proyecto ejecutable por anon (aviso del linter); no se tocó.

## Próximos pasos sugeridos
1. Permitir la red y correr `npm run test:supabase`; corregir lo que aparezca.
2. Publicar una versión de prueba (por ejemplo en Lovable o Vercel) apuntando al proyecto de desarrollo.
3. Programar el chequeo de vencimientos, generar tipos de Supabase y dividir el bundle.
