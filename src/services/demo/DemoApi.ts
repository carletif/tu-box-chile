// Implementación local (modo demostración) de TuBoxApi.
// Replica en el navegador las reglas de acceso que en Supabase aplican las políticas RLS:
// un cliente sólo accede a sus propios datos y las operaciones administrativas exigen rol admin.

import { defaultSettings, defaultShipping } from '../../domain/defaults'
import { formatDate, formatMoney, isoDateInSantiago } from '../../domain/format'
import { renderTemplate, type TemplateVars } from '../../domain/notifications'
import {
  capacityUsage,
  ediproProblem,
  isEarlyDelivery,
  isJustified,
  MIN_JUSTIFICATION,
  normalizeEdipro,
  paymentShortfall,
  pickupSlotProblem,
  RESERVATION_HOLDS_SPACE,
  reserveLiters,
} from '../../domain/operations'
import {
  categoryDifferenceClp,
  classifyPackage,
  convertFromClp,
  maxPeriods,
  priceFor,
  takeTariffSnapshot,
  validateSettings,
} from '../../domain/pricing'
import {
  addDays,
  daysRemaining,
  deriveOverallStatus,
  packageBalance,
  paidUntil,
} from '../../domain/storage'
import type {
  AuditLog,
  CategoryCode,
  Currency,
  NotificationItem,
  NotificationStatus,
  NotificationType,
  Package,
  PackageEvent,
  Payment,
  PaymentConcept,
  PaymentReceipt,
  PickupRequest,
  PickupStatus,
  Profile,
  Purchase,
  Reservation,
  ReservationStatus,
  Settings,
  StorageLocation,
  StoragePeriod,
  UnregisteredPackage,
} from '../../domain/types'
import {
  isEmail,
  isPhone,
  isYmd,
  passwordProblems,
  requireText,
  validateUpload,
} from '../../domain/validation'
import {
  ApiError,
  type CustomerSummary,
  type DashboardStats,
  type InventoryFilter,
  type PaymentFilter,
  type PaymentRow,
  type PickupRow,
  type ProfilePatch,
  type PurchaseInput,
  type ReceivePackageInput,
  type ReservationBundle,
  type SignUpInput,
  type TuBoxApi,
  type UnregisteredInput,
} from '../api'
import type { Persistence, StoredFile } from './persistence'

interface Credential {
  userId: string
  email: string
  salt: string
  hash: string
}

export interface DemoDb {
  version: 1
  credentials: Credential[]
  profiles: Profile[]
  settings: Settings
  reservations: Reservation[]
  payments: Payment[]
  receipts: PaymentReceipt[]
  purchases: Purchase[]
  packages: Package[]
  periods: StoragePeriod[]
  locations: StorageLocation[]
  pickups: PickupRequest[]
  unregistered: UnregisteredPackage[]
  notifications: NotificationItem[]
  events: PackageEvent[]
  audit: AuditLog[]
  resetTokens: { token: string; userId: string; expiresAt: string }[]
  fileOwners: Record<string, string>
  clockOffsetDays: number
}

const ACTIVE_RES: ReservationStatus[] = [
  'reserva_creada',
  'pago_pendiente',
  'pago_en_revision',
  'pago_rechazado',
  'pago_aprobado',
  'compra_registrada',
  'paquete_en_camino',
  'paquete_recibido',
]

function uid(): string {
  return crypto.randomUUID()
}

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
function randomCode(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return `${prefix}-${Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')}`
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 100_000, hash: 'SHA-256' },
    key,
    256,
  )
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('')
}

function emptyDb(now: Date): DemoDb {
  return {
    version: 1,
    credentials: [],
    profiles: [],
    settings: defaultSettings(now),
    reservations: [],
    payments: [],
    receipts: [],
    purchases: [],
    packages: [],
    periods: [],
    locations: [],
    pickups: [],
    unregistered: [],
    notifications: [],
    events: [],
    audit: [],
    resetTokens: [],
    fileOwners: {},
    clockOffsetDays: 0,
  }
}

export interface DemoApiOptions {
  persistence: Persistence
  /** Reloj base (para pruebas). */
  clock?: () => Date
}

export class DemoApi implements TuBoxApi {
  readonly mode = 'demo' as const
  private db: DemoDb
  private userId: string | null
  private listeners = new Set<(p: Profile | null) => void>()
  private baseClock: () => Date
  private p: Persistence

  constructor(opts: DemoApiOptions) {
    this.p = opts.persistence
    this.baseClock = opts.clock ?? (() => new Date())
    const raw = this.p.loadDb()
    this.db = raw ? (JSON.parse(raw) as DemoDb) : emptyDb(this.baseClock())
    // Bases guardadas por versiones anteriores de la demo.
    this.db.unregistered ??= []
    this.db.settings.shipping ??= defaultShipping()
    this.userId = this.p.loadSession()
    if (this.userId && !this.db.profiles.some((x) => x.id === this.userId)) this.userId = null
  }

  /** Acceso directo a la base (sólo para semillas y pruebas). */
  get rawDb(): DemoDb {
    return this.db
  }

  isEmpty(): boolean {
    return this.db.profiles.length === 0
  }

  now(): Date {
    return new Date(this.baseClock().getTime() + this.db.clockOffsetDays * 86_400_000)
  }

  private save() {
    this.p.saveDb(JSON.stringify(this.db))
  }

  // ───────────────────────── helpers de acceso ─────────────────────────

  private me(): Profile {
    const p = this.db.profiles.find((x) => x.id === this.userId)
    if (!p) throw new ApiError('unauthenticated', 'Tenés que iniciar sesión.')
    return p
  }

  private requireAdmin(): Profile {
    const p = this.me()
    if (p.role !== 'admin') throw new ApiError('forbidden', 'Acceso restringido al administrador.')
    return p
  }

  private assertOwnerOrAdmin(customerId: string) {
    const p = this.me()
    if (p.role !== 'admin' && p.id !== customerId)
      throw new ApiError('forbidden', 'No tenés permiso para ver estos datos.')
  }

  private profile(id: string): Profile {
    const p = this.db.profiles.find((x) => x.id === id)
    if (!p) throw new ApiError('not_found', 'Cliente no encontrado.')
    return p
  }

  private audit(action: string, entity: string, entityId: string, details?: Record<string, unknown>) {
    this.db.audit.push({
      id: uid(),
      actorId: this.userId,
      action,
      entity,
      entityId,
      details,
      createdAt: this.now().toISOString(),
    })
  }

  private event(r: Reservation, type: string, message: string, packageId?: string) {
    this.db.events.push({
      id: uid(),
      customerId: r.customerId,
      reservationId: r.id,
      packageId,
      type,
      message,
      createdAt: this.now().toISOString(),
      actorId: this.userId ?? undefined,
    })
  }

  private setResStatus(r: Reservation, status: ReservationStatus, message: string) {
    const before = r.status
    r.status = status
    r.updatedAt = this.now().toISOString()
    this.event(r, status, message)
    this.audit('reservation.status', 'reservations', r.id, { from: before, to: status })
  }

  private notify(customerId: string, type: NotificationType, vars: Omit<TemplateVars, 'nombre'>, extra: Partial<NotificationItem> = {}) {
    if (extra.dedupeKey && this.db.notifications.some((n) => n.dedupeKey === extra.dedupeKey)) return false
    const c = this.profile(customerId)
    this.db.notifications.push({
      id: uid(),
      customerId,
      type,
      channel: 'whatsapp',
      body: renderTemplate(type, { nombre: c.firstName, ...vars }),
      status: 'pendiente',
      createdAt: this.now().toISOString(),
      ...extra,
    })
    return true
  }

  private uniqueCode(prefix: string, taken: (c: string) => boolean): string {
    for (;;) {
      const c = randomCode(prefix)
      if (!taken(c)) return c
    }
  }

  private async storeFile(ownerId: string, file: File | Blob, name: string): Promise<string> {
    const err = validateUpload({ type: file.type, size: file.size })
    if (err) throw new ApiError('validation', err)
    const id = uid()
    const f: StoredFile = { id, ownerId, name: name.slice(0, 120), mimeType: file.type, size: file.size, blob: file }
    await this.p.putFile(f)
    this.db.fileOwners[id] = ownerId
    return id
  }

  private reservation(id: string): Reservation {
    const r = this.db.reservations.find((x) => x.id === id)
    if (!r) throw new ApiError('not_found', 'Reserva no encontrada.')
    this.assertOwnerOrAdmin(r.customerId)
    return r
  }

