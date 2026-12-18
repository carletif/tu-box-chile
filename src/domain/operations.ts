// Reglas operativas puras (sin I/O), compartidas por el modo demo y la interfaz.
// Las mismas reglas están implementadas en Postgres (supabase/migrations/…1100_audit_fixes.sql).

import { isoDateInSantiago, weekdayOf } from './format'
import type { CategoryCode, GeneralLimits, PickupHours, ReservationStatus, ServiceCategory } from './types'

const TZ = 'America/Santiago'

// ───────────────────────── horarios (zona America/Santiago) ─────────────────────────

/** Fecha (YYYY-MM-DD) y minutos desde medianoche de un instante, en hora de Santiago. */
export function santiagoClock(now: Date): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now)
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0)
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0)
  return { date: isoDateInSantiago(now), minutes: h * 60 + m }
}

/** Minutos desde medianoche del inicio y del fin de una franja "HH:MM-HH:MM". */
export function slotBounds(slot: string): { start: number; end: number } | null {
  const m = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(slot)
  if (!m) return null
  return { start: Number(m[1]) * 60 + Number(m[2]), end: Number(m[3]) * 60 + Number(m[4]) }
}

/**
 * Franjas que todavía se pueden agendar para una fecha.
 * - Cliente: hoy sólo las que empiezan después de la hora actual de Santiago.
 * - Administración (`allowCurrent`): también la franja en curso (para reprogramar a un cliente presente).
 */
export function availableSlots(date: string, hours: PickupHours[], now: Date, allowCurrent = false): string[] {
  const day = hours.find((h) => h.weekday === weekdayOf(date))
  if (!day?.enabled) return []
  const clock = santiagoClock(now)
  if (date < clock.date) return []
  if (date > clock.date) return [...day.slots]
  return day.slots.filter((s) => {
    const b = slotBounds(s)
    return !!b && (allowCurrent ? b.end > clock.minutes : b.start > clock.minutes)
  })
}

export const MAX_PICKUP_DAYS_AHEAD = 60

/** Suma días de calendario a una fecha YYYY-MM-DD (sin efectos de horario de verano). */
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** Próximos días con al menos una franja disponible, empezando hoy (hora de Santiago). */
export function pickupDates(n: number, hours: PickupHours[], now: Date): string[] {
  const out: string[] = []
  const today = santiagoClock(now).date
  for (let i = 0; out.length < n && i <= MAX_PICKUP_DAYS_AHEAD; i++) {
    const d = addDaysYmd(today, i)
    if (availableSlots(d, hours, now).length) out.push(d)
  }
  return out
}

/** Valida fecha y franja de retiro. Devuelve el mensaje de error o null. */
export function pickupSlotProblem(date: string, slot: string, hours: PickupHours[], now: Date, allowCurrent = false): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Fecha inválida.'
  const today = santiagoClock(now).date
  const max = addDaysYmd(today, MAX_PICKUP_DAYS_AHEAD)
  if (date < today) return 'Elegí un día a partir de hoy.'
  if (date > max) return `Podés agendar hasta ${MAX_PICKUP_DAYS_AHEAD} días hacia adelante.`
  const day = hours.find((h) => h.weekday === weekdayOf(date))
  if (!day?.enabled || !day.slots.includes(slot)) return 'Ese horario no está disponible.'
  if (!availableSlots(date, hours, now, allowCurrent).includes(slot)) return 'Ese horario ya pasó. Elegí uno posterior a la hora actual de Santiago.'
  return null
}

/** ¿La entrega se registraría antes del inicio del turno confirmado (hora de Santiago)? */
export function isEarlyDelivery(confirmedDate: string, confirmedSlot: string, now: Date): boolean {
  const clock = santiagoClock(now)
  if (clock.date !== confirmedDate) return clock.date < confirmedDate
  const b = slotBounds(confirmedSlot)
  return !!b && clock.minutes < b.start
}

export const MIN_JUSTIFICATION = 10

/** Una justificación válida tiene al menos 10 caracteres útiles. */
export function isJustified(reason: string | undefined | null): boolean {
  return (reason ?? '').trim().length >= MIN_JUSTIFICATION
}

// ───────────────────────── capacidad de bodega ─────────────────────────

/** Volumen máximo que admite cualquier paquete dentro de los límites generales (litros). */
export function maxPackageLiters(limits: GeneralLimits): number {
  const side = Math.min(limits.maxSideCm, limits.maxSumCm / 3)
  return Math.round((side ** 3 / 1000) * 100) / 100
}

/**
 * Litros que se reservan en bodega para una reserva que todavía no tiene paquete:
 * el tope de su categoría; para Grande (sin tope propio), el máximo que permiten los límites generales.
 */
export function reserveLiters(category: CategoryCode, categories: Pick<ServiceCategory, 'code' | 'maxLiters'>[], limits: GeneralLimits): number {
  const c = categories.find((x) => x.code === category)
  return c?.maxLiters ?? maxPackageLiters(limits)
}

/** Estados de una reserva activa que todavía no tiene un paquete admitido en bodega. */
export const RESERVATION_HOLDS_SPACE: ReservationStatus[] = [
  'reserva_creada',
  'pago_pendiente',
  'pago_en_revision',
  'pago_rechazado',
  'pago_aprobado',
  'compra_registrada',
  'paquete_en_camino',
]

export interface CapacityUsage {
  storedLiters: number
  reservedLiters: number
  committedLiters: number
  capacityLiters: number
  freeLiters: number
}

export function capacityUsage(storedLiters: number, reservedLiters: number, capacityLiters: number): CapacityUsage {
  const committed = storedLiters + reservedLiters
  return {
    storedLiters: Math.round(storedLiters * 100) / 100,
    reservedLiters: Math.round(reservedLiters * 100) / 100,
    committedLiters: Math.round(committed * 100) / 100,
    capacityLiters,
    freeLiters: Math.max(0, Math.round((capacityLiters - committed) * 100) / 100),
  }
}

// ───────────────────────── EdiPro ─────────────────────────

/** Normaliza un identificador EdiPro: sin espacios y en mayúsculas. */
export function normalizeEdipro(raw: string | undefined | null): string | undefined {
  const v = (raw ?? '').replace(/\s+/g, '').toUpperCase()
  return v || undefined
}

export function ediproProblem(id: string | undefined): string | null {
  if (!id) return null
  return /^[A-Z0-9][A-Z0-9._/-]{2,39}$/.test(id) ? null : 'El identificador EdiPro debe tener entre 3 y 40 letras, números o - . / _.'
}

/** Días que un paquete sin registro previo puede esperar antes de coordinar su devolución. */
export const UNREGISTERED_HOLD_DAYS = 15

// ───────────────────────── pagos ─────────────────────────

/** Diferencia faltante (en la moneda del pago) si lo recibido es menor que lo exigido; 0 si alcanza. */
export function paymentShortfall(received: number, required: number): number {
  return received + 1e-9 < required ? Math.round((required - received) * 100) / 100 : 0
}
