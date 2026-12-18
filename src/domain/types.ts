// Tipos de dominio de Tu Box Chile. Sin dependencias de React ni de I/O.

export type Currency = 'CLP' | 'ARS'
export type CategoryCode = 'CHICO' | 'MEDIANO' | 'GRANDE'
export type Role = 'customer' | 'admin'

export interface ServiceCategory {
  code: CategoryCode
  name: string
  /** Volumen máximo en litros. `null` = sin tope propio (lo limitan las dimensiones generales). */
  maxLiters: number | null
  maxWeightKg: number
  /** Tarifa por paquete y por período, en CLP. */
  priceClp: number
  sortOrder: number
  description: string
}

export interface GeneralLimits {
  maxWeightKg: number
  maxSideCm: number
  maxSumCm: number
}

export interface BankAccount {
  currency: Currency
  bankName: string
  accountHolder: string
  accountType: string
  accountNumber: string
  taxId: string
  alias?: string
  email?: string
  /** Marcado `true` mientras los datos sean ficticios de demostración. */
  isPlaceholder: boolean
}

export interface PickupHours {
  /** 0 = domingo … 6 = sábado */
  weekday: number
  enabled: boolean
  slots: string[] // "10:00-11:00"
}

/** Dirección e instrucciones de envío para las tiendas. Sólo se muestran al cliente con el pago aprobado. */
export interface ShippingInfo {
  addressLine: string
  commune: string
  city: string
  region: string
  /** Teléfono de contacto para el despacho (formato libre). */
  phone: string
  /** Referencia para el repartidor (piso, oficina, horario de recepción…). */
  reference: string
  /** Pasos para comprar, en orden. */
  instructions: string[]
  /** Marcado `true` mientras los datos sean ficticios de demostración. */
  isPlaceholder: boolean
}

export interface Settings {
  categories: ServiceCategory[]
  limits: GeneralLimits
  periodDays: number
  maxStorageDays: number
  /** Cantidad de pesos argentinos por 1 peso chileno. */
  arsPerClp: number
  arsRateUpdatedAt: string
  bankAccounts: BankAccount[]
  pickupHours: PickupHours[]
  /** Días de anticipación para avisar el vencimiento. */
  expiryNoticeDays: number
  warehouseCapacityLiters: number
  /** Sólo visible para administración (el cliente la recibe en su reserva al aprobarse el pago). */
  shipping?: ShippingInfo
  contact: {
    whatsapp: string // formato internacional sin +, ej. 56900000000
    email: string
    addressLine: string
    commune: string
    city: string
    mapsNote: string
  }
}

/** Foto de la tarifa al momento de reservar: los cambios posteriores no son retroactivos. */
export interface TariffSnapshot {
  takenAt: string
  periodDays: number
  maxStorageDays: number
  categories: Pick<ServiceCategory, 'code' | 'name' | 'maxLiters' | 'maxWeightKg' | 'priceClp'>[]
  limits: GeneralLimits
}

export interface Profile {
  id: string
  email: string
  firstName: string
  lastName: string
  phone: string
  whatsapp: string
  country: string
  city: string
  role: Role
  createdAt: string
}

export type ReservationStatus =
  | 'reserva_creada'
  | 'pago_pendiente'
  | 'pago_en_revision'
  | 'pago_rechazado'
  | 'pago_aprobado'
  | 'compra_registrada'
  | 'paquete_en_camino'
  | 'paquete_recibido'
  | 'finalizada'
  | 'cancelada'

export interface Reservation {
  id: string
  code: string // TBX-XXXXXX
  customerId: string
  categoryCode: CategoryCode
  priceClp: number
  currency: Currency
  tariff: TariffSnapshot
  status: ReservationStatus
  createdAt: string
  updatedAt: string
  cancelledReason?: string
}

export type PaymentConcept = 'reserva' | 'renovacion' | 'diferencia_categoria'
export type PaymentStatus = 'pendiente' | 'en_revision' | 'aprobado' | 'rechazado' | 'anulado'

export interface Payment {
  id: string
  customerId: string
  reservationId: string
  packageId?: string
  storagePeriodId?: string
  concept: PaymentConcept
  /** Importe base en CLP (de la tarifa congelada). */
  amountClp: number
  currency: Currency
  /** Importe a transferir en la moneda elegida. */
  amount: number
  /** ARS por CLP usado. 1 si la moneda es CLP. */
  exchangeRate: number
  status: PaymentStatus
  createdAt: string
  reviewedAt?: string
  reviewedBy?: string
  adminNotes?: string
  /** Importe efectivamente acreditado (registrado por el admin al aprobar). */
  receivedAmount?: number
}

