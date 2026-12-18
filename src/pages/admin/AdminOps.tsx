import QRCode from 'qrcode'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useApp, useAsync } from '../../app/context'
import {
  CATEGORY_NAME,
  CONCEPT_LABEL,
  DaysLeft,
  FileLink,
  OverallBadge,
  PackageSummary,
  PaymentBadge,
  PickupBadge,
  Timeline,
} from '../../components/domain-ui'
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  FileField,
  Input,
  LinkButton,
  Loading,
  Modal,
  PageHeader,
  Select,
  Stat,
  Textarea,
  TextField,
  useActionError,
} from '../../components/ui'
import { formatDate, formatDateTime, formatMoney, isoDateInSantiago } from '../../domain/format'
import {
  availableSlots,
  ediproProblem,
  isEarlyDelivery,
  isJustified,
  MIN_JUSTIFICATION,
  normalizeEdipro,
  paymentShortfall,
} from '../../domain/operations'
import { classifyPackage, isLargerCategory } from '../../domain/pricing'
import type { PaymentConcept, PaymentStatus, PickupStatus } from '../../domain/types'
import type { InventoryFilter, PaymentRow, PickupRow } from '../../services/api'

// ───────────────────────── Dashboard ─────────────────────────
export function AdminDashboard() {
  const { api } = useApp()
  const { data: d, loading, error } = useAsync(() => api.admin.dashboard(), [api])
  if (loading && !d) return <Loading />
  if (error) return <Alert tone="danger">{error}</Alert>
  if (!d) return null
  return (
    <>
      <PageHeader title="Dashboard" subtitle={`Hoy: ${formatDate(api.now().toISOString())}`} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Paquetes en bodega" value={d.packagesInStorage} />
        <Stat label="Reservas activas" value={d.activeReservations} />
        <Stat label="Pagos por validar" value={d.paymentsInReview} tone={d.paymentsInReview ? 'warning' : undefined} />
        <Stat label="Retiros por confirmar" value={d.pickupsRequested} tone={d.pickupsRequested ? 'warning' : undefined} />
        <Stat label="Ingresos del mes" value={formatMoney(d.incomeClpMonth, 'CLP')} hint={`Total: ${formatMoney(d.incomeClpTotal, 'CLP')}`} />
        <Stat
          label="Recibido por moneda"
          value={<span className="text-lg">{formatMoney(d.receivedByCurrency.CLP, 'CLP')}</span>}
          hint={formatMoney(d.receivedByCurrency.ARS, 'ARS')}
        />
        <Stat label="Saldos pendientes" value={formatMoney(d.pendingBalanceClp, 'CLP')} hint="Diferencias y renovaciones" tone={d.pendingBalanceClp ? 'warning' : undefined} />
        <Stat
          label="Capacidad comprometida"
          value={`${d.occupancyPct}%`}
          hint={`${d.occupiedLiters} L en bodega + ${d.reservedLiters} L reservados de ${d.capacityLiters} L`}
          tone={d.occupancyPct >= 90 ? 'danger' : d.occupancyPct >= 75 ? 'warning' : undefined}
        />
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden>
        <div className="h-full bg-brand-600" style={{ width: `${Math.min(100, d.occupancyPct)}%` }} />
      </div>
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card as="section">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold">Próximos vencimientos</h2>
            <Link to="/admin/inventario?estado=por_vencer" className="text-sm text-brand-700 hover:underline">
              Ver inventario
            </Link>
          </div>
          {d.upcomingExpirations.length === 0 ? (
            <p className="text-sm text-slate-500">Nada por vencer.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {d.upcomingExpirations.map(({ bundle: b, days }) => (
                <li key={b.pkg!.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <Link to={`/admin/reservas/${b.reservation.id}`} className="min-w-0 hover:underline">
                    <span className="font-mono font-semibold">{b.pkg!.code}</span> · {b.customer.firstName} {b.customer.lastName}
                  </Link>
                  <DaysLeft days={days} />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card as="section">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold">Retiros programados</h2>
            <Link to="/admin/retiros" className="text-sm text-brand-700 hover:underline">
              Agenda
            </Link>
          </div>
          {d.pickupsConfirmed.length === 0 ? (
            <p className="text-sm text-slate-500">Sin retiros confirmados.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {d.pickupsConfirmed.map((r) => (
                <li key={r.pickup.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span>
                    {formatDate(r.pickup.confirmedDate)} {r.pickup.confirmedSlot} · {r.customer.firstName} {r.customer.lastName}
                  </span>
                  {r.blocked ? <Badge tone="danger">Saldo pendiente</Badge> : <Badge tone="success">OK</Badge>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {d.notificationsPending > 0 && (
        <div className="mt-6">
          <Alert tone="info" title={`${d.notificationsPending} notificaciones para enviar por WhatsApp`}>
            <Link to="/admin/notificaciones" className="font-semibold underline">
              Ir a la cola de notificaciones
            </Link>
          </Alert>
        </div>
      )}
    </>
  )
}

// ───────────────────────── Pagos ─────────────────────────
function ReviewModal({ row, onClose, onDone }: { row: PaymentRow | null; onClose: () => void; onDone: () => void }) {
  const { api } = useApp()
  const [notes, setNotes] = useState('')
  const [received, setReceived] = useState('')
  const [busy, setBusy] = useState(false)
  const { error, run, setError } = useActionError()
  useEffect(() => {
    setNotes('')
    setReceived(row ? String(row.payment.amount) : '')
    setError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row])
  if (!row) return null
  const p = row.payment
  const receivedNum = Number(received)
  const receivedValid = received.trim() !== '' && Number.isFinite(receivedNum) && receivedNum > 0
  const missing = receivedValid ? paymentShortfall(receivedNum, p.amount) : 0
  const act = async (approve: boolean) => {
    setBusy(true)
    const ok = await run(async () => {
      await api.admin.reviewPayment(p.id, { approve, notes: notes || undefined, receivedAmount: approve ? Number(received) : undefined })
      return true
    })
    setBusy(false)
    if (ok) onDone()
  }
  return (
    <Modal open={!!row} onClose={onClose} title={`Revisar pago · ${row.reservation.code}`}>
      <div className="space-y-4 text-sm">
        <p>
          {row.customer.firstName} {row.customer.lastName} · {CONCEPT_LABEL[p.concept]}
        </p>
        <p className="text-2xl font-bold">{formatMoney(p.amount, p.currency)}</p>
        <p className="text-slate-600">
          Base {formatMoney(p.amountClp, 'CLP')} · tipo de cambio usado {p.exchangeRate} {p.currency === 'ARS' ? 'ARS/CLP' : ''}
        </p>
        <div>
          <p className="font-semibold">Comprobantes</p>
          <ul className="mt-1 space-y-1">
            {row.receipts.map((r) => (
              <li key={r.id}>
                <FileLink fileId={r.fileId} label={r.fileName} /> · {formatDateTime(r.uploadedAt)}
                {r.note && <span className="block text-slate-500">“{r.note}”</span>}
              </li>
            ))}
          </ul>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <TextField
          label={`Importe recibido (${p.currency})`}
          hint={`Lo que efectivamente se acreditó. Debe ser al menos ${formatMoney(p.amount, p.currency)}.`}
          type="number"
          min="0"
          step="0.01"
          required
          value={received}
          onChange={(e) => setReceived(e.target.value)}
        />
        {missing > 0 && (
          <Alert tone="warning" title="Importe insuficiente">
            Faltan {formatMoney(missing, p.currency)}. No se puede aprobar: rechazá el pago indicando la diferencia para que el cliente la transfiera.
          </Alert>
        )}
        <Field label="Observaciones" hint="Obligatorio si rechazás.">
          {(id) => <Textarea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />}
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => act(true)} loading={busy} disabled={!receivedValid || missing > 0}>
            Aprobar
          </Button>
          <Button variant="danger" onClick={() => act(false)} loading={busy}>
            Rechazar
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export function AdminPayments() {
  const { api } = useApp()
  const [status, setStatus] = useState<PaymentStatus | 'todos'>('en_revision')
  const [concept, setConcept] = useState<PaymentConcept | 'todos'>('todos')
  const { data, loading, error, reload } = useAsync(() => api.admin.listPayments({ status, concept }), [api, status, concept])
  const [reviewing, setReviewing] = useState<PaymentRow | null>(null)
  return (
    <>
      <PageHeader title="Pagos" subtitle="Validá los comprobantes de transferencia." />
      <div className="mb-4 flex flex-wrap gap-3">
        <Select aria-label="Estado" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="w-auto">
          <option value="en_revision">En revisión</option>
          <option value="pendiente">Pendientes de pago</option>
          <option value="aprobado">Aprobados</option>
          <option value="rechazado">Rechazados</option>
          <option value="todos">Todos</option>
        </Select>
        <Select aria-label="Concepto" value={concept} onChange={(e) => setConcept(e.target.value as typeof concept)} className="w-auto">
          <option value="todos">Todos los conceptos</option>
          <option value="reserva">Reservas</option>
          <option value="renovacion">Renovaciones</option>
          <option value="diferencia_categoria">Diferencias de categoría</option>
        </Select>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <EmptyState title="No hay pagos con este filtro" />
      ) : (
        <div className="space-y-3">
          {data.map((row) => (
            <Card key={row.payment.id} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="font-semibold">
                  {row.customer.firstName} {row.customer.lastName}{' '}
                  <Link to={`/admin/reservas/${row.reservation.id}`} className="font-mono text-sm text-brand-700 hover:underline">
                    {row.reservation.code}
                  </Link>
                </p>
                <p className="text-sm text-slate-600">
                  {CONCEPT_LABEL[row.payment.concept]} · {formatMoney(row.payment.amount, row.payment.currency)} · {formatDateTime(row.payment.createdAt)}
                </p>
                {row.payment.adminNotes && <p className="text-xs text-slate-500">Obs.: {row.payment.adminNotes}</p>}
              </div>
              <div className="flex items-center gap-3">
                <PaymentBadge status={row.payment.status} />
                {row.payment.status === 'en_revision' && (
                  <Button size="sm" onClick={() => setReviewing(row)}>
                    Revisar
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      <ReviewModal
        row={reviewing}
        onClose={() => setReviewing(null)}
        onDone={() => {
          setReviewing(null)
          reload()
        }}
      />
    </>
  )
}

// ───────────────────────── Recepción ─────────────────────────
type Loc = { id: string; code: string; active: boolean; usedLiters: number; capacityLiters: number }

/** Foto exterior y ubicación física: obligatorias para paquetes admitidos, salvo excepción justificada. */
export function PlacementFields({
  locations,
  volumeLiters,
  required,
  value,
  onChange,
  photo,
  onPhoto,
}: {
  locations: Loc[]
  volumeLiters?: number
  required: boolean
  value: { locationId: string; photoException: string; locationException: string }
  onChange: (v: Partial<{ locationId: string; photoException: string; locationException: string }>) => void
  photo: File | null
  onPhoto: (f: File | null) => void
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-2">
        <Field label="Ubicación en bodega" required={required}>
          {(id) => (
            <Select id={id} value={value.locationId} onChange={(e) => onChange({ locationId: e.target.value })}>
              <option value="">Sin asignar (requiere justificación)</option>
              {locations.filter((l) => l.active).map((l) => {
                const full = volumeLiters !== undefined && l.usedLiters + volumeLiters > l.capacityLiters
                return (
                  <option key={l.id} value={l.id} disabled={full}>
                    {l.code} ({l.usedLiters}/{l.capacityLiters} L){full ? ' · sin lugar' : ''}
                  </option>
                )
              })}
            </Select>
          )}
        </Field>
        {!value.locationId && (
          <TextField
            label="Motivo para no asignar ubicación"
            hint={`Excepción justificada, mínimo ${MIN_JUSTIFICATION} caracteres. Queda en la auditoría.`}
            value={value.locationException}
            maxLength={500}
            onChange={(e) => onChange({ locationException: e.target.value })}
          />
        )}
      </div>
      <div className="space-y-2">
        <FileField label="Foto exterior" accept="image/jpeg,image/png,image/webp" hint="JPG, PNG o WEBP." capture onFile={onPhoto} required={required && !value.photoException.trim()} />
        {!photo && (
          <TextField
            label="Motivo para no cargar foto"
            hint={`Excepción justificada, mínimo ${MIN_JUSTIFICATION} caracteres. Se puede agregar la foto después.`}
            value={value.photoException}
            maxLength={500}
            onChange={(e) => onChange({ photoException: e.target.value })}
          />
        )}
      </div>
    </div>
  )
}

export function AdminReception() {
  const { api, settings } = useApp()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const data = useAsync(() => Promise.all([api.admin.listReservationsAwaitingPackage(), api.admin.listLocations()]), [api])
  const [q, setQ] = useState('')
  const [resId, setResId] = useState(params.get('reserva') ?? '')
  const [m, setM] = useState({ weightKg: '', lengthCm: '', widthCm: '', heightCm: '' })
  const [extra, setExtra] = useState({ ediproId: '', locationId: '', notes: '', receivedAt: '', photoException: '', locationException: '' })
  const [photo, setPhoto] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const { error, run } = useActionError()
  const nums = useMemo(() => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v)])) as Record<keyof typeof m, number>, [m])
  if (data.loading && !data.data) return <Loading />
  if (data.error) return <Alert tone="danger">{data.error}</Alert>
  if (!data.data || !settings) return null
  const [awaiting, locations] = data.data
  const term = q.trim().toLowerCase()
  const filtered = awaiting.filter(
    (b) =>
      !term ||
      [b.reservation.code, b.customer.firstName, b.customer.lastName, b.purchase?.store, b.purchase?.trackingNumber, b.purchase?.orderNumber]
        .filter(Boolean)
        .some((x) => x!.toLowerCase().includes(term)),
  )
  const selected = awaiting.find((b) => b.reservation.id === resId)
  const filled = Object.values(m).every((v) => v !== '')
  const cls = filled && selected ? classifyPackage(nums, selected.reservation.tariff.categories, settings.limits) : null
  const edipro = normalizeEdipro(extra.ediproId)
  const ediproError = ediproProblem(edipro)
  const admitted = !!cls?.ok
  const loc = locations.find((l) => l.id === extra.locationId)
  const locFull = !!(loc && cls?.ok && loc.usedLiters + cls.volumeLiters > loc.capacityLiters)
  const missingPhoto = admitted && !photo && !isJustified(extra.photoException)
  const missingLocation = admitted && !extra.locationId && !isJustified(extra.locationException)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!selected) return
    setBusy(true)
    const res = await run(() =>
      api.admin.receivePackage(
        {
          reservationId: selected.reservation.id,
          ...nums,
          ediproId: edipro,
          locationId: extra.locationId || undefined,
          notes: extra.notes || undefined,
          receivedAt: extra.receivedAt ? new Date(extra.receivedAt).toISOString() : undefined,
          photoException: !photo && extra.photoException.trim() ? extra.photoException.trim() : undefined,
          locationException: !extra.locationId && extra.locationException.trim() ? extra.locationException.trim() : undefined,
        },
        photo ? { file: photo, name: photo.name } : undefined,
      ),
    )
    setBusy(false)
    if (res) navigate(`/admin/reservas/${selected.reservation.id}?recibido=1`)
  }

  return (
    <>
      <PageHeader
        title="Recepción de paquetes"
        subtitle="Registrá lo que llega a bodega. La categoría se calcula sola."
        actions={
          <LinkButton to="/admin/sin-registro" variant="secondary">
            ¿No encontrás la reserva? Paquetes sin registro
          </LinkButton>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <Card as="section">
          <h2 className="mb-3 font-bold">1. Reserva asociada</h2>
          <Input placeholder="Buscar por código, cliente, tienda o seguimiento" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar reserva" />
          <ul className="mt-3 max-h-[28rem] space-y-2 overflow-y-auto">
            {filtered.length === 0 && <li className="text-sm text-slate-500">No hay reservas esperando paquete.</li>}
            {filtered.map((b) => (
              <li key={b.reservation.id}>
                <button
                  type="button"
                  onClick={() => setResId(b.reservation.id)}
                  className={`w-full rounded-xl p-3 text-left text-sm ring-1 ${resId === b.reservation.id ? 'bg-brand-50 ring-2 ring-brand-600' : 'ring-slate-200 hover:bg-slate-50'}`}
                >
                  <span className="font-mono font-semibold">{b.reservation.code}</span> · {CATEGORY_NAME[b.reservation.categoryCode]}
                  <span className="block text-slate-600">
                    {b.customer.firstName} {b.customer.lastName}
                    {b.purchase && ` · ${b.purchase.store}`}
                  </span>
                  {b.purchase?.trackingNumber && <span className="block text-xs text-slate-500">Seguimiento {b.purchase.trackingNumber}</span>}
                  {!b.purchase && <span className="block text-xs text-amber-700">Compra sin registrar</span>}
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <Card as="section">
          <h2 className="mb-3 font-bold">2. Datos del paquete</h2>
          {!selected ? (
            <p className="text-sm text-slate-500">Elegí una reserva de la lista.</p>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {error && <Alert tone="danger">{error}</Alert>}
              <p className="text-sm">
                Cliente: <strong>{selected.customer.firstName} {selected.customer.lastName}</strong> · contrató{' '}
                <strong>{CATEGORY_NAME[selected.reservation.categoryCode]}</strong>
              </p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <TextField label="Peso (kg)" type="number" step="0.01" min="0" required value={m.weightKg} onChange={(e) => setM({ ...m, weightKg: e.target.value })} />
                <TextField label="Largo (cm)" type="number" step="0.1" min="0" required value={m.lengthCm} onChange={(e) => setM({ ...m, lengthCm: e.target.value })} />
                <TextField label="Ancho (cm)" type="number" step="0.1" min="0" required value={m.widthCm} onChange={(e) => setM({ ...m, widthCm: e.target.value })} />
                <TextField label="Alto (cm)" type="number" step="0.1" min="0" required value={m.heightCm} onChange={(e) => setM({ ...m, heightCm: e.target.value })} />
              </div>
              {cls && (
                <div aria-live="polite" data-testid="reception-class">
                  {cls.ok ? (
                    <Alert
                      tone={isLargerCategory(cls.category, selected.reservation.categoryCode) ? 'warning' : 'success'}
                      title={`Categoría real: ${CATEGORY_NAME[cls.category]} · ${cls.volumeLiters} L`}
                    >
                      {isLargerCategory(cls.category, selected.reservation.categoryCode)
                        ? 'Supera la categoría contratada: se generará un cobro por la diferencia y no se podrá entregar hasta que se pague.'
                        : 'Coincide con lo contratado.'}
                    </Alert>
                  ) : (
                    <Alert tone="danger" title="No se puede admitir">
                      {cls.violations.map((v) => v.message).join(' ')} Si confirmás, queda registrado como rechazado.
                    </Alert>
                  )}
                </div>
              )}
              <PlacementFields
                locations={locations}
                volumeLiters={cls?.ok ? cls.volumeLiters : undefined}
                required={admitted}
                value={extra}
                onChange={(v) => setExtra({ ...extra, ...v })}
                photo={photo}
                onPhoto={setPhoto}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  label="Identificador EdiPro"
                  hint={edipro ? `Se guarda como ${edipro}. No puede repetirse.` : 'Si corresponde. No puede repetirse.'}
                  error={extra.ediproId ? ediproError : null}
                  value={extra.ediproId}
                  onChange={(e) => setExtra({ ...extra, ediproId: e.target.value })}
                />
                <TextField label="Fecha y hora de recepción" type="datetime-local" hint="Vacío = ahora." value={extra.receivedAt} onChange={(e) => setExtra({ ...extra, receivedAt: e.target.value })} />
              </div>
              <Field label="Observaciones">
                {(id) => <Textarea id={id} value={extra.notes} onChange={(e) => setExtra({ ...extra, notes: e.target.value })} maxLength={1000} />}
              </Field>
              {admitted && (missingPhoto || missingLocation || locFull) && (
                <p className="text-sm text-amber-700" role="status">
                  {locFull
                    ? 'La ubicación elegida no tiene lugar para este paquete.'
                    : `Para admitir el paquete falta ${[missingPhoto && 'la foto exterior', missingLocation && 'la ubicación'].filter(Boolean).join(' y ')} (o su justificación).`}
                </p>
              )}
              <Button
                type="submit"
                loading={busy}
                disabled={!filled || (!!extra.ediproId && !!ediproError) || (admitted && (missingPhoto || missingLocation || locFull))}
                variant={cls && !cls.ok ? 'danger' : 'primary'}
              >
                {cls && !cls.ok ? 'Registrar como rechazado' : 'Registrar recepción'}
              </Button>
            </form>
          )}
        </Card>
      </div>
    </>
  )
}

// ───────────────────────── Inventario ─────────────────────────
export function AdminInventory() {
  const { api } = useApp()
  const [params, setParams] = useSearchParams()
  const status = (params.get('estado') ?? 'en_almacenamiento') as NonNullable<InventoryFilter['status']>
  const [q, setQ] = useState('')
  const [locationId, setLocationId] = useState('')
  const locs = useAsync(() => api.admin.listLocations(), [api])
  const { data, loading, error } = useAsync(() => api.admin.listInventory({ status, q, locationId: locationId || undefined }), [api, status, q, locationId])
  const now = api.now().getTime()
  return (
    <>
      <PageHeader title="Inventario" subtitle="Buscá paquetes, ubicaciones y vencimientos." />
      {locs.data && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {locs.data.map((l) => (
            <div key={l.id} className="rounded-xl bg-white p-3 text-sm ring-1 ring-slate-200">
              <p className="font-mono font-semibold">{l.code}</p>
              <p className="text-xs text-slate-500">
                {l.packages} paq. · {l.usedLiters}/{l.capacityLiters} L
              </p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full bg-brand-600" style={{ width: `${Math.min(100, (l.usedLiters / l.capacityLiters) * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <Input placeholder="Buscar por código, cliente, tienda, EdiPro…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" className="sm:max-w-sm" />
        <Select aria-label="Estado" value={status} onChange={(e) => setParams({ estado: e.target.value })} className="sm:w-48">
          <option value="en_almacenamiento">En bodega</option>
          <option value="por_vencer">Por vencer</option>
          <option value="vencido">Vencidos</option>
          <option value="entregado">Entregados</option>
          <option value="rechazado">Rechazados</option>
          <option value="todos">Todos</option>
        </Select>
        <Select aria-label="Ubicación" value={locationId} onChange={(e) => setLocationId(e.target.value)} className="sm:w-56">
          <option value="">Todas las ubicaciones</option>
          {locs.data?.map((l) => (
            <option key={l.id} value={l.id}>
              {l.code}
            </option>
          ))}
        </Select>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <EmptyState title="Sin resultados" />
      ) : (
        <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Paquete</th>
                <th className="px-4 py-3">Cliente</th>
                <th className="px-4 py-3">Categoría</th>
                <th className="px-4 py-3">Ubicación</th>
                <th className="px-4 py-3">Antigüedad</th>
                <th className="px-4 py-3">Vence</th>
                <th className="px-4 py-3">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((b) => (
                <tr key={b.pkg!.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <Link to={`/admin/reservas/${b.reservation.id}`} className="font-mono font-semibold text-brand-700 hover:underline">
                      {b.pkg!.code}
                    </Link>
                    <span className="block text-xs text-slate-500">{b.purchase?.store}</span>
                  </td>
                  <td className="px-4 py-3">
                    {b.customer.firstName} {b.customer.lastName}
                  </td>
                  <td className="px-4 py-3">{b.pkg!.actualCategory ? CATEGORY_NAME[b.pkg!.actualCategory] : '—'}</td>
                  <td className="px-4 py-3">
                    <span className="font-mono">{b.location?.code ?? '—'}</span>
                    {(b.pkg!.locationException || b.pkg!.photoException) && (
                      <span className="block text-xs text-amber-700">
                        {[b.pkg!.locationException && 'sin ubicación', b.pkg!.photoException && 'sin foto'].filter(Boolean).join(' · ')} (excepción)
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">{Math.floor((now - new Date(b.pkg!.receivedAt).getTime()) / 86_400_000)} días</td>
                  <td className="px-4 py-3">
                    {b.expiresAt ? (
                      <>
                        {formatDate(b.expiresAt)} · <DaysLeft days={b.daysRemaining} />
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <OverallBadge status={b.overall} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

// ───────────────────────── Detalle de reserva / paquete (admin) ─────────────────────────
export function AdminReservationDetail() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { api } = useApp()
  const { data: b, loading, error, reload } = useAsync(() => api.getReservation(id!), [api, id])
  const locs = useAsync(() => api.admin.listLocations(), [api])
  const [loc, setLoc] = useState('')
  const act = useActionError()
  if (loading && !b) return <Loading />
  if (error) return <Alert tone="danger">{error}</Alert>
  if (!b) return null
  const r = b.reservation
  return (
    <>
      <PageHeader
        title={`Reserva ${r.code}`}
        subtitle={
          <>
            <Link to={`/admin/clientes/${b.customer.id}`} className="text-brand-700 hover:underline">
              {b.customer.firstName} {b.customer.lastName}
            </Link>{' '}
            · {CATEGORY_NAME[r.categoryCode]} · {formatMoney(r.priceClp, 'CLP')} (tarifa del {formatDate(r.tariff.takenAt)})
          </>
        }
        actions={
          <>
            <OverallBadge status={b.overall} />
            {b.pkg && b.pkg.storageStatus !== 'rechazado' && (
              <LinkButton to={`/admin/etiqueta/${r.id}`} variant="secondary" size="sm">
                Imprimir etiqueta
              </LinkButton>
            )}
            {['pago_aprobado', 'compra_registrada', 'paquete_en_camino'].includes(r.status) && !(b.pkg && b.pkg.storageStatus !== 'rechazado') && (
              <LinkButton to={`/admin/recepcion?reserva=${r.id}`} size="sm">
                Registrar recepción
              </LinkButton>
            )}
          </>
        }
      />
      {params.get('recibido') && b.pkg && (
        <div className="mb-4">
          <Alert tone={b.pkg.storageStatus === 'rechazado' ? 'danger' : 'success'}>
            {b.pkg.storageStatus === 'rechazado' ? 'Paquete registrado como rechazado.' : `Paquete ${b.pkg.code} recibido. Imprimí la etiqueta y ubicalo en bodega.`}
          </Alert>
        </div>
      )}
      {act.error && <div className="mb-4"><Alert tone="danger">{act.error}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {b.pkg && (
            <Card as="section">
              <h2 className="mb-4 font-bold">Paquete</h2>
              <PackageSummary b={b} admin />
              {b.balance?.blocked && (
                <div className="mt-4">
                  <Alert tone="warning" title="No se puede entregar">
                    {b.balance.reasons.join(' ')}
                  </Alert>
                </div>
              )}
              {b.pkg.storageStatus === 'en_almacenamiento' && locs.data && (
                <div className="mt-4 flex flex-wrap items-end gap-2">
                  <Field label="Mover a ubicación">
                    {(fid) => (
                      <Select id={fid} value={loc} onChange={(e) => setLoc(e.target.value)} className="w-64">
                        <option value="">Elegir…</option>
                        {locs.data!.filter((l) => l.active && l.id !== b.pkg!.locationId).map((l) => {
                          const full = l.usedLiters + b.pkg!.volumeLiters > l.capacityLiters
                          return (
                            <option key={l.id} value={l.id} disabled={full}>
                              {l.code} ({l.usedLiters}/{l.capacityLiters} L){full ? ' · sin lugar' : ''}
                            </option>
                          )
                        })}
                      </Select>
                    )}
                  </Field>
                  <Button
                    variant="secondary"
                    disabled={!loc}
                    onClick={() =>
                      act.run(async () => {
                        await api.admin.movePackage(b.pkg!.id, loc)
                        setLoc('')
                        reload()
                      })
                    }
                  >
                    Mover
                  </Button>
                </div>
              )}
              {b.pkg.storageStatus === 'en_almacenamiento' && !b.pkg.photoFileId && (
                <div className="mt-4">
                  <FileField
                    label="Agregar foto exterior"
                    accept="image/jpeg,image/png,image/webp"
                    hint="Cierra la excepción registrada en la recepción."
                    capture
                    onFile={(f) =>
                      f &&
                      act.run(async () => {
                        await api.admin.setPackagePhoto(b.pkg!.id, { file: f, name: f.name })
                        reload()
                      })
                    }
                  />
                </div>
              )}
            </Card>
          )}
          {b.purchase && (
            <Card as="section">
              <h2 className="mb-2 font-bold">Compra</h2>
              <p className="text-sm">
                <strong>{b.purchase.store}</strong> · pedido {b.purchase.orderNumber}
                {b.purchase.trackingNumber && <> · seguimiento {b.purchase.trackingNumber}</>}
              </p>
              <p className="text-sm text-slate-600">{b.purchase.description}</p>
              <p className="text-sm text-slate-600">
                Valor declarado {formatMoney(b.purchase.declaredValue, b.purchase.declaredCurrency)}
                {b.purchase.estimatedDelivery && <> · entrega estimada {formatDate(b.purchase.estimatedDelivery)}</>}
              </p>
              {b.purchase.invoiceFileId && (
                <p className="mt-2 text-sm">
                  <FileLink fileId={b.purchase.invoiceFileId} label={`Factura: ${b.purchase.invoiceFileName}`} />
                </p>
              )}
            </Card>
          )}
          <Card as="section">
            <h2 className="mb-3 font-bold">Pagos</h2>
            <ul className="divide-y divide-slate-100">
              {b.payments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    {CONCEPT_LABEL[p.concept]} · {formatMoney(p.amount, p.currency)}
                    {p.receivedAmount !== undefined && p.status === 'aprobado' && <span className="text-slate-500"> (recibido {formatMoney(p.receivedAmount, p.currency)})</span>}
                  </span>
                  <span className="flex items-center gap-2">
                    {b.receipts.filter((x) => x.paymentId === p.id).map((x) => (
                      <FileLink key={x.id} fileId={x.fileId} label="comprobante" />
                    ))}
                    <PaymentBadge status={p.status} />
                  </span>
                </li>
              ))}
            </ul>
            <Link to="/admin/pagos" className="mt-2 inline-block text-sm text-brand-700 hover:underline">
              Ir a validación de pagos
            </Link>
          </Card>
          {b.periods.length > 0 && (
            <Card as="section">
              <h2 className="mb-3 font-bold">Períodos de almacenamiento</h2>
              <ul className="divide-y divide-slate-100 text-sm">
                {b.periods.map((p) => (
                  <li key={p.id} className="flex justify-between py-2">
                    <span>
                      #{p.number} · {formatDate(p.startsAt)} → {formatDate(p.endsAt)} · {CATEGORY_NAME[p.categoryCode]}
                    </span>
                    <span>{p.status === 'pagado' ? 'Pagado' : 'Pendiente'}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <aside>
          <Card>
            <h2 className="mb-4 font-bold">Historial de movimientos</h2>
            <Timeline events={b.events} />
          </Card>
        </aside>
      </div>
    </>
  )
}

export function AdminLabel() {
  const { id } = useParams()
  const { api } = useApp()
  const { data: b, loading, error } = useAsync(() => api.getReservation(id!), [api, id])
  const [qr, setQr] = useState<string | null>(null)
  useEffect(() => {
    if (b?.pkg) QRCode.toDataURL(b.pkg.code, { margin: 1, width: 360, errorCorrectionLevel: 'M' }).then(setQr)
  }, [b])
  if (loading) return <Loading />
  if (error) return <Alert tone="danger">{error}</Alert>
  if (!b?.pkg) return <Alert tone="warning">La reserva no tiene paquete.</Alert>
  return (
    <div>
      <div className="no-print mb-4 flex gap-2">
        <Button onClick={() => window.print()}>Imprimir</Button>
        <LinkButton to={`/admin/reservas/${b.reservation.id}`} variant="secondary">
          Volver
        </LinkButton>
      </div>
      <div className="mx-auto w-[100mm] rounded-lg border-2 border-black bg-white p-4 text-black" data-testid="label">
        <div className="flex items-center justify-between border-b-2 border-black pb-2">
          <span className="text-lg font-extrabold">TU BOX CHILE</span>
          <span className="text-sm font-bold">{b.pkg.actualCategory}</span>
        </div>
        <div className="mt-3 flex gap-3">
          {qr && <img src={qr} alt={`Código QR ${b.pkg.code}`} className="h-32 w-32" />}
          <div className="text-sm leading-snug">
            <p className="font-mono text-xl font-extrabold">{b.pkg.code}</p>
            <p className="mt-1 font-semibold">
              {b.customer.lastName.toUpperCase()}, {b.customer.firstName}
            </p>
            <p>Reserva {b.reservation.code}</p>
            <p>Recibido {formatDate(b.pkg.receivedAt)}</p>
            <p>Ubicación {b.location?.code ?? '—'}</p>
            <p>
              {b.pkg.weightKg} kg · {b.pkg.volumeLiters} L
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

// ───────────────────────── Retiros ─────────────────────────
function PickupActions({ row, onDone }: { row: PickupRow; onDone: () => void }) {
  const { api, settings } = useApp()
  const p = row.pickup
  const [mode, setMode] = useState<null | 'reprogramar' | 'rechazar' | 'entregar'>(null)
  const [date, setDate] = useState(p.confirmedDate ?? p.requestedDate)
  const [slot, setSlot] = useState(p.confirmedSlot ?? p.requestedSlot)
  const [notes, setNotes] = useState('')
  const [receiver, setReceiver] = useState(`${row.customer.firstName} ${row.customer.lastName}`)
  const [doc, setDoc] = useState('')
  const [earlyReason, setEarlyReason] = useState('')
  const { error, run, setError } = useActionError()
  const now = api.now()
  const today = isoDateInSantiago(now)
  // Administración puede reprogramar a la franja en curso (cliente presente), en hora de Santiago.
  const daySlots = settings && date ? availableSlots(date, settings.pickupHours, now, true) : []
  const early = p.status === 'confirmado' && !!p.confirmedDate && !!p.confirmedSlot && isEarlyDelivery(p.confirmedDate, p.confirmedSlot, now)
  const done = (ok: unknown) => {
    if (ok) {
      setMode(null)
      onDone()
    }
  }
  return (
    <div className="space-y-3">
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        {p.status === 'solicitado' && (
          <Button size="sm" onClick={async () => done(await run(async () => { await api.admin.confirmPickup(p.id, {}); return true }))}>
            Confirmar horario
          </Button>
        )}
        {(p.status === 'solicitado' || p.status === 'confirmado') && (
          <>
            <Button size="sm" variant="secondary" onClick={() => { setError(null); setMode('reprogramar') }}>
              Reprogramar
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setError(null); setMode('rechazar') }}>
              Rechazar
            </Button>
          </>
        )}
        {p.status === 'confirmado' && (
          <Button size="sm" variant={row.blocked ? 'secondary' : 'accent'} onClick={() => { setError(null); setMode('entregar') }}>
            Registrar entrega
          </Button>
        )}
      </div>
      <Modal open={mode === 'reprogramar'} onClose={() => setMode(null)} title="Reprogramar retiro">
        <div className="space-y-3">
          {error && <Alert tone="danger">{error}</Alert>}
          <TextField label="Fecha" type="date" min={today} value={date} onChange={(e) => { setDate(e.target.value); setSlot('') }} hint="Hora de Santiago de Chile." />
          <Field label="Horario">
            {(id) => (
              <Select id={id} value={slot} onChange={(e) => setSlot(e.target.value)}>
                <option value="">{daySlots.length ? 'Elegí un horario' : 'No quedan horarios ese día'}</option>
                {daySlots.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Nota para el cliente">{(id) => <Textarea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
          <Button disabled={!slot} onClick={async () => done(await run(async () => { await api.admin.confirmPickup(p.id, { date, slot, notes: notes || undefined }); return true }))}>
            Guardar y confirmar
          </Button>
        </div>
      </Modal>
      <Modal open={mode === 'rechazar'} onClose={() => setMode(null)} title="Rechazar horario">
        <div className="space-y-3">
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label="Motivo" required>{(id) => <Textarea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
          <Button variant="danger" onClick={async () => done(await run(async () => { await api.admin.rejectPickup(p.id, notes); return true }))}>
            Rechazar
          </Button>
        </div>
      </Modal>
      <Modal open={mode === 'entregar'} onClose={() => setMode(null)} title="Registrar entrega">
        <div className="space-y-3">
          {row.blocked && (
            <Alert tone="danger" title="Hay saldos pendientes">
              {row.packages.flatMap((x) => x.reasons.map((r) => `${x.pkg.code}: ${r}`)).join(' ')} No se puede entregar hasta regularizar.
            </Alert>
          )}
          {early && (
            <Alert tone="warning" title="Entrega anticipada">
              El turno confirmado es el {formatDate(p.confirmedDate)} a las {p.confirmedSlot?.split('-')[0]} (hora de Santiago). Para entregar antes, reprogramá el retiro o registrá
              abajo la autorización con el motivo. Queda en el historial y en la auditoría.
            </Alert>
          )}
          {error && <Alert tone="danger">{error}</Alert>}
          <TextField label="Nombre de quien retira" value={receiver} onChange={(e) => setReceiver(e.target.value)} />
          <TextField label="Documento" value={doc} onChange={(e) => setDoc(e.target.value)} />
          {early && (
            <Field label="Autorización de entrega anticipada" required hint={`Motivo y quién autoriza. Mínimo ${MIN_JUSTIFICATION} caracteres.`}>
              {(id) => <Textarea id={id} value={earlyReason} maxLength={500} onChange={(e) => setEarlyReason(e.target.value)} />}
            </Field>
          )}
          <Button
            disabled={row.blocked || (early && !isJustified(earlyReason))}
            onClick={async () =>
              done(
                await run(async () => {
                  await api.admin.registerDelivery(p.id, { receiverName: receiver, receiverDocument: doc, earlyDeliveryReason: early ? earlyReason : undefined })
                  return true
                }),
              )
            }
          >
            {early ? 'Autorizar y entregar' : 'Confirmar entrega'}
          </Button>
        </div>
      </Modal>
    </div>
  )
}

export function AdminPickups() {
  const { api } = useApp()
  const [status, setStatus] = useState<PickupStatus | 'todos'>('todos')
  const { data, loading, error, reload } = useAsync(() => api.admin.listPickups(status), [api, status])
  const rows = (data ?? []).filter((r) => status !== 'todos' || ['solicitado', 'confirmado'].includes(r.pickup.status))
  const history = status === 'todos' ? (data ?? []).filter((r) => !['solicitado', 'confirmado'].includes(r.pickup.status)) : []
  return (
    <>
      <PageHeader title="Agenda de retiros" subtitle="Confirmá horarios, verificá saldos y registrá entregas." />
      <Select aria-label="Estado" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="mb-4 w-auto">
        <option value="todos">Pendientes y confirmados</option>
        <option value="solicitado">Por confirmar</option>
        <option value="confirmado">Confirmados</option>
        <option value="entregado">Entregados</option>
        <option value="rechazado">Rechazados</option>
        <option value="cancelado">Cancelados</option>
      </Select>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !data ? (
        <Loading />
      ) : rows.length === 0 ? (
        <EmptyState title="Sin solicitudes" />
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <Card key={row.pickup.id}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="font-semibold">
                    {formatDate(row.pickup.confirmedDate ?? row.pickup.requestedDate)} · {row.pickup.confirmedSlot ?? row.pickup.requestedSlot}
                  </p>
                  <p className="text-sm">
                    <Link to={`/admin/clientes/${row.customer.id}`} className="text-brand-700 hover:underline">
                      {row.customer.firstName} {row.customer.lastName}
                    </Link>{' '}
                    · {row.customer.whatsapp}
                  </p>
                  <ul className="mt-1 text-sm text-slate-600">
                    {row.packages.map((x) => (
                      <li key={x.pkg.id}>
                        <span className="font-mono">{x.pkg.code}</span>
                        {x.blocked ? <span className="text-red-700"> · {x.reasons.join(' ')}</span> : <span className="text-emerald-700"> · sin saldo</span>}
                      </li>
                    ))}
                  </ul>
                  {row.pickup.customerNotes && <p className="mt-1 text-xs text-slate-500">Cliente: “{row.pickup.customerNotes}”</p>}
                </div>
                <PickupBadge status={row.pickup.status} />
              </div>
              <div className="mt-3">
                <PickupActions row={row} onDone={reload} />
              </div>
            </Card>
          ))}
        </div>
      )}
      {history.length > 0 && (
        <>
          <h2 className="mt-8 mb-3 font-bold">Historial</h2>
          <ul className="divide-y divide-slate-200 rounded-2xl bg-white ring-1 ring-slate-200">
            {history.map((r) => (
              <li key={r.pickup.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span>
                  {formatDate(r.pickup.confirmedDate ?? r.pickup.requestedDate)} · {r.customer.firstName} {r.customer.lastName} ·{' '}
                  {r.packages.map((x) => x.pkg.code).join(', ')}
                  {r.pickup.receiverName && <> · retiró {r.pickup.receiverName}</>}
                </span>
                <PickupBadge status={r.pickup.status} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
