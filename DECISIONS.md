# Decisiones tomadas de forma autónoma

| # | Decisión | Motivo |
|---|---|---|
| 1 | Vite + React + TypeScript + Tailwind v4 + react-router; Supabase como backend | Pedido en el prompt; compatible con Lovable |
| 2 | Capa `TuBoxApi` con dos implementaciones (Demo local y Supabase) | Poder usar y probar todo sin credenciales ni servicios pagos |
| 3 | 1 reserva = 1 paquete | Simplifica cobro por paquete; un paquete rechazado queda como historial y la reserva puede recibir otro |
| 4 | La tarifa se congela en la reserva (`tariff_snapshot`) | Cambios de tarifa no retroactivos |
| 5 | Conversión a ARS redondeada hacia arriba al peso entero | Evitar cobrar de menos |
| 6 | Renovación al precio de la categoría real del paquete (según la tarifa congelada) | Coherente con "se cobra por lo que ocupa" |
| 7 | El período n+1 empieza donde termina el n, aunque se pague tarde | Evita días gratis |
| 8 | Retiro: desde mañana hasta 60 días, en franjas configurables (hora de Santiago) | Agenda simple 7 días/semana |
| 9 | Entrega bloqueada si hay diferencia o renovación impaga, o si venció sin renovar | Regla de "no entregar con saldo" |
| 10 | Notificaciones como cola con plantillas y clave de deduplicación; envío manual por wa.me | No enviar mensajes reales |
| 11 | Configuración clave/valor con visibilidad por clave | Datos bancarios sólo para usuarios autenticados |
| 12 | Rol siempre `customer` al registrarse; primer admin por SQL | No exponer escalada de privilegios |
| 13 | Datos bancarios, WhatsApp y email de contacto son placeholders marcados | No inventar datos reales |
| 14 | Términos y condiciones como borrador visible "pendiente de revisión legal" | Pedido explícito |
| 15 | Cuentas de prueba en Supabase creadas por SQL (dominio `.test`) en vez de registro por email | Evitar envío de emails reales durante el desarrollo |
| 16 | Las pruebas E2E siempre compilan en modo demo (`dist-e2e`) | No depender de la red ni de datos remotos |
| 17 | La semilla demo marca su finalización y se rehace si quedó incompleta | Se detectó una semilla parcial al recargar durante la carga |
| 18 | La categoría se calcula con el volumen exacto y recorriendo Chico → Grande | El redondeo y el orden por precio daban resultados incorrectos en casos límite |
| 19 | Validación única de configuración (`validateSettings`) para demo y Supabase | Evitar configuraciones incoherentes guardadas por error |
| 20 | Fecha de recepción: hasta 10 minutos en el futuro y no anterior a la reserva | Evitar errores de carga que alteren vencimientos |
| 21 | Chequeo diario de vencimientos con pg_cron a las 12:00 UTC | Avisos previos sin depender de que el admin abra el panel |
| 22 | Demo publicada como página privada de Oty (build `build:demo`, datos en memoria si el navegador no permite guardarlos) | Poder probar sin instalar nada; no es producción ni usa datos reales |
| 23 | Confirmaciones dentro de la página en lugar de `window.confirm` | Algunos navegadores y vistas embebidas las bloquean |
| 24 | Políticas RLS con `(select auth.uid())` (autorizado por Oty) | Mejor rendimiento sin cambiar permisos; verificado antes y después |
| 25 | Job de vencimientos cada hora con control de la hora de Santiago | pg_cron de Supabase usa GMT y no permite cambiar su zona; así corre a las 9:00 de Santiago todo el año |
| 26 | Datos de demo eligen un horario de retiro válido para cada día | Los domingos hay menos franjas: la demo no arrancaba ciertos días |

## Auditoría independiente (18-dic)
- Mismo día: el cliente puede elegir franjas que todavía no empezaron; administración también la franja en curso.
- Entrega anticipada: "anticipada" = antes del inicio del turno confirmado (hora de Santiago); se resuelve reprogramando o con motivo ≥ 10 caracteres.
- Capacidad: cada reserva activa sin paquete compromete el máximo de su categoría; Grande, el máximo de los límites generales (296,3 L).
- Excepciones de foto/ubicación y cierres de paquetes sin registro: justificación de al menos 10 caracteres.
- Paquetes sin registro: retención sugerida de 15 días antes de devolver o descartar.
- La dirección de envío se muestra desde el pago aprobado hasta que el paquete está en camino; después ya no hace falta.
