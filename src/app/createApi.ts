import type { TuBoxApi } from '../services/api'
import { DemoApi } from '../services/demo/DemoApi'
import { BrowserPersistence } from '../services/demo/persistence'
import { seedDemo } from '../services/demo/seed'

/**
 * Elige la capa de datos:
 * - VITE_DATA_MODE=supabase + VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY → Supabase.
 * - En cualquier otro caso → modo demostración local con datos ficticios.
 */
const SEED_FLAG = 'tubox-demo-seed-complete-v1'

export async function createApi(): Promise<TuBoxApi> {
  const env = import.meta.env
  if (env.VITE_DATA_MODE === 'supabase' && env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY) {
    const { SupabaseApi } = await import('../services/supabase/SupabaseApi')
    return new SupabaseApi(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY)
  }
  let seedClock: Date | null = null
  const api = new DemoApi({ persistence: new BrowserPersistence(), clock: () => seedClock ?? new Date() })
  const originalReset = api.resetAll.bind(api)
  const reseed = async () => {
    // La marca se borra antes y se escribe al terminar: si el navegador recarga a mitad de
    // la carga de datos, la próxima vez se detecta la semilla incompleta y se rehace.
    localStorage.removeItem(SEED_FLAG)
    await originalReset()
    await seedDemo(api, (d) => (seedClock = d))
    seedClock = null
    localStorage.setItem(SEED_FLAG, '1')
  }
  if (api.isEmpty() || localStorage.getItem(SEED_FLAG) !== '1') await reseed()
  api.resetAll = reseed
  return api
}