export interface PaymentReceipt {
  id: string
  paymentId: string
  customerId: string
  fileId: string
  fileName: string
  mimeType: string
  uploadedAt: string
  note?: string
}

export interface Purchase {
  id: string
  reservationId: string
  customerId: string
  store: string
  orderNumber: string
  trackingNumber?: string
  description: string
  declaredValue: number
  declaredCurrency: Currency
  invoiceFileId?: string
  invoiceFileName?: string
  estimatedDelivery?: string // YYYY-MM-DD
  createdAt: string
  inTransitAt?: string
}

export type StorageStatus = 'en_almacenamiento' | 'rechazado' | 'entregado'

export interface Package {
  id: string
  code: string // PKG-XXXXXX (identificador interno / etiqueta)
  customerId: string
  reservationId: string
  ediproId?: string
  receivedAt: string
  weightKg: number
  lengthCm: number
  widthCm: number
  heightCm: number
  volumeLiters: number
  contractedCategory: CategoryCode
  actualCategory: CategoryCode | null // null si fue rechazado por exceder límites
  photoFileId?: string
  /** Motivo justificado por el que se admitió sin foto exterior. */
  photoException?: string
  locationId?: string
  /** Motivo justificado por el que se admitió sin ubicación física. */
  locationException?: string
  notes?: string
  storageStatus: StorageStatus
  rejectionReasons?: string[]
  deliveredAt?: string
  deliveredTo?: string
}

export type StoragePeriodStatus = 'pendiente_pago' | 'pagado' | 'anulado'

export interface StoragePeriod {
  id: string
  packageId: string
  customerId: string
  number: number // 1..4
  startsAt: string
  endsAt: string
  categoryCode: CategoryCode
  priceClp: number
  paymentId?: string
  status: StoragePeriodStatus
}

export interface StorageLocation {
  id: string
  code: string
  zone: string
  capacityLiters: number
  active: boolean
}

export type PickupStatus = 'solicitado' | 'confirmado' | 'rechazado' | 'entregado' | 'cancelado'

export interface PickupRequest {
  id: string
  customerId: string
  packageIds: string[]
  requestedDate: string // YYYY-MM-DD
  requestedSlot: string
  status: PickupStatus
  confirmedDate?: string
  confirmedSlot?: string
  customerNotes?: string
  adminNotes?: string
  createdAt: string
  updatedAt: string
  deliveredAt?: string
  receiverName?: string
  receiverDocument?: string
  /** Autorización administrativa registrada para entregar antes del turno confirmado. */
  earlyDeliveryReason?: string
  earlyDeliveryAuthorizedBy?: string
}

export type UnregisteredStatus = 'pendiente' | 'asignado' | 'devuelto' | 'descartado'

/** Paquete que llegó a bodega sin una reserva identificable. */
export interface UnregisteredPackage {
  id: string
  code: string // SRG-XXXXXX
  ediproId?: string
  trackingNumber?: string
  sender?: string
  labelName: string
  description?: string
  receivedAt: string
  weightKg: number
  lengthCm: number
  widthCm: number
  heightCm: number
  volumeLiters: number
  photoFileId?: string
  photoException?: string
  locationId?: string
  locationException?: string
  notes?: string
  status: UnregisteredStatus
  resolvedAt?: string
  resolutionNotes?: string
  reservationId?: string
  packageId?: string
}

export type NotificationType =
  | 'pago_aprobado'
  | 'pago_rechazado'
  | 'paquete_recibido'
  | 'paquete_rechazado'
  | 'diferencia_categoria'
  | 'proximo_vencimiento'
  | 'renovacion_pendiente'
  | 'retiro_confirmado'
  | 'retiro_rechazado'
  | 'paquete_entregado'

export type NotificationStatus = 'pendiente' | 'enviada' | 'descartada'

export interface NotificationItem {
  id: string
  customerId: string
  type: NotificationType
  channel: 'whatsapp'
  body: string
  status: NotificationStatus
  createdAt: string
  sentAt?: string
  /** Clave de idempotencia (evita duplicar avisos de vencimiento). */
  dedupeKey?: string
  reservationId?: string
  packageId?: string
}

export interface PackageEvent {
  id: string
  customerId: string
  reservationId: string
  packageId?: string
  type: string
  message: string
  createdAt: string
  actorId?: string
}

export interface AuditLog {
  id: string
  actorId: string | null
  action: string
  entity: string
  entityId: string
  details?: Record<string, unknown>
  createdAt: string
}
