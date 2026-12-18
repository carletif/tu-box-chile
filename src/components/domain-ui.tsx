import { useEffect, useState, type FormEvent } from 'react'
import { useApp } from '../app/context'
import { formatDate, formatDateTime, formatMoney } from '../domain/format'
import { OVERALL_LABEL, OVERALL_TONE, type OverallStatus, type Tone } from '../domain/storage'
import type {
  BankAccount,
  CategoryCode,
  Currency,
  PackageEvent,
  Payment,
  PaymentConcept,
  PaymentReceipt,
  PaymentStatus,
  PickupStatus,
} from '../domain/types'
import type { ReservationBundle } from '../services/api'
import { Alert, Badge, Button, DataList, FileField, Field, Select, Textarea, useActionError } from './ui'

export function OverallBadge({ status }: { status: OverallStatus }) {
  return <Badge tone={OVERALL_TONE[status]}>{OVERALL_LABEL[status]}</Badge>
}

const PAY_LABEL: Record<PaymentStatus, [string, Tone]> = {
  pendiente: ['Pendiente de pago', 'warning'],
  en_revision: ['En revisión', 'info'],
  aprobado: ['Aprobado', 'success'],
  rechazado: ['Rechazado', 'danger'],
  anulado: ['Anulado', 'neutral'],
}
export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const [l, t] = PAY_LABEL[status]
  return <Badge tone={t}>{l}</Badge>
}

export const CONCEPT_LABEL: Record<PaymentConcept, string> = {
  reserva: 'Reserva (primer período)',
  renovacion: 'Renovación',
  diferencia_categoria: 'Diferencia de categoría',
}

const PICKUP_LABEL: Record<PickupStatus, [string, Tone]> = {
  solicitado: ['Pendiente de confirmación', 'warning'],
  confirmado: ['Confirmado', 'success'],
  rechazado: ['No disponible', 'danger'],
  entregado: ['Entregado', 'neutral'],
  cancelado: ['Cancelado', 'neutral'],
}
export function PickupBadge({ status }: { status: PickupStatus }) {
  const [l, t] = PICKUP_LABEL[status]
  return <Badge tone={t}>{l}</Badge>
}

export const CATEGORY_NAME: Record<CategoryCode, string> = { CHICO: 'Chico', MEDIANO: 'Mediano', GRANDE: 'Grande' }

export function DaysLeft({ days }: { days?: number }) {
  if (days === undefined) return <>—</>
  if (days <= 0) return <span className="font-semibold text-red-700">Vencido</span>
  if (days <= 5) return <span className="font-semibold text-amber-700">{days} días</span>
  return <span>{days} días</span>
}

/** Abre un archivo privado (URL firmada en Supabase / blob local en demo). */
export function FileLink({ fileId, label }: { fileId: string; label: string }) {
  const { api } = useApp()
  const [err, setErr] = useState<string | null>(null)
  const [fallback, setFallback] = useState<string | null>(null)
  return (
    <span>
      <button
        type="button"
        className="font-medium text-brand-700 underline hover:text-brand-900"
        onClick={async () => {
          try {
            const url = await api.getFileUrl(fileId)
            // Si el navegador bloquea la ventana nueva, se ofrece un enlace directo.
            const w = window.open(url, '_blank', 'noopener')
            if (!w) setFallback(url)
          } catch (e) {
            setErr(e instanceof Error ? e.message : 'No disponible')
          }
        }}
      >
        {label}
      </button>
      {fallback && (
        <a href={fallback} target="_blank" rel="noopener noreferrer" className="ml-2 text-xs font-semibold text-brand-700 underline">
          Abrir archivo
        </a>
      )}
      {err && <span className="ml-2 text-xs text-red-700">{err}</span>}
    </span>
  )
}

export function PrivateImage({ fileId, alt, className }: { fileId: string; alt: string; className?: string }) {
  const { api } = useApp()
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    api.getFileUrl(fileId).then((u) => alive && setUrl(u)).catch(() => alive && setUrl(null))
    return () => {
      alive = false
    }
  }, [api, fileId])
  if (!url) return <div className={`flex items-center justify-center bg-slate-100 text-xs text-slate-500 ${className}`}>Foto no disponible</div>
  return <img src={url} alt={alt} className={`object-cover ${className}`} />
}

