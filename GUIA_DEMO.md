# Cómo probar Tu Box Chile (sin saber programar)

## Abrir la demo
1. Abrí el enlace de la demo que te dejó Claude ("Tu Box Chile · Demo del MVP"). No hace falta instalar nada.
2. Arriba vas a ver una franja amarilla: **todo es ficticio**. No se cobra nada ni se manda ningún mensaje.
3. Si recargás la página y la demo vuelve al principio, es normal en algunos navegadores: los datos de prueba se guardan sólo mientras la pestaña está abierta.

Cuentas listas para usar (también aparecen en la pantalla "Ingresar"):

| Quién | Email | Contraseña |
|---|---|---|
| Administrador (vos) | admin@tubox.demo | Admin1234 |
| Clienta con paquetes | ana@demo.com | Demo1234 |
| Cliente con compra en camino | bruno@demo.com | Demo1234 |

## Recorrido completo, del registro al retiro (unos 10 minutos)
Tené a mano cualquier foto o PDF de tu computadora o celular: sirve como "comprobante" de prueba.

**Como cliente nuevo**
1. Tocá **Crear cuenta**, completá tus datos (pueden ser inventados) y aceptá los términos.
2. En **Reservar**, elegí **Chico** y la moneda (pesos argentinos o chilenos). Tocá **Confirmar reserva**.
3. Vas a ver los datos para transferir (son de ejemplo). Tocá **Elegir archivo**, subí la foto o PDF y tocá **Enviar comprobante**. El estado pasa a "Pago en revisión".
4. Tocá **Salir**.

**Como administrador**
5. Ingresá con admin@tubox.demo. En **Pagos** vas a ver tu comprobante. Tocá **Revisar** → **Aprobar**.
6. Tocá **Salir**.

**Como cliente**
7. Ingresá con el email que creaste. Abrí tu reserva y completá **Registrar compra** (tienda, número de pedido, descripción, valor y, como factura, la misma foto o PDF de antes). Si querés, tocá **Avisar que el paquete está en camino**.
8. Tocá **Salir**.

**Como administrador**
9. En **Recepción**, elegí tu reserva y cargá peso y medidas. Probá con 2 kg y 30 × 20 × 15 cm: la categoría sale **Chico**. (Si ponés 12 kg vas a ver cómo se genera una **diferencia** a pagar.) Si querés, subí una foto como "foto exterior". Elegí una ubicación y tocá **Registrar recepción**. Después podés tocar **Imprimir etiqueta** para ver la etiqueta con QR.
10. Tocá **Salir**.

**Como cliente**
11. En **Mis paquetes** vas a ver la foto, la fecha de vencimiento y los días restantes.
12. En **Retiros**, marcá el paquete, elegí día y horario y tocá **Solicitar retiro**. Queda "Pendiente de confirmación".
13. Tocá **Salir**.

**Como administrador**
14. En **Retiros**, tocá **Confirmar horario**. Después tocá **Registrar entrega**, escribí quién retira y su documento, y tocá **Confirmar entrega**. El paquete queda **Entregado**.

## Otras cosas para probar
- **Calculadora** en la página principal: poné peso y medidas y te dice la categoría.
- **Vencimientos**: en Admin → **Configuración** → "Herramientas de demostración", adelantá el reloj 31 días y mirá el Dashboard y las **Notificaciones** (mensajes listos para mandar por WhatsApp; no se envían solos).
- **Seguridad**: con la cuenta de Ana no aparece nada de administración, y no ve las reservas de otros clientes (las pruebas automáticas verifican además que no pueda entrar escribiendo la dirección).
- **Celular**: abrí el mismo enlace desde el teléfono.
- **Volver a empezar**: Admin → Configuración → **Restablecer datos de demo**.

## Qué no hace la demo
No cobra, no envía emails ni WhatsApp, y los datos bancarios, el teléfono y la dirección son de ejemplo hasta que cargues los reales.

## Versión descargable (un solo archivo)

`tu-box-chile-demo.html` es la misma demo en un único archivo. Se abre con doble clic en Chrome, Edge o Firefox, funciona sin internet y no contiene credenciales reales. Los datos ficticios se guardan sólo en ese navegador; el botón de reinicio de la demo los vuelve al estado inicial. Para regenerarlo: `npm run build:single`.

## Qué mirar de las correcciones de la auditoría
- **Bruno** → Mis paquetes → reserva "Paquete en camino": tarjeta con dirección de envío y pasos para comprar.
- **Admin → Pagos → Revisar**: si cargás un importe menor, "Aprobar" se desactiva y dice cuánto falta.
- **Admin → Recepción → Paquetes sin registro**: el bulto "B. DIAZ" sugiere la reserva de Bruno por el número de seguimiento.
- **Admin → Recepción**: sin foto y ubicación (o su justificación) no se puede admitir.
- **Admin → Retiros**: entregar antes del turno pide reprogramar o registrar la autorización.
- **Admin → Dashboard**: "Capacidad comprometida" suma lo guardado y lo reservado.
- **Mi Box → Retiros**: hoy aparece como opción si quedan franjas por delante (hora de Santiago).
