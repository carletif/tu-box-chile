import type { BalanceInfo, OverallStatus } from '../domain/storage'
import type {
  AuditLog,
  CategoryCode,
  Currency,
  NotificationItem,
  NotificationStatus,
  Package,
  PackageEvent,
  Payment,
  PaymentConcept,
  PaymentReceipt,
  PaymentStatus,
  PickupRequest,
  PickupStatus,
  Profile,
  Purchase,
  Reservation,
  Settings,
  StorageLocation,
  StoragePeriod,
} from '../domain/types'

export class ApiError extends Error {
  code: 'unauthenticated' | 'forbidden' | 'not_found' | 'validation' | 'conflict'
  constructor(code: ApiError['code'], message: string) {
    super(message)
    this.code = code
    this.name = 'ApiError'
  }
}

export interface SignUpInput {
  email: string
  password: string
  firstName: string
  lastName: string
  phone: string
  whatsapp: string
  country: string
  city: string
}

export type ProfilePatch = Partial<Pick<Profile, 'firstName' | 'lastName' | 'phone' | 'whatsapp' | 'country' | 'city'>>

export interface PurchaseInput {
  store: string
  orderNumber: string
  trackingNumber?: string
  description: string
  declaredValue: number
  declaredCurrency: Currency
  estimatedDelivery?: string
}

export interface ReceivePackageInput {
  reservationId: string
  ediproId?: string
  receivedAt?: string
  weightKg: number
  lengthCm: number
  widthCm: number
  heightCm: number
  locationId?: string
  notes?: string
}

export interface ReceiveResult {
  pkg: Package
  admitted: boolean
  differencePayment?: Payment
}

/** Todo lo relacionado con una reserva, listo para mostrar. */
export interface ReservationBundle {
  reservation: Reservation
  customer: Profile
  payments: Payment[]
  receipts: PaymentReceipt[]
  purchase?: Purchase
  pkg?: Package
  location?: StorageLocation
  periods: StoragePeriod[]
  pickups: PickupRequest[]
  events: PackageEvent[]
  overall: OverallStatus
  balance?: BalanceInfo
  /** Fin del almacenamiento pagado. */
  expiresAt?: string
  daysRemaining?: number
  canRenew: boolean
}

export interface PaymentRow {
  payment: Payment
  receipts: PaymentReceipt[]
  customer: Profile
  reservation: Reservation
  pkg?: Package
}

export interface PickupRow {
  pickup: PickupRequest
  customer: Profile
  packages: { pkg: Package; reservation: Reservation; blocked: boolean; reasons: string[] }[]
  blocked: boolean
}

export interface CustomerSummary {
  profile: Profile
  reservations: number
  packagesInStorage: number
  pendingClp: number
}

export interface DashboardStats {
  packagesInStorage: number
  activeReservations: number
  paymentsInReview: number
  upcomingExpirations: { bundle: ReservationBundle; days: number }[]
  pickupsRequested: number
  pickupsConfirmed: PickupRow[]
  incomeClpMonth: number
  incomeClpTotal: number
  receivedByCurrency: Record<Currency, number>
  pendingBalanceClp: number
  occupiedLiters: number
  capacityLiters: number
  occupancyPct: number
  notificationsPending: number
}

export interface InventoryFilter {
  q?: string
  status?: 'en_almacenamiento' | 'entregado' | 'rechazado' | 'vencido' | 'por_vencer' | 'todos'
  locationId?: string
}

export interface PaymentFilter {
  status?: PaymentStatus | 'todos'
  concept?: PaymentConcept | 'todos'
}

export interface TuBoxApi {
  readonly mode: 'demo' | 'supabase'
  now(): Date

  // Autenticación
  getCurrentUser(): Promise<Profile | null>
  onAuthChange(cb: (p: Profile | null) => void): () => void
  signUp(input: SignUpInput): Promise<Profile>
  signIn(email: string, password: string): Promise<Profile>
  signOut(): Promise<void>
  /** En demo devuelve el enlace simulado (no se envía ningún email). */
  requestPasswordReset(email: string): Promise<{ demoResetLink?: string }>
  completePasswordReset(token: string | null, newPassword: string): Promise<void>
  updateProfile(patch: ProfilePatch): Promise<Profile>

  // Público
  getSettings(): Promise<Settings>

  // Cliente (Mi Box)
  createReservation(input: { categoryCode: CategoryCode; currency: Currency }): Promise<Reservation>
  listMyReservations(): Promise<ReservationBundle[]>
  getReservation(id: string): Promise<ReservationBundle>
  cancelReservation(id: string): Promise<void>
  changePaymentCurrency(paymentId: string, currency: Currency): Promise<Payment>
  uploadReceipt(paymentId: string, file: File | Blob, fileName: string, note?: string): Promise<void>
  registerPurchase(reservationId: string, input: PurchaseInput, invoice?: { file: File | Blob; name: string }): Promise<Purchase>
  markInTransit(reservationId: string): Promise<void>
  requestRenewal(packageId: string, currency: Currency): Promise<Payment>
  createPickupRequest(input: { packageIds: string[]; date: string; slot: string; notes?: string }): Promise<PickupRequest>
  cancelPickupRequest(id: string): Promise<void>
  listMyPickups(): Promise<PickupRow[]>
  getFileUrl(fileId: string): Promise<string>

  // Administración
  admin: {
    dashboard(): Promise<DashboardStats>
    listCustomers(q?: string): Promise<CustomerSummary[]>
    getCustomer(id: string): Promise<{ profile: Profile; bundles: ReservationBundle[]; payments: PaymentRow[]; pickups: PickupRow[] }>
    listPayments(filter?: PaymentFilter): Promise<PaymentRow[]>
    reviewPayment(paymentId: string, input: { approve: boolean; notes?: string; receivedAmount?: number }): Promise<void>
    listReservationsAwaitingPackage(): Promise<ReservationBundle[]>
    receivePackage(input: ReceivePackageInput, photo?: { file: File | Blob; name: string }): Promise<ReceiveResult>
    listInventory(filter?: InventoryFilter): Promise<ReservationBundle[]>
    movePackage(packageId: string, locationId: string): Promise<void>
    listLocations(): Promise<(StorageLocation & { usedLiters: number; packages: number })[]>
    listPickups(status?: PickupStatus | 'todos'): Promise<PickupRow[]>
    confirmPickup(id: string, input: { date?: string; slot?: string; notes?: string }): Promise<void>
    rejectPickup(id: string, notes: string): Promise<void>
    registerDelivery(id: string, input: { receiverName: string; receiverDocument: string }): Promise<void>
    listNotifications(status?: NotificationStatus | 'todas'): Promise<(NotificationItem & { customer: Profile })[]>
    setNotificationStatus(id: string, status: NotificationStatus): Promise<void>
    runExpiryCheck(): Promise<number>
    updateSettings(patch: Partial<Settings>): Promise<Settings>
    listAudit(limit?: number): Promise<AuditLog[]>
    /** Sólo demo: adelanta el reloj para simular vencimientos. */
    setClockOffsetDays?(days: number): Promise<void>
    getClockOffsetDays?(): number
    resetDemo?(): Promise<void>
  }
}
