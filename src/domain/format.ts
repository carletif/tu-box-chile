import type { Currency } from './types'

const TZ = 'America/Santiago'

export function formatMoney(amount: number, currency: Currency): string {
  const n = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(amount)
  return `$${n} ${currency}`
}

export function formatDate(iso: string | undefined | null): string {
  if (!iso) return '—'
  // Fechas "YYYY-MM-DD" se muestran tal cual, sin desplazar por zona horaria.
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-')
    return `${d}/${m}/${y}`
  }
  return new Intl.DateTimeFormat('es-AR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(
    new Date(iso),
  )
}

export function formatDateTime(iso: string | undefined | null): string {
  if (!iso) return '—'
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))
}

/** YYYY-MM-DD de una fecha en la zona horaria de Santiago. */
export function isoDateInSantiago(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
  return parts
}

export function weekdayOf(dateYmd: string): number {
  const [y, m, d] = dateYmd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}
