-- Tu Box Chile — endurecimiento según el linter de seguridad de Supabase
-- search_path fijo en funciones auxiliares (evita secuestro por search_path).
alter function public.require_user() set search_path = public, pg_temp;
alter function public.snapshot_price(jsonb, text) set search_path = public, pg_temp;
alter function public.gen_code(text) set search_path = public, extensions, pg_temp;
alter function public.classify_package(numeric, numeric, numeric, numeric, jsonb, jsonb) set search_path = public, pg_temp;
alter function public.convert_from_clp(integer, text, numeric) set search_path = public, pg_temp;
-- is_admin() sólo se usa en políticas para usuarios autenticados: anon no la necesita.
revoke execute on function public.is_admin() from anon;
