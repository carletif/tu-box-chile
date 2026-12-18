-- Tu Box Chile — permisos, RLS y almacenamiento privado

-- ───────────────────────── permisos de funciones ─────────────────────────
-- Por defecto nadie ejecuta funciones; sólo se habilitan las RPC públicas.
-- Sólo las funciones de esta aplicación (no toca funciones propias de Supabase).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' and p.proname <> 'rls_auto_enable' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;

grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.create_reservation(text, text) to authenticated;
grant execute on function public.cancel_reservation(uuid) to authenticated;
grant execute on function public.change_payment_currency(uuid, text) to authenticated;
grant execute on function public.attach_receipt(uuid, text, text, text, integer, text) to authenticated;
grant execute on function public.register_purchase(uuid, text, text, text, text, numeric, text, text, text, date) to authenticated;
grant execute on function public.mark_in_transit(uuid) to authenticated;
grant execute on function public.request_renewal(uuid, text) to authenticated;
grant execute on function public.create_pickup_request(uuid[], date, text, text) to authenticated;
grant execute on function public.cancel_pickup_request(uuid) to authenticated;
-- Las funciones admin_* verifican el rol internamente (require_admin).
grant execute on function public.admin_review_payment(uuid, boolean, text, numeric) to authenticated;
grant execute on function public.admin_receive_package(uuid, numeric, numeric, numeric, numeric, uuid, text, text, timestamptz, text) to authenticated;
grant execute on function public.admin_move_package(uuid, uuid) to authenticated;
grant execute on function public.admin_confirm_pickup(uuid, date, text, text) to authenticated;
grant execute on function public.admin_reject_pickup(uuid, text) to authenticated;
grant execute on function public.admin_register_delivery(uuid, text, text) to authenticated;
grant execute on function public.admin_run_expiry_check() to authenticated;
grant execute on function public.admin_set_notification_status(uuid, text) to authenticated;
-- Motivos de bloqueo de entrega: verifica internamente que el paquete sea propio (o admin).
grant execute on function public.package_block_reasons(uuid) to authenticated;
-- Funciones puras sin acceso a datos, usadas por la calculadora.
grant execute on function public.classify_package(numeric, numeric, numeric, numeric, jsonb, jsonb) to anon, authenticated;
grant execute on function public.convert_from_clp(integer, text, numeric) to anon, authenticated;

-- ───────────────────────── permisos de tablas ─────────────────────────
grant usage on schema public to anon, authenticated;
-- Supabase otorga ALL por defecto a anon/authenticated: se revoca y se otorga lo mínimo.
revoke all on all tables in schema public from anon, authenticated;
grant select on public.service_categories, public.settings to anon;
grant select on all tables in schema public to authenticated;
-- Escrituras directas permitidas (siempre filtradas por RLS):
grant update (first_name, last_name, phone, whatsapp, country, city) on public.profiles to authenticated;
grant update (role) on public.profiles to authenticated; -- sólo admin, ver política y trigger
grant insert, update, delete on public.customer_addresses to authenticated;
grant insert, update, delete on public.service_categories, public.settings, public.storage_locations to authenticated;

-- ───────────────────────── RLS ─────────────────────────
alter table public.profiles enable row level security;
alter table public.customer_addresses enable row level security;
alter table public.service_categories enable row level security;
alter table public.settings enable row level security;
alter table public.storage_locations enable row level security;
alter table public.reservations enable row level security;
alter table public.purchases enable row level security;
alter table public.packages enable row level security;
alter table public.storage_periods enable row level security;
alter table public.payments enable row level security;
alter table public.payment_receipts enable row level security;
alter table public.pickup_requests enable row level security;
alter table public.pickup_request_packages enable row level security;
alter table public.notifications enable row level security;
alter table public.package_events enable row level security;
alter table public.audit_logs enable row level security;

-- Perfiles: cada uno ve y edita el suyo; el admin ve y edita todos.
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

create policy addresses_all on public.customer_addresses for all to authenticated
  using (customer_id = auth.uid() or public.is_admin()) with check (customer_id = auth.uid() or public.is_admin());

-- Catálogo y configuración
create policy categories_read on public.service_categories for select to anon, authenticated using (true);
create policy categories_admin on public.service_categories for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy settings_read_public on public.settings for select to anon using (visibility = 'public');
create policy settings_read_auth on public.settings for select to authenticated
  using (visibility in ('public', 'authenticated') or public.is_admin());
create policy settings_admin on public.settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy locations_admin on public.storage_locations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Datos del cliente: sólo lectura propia; escritura sólo por RPC (SECURITY DEFINER).
create policy reservations_read on public.reservations for select to authenticated
  using (customer_id = auth.uid() or public.is_admin());
create policy purchases_read on public.purchases for select to authenticated
  using (customer_id = auth.uid() or public.is_admin());
create policy packages_read on public.packages for select to authenticated
  using (customer_id = auth.uid() or public.is_admin());
create policy periods_read on public.storage_periods for select to authenticated
  using (customer_id = auth.uid() or public.is_admin());
create policy payments_read on public.payments for select to authenticated
  using (customer_id = auth.uid() or public.is_admin());
create policy receipts_read on public.payment_receipts for select to authenticated
  using (customer_id = auth.uid() or public.is_admin());
create policy pickups_read on public.pickup_requests for select to authenticated
  using (customer_id = auth.uid() or public.is_admin());
create policy pickup_packages_read on public.pickup_request_packages for select to authenticated
  using (exists (select 1 from public.pickup_requests q where q.id = pickup_id and (q.customer_id = auth.uid() or public.is_admin())));
create policy events_read on public.package_events for select to authenticated
  using (customer_id = auth.uid() or public.is_admin());
create policy notifications_read on public.notifications for select to authenticated
  using (customer_id = auth.uid() or public.is_admin());
create policy audit_read on public.audit_logs for select to authenticated using (public.is_admin());

-- ───────────────────────── Storage privado ─────────────────────────
-- Rutas: <customer_id>/<uuid>.<ext>. Buckets no públicos; se accede con URL firmada.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('receipts', 'receipts', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('invoices', 'invoices', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('package-photos', 'package-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- El cliente sube a su carpeta en receipts/invoices; el admin sube fotos de paquetes.
create policy storage_customer_upload on storage.objects for insert to authenticated
  with check (bucket_id in ('receipts', 'invoices') and (storage.foldername(name))[1] = auth.uid()::text);
create policy storage_admin_upload on storage.objects for insert to authenticated
  with check (bucket_id in ('receipts', 'invoices', 'package-photos') and public.is_admin());
create policy storage_read_own on storage.objects for select to authenticated
  using (bucket_id in ('receipts', 'invoices', 'package-photos')
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy storage_admin_delete on storage.objects for delete to authenticated
  using (bucket_id in ('receipts', 'invoices', 'package-photos') and public.is_admin());
