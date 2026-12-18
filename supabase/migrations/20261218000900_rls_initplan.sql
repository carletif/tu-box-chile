-- Tu Box Chile — rendimiento de RLS: auth.uid() e is_admin() se evalúan una vez por consulta
-- (envueltos en select), no por fila. Mismas reglas de acceso que antes.
alter policy profiles_select on public.profiles
  using (id = (select auth.uid()) or (select public.is_admin()));
alter policy profiles_update on public.profiles
  using (id = (select auth.uid()) or (select public.is_admin())) with check (id = (select auth.uid()) or (select public.is_admin()));
alter policy addresses_all on public.customer_addresses
  using (customer_id = (select auth.uid()) or (select public.is_admin())) with check (customer_id = (select auth.uid()) or (select public.is_admin()));
alter policy reservations_read on public.reservations
  using (customer_id = (select auth.uid()) or (select public.is_admin()));
alter policy purchases_read on public.purchases
  using (customer_id = (select auth.uid()) or (select public.is_admin()));
alter policy packages_read on public.packages
  using (customer_id = (select auth.uid()) or (select public.is_admin()));
alter policy periods_read on public.storage_periods
  using (customer_id = (select auth.uid()) or (select public.is_admin()));
alter policy payments_read on public.payments
  using (customer_id = (select auth.uid()) or (select public.is_admin()));
alter policy receipts_read on public.payment_receipts
  using (customer_id = (select auth.uid()) or (select public.is_admin()));
alter policy pickups_read on public.pickup_requests
  using (customer_id = (select auth.uid()) or (select public.is_admin()));
alter policy events_read on public.package_events
  using (customer_id = (select auth.uid()) or (select public.is_admin()));
alter policy notifications_read on public.notifications
  using (customer_id = (select auth.uid()) or (select public.is_admin()));
alter policy pickup_packages_read on public.pickup_request_packages
  using (exists (select 1 from public.pickup_requests q where q.id = pickup_id and (q.customer_id = (select auth.uid()) or (select public.is_admin()))));
