import { describe, expect, it } from 'vitest'
import { defaultSettings } from './defaults'
import {
  categoryDifferenceClp,
  checkGeneralLimits,
  classifyPackage,
  convertFromClp,
  maxPeriods,
  takeTariffSnapshot,
  volumeLiters,
} from './pricing'

const s = defaultSettings(new Date('2026-12-01T12:00:00Z'))
const cls = (weightKg: number, l: number, w: number, h: number) =>
  classifyPackage({ weightKg, lengthCm: l, widthCm: w, heightCm: h }, s.categories, s.limits)

describe('volumen', () => {
  it('calcula litros desde cm', () => {
    expect(volumeLiters(20, 20, 50)).toBe(20)
    expect(volumeLiters(10, 10, 10)).toBe(1)
    expect(volumeLiters(33.3, 21.7, 11.1)).toBeCloseTo(8.02, 2)
  })
})

describe('cálculo de categoría', () => {
  it('chico: hasta 20 L y 5 kg', () => {
    expect(cls(5, 20, 20, 50)).toMatchObject({ ok: true, category: 'CHICO' })
    expect(cls(0.3, 30, 20, 10)).toMatchObject({ ok: true, category: 'CHICO' })
  })
  it('pasa a mediano por peso aunque el volumen sea chico', () => {
    expect(cls(5.01, 20, 20, 20)).toMatchObject({ ok: true, category: 'MEDIANO' })
  })
  it('pasa a mediano por volumen aunque el peso sea chico', () => {
    expect(cls(1, 30, 30, 30)).toMatchObject({ ok: true, category: 'MEDIANO', volumeLiters: 27 })
  })
  it('mediano: hasta 80 L y 10 kg (bordes incluidos)', () => {
    expect(cls(10, 40, 40, 50)).toMatchObject({ ok: true, category: 'MEDIANO', volumeLiters: 80 })
  })
  it('grande: más de 80 L o más de 10 kg', () => {
    expect(cls(10.5, 30, 30, 30)).toMatchObject({ ok: true, category: 'GRANDE' })
    expect(cls(2, 50, 40, 41)).toMatchObject({ ok: true, category: 'GRANDE' })
    expect(cls(25, 60, 60, 60)).toMatchObject({ ok: true, category: 'GRANDE' })
  })
})

describe('límites generales', () => {
  it('rechaza más de 25 kg', () => {
    const r = cls(25.1, 30, 30, 30)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.violations.map((v) => v.code)).toContain('peso_maximo')
  })
  it('rechaza un lado de más de 100 cm', () => {
    const r = cls(3, 101, 10, 10)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.violations.map((v) => v.code)).toEqual(['lado_maximo'])
  })
  it('rechaza suma de lados mayor a 200 cm', () => {
    const r = cls(3, 90, 60, 51)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.violations.map((v) => v.code)).toEqual(['suma_maxima'])
  })
  it('admite justo en el límite (100 cm, suma 200, 25 kg)', () => {
    expect(cls(25, 100, 50, 50)).toMatchObject({ ok: true, category: 'GRANDE' })
  })
  it('rechaza medidas cero o negativas', () => {
    expect(checkGeneralLimits({ weightKg: 0, lengthCm: 1, widthCm: 1, heightCm: 1 }, s.limits)[0].code).toBe(
      'medida_invalida',
    )
  })
})

describe('moneda y diferencias', () => {
  it('CLP no se convierte', () => {
    expect(convertFromClp(3000, 'CLP', 1.5)).toBe(3000)
  })
  it('ARS usa el tipo de cambio y redondea hacia arriba', () => {
    expect(convertFromClp(3000, 'ARS', 1.5)).toBe(4500)
    expect(convertFromClp(3000, 'ARS', 1.4567)).toBe(4371) // 4370,1 → 4371
  })
  it('rechaza tipo de cambio inválido', () => {
    expect(() => convertFromClp(3000, 'ARS', 0)).toThrow()
  })
  it('diferencia de categoría según tarifa congelada', () => {
    const t = takeTariffSnapshot(s, new Date())
    expect(categoryDifferenceClp('CHICO', 'GRANDE', t)).toBe(6000)
    expect(categoryDifferenceClp('CHICO', 'MEDIANO', t)).toBe(3000)
    expect(categoryDifferenceClp('GRANDE', 'CHICO', t)).toBe(0)
  })
  it('máximo de 4 períodos de 30 días (120 días)', () => {
    expect(maxPeriods(takeTariffSnapshot(s, new Date()))).toBe(4)
  })
})
