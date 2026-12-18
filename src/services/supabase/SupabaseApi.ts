// Implementación de TuBoxApi sobre Supabase (Auth + Postgres con RLS + RPC + Storage privado).
// Sólo usa la clave pública "anon": todos los permisos los aplican las políticas RLS y las
// funciones RPC del servidor (ver supabase/migrations). No incluye claves administrativas.
//
// ESTADO: probado contra el proyecto Supabase de desarrollo con cuentas ficticias
// (npm run test:supabase): flujo completo, RLS, Storage privado y funciones de admin.

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { defaultSettings } from '../../domain/defaults'
import { formatDate, formatMoney } from '../../domain/format'
import { renderTemplate, type TemplateVars } from '../../domain/notifications'
import { capacityUsage, RESERVATION_HOLDS_SPACE, reserveLiters } from '../../domain/operations'
import { maxPeriods, validateSettings } from '../../domain/pricing'
import { daysRemaining, deriveOverallStatus, packageBalance, paidUntil } from '../../domain/storage'
import type {
  AuditLog,
  Currency,
  NotificationItem,
  NotificationType,
  Package,
  PackageEvent,
  Payment,
  PaymentReceipt,
  PickupRequest,
  Profile,
  Purchase,
  Reservation,
  Settings,
  StorageLocation,
  StoragePeriod,
  UnregisteredPackage,
} from '../../domain/types'
import { validateUpload } from '../../domain/validation'
import {
  ApiError,
  type CustomerSummary,
  type DashboardStats,
  type InventoryFilter,
  type PaymentFilter,
  type PaymentRow,
  type PickupRow,
  type ReservationBundle,
  type TuBoxApi,
  type UnregisteredInput,
} from '../api'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>

const num = (v: unknown) => (v === null || v === undefined ? undefined : Number(v))

const mapProfile = (r: Row): Profile => ({
  id: r.id,
  email: r.email,
  firstName: r.first_name,
  lastName: r.last_name,
  phone: r.phone,
  whatsapp: r.whatsapp,
  country: r.country,
  city: r.city,
  role: r.role,
  createdAt: r.created_at,
})
const mapReservation = (r: Row): Reservation => ({
  id: r.id,
  code: r.code,
  customerId: r.customer_id,
  categoryCode: r.category_code,
  priceClp: r.price_clp,
  currency: r.currency,
  tariff: r.tariff_snapshot,
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  cancelledReason: r.cancelled_reason ?? undefined,
})
const mapPayment = (r: Row): Payment => ({
  id: r.id,
  customerId: r.customer_id,
  reservationId: r.reservation_id,
  packageId: r.package_id ?? undefined,
  storagePeriodId: r.storage_period_id ?? undefined,
  concept: r.concept,
  amountClp: r.amount_clp,
  currency: r.currency,
  amount: Number(r.amount),
  exchangeRate: Number(r.exchange_rate),
  status: r.status,
  createdAt: r.created_at,
  reviewedAt: r.reviewed_at ?? undefined,
  reviewedBy: r.reviewed_by ?? undefined,
  adminNotes: r.admin_notes ?? undefined,
  receivedAmount: num(r.received_amount),
})
const fileId = (bucket: string, path: string) => `${bucket}:${path}`
const mapReceipt = (r: Row): PaymentReceipt => ({
  id: r.id,
  paymentId: r.payment_id,
  customerId: r.customer_id,
  fileId: fileId('receipts', r.storage_path),
  fileName: r.file_name,
  mimeType: r.mime_type,
  uploadedAt: r.uploaded_at,
  note: r.note ?? undefined,
})
const mapPurchase = (r: Row): Purchase => ({
  id: r.id,
  reservationId: r.reservation_id,
  customerId: r.customer_id,
  store: r.store,
  orderNumber: r.order_number,
  trackingNumber: r.tracking_number ?? undefined,
  description: r.description,
  declaredValue: Number(r.declared_value),
  declaredCurrency: r.declared_currency,
  invoiceFileId: r.invoice_path ? fileId('invoices', r.invoice_path) : undefined,
  invoiceFileName: r.invoice_file_name ?? undefined,
  estimatedDelivery: r.estimated_delivery ?? undefined,
  createdAt: r.created_at,
  inTransitAt: r.in_transit_at ?? undefined,
})
const mapPackage = (r: Row): Package => ({
  id: r.id,
  code: r.code,
  customerId: r.customer_id,
  reservationId: r.reservation_id,
  ediproId: r.edipro_id ?? undefined,
  receivedAt: r.received_at,
  weightKg: Number(r.weight_kg),
  lengthCm: Number(r.length_cm),
  widthCm: Number(r.width_cm),
  heightCm: Number(r.height_cm),
  volumeLiters: Number(r.volume_liters),
  contractedCategory: r.contracted_category,
  actualCategory: r.actual_category,
  photoFileId: r.photo_path ? fileId('package-photos', r.photo_path) : undefined,
  photoException: r.photo_exception ?? undefined,
  locationId: r.location_id ?? undefined,
  locationException: r.location_exception ?? undefined,
  notes: r.notes ?? undefined,
  storageStatus: r.storage_status,
  rejectionReasons: r.rejection_reasons ?? undefined,
  deliveredAt: r.delivered_at ?? undefined,
  deliveredTo: r.delivered_to ?? undefined,
})
const mapPeriod = (r: Row): StoragePeriod => ({
  id: r.id,
  packageId: r.package_id,
  customerId: r.customer_id,
  number: r.number,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  categoryCode: r.category_code,
  priceClp: r.price_clp,
  paymentId: r.payment_id ?? undefined,
  status: r.status,
})
const mapLocation = (r: Row): StorageLocation => ({
  id: r.id,
  code: r.code,
  zone: r.zone,
  capacityLiters: Number(r.capacity_liters),
  active: r.active,
})
const mapPickup = (r: Row, links: Row[]): PickupRequest => ({
  id: r.id,
  customerId: r.customer_id,
  packageIds: links.filter((l) => l.pickup_id === r.id).map((l) => l.package_id),
  requestedDate: r.requested_date,
  requestedSlot: r.requested_slot,
  status: r.status,
  confirmedDate: r.confirmed_date ?? undefined,
  confirmedSlot: r.confirmed_slot ?? undefined,
  customerNotes: r.customer_notes ?? undefined,
  adminNotes: r.admin_notes ?? undefined,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  deliveredAt: r.delivered_at ?? undefined,
  receiverName: r.receiver_name ?? undefined,
  receiverDocument: r.receiver_document ?? undefined,
  earlyDeliveryReason: r.early_delivery_reason ?? undefined,
  earlyDeliveryAuthorizedBy: r.early_delivery_by ?? undefined,
})
const mapUnregistered = (r: Row): UnregisteredPackage => ({
  id: r.id,
  code: r.code,
  ediproId: r.edipro_id ?? undefined,
  trackingNumber: r.tracking_number ?? undefined,
  sender: r.sender ?? undefined,
  labelName: r.label_name,
  description: r.description ?? undefined,
  receivedAt: r.received_at,
  weightKg: Number(r.weight_kg),
  lengthCm: Number(r.length_cm),
  widthCm: Number(r.width_cm),
  heightCm: Number(r.height_cm),
  volumeLiters: Number(r.volume_liters),
  photoFileId: r.photo_path ? fileId('package-photos', r.photo_path) : undefined,
  photoException: r.photo_exception ?? undefined,
  locationId: r.location_id ?? undefined,
  locationException: r.location_exception ?? undefined,
  notes: r.notes ?? undefined,
  status: r.status,
  resolvedAt: r.resolved_at ?? undefined,
  resolutionNotes: r.resolution_notes ?? undefined,
  reservationId: r.reservation_id ?? undefined,
  packageId: r.package_id ?? undefined,
})
const mapEvent = (r: Row): PackageEvent => ({
  id: r.id,
  customerId: r.customer_id,
  reservationId: r.reservation_id,
  packageId: r.package_id ?? undefined,
  type: r.type,
  message: r.message,
  createdAt: r.created_at,
  actorId: r.actor_id ?? undefined,
})

