import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Profile, Settings } from '../domain/types'
import type { TuBoxApi } from '../services/api'

interface AppState {
  api: TuBoxApi
  user: Profile | null
  authReady: boolean
  settings: Settings | null
  reloadSettings: () => Promise<void>
}

const Ctx = createContext<AppState | null>(null)

export function AppProvider({ api, children }: { api: TuBoxApi; children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [settings, setSettings] = useState<Settings | null>(null)

  const reloadSettings = useCallback(async () => {
    setSettings(await api.getSettings())
  }, [api])

  useEffect(() => {
    let alive = true
    api.getCurrentUser().then((u) => {
      if (!alive) return
      setUser(u)
      setAuthReady(true)
    })
    reloadSettings()
    // Al cambiar la sesión se recarga la configuración: hay datos sólo para usuarios con sesión
    // (cuentas bancarias) o sólo para administración (dirección de envío, capacidad).
    const off = api.onAuthChange((u) => {
      setUser(u ? { ...u } : null)
      reloadSettings()
    })
    return () => {
      alive = false
      off()
    }
  }, [api, reloadSettings])

  return <Ctx.Provider value={{ api, user, authReady, settings, reloadSettings }}>{children}</Ctx.Provider>
}

export function useApp(): AppState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp fuera de AppProvider')
  return v
}

/** Carga asíncrona con recarga manual. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    setLoading(true)
    fn()
      .then((d) => {
        if (alive) {
          setData(d)
          setError(null)
        }
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : 'Error'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])
  return { data, error, loading, reload: () => setTick((t) => t + 1) }
}
