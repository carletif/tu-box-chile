import type {
  CategoryCode,
  Currency,
  GeneralLimits,
  ServiceCategory,
  Settings,
  TariffSnapshot,
} from './types'

export interface Measures {
  weightKg: number
  lengthCm: number
  widthCm: number
  heightCm: number
}

/** Volumen en litros (1 litro = 1.000 cm³), redondeado a 2 decimales. */
export function volumeLiters(lengthCm: number, widthCm: number, heightCm: number): number {
  return Math.round(((lengthCm * widthCm * heightCm) / 1000) * 100) / 100
}

export type LimitViolation =
  | { code: 'peso_maximo'; message: string }
  | { code: 'lado_maximo'; message: string }
  | { code: 'suma_maxima'; message: string }
  | { code: 'medida_invalida'; message: string }

export function checkGeneralLimits(m: Measures, limits: GeneralLimits): LimitViolation[] {
  const v: LimitViolation[] = []
  const values = [m.weightKg, m.lengthCm, m.widthCm, m.heightCm]
  if (values.some((x) => !Number.isFinite(x) || x <= 0)) {
    v.push({ code: 'medida_invalida', message: 'El peso y las tres medidas deben ser mayores que cero.' })
    return v
  }
  if (m.weightKg > limits.maxWeightKg) {
    v.push({ code: 'peso_maximo', message: `Supera el peso máximo de ${limits.maxWeightKg} kg.` })
  }
  const longest = Math.max(m.lengthCm, m.widthCm, m.heightCm)
  if (longest > limits.maxSideCm) {
    v.push({ code: 'lado_maximo', message: `Un lado mide ${longest} cm y el máximo es ${limits.maxSideCm} cm.` })
  }
  const sum = m.lengthCm + m.widthCm + m.heightCm
  if (sum > limits.maxSumCm) {
    v.push({
      code: 'suma_maxima',
      message: `Largo + ancho + alto suman ${sum} cm y el máximo es ${limits.maxSumCm} cm.`,
    })
  }
  return v
}

type CategoryLike = Pick<ServiceCategory, 'code' | 'maxLiters' | 'maxWeightKg' | 'priceClp'>

export type Classification =
  | { ok: true; category: CategoryCode; volumeLiters: number }
  | { ok: false; volumeLiters: number; violations: LimitViolation[] }

/**
 * Devuelve la categoría más chica que admite a la vez el peso y el volumen.
 * Si el paquete supera los límites generales, no se admite.
 */
export function classifyPackage(
  m: Measures,
  categories: CategoryLike[],
  limits: GeneralLimits,
): Classification {
  const vol = volumeLiters(m.lengthCm, m.widthCm, m.heightCm)
  const violations = checkGeneralLimits(m, limits)
  if (violations.length) return { ok: false, volumeLiters: vol, violations }
  const sorted = [...categories].sort((a, b) => a.priceClp - b.priceClp)
  const found = sorted.find(
    (c) => m.weightKg <= c.maxWeightKg && (c.maxLiters === null || vol <= c.maxLiters),
  )
  if (!found) {
    return {
      ok: false,
      volumeLiters: vol,
      violations: [{ code: 'peso_maximo', message: 'Ninguna categoría admite este paquete.' }],
    }
  }
  return { ok: true, category: found.code, volumeLiters: vol }
}

const ORDER: Record<CategoryCode, number> = { CHICO: 1, MEDIANO: 2, GRANDE: 3 }

export function categoryRank(code: CategoryCode): number {
  return ORDER[code]
}

export function isLargerCategory(actual: CategoryCode, contracted: CategoryCode): boolean {
  return ORDER[actual] > ORDER[contracted]
}

export function priceFor(code: CategoryCode, categories: CategoryLike[]): number {
  const c = categories.find((x) => x.code === code)
  if (!c) throw new Error(`Categoría desconocida: ${code}`)
  return c.priceClp
}

/** Diferencia a cobrar si la categoría real supera la contratada (0 si no). */
export function categoryDifferenceClp(
  contracted: CategoryCode,
  actual: CategoryCode,
  tariff: Pick<TariffSnapshot, 'categories'>,
): number {
  if (!isLargerCategory(actual, contracted)) return 0
  return priceFor(actual, tariff.categories) - priceFor(contracted, tariff.categories)
}

/**
 * Convierte un importe en CLP a la moneda elegida.
 * ARS se redondea hacia arriba al peso entero para no cobrar de menos.
 */
export function convertFromClp(amountClp: number, currency: Currency, arsPerClp: number): number {
  if (currency === 'CLP') return Math.round(amountClp)
  if (!(arsPerClp > 0)) throw new Error('Tipo de cambio inválido')
  return Math.ceil(Math.round(amountClp * arsPerClp * 100) / 100)
}

export function takeTariffSnapshot(s: Settings, now: Date): TariffSnapshot {
  return {
    takenAt: now.toISOString(),
    periodDays: s.periodDays,
    maxStorageDays: s.maxStorageDays,
    limits: { ...s.limits },
    categories: s.categories.map(({ code, name, maxLiters, maxWeightKg, priceClp }) => ({
      code,
      name,
      maxLiters,
      maxWeightKg,
      priceClp,
    })),
  }
}

export function maxPeriods(t: Pick<TariffSnapshot, 'periodDays' | 'maxStorageDays'>): number {
  return Math.floor(t.maxStorageDays / t.periodDays)
}