const CATEGORY_NAMES: Record<string, string> = { CHICO: 'Chico', MEDIANO: 'Mediano', GRANDE: 'Grande' }
/** Los eventos guardan el código de categoría (CHICO…); en pantalla se muestra el nombre. */
function readableCategories(text: string) {
  return text.replace(/\b(CHICO|MEDIANO|GRANDE)\b/g, (c) => CATEGORY_NAMES[c])
}

export function Timeline({ events }: { events: PackageEvent[] }) {
  if (!events.length) return <p className="text-sm text-slate-500">Sin movimientos todavía.</p>
  return (
    <ol className="relative space-y-4 border-l-2 border-slate-200 pl-5">
      {[...events].reverse().map((e) => (
        <li key={e.id} className="relative">
          <span aria-hidden className="absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 border-white bg-brand-500 ring-2 ring-brand-200" />
          <p className="text-sm text-slate-900">{readableCategories(e.message)}</p>
          <p className="text-xs text-slate-500">{formatDateTime(e.createdAt)}</p>
        </li>
      ))}
    </ol>
  )
}

export function BankDetails({ account }: { account: BankAccount }) {
  return (
    <div className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200">
      {account.isPlaceholder && (
        <p className="mb-3 rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-900">
          Datos bancarios de ejemplo: no transfieras a esta cuenta.
        </p>
      )}
      <DataList
        items={[
          ['Banco', account.bankName],
          ['Titular', account.accountHolder],
          ['Tipo de cuenta', account.accountType],
          ['Número', <span className="font-mono">{account.accountNumber}</span>],
          ['Identificación', account.taxId],
          ...(account.alias ? ([['Alias', <span className="font-mono">{account.alias}</span>]] as [string, React.ReactNode][]) : []),
          ...(account.email ? ([['Email', account.email]] as [string, React.ReactNode][]) : []),
        ]}
      />
    </div>
  )
}

