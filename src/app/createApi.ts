import type { TuBoxApi } from '../services/api'
import { DemoApi } from '../services/demo/DemoApi'
import { BrowserPersistence } from '../services/demo/persistence'
import { seedDemo } from '../services/demo/seed'

/**
 * Elige la capa de datos:
 * - VITE_DATA_MODE=supabase + VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY → Supabase.
 * - En cualquier otro caso → modo demostración local con datos ficticios.
 */
export async function createApi(): Promise<TuBoxApi> {
  const env = import.meta.env
  if (env.VITE_DATA_MODE === 'supabase' && env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY) {
    const { SupabaseApi } = await import('../services/supabase/SupabaseApi')
    return new SupabaseApi(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY)
  }
  let seedClock: Date | null = null
  const api = new DemoApi({ persistence: new BrowserPersistence(), clock: () => seedClock ?? new Date() })
  if (api.isEmpty()) await seedDemo(api, (d) => (seedClock = d))
  const originalReset = api.resetAll.bind(api)
  api.resetAll = async () => {
    await originalReset()
    await seedDemo(api, (d) => (seedClock = d))
  }
  return api
}
