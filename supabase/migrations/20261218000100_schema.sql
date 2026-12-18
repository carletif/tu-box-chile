-- Tu Box Chile — esquema base
-- Montos: CLP como integer (sin decimales); importes en moneda elegida como numeric(14,2).
-- Fechas en timestamptz (UTC). Estados con CHECK para evitar valores inválidos.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ───────────────────────── perfiles ─────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  first_name text not null check (char_length(first_name) between 1 and 80),
  last_name text not null check (char_length(last_name) between 1 and 80),
  phone text not null check (char_length(phone) between 8 and 25),
  whatsapp text not null check (char_length(whatsapp) between 8 and 25),
  country text not null check (char_length(country) between 1 and 60),
  city text not null check (char_length(city) between 1 and 80),
  role text not null default 'customer' check (role in ('customer', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  label text not null default 'Principal',
  line1 text not null,
  city text not null,
  province text,
  country text not null default 'Argentina',
  postal_code text,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.customer_addresses (customer_id);

-- ───────────────────────── configuración ─────────────────────────
create table public.service_categories (
  code text primary key check (code in ('CHICO', 'MEDIANO', 'GRANDE')),
  name text not null,
  max_liters numeric(8, 2) check (max_liters is null or max_liters > 0),
  max_weight_kg numeric(6, 2) not null check (max_weight_kg > 0),
  price_clp integer not null check (price_clp > 0),
  sort_order smallint not null,
  description text not null default '',
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.settings (
  key text primary key,
  value jsonb not null,
  -- public: cualquiera; authenticated: usuarios con sesión; admin: sólo administración
  visibility text not null default 'public' check (visibility in ('public', 'authenticated', 'admin')),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id)
);

create table public.storage_locations (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  zone text not null,
  capacity_liters numeric(10, 2) not null check (capacity_liters > 0),
  active boolean not null default true
);

-- ───────────────────────── reservas y pagos ─────────────────────────
create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  customer_id uuid not null references public.profiles (id) on delete restrict,
  category_code text not null references public.service_categories (code),
  price_clp integer not null check (price_clp > 0),
  currency text not null check (currency in ('CLP', 'ARS')),
  -- Tarifa congelada al reservar: cambios posteriores no son retroactivos.
  tariff_snapshot jsonb not null,
  status text not null default 'reserva_creada' check (status in (
    'reserva_creada', 'pago_pendiente', 'pago_en_revision', 'pago_rechazado', 'pago_aprobado',
    'compra_registrada', 'paquete_en_camino', 'paquete_recibido', 'finalizada', 'cancelada')),
  cancelled_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.reservations (customer_id, created_at desc);
create index on public.reservations (status);

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null unique references public.reservations (id) on delete cascade,
  customer_id uuid not null references public.profiles (id),
  store text not null check (char_length(store) between 1 and 120),
  order_number text not null check (char_length(order_number) between 1 and 80),
  tracking_number text check (char_length(tracking_number) <= 120),
  description text not null check (char_length(description) between 1 and 500),
  declared_value numeric(14, 2) not null check (declared_value > 0),
  declared_currency text not null check (declared_currency in ('CLP', 'ARS')),
  invoice_path text,
  invoice_file_name text,
  estimated_delivery date,
  in_transit_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.purchases (customer_id);

create table public.packages (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  customer_id uuid not null references public.profiles (id),
  reservation_id uuid not null references public.reservations (id),
  edipro_id text,
  received_at timestamptz not null default now(),
  received_by uuid references public.profiles (id),
  weight_kg numeric(6, 2) not null check (weight_kg > 0),
  length_cm numeric(6, 1) not null check (length_cm > 0),
  width_cm numeric(6, 1) not null check (width_cm > 0),
  height_cm numeric(6, 1) not null check (height_cm > 0),
  volume_liters numeric(10, 2) generated always as (round(length_cm * width_cm * height_cm / 1000.0, 2)) stored,
  contracted_category text not null references public.service_categories (code),
  actual_category text references public.service_categories (code),
  photo_path text,
  location_id uuid references public.storage_locations (id),
  notes text,
  storage_status text not null check (storage_status in ('en_almacenamiento', 'rechazado', 'entregado')),
  rejection_reasons text[],
  delivered_at timestamptz,
  delivered_to text,
  check ((storage_status = 'rechazado') = (actual_category is null))
);
-- Una reserva tiene como máximo un paquete admitido (los rechazados quedan como historial).
create unique index packages_one_admitted_per_reservation on public.packages (reservation_id)
  where storage_status <> 'rechazado';
create index on public.packages (customer_id);
create index on public.packages (storage_status);
create index on public.packages (location_id);

create table public.storage_periods (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.packages (id) on delete cascade,
  customer_id uuid not null references public.profiles (id),
  number smallint not null check (number between 1 and 12),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  category_code text not null references public.service_categories (code),
  price_clp integer not null check (price_clp > 0),
  payment_id uuid,
  status text not null check (status in ('pendiente_pago', 'pagado', 'anulado')),
  unique (package_id, number)
);
create index on public.storage_periods (customer_id);
create index on public.storage_periods (ends_at) where status = 'pagado';

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id),
  reservation_id uuid not null references public.reservations (id),
  package_id uuid references public.packages (id),
  storage_period_id uuid references public.storage_periods (id),
  concept text not null check (concept in ('reserva', 'renovacion', 'diferencia_categoria')),
  amount_clp integer not null check (amount_clp > 0),
  currency text not null check (currency in ('CLP', 'ARS')),
  amount numeric(14, 2) not null check (amount > 0),
  exchange_rate numeric(12, 6) not null check (exchange_rate > 0),
  status text not null default 'pendiente' check (status in ('pendiente', 'en_revision', 'aprobado', 'rechazado', 'anulado')),
  received_amount numeric(14, 2) check (received_amount is null or received_amount > 0),
  admin_notes text,
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.storage_periods
  add constraint storage_periods_payment_fk foreign key (payment_id) references public.payments (id);
create index on public.payments (customer_id, created_at desc);
create index on public.payments (status);
create index on public.payments (reservation_id);
create index on public.payments (package_id);

create table public.payment_receipts (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete cascade,
  customer_id uuid not null references public.profiles (id),
  storage_path text not null,
  file_name text not null,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  note text,
  uploaded_at timestamptz not null default now()
);
create index on public.payment_receipts (payment_id);

-- ───────────────────────── retiros ─────────────────────────
create table public.pickup_requests (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id),
  requested_date date not null,
  requested_slot text not null,
  status text not null default 'solicitado' check (status in ('solicitado', 'confirmado', 'rechazado', 'entregado', 'cancelado')),
  confirmed_date date,
  confirmed_slot text,
  customer_notes text,
  admin_notes text,
  delivered_at timestamptz,
  delivered_by uuid references public.profiles (id),
  receiver_name text,
  receiver_document text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'confirmado' or (confirmed_date is not null and confirmed_slot is not null)),
  check (status <> 'entregado' or (delivered_at is not null and receiver_name is not null))
);
create index on public.pickup_requests (customer_id);
create index on public.pickup_requests (status, confirmed_date);

