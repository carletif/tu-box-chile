import type { TuBoxApi } from '../services/api'
import { DemoApi } from '../services/demo/DemoApi'
import { BrowserMemoryPersistence, BrowserPersistence, browserStorageAvailable } from '../services/demo/persistence'
import { seedDemo } from '../services/demo/seed'

/**
 * Elige la capa de datos:
 * - VITE_DATA_MODE=supabase + VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY → Supabase.
 * - En cualquier otro caso → modo demostración local con datos ficticios.
 */
// v2: datos de ejemplo con las correcciones de la auditoría (foto, EdiPro, sin registro).
const SEED_FLAG = 'tubox-demo-seed-complete-v2'

export async function createApi(): Promise<TuBoxApi> {
  // Se lee import.meta.env.VITE_* directamente para que Vite reemplace los valores en
  // el build: en modo demo esta rama desaparece y el cliente de Supabase no se incluye.
  if (
    import.meta.env.VITE_DATA_MODE === 'supabase' &&
    import.meta.env.VITE_SUPABASE_URL &&
    import.meta.env.VITE_SUPABASE_ANON_KEY
  ) {
    const { SupabaseApi } = await import('../services/supabase/SupabaseApi')
    return new SupabaseApi(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY)
  }
  let seedClock: Date | null = null
  const persistent = browserStorageAvailable()
  const persistence = persistent ? new BrowserPersistence() : new BrowserMemoryPersistence()
  const api = new DemoApi({ persistence, clock: () => seedClock ?? new Date() })
  const flag = {
    get: () => (persistent ? localStorage.getItem(SEED_FLAG) : null),
    set: (v: string | null) => {
      if (!persistent) return
      if (v) localStorage.setItem(SEED_FLAG, v)
      else localStorage.removeItem(SEED_FLAG)
    },
  }
  const originalReset = api.resetAll.bind(api)
  const reseed = async () => {
    // La marca se borra antes y se escribe al terminar: si el navegador recarga a mitad de
    // la carga de datos, la próxima vez se detecta la semilla incompleta y se rehace.
    flag.set(null)
    await originalReset()
    await seedDemo(api, (d) => (seedClock = d))
    seedClock = null
    flag.set('1')
  }
  if (api.isEmpty() || flag.get() !== '1') await reseed()
  api.resetAll = reseed
  return api
}
