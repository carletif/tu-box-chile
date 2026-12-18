import type {
  Package,
  Payment,
  PickupRequest,
  Purchase,
  Reservation,
  StoragePeriod,
} from './types'

export const DAY_MS = 24 * 60 * 60 * 1000

export function addDays(iso: string, days: number): string {
  return new Date(new Date(iso).getTime() + days * DAY_MS).toISOString()
}

/** Fecha hasta la que el paquete tiene almacenamiento pagado (fin del último período pagado). */
export function paidUntil(periods: StoragePeriod[]): string | null {
  const paid = periods.filter((p) => p.status === 'pagado').sort((a, b) => a.number - b.number)
  return paid.length ? paid[paid.length - 1].endsAt : null
}

/** Días completos restantes hasta el vencimiento (negativo si ya venció). */
export function daysRemaining(expiresAt: string, now: Date): number {
  return Math.ceil((new Date(expiresAt).getTime() - now.getTime()) / DAY_MS)
}

export interface BalanceInfo {
  /** Pagos del paquete aún no aprobados (diferencias, renovaciones). */
  pendingPayments: Payment[]
  pendingClp: number
  /** El almacenamiento pagado ya terminó y no hay renovación aprobada. */
  expiredUnpaid: boolean
  /** Hay algo que impide entregar el paquete. */
  blocked: boolean
  reasons: string[]
}

export function packageBalance(
  pkg: Package,
  periods: StoragePeriod[],
  payments: Payment[],
  now: Date,
): BalanceInfo {
  const pendingPayments = payments.filter(
    (p) =>
      p.packageId === pkg.id &&
      (p.status === 'pendiente' || p.status === 'en_revision' || p.status === 'rechazado'),
  )
  const pendingClp = pendingPayments.reduce((s, p) => s + p.amountClp, 0)
  const until = paidUntil(periods.filter((p) => p.packageId === pkg.id))
  const expiredUnpaid = pkg.storageStatus === 'en_almacenamiento' && (!until || new Date(until) < now)
  const reasons: string[] = []
  if (pendingPayments.some((p) => p.concept === 'diferencia_categoria'))
    reasons.push('Diferencia de categoría pendiente de pago.')
  if (pendingPayments.some((p) => p.concept === 'renovacion'))
    reasons.push('Renovación pendiente de pago.')
  if (expiredUnpaid && !pendingPayments.some((p) => p.concept === 'renovacion'))
    reasons.push('El período de almacenamiento venció y falta renovar.')
  return {
    pendingPayments,
    pendingClp,
    expiredUnpaid,
    blocked: reasons.length > 0,
    reasons,
  }
}

/** Estado general (los 12 pasos del flujo) para mostrar al cliente. */
export type OverallStatus =
  | 'reserva_creada'
  | 'pago_pendiente'
  | 'pago_en_revision'
  | 'pago_rechazado'
  | 'pago_aprobado'
  | 'compra_registrada'
  | 'paquete_en_camino'
  | 'paquete_recibido'
  | 'en_almacenamiento'
  | 'diferencia_pendiente'
  | 'vencido'
  | 'retiro_solicitado'
  | 'retiro_confirmado'
  | 'entregado'
  | 'paquete_rechazado'
  | 'cancelada'

export const OVERALL_LABEL: Record<OverallStatus, string> = {
  reserva_creada: 'Reserva creada',
  pago_pendiente: 'Pago pendiente',
  pago_en_revision: 'Pago en revisión',
  pago_rechazado: 'Pago rechazado',
  pago_aprobado: 'Pago aprobado',
  compra_registrada: 'Compra registrada',
  paquete_en_camino: 'Paquete en camino',
  paquete_recibido: 'Paquete recibido',
  en_almacenamiento: 'En almacenamiento',
  diferencia_pendiente: 'Diferencia pendiente de pago',
  vencido: 'Almacenamiento vencido',
  retiro_solicitado: 'Retiro solicitado',
  retiro_confirmado: 'Retiro confirmado',
  entregado: 'Entregado',
  paquete_rechazado: 'Paquete rechazado',
  cancelada: 'Cancelada',
}

export type Tone = 'neutral' | 'info' | 'warning' | 'success' | 'danger'

export const OVERALL_TONE: Record<OverallStatus, Tone> = {
  reserva_creada: 'neutral',
  pago_pendiente: 'warning',
  pago_en_revision: 'info',
  pago_rechazado: 'danger',
  pago_aprobado: 'success',
  compra_registrada: 'info',
  paquete_en_camino: 'info',
  paquete_recibido: 'success',
  en_almacenamiento: 'success',
  diferencia_pendiente: 'warning',
  vencido: 'danger',
  retiro_solicitado: 'info',
  retiro_confirmado: 'success',
  entregado: 'neutral',
  paquete_rechazado: 'danger',
  cancelada: 'neutral',
}

export function deriveOverallStatus(args: {
  reservation: Reservation
  purchase?: Purchase
  pkg?: Package
  periods: StoragePeriod[]
  payments: Payment[]
  pickups: PickupRequest[]
  now: Date
}): OverallStatus {
  const { reservation: r, pkg } = args
  if (r.status === 'cancelada') return 'cancelada'
  if (pkg) {
    if (pkg.storageStatus === 'entregado') return 'entregado'
    if (pkg.storageStatus === 'rechazado') return 'paquete_rechazado'
    const pickup = args.pickups.find(
      (p) => p.packageIds.includes(pkg.id) && (p.status === 'solicitado' || p.status === 'confirmado'),
    )
    const bal = packageBalance(pkg, args.periods, args.payments, args.now)
    if (bal.pendingPayments.some((p) => p.concept === 'diferencia_categoria')) return 'diferencia_pendiente'
    if (bal.expiredUnpaid) return 'vencido'
    if (pickup?.status === 'confirmado') return 'retiro_confirmado'
    if (pickup?.status === 'solicitado') return 'retiro_solicitado'
    const ageMs = args.now.getTime() - new Date(pkg.receivedAt).getTime()
    return ageMs < DAY_MS ? 'paquete_recibido' : 'en_almacenamiento'
  }
  switch (r.status) {
    case 'reserva_creada':
    case 'pago_pendiente':
    case 'pago_en_revision':
    case 'pago_rechazado':
    case 'pago_aprobado':
    case 'compra_registrada':
    case 'paquete_en_camino':
      return r.status
    default:
      return 'en_almacenamiento'
  }
}
