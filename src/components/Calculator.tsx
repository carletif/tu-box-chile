import { useState } from 'react'
import { formatMoney } from '../domain/format'
import { classifyPackage, convertFromClp } from '../domain/pricing'
import type { Settings } from '../domain/types'
import { Alert, TextField } from './ui'

export function Calculator({ settings }: { settings: Settings }) {
  const [v, setV] = useState({ weightKg: '', lengthCm: '', widthCm: '', heightCm: '' })
  const nums = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Number(x.replace(',', '.'))])) as Record<keyof typeof v, number>
  const filled = Object.values(v).every((x) => x.trim() !== '')
  const result = filled ? classifyPackage(nums, settings.categories, settings.limits) : null
  const cat = result?.ok ? settings.categories.find((c) => c.code === result.category) : null

  const field = (key: keyof typeof v, label: string, unit: string) => (
    <TextField
      label={`${label} (${unit})`}
      inputMode="decimal"
      type="number"
      min="0"
      step="0.1"
      value={v[key]}
      onChange={(e) => setV({ ...v, [key]: e.target.value })}
      placeholder="0"
    />
  )

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2">{field('weightKg', 'Peso', 'kg')}</div>
        {field('lengthCm', 'Largo', 'cm')}
        {field('widthCm', 'Ancho', 'cm')}
        <div className="col-span-2 sm:col-span-1">{field('heightCm', 'Alto', 'cm')}</div>
      </div>
      <div aria-live="polite">
        {!result && (
          <div className="flex h-full items-center rounded-2xl bg-brand-50 p-6 text-brand-900">
            <p>Ingresá el peso y las medidas de la caja para saber qué categoría te corresponde.</p>
          </div>
        )}
        {result && !result.ok && (
          <Alert tone="danger" title="Este paquete no se puede guardar">
            <ul className="list-disc pl-5">
              {result.violations.map((x) => (
                <li key={x.code}>{x.message}</li>
              ))}
            </ul>
          </Alert>
        )}
        {cat && result?.ok && (
          <div className="rounded-2xl bg-brand-700 p-6 text-white" data-testid="calc-result">
            <p className="text-sm text-brand-100">Te corresponde la categoría</p>
            <p className="mt-1 text-3xl font-extrabold">{cat.name}</p>
            <p className="mt-3 text-2xl font-bold">
              {formatMoney(cat.priceClp, 'CLP')} <span className="text-base font-medium text-brand-100">por 30 días</span>
            </p>
            <p className="text-sm text-brand-100">
              ≈ {formatMoney(convertFromClp(cat.priceClp, 'ARS', settings.arsPerClp), 'ARS')} al tipo de cambio de referencia
            </p>
            <p className="mt-3 text-sm text-brand-100">Volumen calculado: {result.volumeLiters} litros.</p>
          </div>
        )}
      </div>
    </div>
  )
}
