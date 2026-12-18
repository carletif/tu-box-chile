import { describe, expect, it } from 'vitest'
import { DEFAULT_PICKUP_HOURS } from './defaults'
import {
  availableSlots,
  capacityUsage,
  ediproProblem,
  isEarlyDelivery,
  isJustified,
  maxPackageLiters,
  normalizeEdipro,
  paymentShortfall,
  pickupDates,
  pickupSlotProblem,
  reserveLiters,
  santiagoClock,
} from './operations'
import { DEFAULT_CATEGORIES } from './defaults'

const LIMITS = { maxWeightKg: 25, maxSideCm: 100, maxSumCm: 200 }
// Jueves 10-dic-2026, 12:00 en Santiago (verano, UTC-3).
const NOON = new Date('2026-12-10T15:00:00Z')

describe('hora de Santiago', () => {
  it('convierte a fecha y minutos de Santiago, con horario de verano e invierno', () => {
    expect(santiagoClock(NOON)).toEqual({ date: '2026-12-10', minutes: 12 * 60 })
    // Junio: UTC-4.
    expect(santiagoClock(new Date('2026-06-10T13:00:00Z'))).toEqual({ date: '2026-06-10', minutes: 9 * 60 })
    // 01:30 UTC del 11-dic todavía es 10-dic en Santiago.
    expect(santiagoClock(new Date('2026-12-11T01:30:00Z')).date).toBe('2026-12-10')
  })
})

describe('2. retiros en el mismo día', () => {
  it('hoy sólo ofrece franjas que todavía no empezaron', () => {
    expect(availableSlots('2026-12-10', DEFAULT_PICKUP_HOURS, NOON)).toEqual(['15:00-16:00', '16:00-17:00', '17:00-18:00'])
    expect(availableSlots('2026-12-11', DEFAULT_PICKUP_HOURS, NOON)).toHaveLength(6)
    expect(availableSlots('2026-12-09', DEFAULT_PICKUP_HOURS, NOON)).toEqual([])
  })

  it('administración puede usar la franja en curso', () => {
    const at1230 = new Date('2026-12-10T15:30:00Z')
    expect(availableSlots('2026-12-10', DEFAULT_PICKUP_HOURS, at1230)).not.toContain('12:00-13:00')
    expect(availableSlots('2026-12-10', DEFAULT_PICKUP_HOURS, at1230, true)).toContain('12:00-13:00')
  })

  it('incluye hoy en las fechas si quedan franjas, y no si ya pasaron todas', () => {
    expect(pickupDates(3, DEFAULT_PICKUP_HOURS, NOON)[0]).toBe('2026-12-10')
    const late = new Date('2026-12-10T21:30:00Z') // 18:30 en Santiago
    expect(pickupDates(3, DEFAULT_PICKUP_HOURS, late)[0]).toBe('2026-12-11')
  })

  it('valida fecha y franja con la hora de Santiago', () => {
    expect(pickupSlotProblem('2026-12-10', '16:00-17:00', DEFAULT_PICKUP_HOURS, NOON)).toBeNull()
    expect(pickupSlotProblem('2026-12-10', '11:00-12:00', DEFAULT_PICKUP_HOURS, NOON)).toMatch(/ya pasó/)
    expect(pickupSlotProblem('2026-12-10', '12:00-13:00', DEFAULT_PICKUP_HOURS, NOON)).toMatch(/ya pasó/) // empieza justo ahora
    expect(pickupSlotProblem('2026-12-09', '16:00-17:00', DEFAULT_PICKUP_HOURS, NOON)).toMatch(/a partir de hoy/)
    expect(pickupSlotProblem('2027-03-01', '16:00-17:00', DEFAULT_PICKUP_HOURS, NOON)).toMatch(/60 días/)
    expect(pickupSlotProblem('2026-12-13', '15:00-16:00', DEFAULT_PICKUP_HOURS, NOON)).toMatch(/no está disponible/) // domingo
  })
})

describe('5. entregas anticipadas', () => {
  it('es anticipada antes del inicio del turno confirmado, en hora de Santiago', () => {
    expect(isEarlyDelivery('2026-12-10', '15:00-16:00', NOON)).toBe(true)
    expect(isEarlyDelivery('2026-12-11', '10:00-11:00', NOON)).toBe(true)
    expect(isEarlyDelivery('2026-12-10', '12:00-13:00', NOON)).toBe(false)
    expect(isEarlyDelivery('2026-12-10', '10:00-11:00', NOON)).toBe(false) // turno ya pasado
    expect(isEarlyDelivery('2026-12-09', '17:00-18:00', NOON)).toBe(false)
  })

  it('una justificación necesita al menos 10 caracteres útiles', () => {
    expect(isJustified('  urgente  ')).toBe(false)
    expect(isJustified('Viaja antes, autoriza Laura')).toBe(true)
    expect(isJustified(undefined)).toBe(false)
  })
})

describe('6. capacidad', () => {
  it('Grande reserva el máximo de los límites generales; las demás, su tope', () => {
    expect(maxPackageLiters(LIMITS)).toBe(296.3)
    expect(reserveLiters('CHICO', DEFAULT_CATEGORIES, LIMITS)).toBe(20)
    expect(reserveLiters('MEDIANO', DEFAULT_CATEGORIES, LIMITS)).toBe(80)
    expect(reserveLiters('GRANDE', DEFAULT_CATEGORIES, LIMITS)).toBe(296.3)
  })

  it('suma lo guardado y lo reservado', () => {
    expect(capacityUsage(100, 250, 300)).toMatchObject({ committedLiters: 350, freeLiters: 0 })
    expect(capacityUsage(100, 50, 300)).toMatchObject({ committedLiters: 150, freeLiters: 150 })
  })
})

describe('7. EdiPro', () => {
  it('normaliza espacios y mayúsculas y valida el formato', () => {
    expect(normalizeEdipro(' edp 12 34 ')).toBe('EDP1234')
    expect(normalizeEdipro('   ')).toBeUndefined()
    expect(ediproProblem('EDP-1234')).toBeNull()
    expect(ediproProblem('AB')).not.toBeNull()
    expect(ediproProblem('EDP#1')).not.toBeNull()
  })
})

describe('1. pagos', () => {
  it('calcula lo que falta cuando se recibió menos', () => {
    expect(paymentShortfall(4499, 4500)).toBe(1)
    expect(paymentShortfall(4500, 4500)).toBe(0)
    expect(paymentShortfall(5000, 4500)).toBe(0)
    expect(paymentShortfall(4499.99, 4500)).toBe(0.01)
  })
})