create table public.pickup_request_packages (
  pickup_id uuid not null references public.pickup_requests (id) on delete cascade,
  package_id uuid not null references public.packages (id),
  primary key (pickup_id, package_id)
);
create index on public.pickup_request_packages (package_id);

-- ───────────────────────── notificaciones, eventos y auditoría ─────────────────────────
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id),
  type text not null check (type in ('pago_aprobado', 'pago_rechazado', 'paquete_recibido', 'paquete_rechazado',
    'diferencia_categoria', 'proximo_vencimiento', 'renovacion_pendiente', 'retiro_confirmado',
    'retiro_rechazado', 'paquete_entregado')),
  channel text not null default 'whatsapp' check (channel in ('whatsapp', 'email')),
  -- Variables de la plantilla; el texto se arma con renderTemplate() en el frontend.
  payload jsonb not null default '{}',
  status text not null default 'pendiente' check (status in ('pendiente', 'enviada', 'descartada')),
  dedupe_key text unique,
  reservation_id uuid references public.reservations (id),
  package_id uuid references public.packages (id),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  sent_by uuid references public.profiles (id)
);
create index on public.notifications (status, created_at desc);
create index on public.notifications (customer_id);

create table public.package_events (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id),
  reservation_id uuid not null references public.reservations (id) on delete cascade,
  package_id uuid references public.packages (id),
  type text not null,
  message text not null,
  actor_id uuid,
  created_at timestamptz not null default clock_timestamp()
);
create index on public.package_events (reservation_id, created_at);
create index on public.package_events (customer_id);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text not null,
  details jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index on public.audit_logs (entity, entity_id);
create index on public.audit_logs (created_at desc);