/** Tarjeta de un pago del cliente: importe, instrucciones, carga de comprobante. */
export function PaymentPanel({
  payment,
  receipts,
  reference,
  onChange,
}: {
  payment: Payment
  receipts: PaymentReceipt[]
  reference: string
  onChange: () => void
}) {
  const { api, settings } = useApp()
  const [file, setFile] = useState<File | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const { error, run } = useActionError()
  const canUpload = payment.status === 'pendiente' || payment.status === 'rechazado' || payment.status === 'en_revision'
  const canChangeCurrency = payment.status === 'pendiente' || payment.status === 'rechazado'
  const account = settings?.bankAccounts.find((a) => a.currency === payment.currency)

  const upload = async (e: FormEvent) => {
    e.preventDefault()
    if (!file) return
    setBusy(true)
    const ok = await run(async () => {
      await api.uploadReceipt(payment.id, file, file.name, note || undefined)
      return true
    })
    setBusy(false)
    if (ok) {
      setFile(null)
      setNote('')
      ;(e.target as HTMLFormElement).reset()
      onChange()
    }
  }

  const changeCurrency = async (c: Currency) => {
    const ok = await run(async () => {
      await api.changePaymentCurrency(payment.id, c)
      return true
    })
    if (ok) onChange()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">{CONCEPT_LABEL[payment.concept]}</p>
          <p className="text-2xl font-bold text-slate-900">{formatMoney(payment.amount, payment.currency)}</p>
          {payment.currency === 'ARS' && (
            <p className="text-xs text-slate-500">
              {formatMoney(payment.amountClp, 'CLP')} × {payment.exchangeRate} ARS/CLP
            </p>
          )}
        </div>
        <PaymentBadge status={payment.status} />
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {payment.status === 'rechazado' && payment.adminNotes && (
        <Alert tone="danger" title="Comprobante rechazado">
          {payment.adminNotes}. Cargá un nuevo comprobante.
        </Alert>
      )}
      {payment.status === 'en_revision' && <Alert tone="info">Recibimos tu comprobante. Lo validamos manualmente y te avisamos por WhatsApp.</Alert>}
      {canChangeCurrency && (
        <Field label="Moneda de pago">
          {(id) => (
            <Select id={id} value={payment.currency} onChange={(e) => changeCurrency(e.target.value as Currency)} className="max-w-xs">
              <option value="CLP">Pesos chilenos (CLP)</option>
              <option value="ARS">Pesos argentinos (ARS)</option>
            </Select>
          )}
        </Field>
      )}
      {(payment.status === 'pendiente' || payment.status === 'rechazado') && account && (
        <div>
          <p className="mb-2 text-sm font-semibold text-slate-800">Transferí {formatMoney(payment.amount, payment.currency)} a:</p>
          <BankDetails account={account} />
          <p className="mt-2 text-sm text-slate-600">
            En el concepto de la transferencia poné tu código <strong className="font-mono">{reference}</strong>.
          </p>
        </div>
      )}
      {receipts.length > 0 && (
        <div>
          <p className="text-sm font-semibold text-slate-800">Comprobantes cargados</p>
          <ul className="mt-1 space-y-1 text-sm">
            {receipts.map((r) => (
              <li key={r.id}>
                <FileLink fileId={r.fileId} label={r.fileName} /> <span className="text-slate-500">· {formatDateTime(r.uploadedAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {canUpload && (
        <form onSubmit={upload} className="space-y-3 rounded-xl border border-dashed border-slate-300 p-4">
          <FileField label={payment.status === 'en_revision' ? 'Agregar otro comprobante' : 'Cargar comprobante de transferencia'} onFile={setFile} required />
          <Field label="Comentario (opcional)">
            {(id) => <Textarea id={id} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          <Button type="submit" disabled={!file} loading={busy}>
            Enviar comprobante
          </Button>
        </form>
      )}
    </div>
  )
}

export function PackageSummary({ b, admin }: { b: ReservationBundle; admin?: boolean }) {
  const pkg = b.pkg!
  return (
    <div className="grid gap-5 sm:grid-cols-[180px_1fr]">
      {pkg.photoFileId ? (
        <PrivateImage fileId={pkg.photoFileId} alt={`Foto exterior del paquete ${pkg.code}`} className="h-44 w-full rounded-xl sm:h-40" />
      ) : (
        <div className="flex h-40 items-center justify-center rounded-xl bg-slate-100 text-sm text-slate-500">Sin foto</div>
      )}
      <DataList
        items={[
          ['Identificador', <span className="font-mono font-semibold">{pkg.code}</span>],
          ['Recibido', formatDateTime(pkg.receivedAt)],
          ['Categoría contratada', CATEGORY_NAME[pkg.contractedCategory]],
          [
            'Categoría real',
            pkg.actualCategory ? (
              <span className={pkg.actualCategory !== pkg.contractedCategory ? 'font-semibold text-amber-700' : ''}>{CATEGORY_NAME[pkg.actualCategory]}</span>
            ) : (
              'No admitido'
            ),
          ],
          ['Peso y medidas', `${pkg.weightKg} kg · ${pkg.lengthCm}×${pkg.widthCm}×${pkg.heightCm} cm (${pkg.volumeLiters} L)`],
          ...(pkg.storageStatus === 'en_almacenamiento'
            ? ([
                ['Vence', formatDate(b.expiresAt)],
                ['Días restantes', <DaysLeft days={b.daysRemaining} />],
              ] as [string, React.ReactNode][])
            : []),
          ...(pkg.storageStatus === 'entregado' ? ([['Entregado', `${formatDateTime(pkg.deliveredAt)} a ${pkg.deliveredTo}`]] as [string, React.ReactNode][]) : []),
          ...(admin
            ? ([
                [
                  'Ubicación',
                  b.location?.code ?? (pkg.locationException ? <span className="text-amber-700">Sin asignar · excepción: {pkg.locationException}</span> : 'Sin asignar'),
                ],
                ...(pkg.photoException ? ([['Foto', <span className="text-amber-700">Sin foto · excepción: {pkg.photoException}</span>]] as [string, React.ReactNode][]) : []),
                ['EdiPro', pkg.ediproId ?? '—'],
                ['Observaciones', pkg.notes ?? '—'],
              ] as [string, React.ReactNode][])
            : []),
        ]}
      />
      {pkg.rejectionReasons && (
        <div className="sm:col-span-2">
          <Alert tone="danger" title="Paquete no admitido">
            {pkg.rejectionReasons.join(' ')}
          </Alert>
        </div>
      )}
    </div>
  )
}
