# Especificación del MVP

## Servicio
Recepción y guarda temporal de compras online realizadas en Chile. Retiro presencial con cita en Las Condes, 7 días a la semana. **No** incluye personal shopper ni envíos.

## Modelo comercial (fijo, no modificar)
Por paquete y por cada 30 días:

| Categoría | Límite | Precio |
|---|---|---|
| Chico | hasta 20 L y 5 kg | $3.000 CLP |
| Mediano | hasta 80 L y 10 kg | $6.000 CLP |
| Grande | más de 80 L o más de 10 kg, hasta 25 kg | $9.000 CLP |

- Se asigna la categoría más chica que admite peso **y** volumen.
- Límites generales: 25 kg, lado máximo 100 cm, suma largo+ancho+alto ≤ 200 cm. Fuera de eso, no se admite.
- Pago anticipado por transferencia, en CLP o ARS. Precio base en CLP; tipo de cambio ARS configurable por el admin; validación manual del comprobante.
- Los 30 días empiezan con la recepción. Períodos adicionales al mismo precio. Máximo 120 días. Aviso antes del vencimiento.
- Si el paquete supera la categoría contratada se cobra la diferencia antes del retiro.

## Módulos
1. **Página pública**: propuesta de valor, cómo funciona, tarifas, calculadora, FAQ, registro, ingreso, WhatsApp, términos provisorios (pendientes de revisión legal). Sin testimonios ni estadísticas inventadas.
2. **Mi Box (cliente)**: perfil, reserva por categoría y moneda, datos de transferencia, carga de comprobante, estado de validación, registro de compra (sólo con pago aprobado), ID único por reserva, Mis paquetes, renovaciones, solicitudes de retiro (confirma el admin), bloqueo de entrega con saldo.
3. **Administración**: indicadores, clientes, pagos (aprobar/rechazar/notas/moneda/tipo de cambio), recepción con categoría automática y etiqueta QR, inventario y ubicaciones, agenda de retiros, notificaciones (cola manual de WhatsApp), configuración (tarifas no retroactivas), auditoría.

## Estados
- Reserva: `pendiente_pago`, `pago_en_revision`, `activa`, `finalizada`, `cancelada`, `vencida`.
- Pago: `pendiente`, `en_revision`, `aprobado`, `rechazado`.
- Almacenamiento del paquete: `en_almacenamiento`, `rechazado`, `entregado`, `vencido`.
- Retiro: `solicitado`, `confirmado`, `entregado`, `rechazado`, `cancelado`.
- Estado general mostrado al cliente (derivado): reserva creada → pago pendiente → pago en revisión → pago aprobado → compra registrada → paquete en camino → paquete recibido → en almacenamiento → por vencer → renovación pendiente → diferencia pendiente → retiro solicitado → retiro confirmado → entregado (+ rechazado, vencido, cancelado).

## Fuera de alcance del MVP
Pagos en línea, envío real de emails/WhatsApp, facturación electrónica, app móvil nativa.
