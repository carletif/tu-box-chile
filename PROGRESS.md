# Progreso

## 2026-12-18
- Dominio puro (precios, límites, períodos, saldos, estados) con pruebas unitarias.
- Esquema SQL, funciones RPC, RLS y Storage, probados en Postgres local.
- Interfaz completa: página pública, Mi Box y panel admin, en modo demo con datos ficticios.
- Repositorio `carletif/tu-box-chile`, rama `develop`, push tras cada avance verificado.
- Supabase: proyecto de desarrollo verificado vacío; 5 migraciones aplicadas; linter de seguridad revisado; cuentas ficticias creadas; RLS y RPC verificados por SQL.
- E2E Playwright (escritorio y móvil) pasando; corregida la semilla demo incompleta.
- Oty permitió el host de Supabase: `npm run test:supabase` pasa (flujo completo) e interfaz admin verificada en modo Supabase. Corregido: el panel admin exige rol también en el cliente.
