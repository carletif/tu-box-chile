// Validaciones compartidas entre formularios y capa de datos.

export const ALLOWED_UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

export function validateUpload(file: { type: string; size: number }): string | null {
  if (!(ALLOWED_UPLOAD_TYPES as readonly string[]).includes(file.type))
    return 'Formato no admitido. Subí una imagen JPG, PNG o WEBP, o un PDF.'
  if (file.size > MAX_UPLOAD_BYTES) return 'El archivo supera los 10 MB.'
  if (file.size === 0) return 'El archivo está vacío.'
  return null
}

export function isEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim())
}

/** Teléfono internacional: entre 8 y 15 dígitos, admite +, espacios y guiones. */
export function isPhone(v: string): boolean {
  const digits = v.replace(/[\s\-()+]/g, '')
  return /^\d{8,15}$/.test(digits)
}

export function passwordProblems(pw: string): string[] {
  const p: string[] = []
  if (pw.length < 8) p.push('al menos 8 caracteres')
  if (!/[A-Za-z]/.test(pw)) p.push('una letra')
  if (!/\d/.test(pw)) p.push('un número')
  return p
}

export function requireText(v: string | undefined, label: string, max = 200): string | null {
  const t = (v ?? '').trim()
  if (!t) return `${label} es obligatorio.`
  if (t.length > max) return `${label} no puede superar ${max} caracteres.`
  return null
}

export function isYmd(v: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'))
}
