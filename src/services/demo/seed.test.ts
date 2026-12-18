import { afterEach, describe, expect, it, vi } from 'vitest'
import { DemoApi } from './DemoApi'
import { MemoryPersistence } from './persistence'
import { seedDemo } from './seed'

// Los datos de demo usan fechas relativas a "hoy": deben cargarse bien cualquier día de la semana
// (los domingos hay menos horarios de retiro).
describe('datos de demostración', () => {
  afterEach(() => vi.useRealTimers())
  for (let day = 0; day < 7; day++) {
    it(`se cargan sin errores (día ${day + 1} de 7)`, async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(Date.UTC(2026, 11, 18 + day, 3, 30)))
      let seedClock: Date | null = null
      const api = new DemoApi({ persistence: new MemoryPersistence(), clock: () => seedClock ?? new Date() })
      await seedDemo(api, (d) => (seedClock = d))
      expect(api.isEmpty()).toBe(false)
      expect(api.rawDb.pickups.length).toBeGreaterThanOrEqual(3)
    }, 30_000)
  }
})