/** Traduce errores de PostgREST/Postgres a ApiError con mensajes en español. */
function toApiError(e: { code?: string; message?: string } | null): ApiError {
  const code = e?.code ?? ''
  const msg = e?.message ?? 'Error inesperado.'
  if (code === '28000' || code === 'PGRST301') return new ApiError('unauthenticated', msg)
  if (code === '42501') return new ApiError('forbidden', msg)
  if (code === 'P0002' || code === 'PGRST116') return new ApiError('not_found', msg)
  if (code === '22023' || code === '23514') return new ApiError('validation', msg)
  if (code === '55000' || code === '23505') return new ApiError('conflict', msg)
  return new ApiError('validation', msg)
}

interface Snapshot {
  reservations: Row[]
  payments: Row[]
  receipts: Row[]
  purchases: Row[]
  packages: Row[]
  periods: Row[]
  pickups: Row[]
  links: Row[]
  events: Row[]
  profiles: Row[]
  locations: Row[]
}

export class SupabaseApi implements TuBoxApi {
  readonly mode = 'supabase' as const
  private sb: SupabaseClient
  private profile: Profile | null = null

  constructor(url: string, anonKey: string) {
    this.sb = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } })
    // Toda función de administración exige rol admin también en el cliente, para dar un error
    // claro. La protección real está en el servidor (RLS + require_admin() en cada RPC).
    const raw = this.admin as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
    this.admin = Object.fromEntries(
      Object.entries(raw).map(([k, fn]) => [k, async (...a: unknown[]) => {
        await this.requireAdmin()
        return fn(...a)
      }]),
    ) as unknown as TuBoxApi['admin']
  }

  private async requireAdmin() {
    const p = this.profile ?? (await this.loadProfile())
    if (!p) throw new ApiError('unauthenticated', 'Tenés que iniciar sesión.')
    if (p.role !== 'admin') throw new ApiError('forbidden', 'Acceso restringido al administrador.')
  }

  now() {
    return new Date()
  }

  private async q<T>(p: PromiseLike<{ data: T | null; error: any }>): Promise<T> {
    const { data, error } = await p
    if (error) throw toApiError(error)
    return data as T
  }

  private async rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
    return this.q<T>(this.sb.rpc(fn, args))
  }

  private async loadProfile(): Promise<Profile | null> {
    const { data } = await this.sb.auth.getUser()
    if (!data.user) return (this.profile = null)
    const row = await this.q<Row>(this.sb.from('profiles').select('*').eq('id', data.user.id).single())
    return (this.profile = mapProfile(row))
  }

  private async uid(): Promise<string> {
    const p = this.profile ?? (await this.loadProfile())
    if (!p) throw new ApiError('unauthenticated', 'Tenés que iniciar sesión.')
    return p.id
  }

  // ───────── autenticación ─────────
  async getCurrentUser() {
    return this.loadProfile()
  }

  onAuthChange(cb: (p: Profile | null) => void) {
    const { data } = this.sb.auth.onAuthStateChange(() => {
      this.loadProfile().then(cb).catch(() => cb(null))
    })
    return () => data.subscription.unsubscribe()
  }

  async signUp(input: Parameters<TuBoxApi['signUp']>[0]) {
    const { error } = await this.sb.auth.signUp({
      email: input.email.trim().toLowerCase(),
      password: input.password,
      options: {
        data: {
          first_name: input.firstName,
          last_name: input.lastName,
          phone: input.phone,
          whatsapp: input.whatsapp,
          country: input.country,
          city: input.city,
        },
        emailRedirectTo: `${window.location.origin}/mi-box`,
      },
    })
    if (error) throw new ApiError(error.status === 422 ? 'conflict' : 'validation', error.message)
    const p = await this.loadProfile()
    if (!p) throw new ApiError('validation', 'Revisá tu email para confirmar la cuenta y después ingresá.')
    return p
  }

  async signIn(email: string, password: string) {
    const { error } = await this.sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
    if (error) throw new ApiError('unauthenticated', 'Email o contraseña incorrectos.')
    return (await this.loadProfile())!
  }

  async signOut() {
    await this.sb.auth.signOut()
    this.profile = null
  }

  async requestPasswordReset(email: string) {
    await this.sb.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: `${window.location.origin}/restablecer` })
    return {}
  }

  async completePasswordReset(_token: string | null, newPassword: string) {
    // Supabase abre la sesión de recuperación desde el enlace del email.
    const { error } = await this.sb.auth.updateUser({ password: newPassword })
    if (error) throw new ApiError('validation', error.message)
  }

  async updateProfile(patch: Parameters<TuBoxApi['updateProfile']>[0]) {
    const id = await this.uid()
    const row = await this.q<Row>(
      this.sb
        .from('profiles')
        .update({
          first_name: patch.firstName,
          last_name: patch.lastName,
          phone: patch.phone,
          whatsapp: patch.whatsapp,
          country: patch.country,
          city: patch.city,
        })
        .eq('id', id)
        .select('*')
        .single(),
    )
    return (this.profile = mapProfile(row))
  }

  // ───────── configuración ─────────
  async getSettings(): Promise<Settings> {
    const [cats, rows] = await Promise.all([
      this.q<Row[]>(this.sb.from('service_categories').select('*').eq('active', true).order('sort_order')),
      this.q<Row[]>(this.sb.from('settings').select('key,value')),
    ])
    const kv = Object.fromEntries(rows.map((r) => [r.key, r.value]))
    const d = defaultSettings()
    return {
      ...d,
      categories: cats.map((c) => ({
        code: c.code,
        name: c.name,
        maxLiters: c.max_liters === null ? null : Number(c.max_liters),
        maxWeightKg: Number(c.max_weight_kg),
        priceClp: c.price_clp,
        sortOrder: c.sort_order,
        description: c.description,
      })),
      limits: kv.limits ?? d.limits,
      periodDays: kv.periods?.periodDays ?? d.periodDays,
      maxStorageDays: kv.periods?.maxStorageDays ?? d.maxStorageDays,
      expiryNoticeDays: kv.periods?.expiryNoticeDays ?? d.expiryNoticeDays,
      arsPerClp: Number(kv.exchange_rate?.arsPerClp ?? d.arsPerClp),
      arsRateUpdatedAt: kv.exchange_rate?.updatedAt ?? d.arsRateUpdatedAt,
      pickupHours: kv.pickup_hours ?? d.pickupHours,
      contact: kv.contact ?? d.contact,
      bankAccounts: kv.bank_accounts ?? [],
      warehouseCapacityLiters: kv.warehouse?.capacityLiters ?? d.warehouseCapacityLiters,
      // Sólo administración puede leerla (RLS); el cliente la recibe con get_shipping_info.
      shipping: kv.shipping ?? undefined,
    }
  }

  // ───────── archivos ─────────
  private async upload(bucket: string, ownerId: string, file: File | Blob, name: string): Promise<string> {
    const err = validateUpload({ type: file.type, size: file.size })
    if (err) throw new ApiError('validation', err)
    const ext = (name.split('.').pop() ?? 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)
    const path = `${ownerId}/${crypto.randomUUID()}.${ext}`
    const { error } = await this.sb.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false })
    if (error) throw new ApiError('forbidden', error.message)
    return path
  }

  async getFileUrl(id: string) {
    const [bucket, ...rest] = id.split(':')
    const { data, error } = await this.sb.storage.from(bucket).createSignedUrl(rest.join(':'), 300)
    if (error || !data) throw new ApiError('not_found', 'Archivo no disponible.')
    return data.signedUrl
  }

  // ───────── lectura agregada ─────────
  /** Trae todo lo visible para el usuario (RLS filtra) y arma los paquetes de datos. */
  private async snapshot(filter?: { reservationIds?: string[]; customerId?: string }): Promise<Snapshot> {
    let resQ = this.sb.from('reservations').select('*').order('created_at', { ascending: false })
    if (filter?.reservationIds) resQ = resQ.in('id', filter.reservationIds)
    if (filter?.customerId) resQ = resQ.eq('customer_id', filter.customerId)
    const reservations = await this.q<Row[]>(resQ)
    const ids = reservations.map((r) => r.id)
    const custIds = [...new Set(reservations.map((r) => r.customer_id))]
    if (!ids.length)
      return { reservations, payments: [], receipts: [], purchases: [], packages: [], periods: [], pickups: [], links: [], events: [], profiles: [], locations: [] }
    const [payments, purchases, packages, events, profiles, locations] = await Promise.all([
      this.q<Row[]>(this.sb.from('payments').select('*').in('reservation_id', ids)),
      this.q<Row[]>(this.sb.from('purchases').select('*').in('reservation_id', ids)),
      this.q<Row[]>(this.sb.from('packages').select('*').in('reservation_id', ids)),
      this.q<Row[]>(this.sb.from('package_events').select('*').in('reservation_id', ids).order('created_at')),
      this.q<Row[]>(this.sb.from('profiles').select('*').in('id', custIds)),
      this.profile?.role === 'admin' ? this.q<Row[]>(this.sb.from('storage_locations').select('*')) : Promise.resolve([] as Row[]),
    ])
    const pkgIds = packages.map((p) => p.id)
    const payIds = payments.map((p) => p.id)
    const [receipts, periods, links] = await Promise.all([
      payIds.length ? this.q<Row[]>(this.sb.from('payment_receipts').select('*').in('payment_id', payIds)) : [],
      pkgIds.length ? this.q<Row[]>(this.sb.from('storage_periods').select('*').in('package_id', pkgIds)) : [],
      pkgIds.length ? this.q<Row[]>(this.sb.from('pickup_request_packages').select('*').in('package_id', pkgIds)) : [],
    ])
    const pickupIds = [...new Set(links.map((l) => l.pickup_id))]
    const pickups = pickupIds.length ? await this.q<Row[]>(this.sb.from('pickup_requests').select('*').in('id', pickupIds)) : []
    return { reservations, payments, receipts, purchases, packages, periods, pickups, links, events, profiles, locations }
  }

  private bundles(s: Snapshot): ReservationBundle[] {
    const now = this.now()
    const pickups = s.pickups.map((p) => mapPickup(p, s.links))
    return s.reservations.map((rr) => {
      const r = mapReservation(rr)
      const pkgRows = s.packages.filter((p) => p.reservation_id === r.id)
      const pkgRow = pkgRows.find((p) => p.storage_status !== 'rechazado') ?? pkgRows.at(-1)
      const pkg = pkgRow ? mapPackage(pkgRow) : undefined
      const payments = s.payments.filter((p) => p.reservation_id === r.id).map(mapPayment)
      const periods = pkg ? s.periods.filter((p) => p.package_id === pkg.id).map(mapPeriod).sort((a, b) => a.number - b.number) : []
      const pk = pkg ? pickups.filter((p) => p.packageIds.includes(pkg.id)) : []
      const purchaseRow = s.purchases.find((p) => p.reservation_id === r.id)
      const purchase = purchaseRow ? mapPurchase(purchaseRow) : undefined
      const stored = pkg?.storageStatus === 'en_almacenamiento'
      const expiresAt = stored ? paidUntil(periods) ?? undefined : undefined
      const pendingRenewal = payments.some((p) => p.concept === 'renovacion' && p.status !== 'aprobado' && p.status !== 'anulado')
      const loc = pkg?.locationId ? s.locations.find((l) => l.id === pkg.locationId) : undefined
      return {
        reservation: r,
        customer: mapProfile(s.profiles.find((p) => p.id === r.customerId) ?? { id: r.customerId, email: '', first_name: '', last_name: '' }),
        payments,
        receipts: s.receipts.filter((x) => payments.some((p) => p.id === x.payment_id)).map(mapReceipt),
        purchase,
        pkg,
        location: loc ? mapLocation(loc) : undefined,
        periods,
        pickups: pk,
        events: s.events.filter((e) => e.reservation_id === r.id).map(mapEvent),
        overall: deriveOverallStatus({ reservation: r, purchase, pkg, periods, payments, pickups: pk, now }),
        balance: stored ? packageBalance(pkg!, periods, payments, now) : undefined,
        expiresAt,
        daysRemaining: expiresAt ? daysRemaining(expiresAt, now) : undefined,
        canRenew: !!stored && !pendingRenewal && periods.filter((p) => p.status !== 'anulado').length < maxPeriods(r.tariff),
      }
    })
  }

  private pickupRows(s: Snapshot, bundles: ReservationBundle[], onlyIds?: string[]): PickupRow[] {
    return s.pickups
      .filter((p) => !onlyIds || onlyIds.includes(p.id))
      .map((p) => {
        const pickup = mapPickup(p, s.links)
        const packages = pickup.packageIds.map((id) => {
          const b = bundles.find((x) => x.pkg?.id === id)!
          return { pkg: b.pkg!, reservation: b.reservation, blocked: b.balance?.blocked ?? false, reasons: b.balance?.reasons ?? [] }
        })
        return {
          pickup,
          customer: mapProfile(s.profiles.find((x) => x.id === pickup.customerId)!),
          packages,
          blocked: packages.some((x) => x.blocked),
        }
      })
  }

  // ───────── cliente ─────────
  async createReservation(input: { categoryCode: string; currency: Currency }) {
    const row = await this.rpc<Row>('create_reservation', { p_category: input.categoryCode, p_currency: input.currency })
    return mapReservation(row)
  }
  async listMyReservations() {
    const uid = await this.uid()
    return this.bundles(await this.snapshot({ customerId: uid }))
  }
  async getReservation(id: string) {
    await this.uid()
    const b = this.bundles(await this.snapshot({ reservationIds: [id] }))[0]
    if (!b) throw new ApiError('not_found', 'Reserva no encontrada.')
    if (['pago_aprobado', 'compra_registrada', 'paquete_en_camino'].includes(b.reservation.status))
      b.shipping = await this.rpc('get_shipping_info', { p_reservation: id })
    return b
  }
  async cancelReservation(id: string) {
    await this.rpc('cancel_reservation', { p_reservation: id })
  }
  async changePaymentCurrency(paymentId: string, currency: Currency) {
    return mapPayment(await this.rpc<Row>('change_payment_currency', { p_payment: paymentId, p_currency: currency }))
  }
  async uploadReceipt(paymentId: string, file: File | Blob, fileName: string, note?: string) {
    const uid = await this.uid()
    const path = await this.upload('receipts', uid, file, fileName)
    await this.rpc('attach_receipt', { p_payment: paymentId, p_path: path, p_file_name: fileName, p_mime: file.type, p_size: file.size, p_note: note ?? null })
  }
  async registerPurchase(reservationId: string, input: Parameters<TuBoxApi['registerPurchase']>[1], invoice?: { file: File | Blob; name: string }) {
    const uid = await this.uid()
    const path = invoice ? await this.upload('invoices', uid, invoice.file, invoice.name) : null
    const row = await this.rpc<Row>('register_purchase', {
      p_reservation: reservationId,
      p_store: input.store,
      p_order: input.orderNumber,
      p_tracking: input.trackingNumber ?? null,
      p_description: input.description,
      p_value: input.declaredValue,
      p_value_currency: input.declaredCurrency,
      p_invoice_path: path,
      p_invoice_name: invoice?.name ?? null,
      p_eta: input.estimatedDelivery ?? null,
    })
    return mapPurchase(row)
  }
  async markInTransit(reservationId: string) {
    await this.rpc('mark_in_transit', { p_reservation: reservationId })
  }
  async requestRenewal(packageId: string, currency: Currency) {
    return mapPayment(await this.rpc<Row>('request_renewal', { p_package: packageId, p_currency: currency }))
  }
  async createPickupRequest(input: { packageIds: string[]; date: string; slot: string; notes?: string }) {
    const row = await this.rpc<Row>('create_pickup_request', { p_packages: input.packageIds, p_date: input.date, p_slot: input.slot, p_notes: input.notes ?? null })
    return mapPickup(row, input.packageIds.map((package_id) => ({ pickup_id: row.id, package_id })))
  }
  async cancelPickupRequest(id: string) {
    await this.rpc('cancel_pickup_request', { p_id: id })
  }
  async listMyPickups() {
    const uid = await this.uid()
    const s = await this.snapshot({ customerId: uid })
    return this.pickupRows(s, this.bundles(s))
  }

  // ───────── administración ─────────
  private renderNotification(r: Row, customer: Profile): string {
    const p = r.payload ?? {}
    const vars: TemplateVars = {
      nombre: customer.firstName,
      reserva: p.reserva,
      paquete: p.paquete,
      categoria: p.categoria,
      motivo: p.motivo,
      dias: p.dias,
      horario: p.horario,
      fecha: p.fecha ? formatDate(p.fecha) : undefined,
      importe: p.amount ? formatMoney(Number(p.amount), p.currency) : p.amountClp ? formatMoney(Number(p.amountClp), 'CLP') : undefined,
    }
    return renderTemplate(r.type as NotificationType, vars)
  }

  admin: TuBoxApi['admin'] = {
    dashboard: async () => {
      await this.admin.runExpiryCheck()
      const [s, settings, notifs] = await Promise.all([this.snapshot(), this.getSettings(), this.q<Row[]>(this.sb.from('notifications').select('id').eq('status', 'pendiente'))])
      const b = this.bundles(s)
      const now = this.now()
      const stored = b.filter((x) => x.pkg?.storageStatus === 'en_almacenamiento')
      const pendingUnreg = await this.q<Row[]>(this.sb.from('unregistered_packages').select('volume_liters').eq('status', 'pendiente'))
      const reserved = b
        .filter((x) => RESERVATION_HOLDS_SPACE.includes(x.reservation.status) && !(x.pkg && x.pkg.storageStatus !== 'rechazado'))
        .reduce((a, x) => a + reserveLiters(x.reservation.categoryCode, x.reservation.tariff.categories, x.reservation.tariff.limits), 0)
      const approved = s.payments.map(mapPayment).filter((p) => p.status === 'aprobado')
      const month = now.toISOString().slice(0, 7)
      const occupied = stored.reduce((a, x) => a + (x.pkg?.volumeLiters ?? 0), 0) + pendingUnreg.reduce((a, u) => a + Number(u.volume_liters), 0)
      const usage = capacityUsage(occupied, reserved, settings.warehouseCapacityLiters)
      const rows = this.pickupRows(s, b)
      const received: Record<Currency, number> = { CLP: 0, ARS: 0 }
      approved.forEach((p) => (received[p.currency] += p.receivedAmount ?? p.amount))
      const stats: DashboardStats = {
        packagesInStorage: stored.length,
        activeReservations: b.filter((x) => !['finalizada', 'cancelada'].includes(x.reservation.status)).length,
        paymentsInReview: s.payments.filter((p) => p.status === 'en_revision').length,
        upcomingExpirations: stored.filter((x) => (x.daysRemaining ?? 99) <= settings.expiryNoticeDays).map((x) => ({ bundle: x, days: x.daysRemaining! })).sort((a, z) => a.days - z.days),
        pickupsRequested: rows.filter((r) => r.pickup.status === 'solicitado').length,
        pickupsConfirmed: rows.filter((r) => r.pickup.status === 'confirmado'),
        incomeClpMonth: approved.filter((p) => p.reviewedAt?.slice(0, 7) === month).reduce((a, p) => a + p.amountClp, 0),
        incomeClpTotal: approved.reduce((a, p) => a + p.amountClp, 0),
        receivedByCurrency: received,
        pendingBalanceClp: s.payments.filter((p) => p.concept !== 'reserva' && ['pendiente', 'en_revision', 'rechazado'].includes(p.status)).reduce((a, p) => a + p.amount_clp, 0),
        occupiedLiters: Math.round(occupied),
        reservedLiters: Math.round(usage.reservedLiters),
        committedLiters: Math.round(usage.committedLiters),
        capacityLiters: settings.warehouseCapacityLiters,
        occupancyPct: Math.round((usage.committedLiters / settings.warehouseCapacityLiters) * 1000) / 10,
        notificationsPending: notifs.length,
      }
      return stats
    },
    listCustomers: async (q?: string) => {
      const [profiles, s] = await Promise.all([this.q<Row[]>(this.sb.from('profiles').select('*').eq('role', 'customer').order('last_name')), this.snapshot()])
      const b = this.bundles(s)
      const term = q?.trim().toLowerCase()
      return profiles
        .map(mapProfile)
        .filter((p) => !term || `${p.firstName} ${p.lastName} ${p.email} ${p.phone} ${p.city}`.toLowerCase().includes(term) || b.some((x) => x.customer.id === p.id && x.reservation.code.toLowerCase().includes(term)))
        .map<CustomerSummary>((p) => {
          const mine = b.filter((x) => x.customer.id === p.id)
          return {
            profile: p,
            reservations: mine.length,
            packagesInStorage: mine.filter((x) => x.pkg?.storageStatus === 'en_almacenamiento').length,
            pendingClp: mine.reduce((a, x) => a + (x.balance?.pendingClp ?? 0), 0),
          }
        })
    },
    getCustomer: async (id: string) => {
      const profile = mapProfile(await this.q<Row>(this.sb.from('profiles').select('*').eq('id', id).single()))
      const s = await this.snapshot({ customerId: id })
      const bundles = this.bundles(s)
      return {
        profile,
        bundles,
        payments: bundles.flatMap((x) => x.payments.map((p) => ({ payment: p, receipts: x.receipts.filter((r) => r.paymentId === p.id), customer: profile, reservation: x.reservation, pkg: x.pkg }))),
        pickups: this.pickupRows(s, bundles),
      }
    },
    listPayments: async (f: PaymentFilter = {}) => {
      const b = this.bundles(await this.snapshot())
      const rows: PaymentRow[] = b.flatMap((x) =>
        x.payments.map((p) => ({ payment: p, receipts: x.receipts.filter((r) => r.paymentId === p.id), customer: x.customer, reservation: x.reservation, pkg: x.pkg })),
      )
      return rows
        .filter((r) => !f.status || f.status === 'todos' || r.payment.status === f.status)
        .filter((r) => !f.concept || f.concept === 'todos' || r.payment.concept === f.concept)
        .sort((a, z) => z.payment.createdAt.localeCompare(a.payment.createdAt))
    },
    reviewPayment: async (paymentId, input) => {
      await this.rpc('admin_review_payment', { p_payment: paymentId, p_approve: input.approve, p_notes: input.notes ?? null, p_received: input.receivedAmount ?? null })
    },
    listReservationsAwaitingPackage: async () => {
      const b = this.bundles(await this.snapshot())
      return b.filter((x) => ['pago_aprobado', 'compra_registrada', 'paquete_en_camino'].includes(x.reservation.status) && !(x.pkg && x.pkg.storageStatus !== 'rechazado'))
    },
    receivePackage: async (input, photo) => {
      const r = await this.getReservation(input.reservationId)
      const path = photo ? await this.upload('package-photos', r.customer.id, photo.file, photo.name) : null
      const row = await this.rpc<Row>('admin_receive_package', {
        p_reservation: input.reservationId,
        p_weight: input.weightKg,
        p_l: input.lengthCm,
        p_w: input.widthCm,
        p_h: input.heightCm,
        p_location: input.locationId ?? null,
        p_edipro: input.ediproId ?? null,
        p_notes: input.notes ?? null,
        p_received_at: input.receivedAt ?? null,
        p_photo_path: path,
        p_photo_exception: input.photoException ?? null,
        p_location_exception: input.locationException ?? null,
      })
      const pkg = mapPackage(row)
      const after = await this.getReservation(input.reservationId)
      return { pkg, admitted: pkg.storageStatus !== 'rechazado', differencePayment: after.payments.find((p) => p.concept === 'diferencia_categoria' && p.packageId === pkg.id) }
    },
    listInventory: async (f: InventoryFilter = {}) => {
      const settings = await this.getSettings()
      const term = f.q?.trim().toLowerCase()
      return this.bundles(await this.snapshot())
        .filter((b) => b.pkg)
        .filter((b) => {
          const st = f.status ?? 'en_almacenamiento'
          const d = b.daysRemaining ?? 0
          if (st === 'todos') return true
          if (st === 'vencido') return b.pkg!.storageStatus === 'en_almacenamiento' && d <= 0
          if (st === 'por_vencer') return b.pkg!.storageStatus === 'en_almacenamiento' && d > 0 && d <= settings.expiryNoticeDays
          return b.pkg!.storageStatus === st
        })
        .filter((b) => !f.locationId || b.pkg!.locationId === f.locationId)
        .filter((b) => !term || [b.pkg!.code, b.pkg!.ediproId, b.reservation.code, b.purchase?.store, b.customer.firstName, b.customer.lastName, b.customer.email].filter(Boolean).some((x) => x!.toLowerCase().includes(term)))
        .sort((a, z) => a.pkg!.receivedAt.localeCompare(z.pkg!.receivedAt))
    },
    movePackage: async (packageId, locationId) => {
      await this.rpc('admin_move_package', { p_package: packageId, p_location: locationId })
    },
    listLocations: async () => {
      const [locs, pkgs, unreg] = await Promise.all([
        this.q<Row[]>(this.sb.from('storage_locations').select('*').order('code')),
        this.q<Row[]>(this.sb.from('packages').select('location_id,volume_liters').eq('storage_status', 'en_almacenamiento')),
        this.q<Row[]>(this.sb.from('unregistered_packages').select('location_id,volume_liters').eq('status', 'pendiente')),
      ])
      return locs.map((l) => {
        const mine = [...pkgs, ...unreg].filter((p) => p.location_id === l.id)
        return { ...mapLocation(l), packages: mine.length, usedLiters: Math.round(mine.reduce((a, p) => a + Number(p.volume_liters), 0)) }
      })
    },
    listPickups: async (status = 'todos') => {
      const s = await this.snapshot()
      return this.pickupRows(s, this.bundles(s))
        .filter((r) => status === 'todos' || r.pickup.status === status)
        .sort((a, z) => (a.pickup.confirmedDate ?? a.pickup.requestedDate).localeCompare(z.pickup.confirmedDate ?? z.pickup.requestedDate))
    },
    confirmPickup: async (id, input) => {
      await this.rpc('admin_confirm_pickup', { p_id: id, p_date: input.date ?? null, p_slot: input.slot ?? null, p_notes: input.notes ?? null })
    },
    rejectPickup: async (id, notes) => {
      await this.rpc('admin_reject_pickup', { p_id: id, p_notes: notes })
    },
    registerDelivery: async (id, input) => {
      await this.rpc('admin_register_delivery', {
        p_id: id,
        p_receiver: input.receiverName,
        p_document: input.receiverDocument,
        p_early_reason: input.earlyDeliveryReason ?? null,
      })
    },
    setPackagePhoto: async (packageId, photo) => {
      const k = await this.q<Row>(this.sb.from('packages').select('customer_id').eq('id', packageId).single())
      const path = await this.upload('package-photos', k.customer_id, photo.file, photo.name)
      await this.rpc('admin_set_package_photo', { p_package: packageId, p_path: path })
    },
    listUnregistered: async (status = 'pendiente') => {
      let q = this.sb.from('unregistered_packages').select('*').order('received_at')
      if (status !== 'todos') q = q.eq('status', status)
      return (await this.q<Row[]>(q)).map(mapUnregistered)
    },
    registerUnregistered: async (input: UnregisteredInput, photo) => {
      const path = photo ? await this.upload('package-photos', 'sin-registro', photo.file, photo.name) : null
      const row = await this.rpc<Row>('admin_register_unregistered', {
        p_label_name: input.labelName,
        p_weight: input.weightKg,
        p_l: input.lengthCm,
        p_w: input.widthCm,
        p_h: input.heightCm,
        p_edipro: input.ediproId ?? null,
        p_tracking: input.trackingNumber ?? null,
        p_sender: input.sender ?? null,
        p_description: input.description ?? null,
        p_received_at: input.receivedAt ?? null,
        p_location: input.locationId ?? null,
        p_notes: input.notes ?? null,
        p_photo_path: path,
        p_photo_exception: input.photoException ?? null,
        p_location_exception: input.locationException ?? null,
      })
      return mapUnregistered(row)
    },
    assignUnregistered: async (id, reservationId) => {
      const [u, r] = await Promise.all([
        this.q<Row>(this.sb.from('unregistered_packages').select('*').eq('id', id).single()),
        this.q<Row>(this.sb.from('reservations').select('customer_id').eq('id', reservationId).single()),
      ])
      // La foto se copia a la carpeta del cliente para que pueda verla con su propia sesión.
      let path: string | null = null
      if (u.photo_path) {
        const ext = String(u.photo_path).split('.').pop() ?? 'jpg'
        path = `${r.customer_id}/${crypto.randomUUID()}.${ext}`
        const { error } = await this.sb.storage.from('package-photos').copy(u.photo_path, path)
        if (error) throw new ApiError('validation', `No se pudo copiar la foto: ${error.message}`)
      }
      const row = await this.rpc<Row>('admin_assign_unregistered', { p_id: id, p_reservation: reservationId, p_photo_path: path })
      const pkg = mapPackage(row)
      const after = await this.getReservation(reservationId)
      return { pkg, admitted: pkg.storageStatus !== 'rechazado', differencePayment: after.payments.find((p) => p.concept === 'diferencia_categoria' && p.packageId === pkg.id) }
    },
    closeUnregistered: async (id, input) => {
      await this.rpc('admin_close_unregistered', { p_id: id, p_status: input.status, p_notes: input.notes })
    },
    listNotifications: async (status = 'pendiente') => {
      let q = this.sb.from('notifications').select('*').order('created_at', { ascending: false })
      if (status !== 'todas') q = q.eq('status', status)
      const rows = await this.q<Row[]>(q)
      const ids = [...new Set(rows.map((r) => r.customer_id))]
      const profiles = ids.length ? (await this.q<Row[]>(this.sb.from('profiles').select('*').in('id', ids))).map(mapProfile) : []
      return rows.map((r) => {
        const customer = profiles.find((p) => p.id === r.customer_id)!
        const n: NotificationItem = {
          id: r.id,
          customerId: r.customer_id,
          type: r.type,
          channel: r.channel,
          body: this.renderNotification(r, customer),
          status: r.status,
          createdAt: r.created_at,
          sentAt: r.sent_at ?? undefined,
          dedupeKey: r.dedupe_key ?? undefined,
          reservationId: r.reservation_id ?? undefined,
          packageId: r.package_id ?? undefined,
        }
        return { ...n, customer }
      })
    },
    setNotificationStatus: async (id, status) => {
      await this.rpc('admin_set_notification_status', { p_id: id, p_status: status })
    },
    runExpiryCheck: async () => this.rpc<number>('admin_run_expiry_check', {}),
    updateSettings: async (patch: Partial<Settings>) => {
      const cur = await this.getSettings()
      const next = { ...cur, ...patch }
      const errs = validateSettings(next)
      if (errs.length) throw new ApiError('validation', errs.join(' '))
      for (const c of next.categories) {
        await this.q(this.sb.from('service_categories').update({ price_clp: c.priceClp, max_weight_kg: c.maxWeightKg, max_liters: c.maxLiters }).eq('code', c.code).select())
      }
      const rows = [
        { key: 'limits', value: next.limits, visibility: 'public' },
        { key: 'periods', value: { periodDays: next.periodDays, maxStorageDays: next.maxStorageDays, expiryNoticeDays: next.expiryNoticeDays }, visibility: 'public' },
        {
          key: 'exchange_rate',
          value: { arsPerClp: next.arsPerClp, updatedAt: next.arsPerClp !== cur.arsPerClp ? new Date().toISOString() : cur.arsRateUpdatedAt },
          visibility: 'public',
        },
        { key: 'pickup_hours', value: next.pickupHours, visibility: 'public' },
        { key: 'contact', value: next.contact, visibility: 'public' },
        { key: 'bank_accounts', value: next.bankAccounts, visibility: 'authenticated' },
        { key: 'warehouse', value: { capacityLiters: next.warehouseCapacityLiters }, visibility: 'admin' },
        ...(next.shipping ? [{ key: 'shipping', value: next.shipping, visibility: 'admin' }] : []),
      ]
      await this.q(this.sb.from('settings').upsert(rows).select())
      return this.getSettings()
    },
    listAudit: async (limit = 200) => {
      const rows = await this.q<Row[]>(this.sb.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(limit))
      return rows.map<AuditLog>((r) => ({ id: String(r.id), actorId: r.actor_id, action: r.action, entity: r.entity, entityId: r.entity_id, details: r.details ?? undefined, createdAt: r.created_at }))
    },
  }
}