  private activePackageOf(reservationId: string): Package | undefined {
    return this.db.packages.find((p) => p.reservationId === reservationId && p.storageStatus !== 'rechazado')
      ?? this.db.packages.filter((p) => p.reservationId === reservationId).at(-1)
  }

  /** Litros en bodega y comprometidos por reservas activas sin paquete. */
  private capacity(excludeReservationId?: string) {
    const s = this.db.settings
    const stored = this.db.packages.filter((p) => p.storageStatus === 'en_almacenamiento').reduce((a, p) => a + p.volumeLiters, 0)
    const pending = this.db.unregistered.filter((u) => u.status === 'pendiente').reduce((a, u) => a + u.volumeLiters, 0)
    const reserved = this.db.reservations
      .filter((r) => r.id !== excludeReservationId && RESERVATION_HOLDS_SPACE.includes(r.status))
      .filter((r) => !this.db.packages.some((p) => p.reservationId === r.id && p.storageStatus !== 'rechazado'))
      .reduce((a, r) => a + reserveLiters(r.categoryCode, r.tariff.categories, r.tariff.limits), 0)
    return capacityUsage(stored + pending, reserved, s.warehouseCapacityLiters)
  }

  private locationUsedLiters(locationId: string): number {
    return (
      this.db.packages.filter((p) => p.locationId === locationId && p.storageStatus === 'en_almacenamiento').reduce((a, p) => a + p.volumeLiters, 0) +
      this.db.unregistered.filter((u) => u.locationId === locationId && u.status === 'pendiente').reduce((a, u) => a + u.volumeLiters, 0)
    )
  }

  /** Valida ubicación (activa y con lugar) o la excepción justificada. Devuelve la ubicación elegida. */
  private checkPlacement(volumeLiters: number, locationId: string | undefined, locationException: string | undefined): StorageLocation | undefined {
    if (!locationId) {
      if (!isJustified(locationException))
        throw new ApiError('validation', `Asigná la ubicación física del paquete o justificá por qué no se puede (mínimo ${MIN_JUSTIFICATION} caracteres).`)
      return undefined
    }
    const loc = this.db.locations.find((l) => l.id === locationId && l.active)
    if (!loc) throw new ApiError('validation', 'Ubicación inválida.')
    if (this.locationUsedLiters(loc.id) + volumeLiters > loc.capacityLiters)
      throw new ApiError('conflict', `La ubicación ${loc.code} no tiene lugar para ${volumeLiters} L. Elegí otra ubicación.`)
    return loc
  }

  private checkWarehouseRoom(volumeLiters: number, excludeReservationId?: string) {
    const c = this.capacity(excludeReservationId)
    if (c.storedLiters + volumeLiters > c.capacityLiters)
      throw new ApiError('conflict', `La bodega no tiene lugar para ${volumeLiters} L (ocupados ${Math.round(c.storedLiters)} de ${c.capacityLiters} L).`)
  }

  private checkEdipro(raw: string | undefined, ignore?: { unregisteredId?: string }): string | undefined {
    const id = normalizeEdipro(raw)
    const problem = ediproProblem(id)
    if (problem) throw new ApiError('validation', problem)
    if (!id) return undefined
    const dupPkg = this.db.packages.find((p) => p.ediproId?.toUpperCase() === id)
    const dupUnreg = this.db.unregistered.find((u) => u.id !== ignore?.unregisteredId && u.status === 'pendiente' && u.ediproId === id)
    if (dupPkg || dupUnreg)
      throw new ApiError('conflict', `El identificador EdiPro ${id} ya está registrado (${dupPkg ? `paquete ${dupPkg.code}` : `sin registro ${dupUnreg!.code}`}).`)
    return id
  }

  private checkReceivedAt(raw: string | undefined, notBefore?: string): string {
    const receivedAt = raw ? new Date(raw).toISOString() : this.now().toISOString()
    if (Number.isNaN(Date.parse(receivedAt)) || Date.parse(receivedAt) > this.now().getTime() + 10 * 60_000)
      throw new ApiError('validation', 'La fecha de recepción no puede ser futura.')
    if (notBefore && receivedAt < notBefore) throw new ApiError('validation', 'La fecha de recepción no puede ser anterior a la reserva.')
    return receivedAt
  }

  /** Recepción de un paquete en una reserva (validaciones + alta + período + diferencia). No guarda. */
  private admitPackage(r: Reservation, input: ReceivePackageInput, photoFileId: string | undefined) {
    if (!['pago_aprobado', 'compra_registrada', 'paquete_en_camino'].includes(r.status))
      throw new ApiError('conflict', 'La reserva no tiene el pago aprobado o ya tiene un paquete recibido.')
    if (this.db.packages.some((p) => p.reservationId === r.id && p.storageStatus !== 'rechazado'))
      throw new ApiError('conflict', 'La reserva ya tiene un paquete asociado.')
    const receivedAt = this.checkReceivedAt(input.receivedAt, r.createdAt)
    const ediproId = this.checkEdipro(input.ediproId)
    const cls = classifyPackage(input, r.tariff.categories, this.db.settings.limits)
    if (cls.ok) {
      if (!photoFileId && !isJustified(input.photoException))
        throw new ApiError('validation', `Subí la foto exterior del paquete o justificá por qué no se puede (mínimo ${MIN_JUSTIFICATION} caracteres).`)
      this.checkPlacement(cls.volumeLiters, input.locationId, input.locationException)
      this.checkWarehouseRoom(cls.volumeLiters, r.id)
    }
    const pkg: Package = {
      id: uid(),
      code: this.uniqueCode('PKG', (c) => this.db.packages.some((x) => x.code === c)),
      customerId: r.customerId,
      reservationId: r.id,
      ediproId,
      receivedAt,
      weightKg: input.weightKg,
      lengthCm: input.lengthCm,
      widthCm: input.widthCm,
      heightCm: input.heightCm,
      volumeLiters: cls.volumeLiters,
      contractedCategory: r.categoryCode,
      actualCategory: cls.ok ? cls.category : null,
      photoFileId,
      photoException: cls.ok && !photoFileId ? input.photoException!.trim().slice(0, 500) : undefined,
      locationId: cls.ok ? input.locationId || undefined : undefined,
      locationException: cls.ok && !input.locationId ? input.locationException!.trim().slice(0, 500) : undefined,
      notes: input.notes?.slice(0, 1000),
      storageStatus: cls.ok ? 'en_almacenamiento' : 'rechazado',
      rejectionReasons: cls.ok ? undefined : cls.violations.map((v) => v.message),
    }
    this.db.packages.push(pkg)
    this.audit('package.receive', 'packages', pkg.id, {
      admitted: cls.ok,
      category: pkg.actualCategory,
      volume: pkg.volumeLiters,
      weight: pkg.weightKg,
      ediproId,
      photoException: pkg.photoException,
      locationException: pkg.locationException,
    })
    if (!cls.ok) {
      this.event(r, 'paquete_rechazado', `Paquete no admitido: ${pkg.rejectionReasons!.join(' ')}`, pkg.id)
      this.notify(r.customerId, 'paquete_rechazado', { reserva: r.code, motivo: pkg.rejectionReasons!.join(' ') }, { reservationId: r.id, packageId: pkg.id })
      return { pkg, admitted: false }
    }
    const reservationPayment = this.db.payments.find((p) => p.reservationId === r.id && p.concept === 'reserva' && p.status === 'aprobado')
    const period: StoragePeriod = {
      id: uid(),
      packageId: pkg.id,
      customerId: r.customerId,
      number: 1,
      startsAt: receivedAt,
      endsAt: addDays(receivedAt, r.tariff.periodDays),
      categoryCode: r.categoryCode,
      priceClp: r.priceClp,
      paymentId: reservationPayment?.id,
      status: 'pagado',
    }
    this.db.periods.push(period)
    this.setResStatus(r, 'paquete_recibido', `Recibimos tu paquete ${pkg.code}.`)
    this.db.events.at(-1)!.packageId = pkg.id
    this.notify(r.customerId, 'paquete_recibido', { reserva: r.code, paquete: pkg.code, fecha: formatDate(period.endsAt) }, { reservationId: r.id, packageId: pkg.id })
    let differencePayment: Payment | undefined
    const diff = categoryDifferenceClp(r.categoryCode, cls.category, r.tariff)
    if (diff > 0) {
      differencePayment = this.newPayment(r, 'diferencia_categoria', diff, r.currency, { packageId: pkg.id })
      this.event(r, 'diferencia_pendiente', `El paquete es categoría ${cls.category} (contrataste ${r.categoryCode}). Diferencia: ${formatMoney(diff, 'CLP')}.`, pkg.id)
      this.notify(
        r.customerId,
        'diferencia_categoria',
        { paquete: pkg.code, categoria: cls.category, importe: formatMoney(differencePayment.amount, differencePayment.currency) },
        { reservationId: r.id, packageId: pkg.id },
      )
    }
    return { pkg, admitted: true, differencePayment }
  }

