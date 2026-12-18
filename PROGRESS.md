# Progreso

## 2026-12-18
- Dominio puro (precios, límites, períodos, saldos, estados) con pruebas unitarias.
- Esquema SQL, funciones RPC, RLS y Storage, probados en Postgres local.
- Interfaz completa: página pública, Mi Box y panel admin, en modo demo con datos ficticios.
- Repositorio `carletif/tu-box-chile`, rama `develop`, push tras cada avance verificado.
- Supabase: proyecto de desarrollo verificado vacío; 5 migraciones aplicadas; linter de seguridad revisado; cuentas ficticias creadas; RLS y RPC verificados por SQL.
- E2E Playwright (escritorio y móvil) pasando; corregida la semilla demo incompleta.
- Oty permitió el host de Supabase: `npm run test:supabase` pasa (flujo completo) e interfaz admin verificada en modo Supabase. Corregido: el panel admin exige rol también en el cliente.

## 2026-12-18 (fase 2: auditoría, pruebas y optimización)
- Auditoría contra el prompt maestro: sin funcionalidades faltantes dentro del alcance; ajustes de UX.
- 21 pruebas nuevas de casos extremos; 4 errores de lógica corregidos (clasificación, configuración, fecha de recepción).
- Migraciones 0600–0800 aplicadas en Supabase de desarrollo; chequeo diario de vencimientos activo.
- Demo portátil publicada como página privada y guía sencilla para probarla.

## 2026-12-18 00:15 (Santiago)
- Mejora de rendimiento de RLS aplicada con autorización de Oty; permisos idénticos; pruebas de seguridad sin regresiones.
- Job de vencimientos ajustado a las 9:00 America/Santiago.
- Corregida la carga de datos de demo según el día de la semana; demo actualizada.