  private bundle(r: Reservation): ReservationBundle {
    const now = this.now()
    const pkg = this.activePackageOf(r.id)
    const payments = this.db.payments.filter((p) => p.reservationId === r.id)
    const periods = pkg ? this.db.periods.filter((p) => p.packageId === pkg.id).sort((a, b) => a.number - b.number) : []
    const pickups = pkg ? this.db.pickups.filter((p) => p.packageIds.includes(pkg.id)) : []
    const purchase = this.db.purchases.find((p) => p.reservationId === r.id)
    const expiresAt = pkg && pkg.storageStatus === 'en_almacenamiento' ? paidUntil(periods) ?? undefined : undefined
    const balance = pkg && pkg.storageStatus === 'en_almacenamiento' ? packageBalance(pkg, periods, payments, now) : undefined
    const hasPendingRenewal = payments.some((p) => p.concept === 'renovacion' && p.status !== 'aprobado' && p.status !== 'anulado')
    return {
      reservation: r,
      customer: this.profile(r.customerId),
      payments,
      receipts: this.db.receipts.filter((x) => payments.some((p) => p.id === x.paymentId)),
      purchase,
      pkg,
      location: pkg?.locationId ? this.db.locations.find((l) => l.id === pkg.locationId) : undefined,
      periods,
      pickups,
      events: this.db.events.filter((e) => e.reservationId === r.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      overall: deriveOverallStatus({ reservation: r, purchase, pkg, periods, payments, pickups, now }),
      balance,
      expiresAt,
      daysRemaining: expiresAt ? daysRemaining(expiresAt, now) : undefined,
      shipping: ['pago_aprobado', 'compra_registrada', 'paquete_en_camino'].includes(r.status)
        ? structuredClone(this.db.settings.shipping ?? defaultShipping())
        : undefined,
      canRenew:
        !!pkg &&
        pkg.storageStatus === 'en_almacenamiento' &&
        !hasPendingRenewal &&
        periods.filter((p) => p.status !== 'anulado').length < maxPeriods(r.tariff),
    }
  }

  private paymentRow(p: Payment): PaymentRow {
    return {
      payment: p,
      receipts: this.db.receipts.filter((r) => r.paymentId === p.id),
      customer: this.profile(p.customerId),
      reservation: this.db.reservations.find((r) => r.id === p.reservationId)!,
      pkg: p.packageId ? this.db.packages.find((x) => x.id === p.packageId) : undefined,
    }
  }

  private pickupRow(p: PickupRequest): PickupRow {
    const now = this.now()
    const packages = p.packageIds.map((id) => {
      const pkg = this.db.packages.find((x) => x.id === id)!
      const reservation = this.db.reservations.find((r) => r.id === pkg.reservationId)!
      const bal = packageBalance(
        pkg,
        this.db.periods.filter((x) => x.packageId === pkg.id),
        this.db.payments.filter((x) => x.packageId === pkg.id),
        now,
      )
      const blocked = pkg.storageStatus === 'en_almacenamiento' ? bal.blocked : false
      return { pkg, reservation, blocked, reasons: pkg.storageStatus === 'en_almacenamiento' ? bal.reasons : [] }
    })
    return { pickup: p, customer: this.profile(p.customerId), packages, blocked: packages.some((x) => x.blocked) }
  }

  private emit() {
    const p = this.userId ? this.db.profiles.find((x) => x.id === this.userId) ?? null : null
    this.listeners.forEach((l) => l(p))
  }

  // ───────────────────────── autenticación ─────────────────────────

  async getCurrentUser() {
    return this.userId ? this.db.profiles.find((x) => x.id === this.userId) ?? null : null
  }

  onAuthChange(cb: (p: Profile | null) => void) {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  async createUser(input: SignUpInput, role: 'customer' | 'admin' = 'customer'): Promise<Profile> {
    const email = input.email.trim().toLowerCase()
    const errors = [
      requireText(input.firstName, 'El nombre', 80),
      requireText(input.lastName, 'El apellido', 80),
      isEmail(email) ? null : 'El email no es válido.',
      isPhone(input.phone) ? null : 'El teléfono no es válido.',
      isPhone(input.whatsapp) ? null : 'El WhatsApp no es válido.',
      requireText(input.country, 'El país', 60),
      requireText(input.city, 'La ciudad', 80),
    ].filter(Boolean)
    const pw = passwordProblems(input.password)
    if (pw.length) errors.push(`La contraseña necesita ${pw.join(', ')}.`)
    if (errors.length) throw new ApiError('validation', errors.join(' '))
    if (this.db.credentials.some((c) => c.email === email))
      throw new ApiError('conflict', 'Ya existe una cuenta con ese email.')
    const id = uid()
    const salt = uid()
    this.db.credentials.push({ userId: id, email, salt, hash: await hashPassword(input.password, salt) })
    const profile: Profile = {
      id,
      email,
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      phone: input.phone.trim(),
      whatsapp: input.whatsapp.trim(),
      country: input.country.trim(),
      city: input.city.trim(),
      role,
      createdAt: this.now().toISOString(),
    }
    this.db.profiles.push(profile)
    this.audit('profile.create', 'profiles', id, { role })
    this.save()
    return profile
  }

  async signUp(input: SignUpInput) {
    const p = await this.createUser(input, 'customer')
    this.userId = p.id
    this.p.saveSession(p.id)
    this.emit()
    return p
  }

  async signIn(email: string, password: string) {
    const cred = this.db.credentials.find((c) => c.email === email.trim().toLowerCase())
    // Mismo mensaje para email inexistente o contraseña errónea (no revela qué cuentas existen).
    if (!cred || (await hashPassword(password, cred.salt)) !== cred.hash)
      throw new ApiError('unauthenticated', 'Email o contraseña incorrectos.')
    this.userId = cred.userId
    this.p.saveSession(cred.userId)
    this.emit()
    return this.me()
  }

  async signOut() {
    this.userId = null
    this.p.saveSession(null)
    this.emit()
  }

  async requestPasswordReset(email: string) {
    const cred = this.db.credentials.find((c) => c.email === email.trim().toLowerCase())
    if (!cred) return {} // no revela si la cuenta existe
    const token = uid()
    this.db.resetTokens.push({ token, userId: cred.userId, expiresAt: addDays(this.now().toISOString(), 1 / 24) })
    this.save()
    return { demoResetLink: `/restablecer?token=${token}` }
  }

  async completePasswordReset(token: string | null, newPassword: string) {
    const pw = passwordProblems(newPassword)
    if (pw.length) throw new ApiError('validation', `La contraseña necesita ${pw.join(', ')}.`)
    const t = this.db.resetTokens.find((x) => x.token === token)
    if (!t || new Date(t.expiresAt) < this.now())
      throw new ApiError('validation', 'El enlace de recuperación no es válido o venció.')
    const cred = this.db.credentials.find((c) => c.userId === t.userId)!
    cred.salt = uid()
    cred.hash = await hashPassword(newPassword, cred.salt)
    this.db.resetTokens = this.db.resetTokens.filter((x) => x.userId !== t.userId)
    this.audit('auth.password_reset', 'profiles', t.userId)
    this.save()
  }

  async updateProfile(patch: ProfilePatch) {
    const me = this.me()
    const next = { ...me, ...patch }
    const errors = [
      requireText(next.firstName, 'El nombre', 80),
      requireText(next.lastName, 'El apellido', 80),
      isPhone(next.phone) ? null : 'El teléfono no es válido.',
      isPhone(next.whatsapp) ? null : 'El WhatsApp no es válido.',
      requireText(next.country, 'El país', 60),
      requireText(next.city, 'La ciudad', 80),
    ].filter(Boolean)
    if (errors.length) throw new ApiError('validation', errors.join(' '))
    // Sólo campos permitidos: el rol y el email no se pueden cambiar desde acá.
    Object.assign(me, {
      firstName: next.firstName.trim(),
      lastName: next.lastName.trim(),
      phone: next.phone.trim(),
      whatsapp: next.whatsapp.trim(),
      country: next.country.trim(),
      city: next.city.trim(),
    })
    this.audit('profile.update', 'profiles', me.id)
    this.save()
    this.emit()
    return me
  }

  // ───────────────────────── público ─────────────────────────

  async getSettings() {
    const s = structuredClone(this.db.settings)
    // La dirección de envío no es pública: el cliente la recibe en su reserva con el pago aprobado.
    const me = this.userId ? this.db.profiles.find((x) => x.id === this.userId) : undefined
    if (me?.role !== 'admin') delete s.shipping
    return s
  }

  // ───────────────────────── cliente ─────────────────────────

  private newPayment(r: Reservation, concept: PaymentConcept, amountClp: number, currency: Currency, extra: Partial<Payment> = {}): Payment {
    const rate = currency === 'ARS' ? this.db.settings.arsPerClp : 1
    const p: Payment = {
      id: uid(),
      customerId: r.customerId,
      reservationId: r.id,
      concept,
      amountClp,
      currency,
      amount: convertFromClp(amountClp, currency, rate),
      exchangeRate: rate,
      status: 'pendiente',
      createdAt: this.now().toISOString(),
      ...extra,
    }
    this.db.payments.push(p)
    this.audit('payment.create', 'payments', p.id, { concept, amountClp, currency, amount: p.amount, rate })
    return p
  }

  async createReservation(input: { categoryCode: CategoryCode; currency: Currency }) {
    const me = this.me()
    if (me.role !== 'customer') throw new ApiError('forbidden', 'Sólo los clientes pueden reservar.')
    const s = this.db.settings
    if (!s.categories.some((c) => c.code === input.categoryCode)) throw new ApiError('validation', 'Categoría inválida.')
    if (input.currency !== 'CLP' && input.currency !== 'ARS') throw new ApiError('validation', 'Moneda inválida.')
    const now = this.now()
    const tariff = takeTariffSnapshot(s, now)
    const needed = reserveLiters(input.categoryCode, tariff.categories, tariff.limits)
    if (this.capacity().committedLiters + needed > s.warehouseCapacityLiters)
      throw new ApiError('conflict', 'Por ahora no tenemos lugar en bodega para esa categoría. Probá con una categoría más chica o escribinos por WhatsApp.')
    const r: Reservation = {
      id: uid(),
      code: this.uniqueCode('TBX', (c) => this.db.reservations.some((x) => x.code === c)),
      customerId: me.id,
      categoryCode: input.categoryCode,
      priceClp: priceFor(input.categoryCode, tariff.categories),
      currency: input.currency,
      tariff,
      status: 'reserva_creada',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    }
    this.db.reservations.push(r)
    this.event(r, 'reserva_creada', `Reserva ${r.code} creada (categoría ${input.categoryCode}).`)
    this.audit('reservation.create', 'reservations', r.id, { category: r.categoryCode, priceClp: r.priceClp })
    this.newPayment(r, 'reserva', r.priceClp, input.currency)
    this.setResStatus(r, 'pago_pendiente', 'Esperando la transferencia.')
    this.save()
    return r
  }

  async listMyReservations() {
    const me = this.me()
    return this.db.reservations
      .filter((r) => r.customerId === me.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => this.bundle(r))
  }

  async getReservation(id: string) {
    return this.bundle(this.reservation(id))
  }

  async cancelReservation(id: string) {
    const r = this.reservation(id)
    const me = this.me()
    const cancellable: ReservationStatus[] = ['reserva_creada', 'pago_pendiente', 'pago_rechazado']
    if (me.role !== 'admin' && !cancellable.includes(r.status))
      throw new ApiError('conflict', 'Sólo podés cancelar reservas que todavía no tienen un pago en revisión o aprobado.')
    if (this.activePackageOf(r.id)?.storageStatus === 'en_almacenamiento')
      throw new ApiError('conflict', 'La reserva tiene un paquete guardado.')
    this.db.payments
      .filter((p) => p.reservationId === r.id && p.status !== 'aprobado')
      .forEach((p) => (p.status = 'anulado'))
    r.cancelledReason = me.role === 'admin' ? 'Cancelada por administración' : 'Cancelada por el cliente'
    this.setResStatus(r, 'cancelada', r.cancelledReason)
    this.save()
  }

  private payment(id: string): Payment {
    const p = this.db.payments.find((x) => x.id === id)
    if (!p) throw new ApiError('not_found', 'Pago no encontrado.')
    this.assertOwnerOrAdmin(p.customerId)
    return p
  }

  async changePaymentCurrency(paymentId: string, currency: Currency) {
    const p = this.payment(paymentId)
    if (p.status !== 'pendiente' && p.status !== 'rechazado')
      throw new ApiError('conflict', 'No se puede cambiar la moneda de un pago en revisión o aprobado.')
    const rate = currency === 'ARS' ? this.db.settings.arsPerClp : 1
    p.currency = currency
    p.exchangeRate = rate
    p.amount = convertFromClp(p.amountClp, currency, rate)
    if (p.concept === 'reserva') {
      const r = this.reservation(p.reservationId)
      r.currency = currency
    }
    this.audit('payment.currency', 'payments', p.id, { currency, rate, amount: p.amount })
    this.save()
    return p
  }

  async uploadReceipt(paymentId: string, file: File | Blob, fileName: string, note?: string) {
    const p = this.payment(paymentId)
    if (p.status === 'aprobado' || p.status === 'anulado')
      throw new ApiError('conflict', 'Este pago ya no admite comprobantes.')
    const fileId = await this.storeFile(p.customerId, file, fileName)
    this.db.receipts.push({
      id: uid(),
      paymentId: p.id,
      customerId: p.customerId,
      fileId,
      fileName,
      mimeType: file.type,
      uploadedAt: this.now().toISOString(),
      note: note?.slice(0, 500),
    })
    p.status = 'en_revision'
    this.audit('payment.receipt_uploaded', 'payments', p.id, { fileName })
    const r = this.db.reservations.find((x) => x.id === p.reservationId)!
    if (p.concept === 'reserva') this.setResStatus(r, 'pago_en_revision', 'Comprobante cargado. Lo estamos revisando.')
    else this.event(r, 'comprobante', `Comprobante cargado para ${p.concept === 'renovacion' ? 'la renovación' : 'la diferencia de categoría'}.`, p.packageId)
    this.save()
  }

  async registerPurchase(reservationId: string, input: PurchaseInput, invoice?: { file: File | Blob; name: string }) {
    const r = this.reservation(reservationId)
    if (r.status !== 'pago_aprobado' && r.status !== 'compra_registrada')
      throw new ApiError('conflict', 'Podés registrar la compra una vez aprobado el pago de la reserva.')
    const errors = [
      requireText(input.store, 'La tienda', 120),
      requireText(input.orderNumber, 'El número de pedido', 80),
      requireText(input.description, 'La descripción', 500),
      input.trackingNumber && input.trackingNumber.length > 120 ? 'El seguimiento es demasiado largo.' : null,
      Number.isFinite(input.declaredValue) && input.declaredValue > 0 ? null : 'El valor declarado debe ser mayor que cero.',
      input.estimatedDelivery && !isYmd(input.estimatedDelivery) ? 'La fecha estimada no es válida.' : null,
    ].filter(Boolean)
    if (errors.length) throw new ApiError('validation', errors.join(' '))
    const existing = this.db.purchases.find((p) => p.reservationId === r.id)
    if (!invoice && !existing?.invoiceFileId)
      throw new ApiError('validation', 'Adjuntá la factura o el comprobante de compra (JPG, PNG, WEBP o PDF).')
    let invoiceFileId: string | undefined
    if (invoice) invoiceFileId = await this.storeFile(r.customerId, invoice.file, invoice.name)
    const data: Purchase = {
      id: existing?.id ?? uid(),
      reservationId: r.id,
      customerId: r.customerId,
      store: input.store.trim(),
      orderNumber: input.orderNumber.trim(),
      trackingNumber: input.trackingNumber?.trim() || undefined,
      description: input.description.trim(),
      declaredValue: input.declaredValue,
      declaredCurrency: input.declaredCurrency,
      estimatedDelivery: input.estimatedDelivery || undefined,
      invoiceFileId: invoiceFileId ?? existing?.invoiceFileId,
      invoiceFileName: invoice?.name ?? existing?.invoiceFileName,
      createdAt: existing?.createdAt ?? this.now().toISOString(),
    }
    if (existing) Object.assign(existing, data)
    else this.db.purchases.push(data)
    this.audit(existing ? 'purchase.update' : 'purchase.create', 'purchases', data.id, { store: data.store })
    if (r.status === 'pago_aprobado') this.setResStatus(r, 'compra_registrada', `Compra en ${data.store} registrada (pedido ${data.orderNumber}).`)
    else this.event(r, 'compra_actualizada', 'Datos de la compra actualizados.')
    this.save()
    return existing ?? data
  }

  async markInTransit(reservationId: string) {
    const r = this.reservation(reservationId)
    if (r.status !== 'compra_registrada') throw new ApiError('conflict', 'Primero registrá la compra.')
    const purchase = this.db.purchases.find((p) => p.reservationId === r.id)!
    purchase.inTransitAt = this.now().toISOString()
    this.setResStatus(r, 'paquete_en_camino', 'El paquete está en camino a nuestra bodega.')
    this.save()
  }

  async requestRenewal(packageId: string, currency: Currency) {
    const pkg = this.db.packages.find((p) => p.id === packageId)
    if (!pkg) throw new ApiError('not_found', 'Paquete no encontrado.')
    this.assertOwnerOrAdmin(pkg.customerId)
    const r = this.db.reservations.find((x) => x.id === pkg.reservationId)!
    const b = this.bundle(r)
    if (pkg.storageStatus !== 'en_almacenamiento') throw new ApiError('conflict', 'El paquete no está en almacenamiento.')
    if (!b.canRenew) {
      if (b.periods.length >= maxPeriods(r.tariff))
        throw new ApiError('conflict', `Se alcanzó el máximo de ${r.tariff.maxStorageDays} días de almacenamiento.`)
      throw new ApiError('conflict', 'Ya hay una renovación pendiente de pago.')
    }
    const last = b.periods.filter((p) => p.status !== 'anulado').at(-1)!
    const category = pkg.actualCategory ?? pkg.contractedCategory
    const price = priceFor(category, r.tariff.categories)
    const period: StoragePeriod = {
      id: uid(),
      packageId: pkg.id,
      customerId: pkg.customerId,
      number: last.number + 1,
      startsAt: last.endsAt,
      endsAt: addDays(last.endsAt, r.tariff.periodDays),
      categoryCode: category,
      priceClp: price,
      status: 'pendiente_pago',
    }
    this.db.periods.push(period)
    const pay = this.newPayment(r, 'renovacion', price, currency, { packageId: pkg.id, storagePeriodId: period.id })
    period.paymentId = pay.id
    this.event(r, 'renovacion_solicitada', `Renovación solicitada: período ${period.number} (${formatDate(period.startsAt)} al ${formatDate(period.endsAt)}).`, pkg.id)
    this.save()
    return pay
  }

  /** Mismo día permitido si la franja todavía no empezó (hora de Santiago). El admin puede usar la franja en curso. */
  private validatePickupSlot(date: string, slot: string, allowCurrent = false) {
    const problem = pickupSlotProblem(date, slot, this.db.settings.pickupHours, this.now(), allowCurrent)
    if (problem) throw new ApiError('validation', problem)
  }

  async createPickupRequest(input: { packageIds: string[]; date: string; slot: string; notes?: string }) {
    const me = this.me()
    if (!input.packageIds.length) throw new ApiError('validation', 'Elegí al menos un paquete.')
    for (const id of input.packageIds) {
      const pkg = this.db.packages.find((p) => p.id === id)
      if (!pkg || pkg.customerId !== me.id) throw new ApiError('forbidden', 'Paquete inválido.')
      if (pkg.storageStatus !== 'en_almacenamiento') throw new ApiError('conflict', `El paquete ${pkg.code} no está disponible para retiro.`)
      if (this.db.pickups.some((p) => p.packageIds.includes(id) && (p.status === 'solicitado' || p.status === 'confirmado')))
        throw new ApiError('conflict', `El paquete ${pkg.code} ya tiene un retiro en curso.`)
    }
    this.validatePickupSlot(input.date, input.slot)
    const now = this.now().toISOString()
    const req: PickupRequest = {
      id: uid(),
      customerId: me.id,
      packageIds: [...new Set(input.packageIds)],
      requestedDate: input.date,
      requestedSlot: input.slot,
      status: 'solicitado',
      customerNotes: input.notes?.slice(0, 500),
      createdAt: now,
      updatedAt: now,
    }
    this.db.pickups.push(req)
    for (const id of req.packageIds) {
      const pkg = this.db.packages.find((p) => p.id === id)!
      const r = this.db.reservations.find((x) => x.id === pkg.reservationId)!
      this.event(r, 'retiro_solicitado', `Retiro solicitado para el ${formatDate(input.date)} (${input.slot}).`, id)
    }
    this.audit('pickup.create', 'pickup_requests', req.id, { date: input.date, slot: input.slot })
    this.save()
    return req
  }

  private pickup(id: string): PickupRequest {
    const p = this.db.pickups.find((x) => x.id === id)
    if (!p) throw new ApiError('not_found', 'Solicitud no encontrada.')
    this.assertOwnerOrAdmin(p.customerId)
    return p
  }

  async cancelPickupRequest(id: string) {
    const p = this.pickup(id)
    if (p.status !== 'solicitado' && p.status !== 'confirmado') throw new ApiError('conflict', 'La solicitud ya no se puede cancelar.')
    p.status = 'cancelado'
    p.updatedAt = this.now().toISOString()
    this.pickupEvents(p, 'retiro_cancelado', 'Retiro cancelado.')
    this.audit('pickup.cancel', 'pickup_requests', p.id)
    this.save()
  }

  private pickupEvents(p: PickupRequest, type: string, msg: string) {
    for (const id of p.packageIds) {
      const pkg = this.db.packages.find((x) => x.id === id)!
      const r = this.db.reservations.find((x) => x.id === pkg.reservationId)!
      this.event(r, type, msg, id)
    }
  }

  async listMyPickups() {
    const me = this.me()
    return this.db.pickups
      .filter((p) => p.customerId === me.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => this.pickupRow(p))
  }

  async getFileUrl(fileId: string) {
    const owner = this.db.fileOwners[fileId]
    if (!owner) throw new ApiError('not_found', 'Archivo no encontrado.')
    this.assertOwnerOrAdmin(owner)
    const f = await this.p.getFile(fileId)
    if (!f) throw new ApiError('not_found', 'Archivo no disponible en este navegador.')
    return this.p.fileUrl(f)
  }

  // ───────────────────────── administración ─────────────────────────

  admin: TuBoxApi['admin'] = {
    dashboard: async () => {
      this.requireAdmin()
      await this.admin.runExpiryCheck()
      const now = this.now()
      const s = this.db.settings
      const bundles = this.db.reservations.map((r) => this.bundle(r))
      const inStorage = bundles.filter((b) => b.pkg?.storageStatus === 'en_almacenamiento')
      const approved = this.db.payments.filter((p) => p.status === 'aprobado')
      const monthStart = isoDateInSantiago(now).slice(0, 7)
      const usage = this.capacity()
      const occupiedLiters = usage.storedLiters
      const capacity = s.warehouseCapacityLiters
      const receivedByCurrency: Record<Currency, number> = { CLP: 0, ARS: 0 }
      approved.forEach((p) => (receivedByCurrency[p.currency] += p.receivedAmount ?? p.amount))
      const stats: DashboardStats = {
        packagesInStorage: inStorage.length,
        activeReservations: this.db.reservations.filter((r) => ACTIVE_RES.includes(r.status)).length,
        paymentsInReview: this.db.payments.filter((p) => p.status === 'en_revision').length,
        upcomingExpirations: inStorage
          .filter((b) => b.daysRemaining !== undefined && b.daysRemaining <= s.expiryNoticeDays)
          .map((b) => ({ bundle: b, days: b.daysRemaining! }))
          .sort((a, b) => a.days - b.days),
        pickupsRequested: this.db.pickups.filter((p) => p.status === 'solicitado').length,
        pickupsConfirmed: this.db.pickups
          .filter((p) => p.status === 'confirmado')
          .sort((a, b) => (a.confirmedDate! + a.confirmedSlot).localeCompare(b.confirmedDate! + b.confirmedSlot))
          .map((p) => this.pickupRow(p)),
        incomeClpMonth: approved
          .filter((p) => p.reviewedAt && isoDateInSantiago(new Date(p.reviewedAt)).slice(0, 7) === monthStart)
          .reduce((sum, p) => sum + p.amountClp, 0),
        incomeClpTotal: approved.reduce((sum, p) => sum + p.amountClp, 0),
        receivedByCurrency,
        pendingBalanceClp: this.db.payments
          .filter((p) => p.concept !== 'reserva' && (p.status === 'pendiente' || p.status === 'en_revision' || p.status === 'rechazado'))
          .reduce((sum, p) => sum + p.amountClp, 0),
        occupiedLiters: Math.round(occupiedLiters),
        reservedLiters: Math.round(usage.reservedLiters),
        committedLiters: Math.round(usage.committedLiters),
        capacityLiters: capacity,
        occupancyPct: capacity > 0 ? Math.round((usage.committedLiters / capacity) * 1000) / 10 : 0,
        notificationsPending: this.db.notifications.filter((n) => n.status === 'pendiente').length,
      }
      return stats
    },

    listCustomers: async (q?: string) => {
      this.requireAdmin()
      const term = q?.trim().toLowerCase()
      const now = this.now()
      return this.db.profiles
        .filter((p) => p.role === 'customer')
        .filter(
          (p) =>
            !term ||
            `${p.firstName} ${p.lastName} ${p.email} ${p.phone} ${p.whatsapp} ${p.city}`.toLowerCase().includes(term) ||
            this.db.reservations.some((r) => r.customerId === p.id && r.code.toLowerCase().includes(term)),
        )
        .map<CustomerSummary>((p) => ({
          profile: p,
          reservations: this.db.reservations.filter((r) => r.customerId === p.id).length,
          packagesInStorage: this.db.packages.filter((x) => x.customerId === p.id && x.storageStatus === 'en_almacenamiento').length,
          pendingClp: this.db.packages
            .filter((x) => x.customerId === p.id && x.storageStatus === 'en_almacenamiento')
            .reduce(
              (sum, x) =>
                sum +
                packageBalance(x, this.db.periods.filter((y) => y.packageId === x.id), this.db.payments.filter((y) => y.packageId === x.id), now)
                  .pendingClp,
              0,
            ),
        }))
        .sort((a, b) => a.profile.lastName.localeCompare(b.profile.lastName))
    },

    getCustomer: async (id: string) => {
      this.requireAdmin()
      const profile = this.profile(id)
      return {
        profile,
        bundles: this.db.reservations
          .filter((r) => r.customerId === id)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((r) => this.bundle(r)),
        payments: this.db.payments
          .filter((p) => p.customerId === id)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((p) => this.paymentRow(p)),
        pickups: this.db.pickups
          .filter((p) => p.customerId === id)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((p) => this.pickupRow(p)),
      }
    },

    listPayments: async (filter: PaymentFilter = {}) => {
      this.requireAdmin()
      return this.db.payments
        .filter((p) => !filter.status || filter.status === 'todos' || p.status === filter.status)
        .filter((p) => !filter.concept || filter.concept === 'todos' || p.concept === filter.concept)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((p) => this.paymentRow(p))
    },

    reviewPayment: async (paymentId, input) => {
      this.requireAdmin()
      const p = this.payment(paymentId)
      if (p.status !== 'en_revision') throw new ApiError('conflict', 'Sólo se pueden revisar pagos con comprobante cargado.')
      const r = this.db.reservations.find((x) => x.id === p.reservationId)!
      const now = this.now().toISOString()
      if (input.approve) {
        if (input.receivedAmount === undefined || !Number.isFinite(input.receivedAmount) || !(input.receivedAmount > 0))
          throw new ApiError('validation', 'Registrá el importe efectivamente recibido.')
        const missing = paymentShortfall(input.receivedAmount, p.amount)
        if (missing > 0)
          throw new ApiError(
            'validation',
            `El importe recibido (${formatMoney(input.receivedAmount, p.currency)}) es menor que el exigido (${formatMoney(p.amount, p.currency)}). Faltan ${formatMoney(missing, p.currency)}: rechazá el pago indicando la diferencia.`,
          )
        Object.assign(p, { reviewedAt: now, reviewedBy: this.userId!, adminNotes: input.notes?.slice(0, 500) })
        p.status = 'aprobado'
        p.receivedAmount = input.receivedAmount
        if (p.concept === 'reserva') this.setResStatus(r, 'pago_aprobado', 'Pago aprobado. Ya podés registrar tu compra.')
        if (p.concept === 'renovacion') {
          const period = this.db.periods.find((x) => x.id === p.storagePeriodId)
          if (period) period.status = 'pagado'
          this.event(r, 'renovacion_aprobada', `Renovación aprobada. Nuevo vencimiento: ${formatDate(period?.endsAt)}.`, p.packageId)
        }
        if (p.concept === 'diferencia_categoria') this.event(r, 'diferencia_pagada', 'Diferencia de categoría abonada.', p.packageId)
        this.notify(p.customerId, 'pago_aprobado', { reserva: r.code, importe: formatMoney(p.amount, p.currency) }, { reservationId: r.id, packageId: p.packageId })
      } else {
        if (!input.notes?.trim()) throw new ApiError('validation', 'Indicá el motivo del rechazo.')
        Object.assign(p, { reviewedAt: now, reviewedBy: this.userId!, adminNotes: input.notes.slice(0, 500) })
        p.status = 'rechazado'
        if (p.concept === 'reserva') this.setResStatus(r, 'pago_rechazado', `Pago rechazado: ${input.notes}`)
        else this.event(r, 'pago_rechazado', `Comprobante rechazado: ${input.notes}`, p.packageId)
        this.notify(p.customerId, 'pago_rechazado', { reserva: r.code, motivo: input.notes }, { reservationId: r.id, packageId: p.packageId })
      }
      this.audit(input.approve ? 'payment.approve' : 'payment.reject', 'payments', p.id, {
        notes: input.notes,
        receivedAmount: p.receivedAmount,
        currency: p.currency,
        exchangeRate: p.exchangeRate,
      })
      this.save()
    },

    listReservationsAwaitingPackage: async () => {
      this.requireAdmin()
      return this.db.reservations
        .filter((r) => ['pago_aprobado', 'compra_registrada', 'paquete_en_camino'].includes(r.status))
        .filter((r) => !this.db.packages.some((p) => p.reservationId === r.id && p.storageStatus !== 'rechazado'))
        .map((r) => this.bundle(r))
    },

    receivePackage: async (input: ReceivePackageInput, photo) => {
      this.requireAdmin()
      const r = this.reservation(input.reservationId)
      const photoFileId = photo ? await this.storeFile(r.customerId, photo.file, photo.name) : undefined
      try {
        const res = this.admitPackage(r, input, photoFileId)
        this.save()
        return res
      } catch (e) {
        if (photoFileId) delete this.db.fileOwners[photoFileId]
        throw e
      }
    },

    setPackagePhoto: async (packageId, photo) => {
      this.requireAdmin()
      const pkg = this.db.packages.find((p) => p.id === packageId)
      if (!pkg) throw new ApiError('not_found', 'Paquete no encontrado.')
      pkg.photoFileId = await this.storeFile(pkg.customerId, photo.file, photo.name)
      const resolved = pkg.photoException
      pkg.photoException = undefined
      const r = this.db.reservations.find((x) => x.id === pkg.reservationId)!
      this.event(r, 'foto_agregada', 'Se agregó la foto exterior del paquete.', pkg.id)
      this.audit('package.photo', 'packages', pkg.id, { resolvedException: resolved })
      this.save()
    },

    listUnregistered: async (status = 'pendiente') => {
      this.requireAdmin()
      return this.db.unregistered
        .filter((u) => status === 'todos' || u.status === status)
        .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
        .map((u) => structuredClone(u))
    },

    registerUnregistered: async (input: UnregisteredInput, photo) => {
      const admin = this.requireAdmin()
      const errors = [
        requireText(input.labelName, 'El nombre que figura en la etiqueta', 120),
        [input.weightKg, input.lengthCm, input.widthCm, input.heightCm].every((x) => Number.isFinite(x) && x > 0) ? null : 'Ingresá peso y medidas mayores que cero.',
      ].filter(Boolean)
      if (errors.length) throw new ApiError('validation', errors.join(' '))
      const ediproId = this.checkEdipro(input.ediproId)
      const receivedAt = this.checkReceivedAt(input.receivedAt)
      const volumeLiters = Math.round(((input.lengthCm * input.widthCm * input.heightCm) / 1000) * 100) / 100
      if (!photo && !isJustified(input.photoException))
        throw new ApiError('validation', `Subí la foto exterior o justificá por qué no se puede (mínimo ${MIN_JUSTIFICATION} caracteres).`)
      this.checkPlacement(volumeLiters, input.locationId, input.locationException)
      this.checkWarehouseRoom(volumeLiters)
      const photoFileId = photo ? await this.storeFile(admin.id, photo.file, photo.name) : undefined
      const u: UnregisteredPackage = {
        id: uid(),
        code: this.uniqueCode('SRG', (c) => this.db.unregistered.some((x) => x.code === c)),
        ediproId,
        trackingNumber: input.trackingNumber?.trim() || undefined,
        sender: input.sender?.trim() || undefined,
        labelName: input.labelName.trim(),
        description: input.description?.trim().slice(0, 500) || undefined,
        receivedAt,
        weightKg: input.weightKg,
        lengthCm: input.lengthCm,
        widthCm: input.widthCm,
        heightCm: input.heightCm,
        volumeLiters,
        photoFileId,
        photoException: photoFileId ? undefined : input.photoException!.trim(),
        locationId: input.locationId || undefined,
        locationException: input.locationId ? undefined : input.locationException!.trim(),
        notes: input.notes?.slice(0, 1000),
        status: 'pendiente',
      }
      this.db.unregistered.push(u)
      this.audit('unregistered.create', 'unregistered_packages', u.id, { code: u.code, ediproId, labelName: u.labelName })
      this.save()
      return structuredClone(u)
    },

    assignUnregistered: async (id, reservationId) => {
      this.requireAdmin()
      const u = this.db.unregistered.find((x) => x.id === id)
      if (!u) throw new ApiError('not_found', 'Paquete sin registro no encontrado.')
      if (u.status !== 'pendiente') throw new ApiError('conflict', 'Este paquete ya fue resuelto.')
      const r = this.reservation(reservationId)
      // La recepción no puede ser anterior a la reserva: si llegó antes, el plazo corre desde la reserva.
      const receivedAt = u.receivedAt < r.createdAt ? r.createdAt : u.receivedAt
      u.status = 'asignado' // libera su EdiPro y su volumen para la recepción
      try {
        const res = this.admitPackage(
          r,
          {
            reservationId,
            ediproId: u.ediproId,
            receivedAt,
            weightKg: u.weightKg,
            lengthCm: u.lengthCm,
            widthCm: u.widthCm,
            heightCm: u.heightCm,
            locationId: u.locationId,
            notes: [`Ingresó sin registro previo (${u.code}, etiqueta: ${u.labelName}).`, u.notes].filter(Boolean).join(' '),
            photoException: u.photoException,
            locationException: u.locationException,
          },
          u.photoFileId,
        )
        if (u.photoFileId) this.db.fileOwners[u.photoFileId] = r.customerId
        u.resolvedAt = this.now().toISOString()
        u.reservationId = r.id
        u.packageId = res.pkg.id
        u.resolutionNotes = `Asignado a ${r.code}.`
        this.audit('unregistered.assign', 'unregistered_packages', u.id, { reservation: r.code, package: res.pkg.code })
        this.save()
        return res
      } catch (e) {
        u.status = 'pendiente'
        throw e
      }
    },

    closeUnregistered: async (id, input) => {
      this.requireAdmin()
      const u = this.db.unregistered.find((x) => x.id === id)
      if (!u) throw new ApiError('not_found', 'Paquete sin registro no encontrado.')
      if (u.status !== 'pendiente') throw new ApiError('conflict', 'Este paquete ya fue resuelto.')
      if (input.status !== 'devuelto' && input.status !== 'descartado') throw new ApiError('validation', 'Resolución inválida.')
      if (!isJustified(input.notes)) throw new ApiError('validation', `Detallá la resolución (mínimo ${MIN_JUSTIFICATION} caracteres).`)
      u.status = input.status
      u.resolvedAt = this.now().toISOString()
      u.resolutionNotes = input.notes.trim().slice(0, 500)
      this.audit(`unregistered.${input.status}`, 'unregistered_packages', u.id, { notes: u.resolutionNotes })
      this.save()
    },

    listInventory: async (filter: InventoryFilter = {}) => {
      this.requireAdmin()
      const term = filter.q?.trim().toLowerCase()
      const notice = this.db.settings.expiryNoticeDays
      return this.db.reservations
        .map((r) => this.bundle(r))
        .filter((b) => b.pkg)
        .filter((b) => {
          const st = filter.status ?? 'en_almacenamiento'
          const pkg = b.pkg!
          if (st === 'todos') return true
          if (st === 'vencido') return pkg.storageStatus === 'en_almacenamiento' && (b.daysRemaining ?? 0) <= 0
          if (st === 'por_vencer')
            return pkg.storageStatus === 'en_almacenamiento' && (b.daysRemaining ?? 0) > 0 && (b.daysRemaining ?? 0) <= notice
          return pkg.storageStatus === st
        })
        .filter((b) => !filter.locationId || b.pkg!.locationId === filter.locationId)
        .filter(
          (b) =>
            !term ||
            [b.pkg!.code, b.pkg!.ediproId, b.reservation.code, b.purchase?.store, b.purchase?.trackingNumber, b.customer.firstName, b.customer.lastName, b.customer.email]
              .filter(Boolean)
              .some((x) => x!.toLowerCase().includes(term)),
        )
        .sort((a, b) => a.pkg!.receivedAt.localeCompare(b.pkg!.receivedAt))
    },

    movePackage: async (packageId, locationId) => {
      this.requireAdmin()
      const pkg = this.db.packages.find((p) => p.id === packageId)
      if (!pkg) throw new ApiError('not_found', 'Paquete no encontrado.')
      if (pkg.storageStatus !== 'en_almacenamiento') throw new ApiError('conflict', 'El paquete no está en bodega.')
      if (pkg.locationId === locationId) throw new ApiError('validation', 'El paquete ya está en esa ubicación.')
      const loc = this.checkPlacement(pkg.volumeLiters, locationId, undefined)!
      const from = pkg.locationId
      pkg.locationId = locationId
      pkg.locationException = undefined
      const r = this.db.reservations.find((x) => x.id === pkg.reservationId)!
      this.event(r, 'movimiento', `Paquete ubicado en ${loc.code}.`, pkg.id)
      this.audit('package.move', 'packages', pkg.id, { from, to: locationId })
      this.save()
    },

    listLocations: async () => {
      this.requireAdmin()
      return this.db.locations.map((l) => {
        const pk = this.db.packages.filter((p) => p.locationId === l.id && p.storageStatus === 'en_almacenamiento')
        const un = this.db.unregistered.filter((u) => u.locationId === l.id && u.status === 'pendiente')
        return { ...l, usedLiters: Math.round(this.locationUsedLiters(l.id)), packages: pk.length + un.length }
      })
    },

    listPickups: async (status: PickupStatus | 'todos' = 'todos') => {
      this.requireAdmin()
      return this.db.pickups
        .filter((p) => status === 'todos' || p.status === status)
        .sort((a, b) => (a.confirmedDate ?? a.requestedDate).localeCompare(b.confirmedDate ?? b.requestedDate))
        .map((p) => this.pickupRow(p))
    },

    confirmPickup: async (id, input) => {
      this.requireAdmin()
      const p = this.pickup(id)
      if (p.status !== 'solicitado' && p.status !== 'confirmado') throw new ApiError('conflict', 'La solicitud no está pendiente.')
      const date = input.date ?? p.confirmedDate ?? p.requestedDate
      const slot = input.slot ?? p.confirmedSlot ?? p.requestedSlot
      this.validatePickupSlot(date, slot, true)
      const reprogram = p.status === 'confirmado'
      p.status = 'confirmado'
      p.confirmedDate = date
      p.confirmedSlot = slot
      p.adminNotes = input.notes?.slice(0, 500) ?? p.adminNotes
      p.updatedAt = this.now().toISOString()
      const s = this.db.settings
      this.pickupEvents(p, reprogram ? 'retiro_reprogramado' : 'retiro_confirmado', `Retiro ${reprogram ? 'reprogramado' : 'confirmado'} para el ${formatDate(date)} (${slot}).`)
      this.notify(p.customerId, 'retiro_confirmado', { fecha: formatDate(date), horario: slot, direccion: `${s.contact.commune}, ${s.contact.city}` })
      this.audit(reprogram ? 'pickup.reschedule' : 'pickup.confirm', 'pickup_requests', p.id, { date, slot })
      this.save()
    },

    rejectPickup: async (id, notes) => {
      this.requireAdmin()
      const p = this.pickup(id)
      if (p.status !== 'solicitado' && p.status !== 'confirmado') throw new ApiError('conflict', 'La solicitud no está pendiente.')
      if (!notes.trim()) throw new ApiError('validation', 'Indicá el motivo.')
      p.status = 'rechazado'
      p.adminNotes = notes.slice(0, 500)
      p.updatedAt = this.now().toISOString()
      this.pickupEvents(p, 'retiro_rechazado', `Horario de retiro no disponible: ${notes}`)
      this.notify(p.customerId, 'retiro_rechazado', { motivo: notes })
      this.audit('pickup.reject', 'pickup_requests', p.id, { notes })
      this.save()
    },

    registerDelivery: async (id, input) => {
      this.requireAdmin()
      const p = this.pickup(id)
      if (p.status !== 'confirmado') throw new ApiError('conflict', 'El retiro tiene que estar confirmado.')
      if (!input.receiverName.trim() || !input.receiverDocument.trim())
        throw new ApiError('validation', 'Registrá nombre y documento de quien retira.')
      const row = this.pickupRow(p)
      if (row.blocked)
        throw new ApiError('conflict', `No se puede entregar: ${row.packages.flatMap((x) => x.reasons).join(' ')}`)
      const early = isEarlyDelivery(p.confirmedDate!, p.confirmedSlot!, this.now())
      if (early && !isJustified(input.earlyDeliveryReason))
        throw new ApiError(
          'conflict',
          `El retiro está confirmado para el ${formatDate(p.confirmedDate)} (${p.confirmedSlot}). Para entregar antes, reprogramá el retiro o registrá la autorización con el motivo (mínimo ${MIN_JUSTIFICATION} caracteres).`,
        )
      if (early) {
        p.earlyDeliveryReason = input.earlyDeliveryReason!.trim().slice(0, 500)
        p.earlyDeliveryAuthorizedBy = this.userId!
        this.pickupEvents(p, 'entrega_anticipada', `Entrega anticipada autorizada por administración: ${p.earlyDeliveryReason}`)
        this.audit('pickup.early_delivery_authorized', 'pickup_requests', p.id, {
          confirmedDate: p.confirmedDate,
          confirmedSlot: p.confirmedSlot,
          reason: p.earlyDeliveryReason,
        })
      }
      const now = this.now().toISOString()
      p.status = 'entregado'
      p.deliveredAt = now
      p.receiverName = input.receiverName.trim()
      p.receiverDocument = input.receiverDocument.trim()
      p.updatedAt = now
      for (const pkgId of p.packageIds) {
        const pkg = this.db.packages.find((x) => x.id === pkgId)!
        pkg.storageStatus = 'entregado'
        pkg.deliveredAt = now
        pkg.deliveredTo = p.receiverName
        const r = this.db.reservations.find((x) => x.id === pkg.reservationId)!
        this.setResStatus(r, 'finalizada', `Paquete ${pkg.code} entregado a ${p.receiverName}.`)
        this.db.events.at(-1)!.packageId = pkg.id
        this.notify(p.customerId, 'paquete_entregado', { paquete: pkg.code }, { reservationId: r.id, packageId: pkg.id })
      }
      this.audit('pickup.deliver', 'pickup_requests', p.id, { receiver: p.receiverName })
      this.save()
    },

    listNotifications: async (status = 'pendiente') => {
      this.requireAdmin()
      return this.db.notifications
        .filter((n) => status === 'todas' || n.status === status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((n) => ({ ...n, customer: this.profile(n.customerId) }))
    },

    setNotificationStatus: async (id: string, status: NotificationStatus) => {
      this.requireAdmin()
      const n = this.db.notifications.find((x) => x.id === id)
      if (!n) throw new ApiError('not_found', 'Notificación no encontrada.')
      n.status = status
      n.sentAt = status === 'enviada' ? this.now().toISOString() : undefined
      this.audit('notification.status', 'notifications', id, { status })
      this.save()
    },

    runExpiryCheck: async () => {
      this.requireAdmin()
      const now = this.now()
      const notice = this.db.settings.expiryNoticeDays
      let created = 0
      for (const pkg of this.db.packages.filter((p) => p.storageStatus === 'en_almacenamiento')) {
        const periods = this.db.periods.filter((p) => p.packageId === pkg.id)
        const until = paidUntil(periods)
        if (!until) continue
        const days = daysRemaining(until, now)
        const r = this.db.reservations.find((x) => x.id === pkg.reservationId)!
        if (days > 0 && days <= notice) {
          if (this.notify(pkg.customerId, 'proximo_vencimiento', { paquete: pkg.code, fecha: formatDate(until), dias: days }, { dedupeKey: `venc:${pkg.id}:${until}`, reservationId: r.id, packageId: pkg.id }))
            created++
        } else if (days <= 0) {
          const category = pkg.actualCategory ?? pkg.contractedCategory
          const price = priceFor(category, r.tariff.categories)
          if (this.notify(pkg.customerId, 'renovacion_pendiente', { paquete: pkg.code, importe: formatMoney(price, 'CLP') }, { dedupeKey: `renov:${pkg.id}:${until}`, reservationId: r.id, packageId: pkg.id })) {
            created++
            this.event(r, 'vencido', `El almacenamiento venció el ${formatDate(until)}.`, pkg.id)
          }
        }
      }
      if (created) this.save()
      return created
    },

    updateSettings: async (patch: Partial<Settings>) => {
      this.requireAdmin()
      const next: Settings = { ...this.db.settings, ...structuredClone(patch) }
      const errs = validateSettings(next)
      if (errs.length) throw new ApiError('validation', errs.join(' '))
      if (patch.arsPerClp !== undefined && patch.arsPerClp !== this.db.settings.arsPerClp) next.arsRateUpdatedAt = this.now().toISOString()
      this.audit('settings.update', 'settings', 'global', { before: this.db.settings, after: next } as Record<string, unknown>)
      this.db.settings = next
      this.save()
      return structuredClone(next)
    },

    listAudit: async (limit = 200) => {
      this.requireAdmin()
      return [...this.db.audit].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit)
    },

    setClockOffsetDays: async (days: number) => {
      this.requireAdmin()
      if (!Number.isFinite(days) || days < 0 || days > 365) throw new ApiError('validation', 'Desplazamiento inválido.')
      this.db.clockOffsetDays = days
      this.audit('demo.clock', 'settings', 'clock', { days })
      this.save()
    },

    getClockOffsetDays: () => this.db.clockOffsetDays,

    resetDemo: async () => {
      this.requireAdmin()
      await this.resetAll()
    },
  }

  /** Borra todo (usado por la semilla y por "Restablecer demo"). */
  async resetAll() {
    this.db = emptyDb(this.baseClock())
    this.userId = null
    this.p.saveSession(null)
    await this.p.clearFiles()
    this.save()
    this.emit()
  }

  /** Para semillas: actuar como un usuario sin contraseña. */
  actAs(userId: string | null) {
    this.userId = userId
  }

  /** Para semillas: insertar ubicaciones. */
  addLocations(locs: Omit<StorageLocation, 'id'>[]) {
    for (const l of locs) this.db.locations.push({ id: uid(), ...l })
    this.save()
  }

  /** Para semillas: guardar un archivo arbitrario (p. ej. foto de ejemplo SVG). */
  async putSeedFile(ownerId: string, blob: Blob, name: string): Promise<string> {
    const id = uid()
    await this.p.putFile({ id, ownerId, name, mimeType: blob.type, size: blob.size, blob })
    this.db.fileOwners[id] = ownerId
    this.save()
    return id
  }

  setClockOffsetRaw(days: number) {
    this.db.clockOffsetDays = days
  }
}
