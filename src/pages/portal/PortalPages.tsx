import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp, useAsync } from '../../app/context'
import {
  CATEGORY_NAME,
  DaysLeft,
  OverallBadge,
  PackageSummary,
  PaymentPanel,
  PickupBadge,
  Timeline,
  CONCEPT_LABEL,
  PaymentBadge,
} from '../../components/domain-ui'
import {
  Alert,
  Button,
  Card,
  cx,
  EmptyState,
  Field,
  FileField,
  LinkButton,
  Loading,
  PageHeader,
  Select,
  Textarea,
  TextField,
  useActionError,
} from '../../components/ui'
import { formatDate, formatMoney, isoDateInSantiago, weekdayOf } from '../../domain/format'
import { availableSlots, pickupDates } from '../../domain/operations'
import { convertFromClp } from '../../domain/pricing'
import type { CategoryCode, Currency } from '../../domain/types'
import { isPhone } from '../../domain/validation'
import type { ReservationBundle } from '../../services/api'

function needsAction(b: ReservationBundle): string | null {
  switch (b.overall) {
    case 'pago_pendiente':
      return 'Transferí y cargá el comprobante'
    case 'pago_rechazado':
      return 'Cargá un nuevo comprobante'
    case 'pago_aprobado':
      return 'Registrá tu compra'
    case 'diferencia_pendiente':
      return 'Aboná la diferencia de categoría'
    case 'vencido':
      return 'Renová el almacenamiento'
  }
  if (b.daysRemaining !== undefined && b.daysRemaining <= 5) return 'Vence pronto: renová o pedí el retiro'
  return null
}

function ReservationRow({ b }: { b: ReservationBundle }) {
  const action = needsAction(b)
  return (
    <Link
      to={`/mi-box/reservas/${b.reservation.id}`}
      className="block rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 transition hover:ring-brand-300"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-sm font-semibold text-slate-900">{b.reservation.code}</span>
        <OverallBadge status={b.overall} />
      </div>
      <p className="mt-2 text-sm text-slate-600">
        {CATEGORY_NAME[b.reservation.categoryCode]}
        {b.purchase && <> · {b.purchase.store}</>}
        {b.pkg?.storageStatus === 'en_almacenamiento' && (
          <>
            {' '}
            · vence {formatDate(b.expiresAt)} (<DaysLeft days={b.daysRemaining} />)
          </>
        )}
      </p>
      {action && <p className="mt-2 text-sm font-semibold text-accent-700">→ {action}</p>}
    </Link>
  )
}

export function PortalHome() {
  const { api, user } = useApp()
  const { data, loading, error } = useAsync(() => api.listMyReservations(), [api])
  if (loading) return <Loading />
  if (error) return <Alert tone="danger">{error}</Alert>
  const list = data ?? []
  const active = list.filter((b) => !['entregado', 'cancelada'].includes(b.overall))
  const pending = active.filter(needsAction)
  const stored = list.filter((b) => b.pkg?.storageStatus === 'en_almacenamiento')
  return (
    <>
      <PageHeader title={`Hola, ${user?.firstName}`} subtitle="Este es el resumen de tu Box." actions={<LinkButton to="/mi-box/reservar" variant="accent">Nueva reserva</LinkButton>} />
      <div className="grid grid-cols-3 gap-3">
        <Card>
          <p className="text-xs font-medium uppercase text-slate-500">Reservas activas</p>
          <p className="mt-1 text-3xl font-bold">{active.length}</p>
        </Card>
        <Card>
          <p className="text-xs font-medium uppercase text-slate-500">Paquetes guardados</p>
          <p className="mt-1 text-3xl font-bold">{stored.length}</p>
        </Card>
        <Card>
          <p className="text-xs font-medium uppercase text-slate-500">Acciones pendientes</p>
          <p className={cx('mt-1 text-3xl font-bold', pending.length > 0 && 'text-accent-600')}>{pending.length}</p>
        </Card>
      </div>
      <h2 className="mt-8 mb-3 text-lg font-bold">Tus reservas</h2>
      {active.length === 0 ? (
        <EmptyState title="Todavía no tenés reservas activas" action={<LinkButton to="/mi-box/reservar">Reservá tu primer lugar</LinkButton>}>
          Reservá un lugar, comprá en tu tienda chilena favorita y nosotros lo guardamos.
        </EmptyState>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {active.map((b) => (
            <ReservationRow key={b.reservation.id} b={b} />
          ))}
        </div>
      )}
      {list.length > active.length && (
        <>
          <h2 className="mt-8 mb-3 text-lg font-bold">Historial</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {list
              .filter((b) => !active.includes(b))
              .map((b) => (
                <ReservationRow key={b.reservation.id} b={b} />
              ))}
          </div>
        </>
      )}
    </>
  )
}

export function NewReservationPage() {
  const { api, settings } = useApp()
  const navigate = useNavigate()
  const [category, setCategory] = useState<CategoryCode>('CHICO')
  const [currency, setCurrency] = useState<Currency>('ARS')
  const [busy, setBusy] = useState(false)
  const { error, run } = useActionError()
  if (!settings) return <Loading />
  const cat = settings.categories.find((c) => c.code === category)!
  const submit = async () => {
    setBusy(true)
    const r = await run(() => api.createReservation({ categoryCode: category, currency }))
    setBusy(false)
    if (r) navigate(`/mi-box/reservas/${r.id}`)
  }
  return (
    <>
      <PageHeader title="Reservá tu lugar" subtitle="Elegí el tamaño de tu paquete. Si no estás seguro, usá la calculadora de la página principal." />
      {error && <div className="mb-4"><Alert tone="danger">{error}</Alert></div>}
      <fieldset>
        <legend className="mb-3 font-semibold text-slate-900">1. Categoría</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {settings.categories.map((c) => (
            <label
              key={c.code}
              className={cx(
                'cursor-pointer rounded-2xl bg-white p-5 ring-1 transition',
                category === c.code ? 'ring-2 ring-brand-600' : 'ring-slate-200 hover:ring-slate-300',
              )}
            >
              <input type="radio" name="cat" value={c.code} checked={category === c.code} onChange={() => setCategory(c.code)} className="sr-only" />
              <span className="flex items-center justify-between">
                <span className="font-bold">{c.name}</span>
                <span aria-hidden className={cx('h-4 w-4 rounded-full border-2', category === c.code ? 'border-brand-600 bg-brand-600' : 'border-slate-300')} />
              </span>
              <span className="mt-1 block text-sm text-slate-600">{c.description}</span>
              <span className="mt-3 block text-xl font-bold text-brand-800">{formatMoney(c.priceClp, 'CLP')}</span>
              <span className="text-xs text-slate-500">por 30 días</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="mt-8">
        <legend className="mb-3 font-semibold text-slate-900">2. Moneda de pago</legend>
        <div className="grid max-w-xl gap-3 sm:grid-cols-2">
          {(['ARS', 'CLP'] as Currency[]).map((c) => (
            <label key={c} className={cx('cursor-pointer rounded-2xl bg-white p-4 ring-1', currency === c ? 'ring-2 ring-brand-600' : 'ring-slate-200')}>
              <input type="radio" name="cur" value={c} checked={currency === c} onChange={() => setCurrency(c)} className="sr-only" />
              <span className="block font-semibold">{c === 'ARS' ? 'Pesos argentinos' : 'Pesos chilenos'}</span>
              <span className="text-lg font-bold text-brand-800">{formatMoney(convertFromClp(cat.priceClp, c, settings.arsPerClp), c)}</span>
            </label>
          ))}
        </div>
        {currency === 'ARS' && (
          <p className="mt-2 text-sm text-slate-600">
            Tipo de cambio: 1 CLP = {settings.arsPerClp.toLocaleString('es-AR', { maximumFractionDigits: 4 })} ARS (actualizado el {formatDate(settings.arsRateUpdatedAt)}). El importe queda fijado al crear la reserva.
          </p>
        )}
      </fieldset>
      <Card className="mt-8 max-w-xl">
        <p className="text-sm text-slate-600">Vas a reservar</p>
        <p className="text-lg font-bold">
          {cat.name} · {formatMoney(convertFromClp(cat.priceClp, currency, settings.arsPerClp), currency)}
        </p>
        <p className="mt-1 text-sm text-slate-600">
          Incluye 30 días de almacenamiento desde que recibimos el paquete. Después de reservar te mostramos los datos para transferir.
        </p>
        <Button className="mt-4" variant="accent" block onClick={submit} loading={busy}>
          Confirmar reserva
        </Button>
      </Card>
    </>
  )
}

function PurchaseForm({ b, onDone }: { b: ReservationBundle; onDone: () => void }) {
  const { api } = useApp()
  const p = b.purchase
  const [f, setF] = useState({
    store: p?.store ?? '',
    orderNumber: p?.orderNumber ?? '',
    trackingNumber: p?.trackingNumber ?? '',
    description: p?.description ?? '',
    declaredValue: p ? String(p.declaredValue) : '',
    declaredCurrency: (p?.declaredCurrency ?? 'CLP') as Currency,
    estimatedDelivery: p?.estimatedDelivery ?? '',
  })
  const [invoice, setInvoice] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const { error, run } = useActionError()
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const ok = await run(() =>
      api.registerPurchase(
        b.reservation.id,
        {
          store: f.store,
          orderNumber: f.orderNumber,
          trackingNumber: f.trackingNumber || undefined,
          description: f.description,
          declaredValue: Number(f.declaredValue),
          declaredCurrency: f.declaredCurrency,
          estimatedDelivery: f.estimatedDelivery || undefined,
        },
        invoice ? { file: invoice, name: invoice.name } : undefined,
      ),
    )
    setBusy(false)
    if (ok) onDone()
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Tienda" required placeholder="Ej.: Falabella, Paris, Ripley" value={f.store} onChange={set('store')} maxLength={120} />
        <TextField label="Número de pedido" required value={f.orderNumber} onChange={set('orderNumber')} maxLength={80} />
        <TextField label="Número de seguimiento" hint="Si ya lo tenés." value={f.trackingNumber} onChange={set('trackingNumber')} maxLength={120} />
        <TextField label="Fecha estimada de entrega" type="date" hint="Opcional." value={f.estimatedDelivery} onChange={set('estimatedDelivery')} />
      </div>
      <Field label="Descripción del producto" required>
        {(id) => <Textarea id={id} required maxLength={500} value={f.description} onChange={set('description')} placeholder="Ej.: 2 pares de zapatillas talle 40" />}
      </Field>
      <div className="grid grid-cols-[1fr_auto] gap-3 sm:max-w-md">
        <TextField label="Valor declarado" type="number" min="1" step="1" inputMode="numeric" required value={f.declaredValue} onChange={set('declaredValue')} />
        <Field label="Moneda">
          {(id) => (
            <Select id={id} value={f.declaredCurrency} onChange={set('declaredCurrency')}>
              <option>CLP</option>
              <option>ARS</option>
            </Select>
          )}
        </Field>
      </div>
      <FileField label="Factura o comprobante de compra" hint="JPG, PNG, WEBP o PDF. Máximo 10 MB." onFile={setInvoice} required={!p?.invoiceFileId} />
      <Button type="submit" loading={busy}>
        {p ? 'Guardar cambios' : 'Registrar compra'}
      </Button>
    </form>
  )
}

export function ReservationDetailPage() {
  const { id } = useParams()
  const { api, settings } = useApp()
  const { data: b, loading, error, reload } = useAsync(() => api.getReservation(id!), [api, id])
  const [editPurchase, setEditPurchase] = useState(false)
  const [renewCurrency, setRenewCurrency] = useState<Currency>('ARS')
  const act = useActionError()
  const [confirmCancel, setConfirmCancel] = useState(false)
  const navigate = useNavigate()
  if (loading && !b) return <Loading />
  if (error) return <Alert tone="danger">{error}</Alert>
  if (!b) return null
  const r = b.reservation
  const resPayment = b.payments.find((p) => p.concept === 'reserva')!
  const otherPayments = b.payments.filter((p) => p.concept !== 'reserva' && p.status !== 'anulado')
  const canCancel = ['reserva_creada', 'pago_pendiente', 'pago_rechazado'].includes(r.status)
  const showPurchaseForm = r.status === 'pago_aprobado' || (editPurchase && r.status === 'compra_registrada')
  const nextPrice = b.pkg ? r.tariff.categories.find((c) => c.code === (b.pkg!.actualCategory ?? b.pkg!.contractedCategory))?.priceClp ?? 0 : 0

  return (
    <>
      <div className="mb-2 text-sm">
        <Link to="/mi-box" className="text-brand-700 hover:underline">
          ← Mi Box
        </Link>
      </div>
      <PageHeader
        title={`Reserva ${r.code}`}
        subtitle={<>Categoría {CATEGORY_NAME[r.categoryCode]} · creada el {formatDate(r.createdAt)}</>}
        actions={<OverallBadge status={b.overall} />}
      />
      {act.error && <div className="mb-4"><Alert tone="danger">{act.error}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          {b.pkg && (
            <Card as="section">
              <h2 className="mb-4 text-lg font-bold">Tu paquete</h2>
              <PackageSummary b={b} />
              {b.balance?.blocked && (
                <div className="mt-4">
                  <Alert tone="warning" title="Saldo pendiente antes del retiro">
                    <ul className="list-disc pl-5">
                      {b.balance.reasons.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </Alert>
                </div>
              )}
            </Card>
          )}

          {otherPayments.map((p) => (
            <Card as="section" key={p.id}>
              <h2 className="mb-4 text-lg font-bold">{CONCEPT_LABEL[p.concept]}</h2>
              <PaymentPanel payment={p} receipts={b.receipts.filter((x) => x.paymentId === p.id)} reference={r.code} onChange={reload} />
            </Card>
          ))}

          {b.pkg?.storageStatus === 'en_almacenamiento' && (
            <Card as="section">
              <h2 className="text-lg font-bold">Períodos de almacenamiento</h2>
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {b.periods.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      Período {p.number}: {formatDate(p.startsAt)} al {formatDate(p.endsAt)}
                    </span>
                    <span className="flex items-center gap-2">
                      {formatMoney(p.priceClp, 'CLP')}
                      {p.status === 'pagado' ? <PaymentBadge status="aprobado" /> : <PaymentBadge status="pendiente" />}
                    </span>
                  </li>
                ))}
              </ul>
              {b.canRenew ? (
                <div className="mt-4 flex flex-col gap-3 rounded-xl bg-brand-50 p-4 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <p className="font-semibold text-brand-900">Renová 30 días más</p>
                    <p className="text-sm text-brand-800">
                      {formatMoney(convertFromClp(nextPrice, renewCurrency, settings?.arsPerClp ?? 1), renewCurrency)} · máximo {r.tariff.maxStorageDays} días en total
                    </p>
                  </div>
                  <Select aria-label="Moneda de la renovación" value={renewCurrency} onChange={(e) => setRenewCurrency(e.target.value as Currency)} className="sm:w-32">
                    <option>ARS</option>
                    <option>CLP</option>
                  </Select>
                  <Button
                    onClick={() =>
                      act.run(async () => {
                        await api.requestRenewal(b.pkg!.id, renewCurrency)
                        reload()
                      })
                    }
                  >
                    Renovar
                  </Button>
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-500">
                  {b.periods.length >= r.tariff.maxStorageDays / r.tariff.periodDays
                    ? `Alcanzaste el máximo de ${r.tariff.maxStorageDays} días. Coordiná el retiro.`
                    : 'Tenés una renovación pendiente de pago.'}
                </p>
              )}
              <div className="mt-4">
                <LinkButton to="/mi-box/retiros" variant="secondary">
                  Solicitar retiro
                </LinkButton>
              </div>
            </Card>
          )}

          {(showPurchaseForm || b.purchase) && (
            <Card as="section">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-lg font-bold">Tu compra</h2>
                {r.status === 'compra_registrada' && !editPurchase && (
                  <Button variant="ghost" size="sm" onClick={() => setEditPurchase(true)}>
                    Editar
                  </Button>
                )}
              </div>
              {showPurchaseForm ? (
                <PurchaseForm
                  b={b}
                  onDone={() => {
                    setEditPurchase(false)
                    reload()
                  }}
                />
              ) : (
                b.purchase && (
                  <div className="space-y-3 text-sm">
                    <p>
                      <strong>{b.purchase.store}</strong> · pedido {b.purchase.orderNumber}
                      {b.purchase.trackingNumber && <> · seguimiento {b.purchase.trackingNumber}</>}
                    </p>
                    <p className="text-slate-600">{b.purchase.description}</p>
                    <p className="text-slate-600">
                      Valor declarado: {formatMoney(b.purchase.declaredValue, b.purchase.declaredCurrency)}
                      {b.purchase.estimatedDelivery && <> · entrega estimada {formatDate(b.purchase.estimatedDelivery)}</>}
                    </p>
                    {r.status === 'compra_registrada' && (
                      <Button
                        variant="secondary"
                        onClick={() =>
                          act.run(async () => {
                            await api.markInTransit(r.id)
                            reload()
                          })
                        }
                      >
                        Avisar que el paquete está en camino
                      </Button>
                    )}
                  </div>
                )
              )}
            </Card>
          )}

          <Card as="section">
            <h2 className="mb-4 text-lg font-bold">Pago de la reserva</h2>
            <PaymentPanel payment={resPayment} receipts={b.receipts.filter((x) => x.paymentId === resPayment.id)} reference={r.code} onChange={reload} />
          </Card>
        </div>

        <aside className="space-y-6">
          {b.shipping ? (
            <Card as="section" className="ring-2 ring-brand-600">
              <h2 className="font-bold">Dirección de envío para tu compra</h2>
              {b.shipping.isPlaceholder && <p className="mt-1 text-xs font-medium text-amber-700">Datos de prueba: la dirección real se configura antes de operar.</p>}
              <dl className="mt-3 space-y-2 text-sm">
                <div>
                  <dt className="text-slate-500">Destinatario</dt>
                  <dd className="font-semibold">
                    {b.customer.firstName} {b.customer.lastName} – <span className="font-mono">{r.code}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Dirección</dt>
                  <dd>
                    {b.shipping.addressLine}
                    <br />
                    {b.shipping.commune}, {b.shipping.city}, {b.shipping.region}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Teléfono para el despacho</dt>
                  <dd>{b.shipping.phone}</dd>
                </div>
                {b.shipping.reference && (
                  <div>
                    <dt className="text-slate-500">Referencia</dt>
                    <dd>{b.shipping.reference}</dd>
                  </div>
                )}
              </dl>
              <h3 className="mt-4 text-sm font-bold">Cómo comprar</h3>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-700">
                {b.shipping.instructions.filter((x) => x.trim()).map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ol>
            </Card>
          ) : (
            ['reserva_creada', 'pago_pendiente', 'pago_en_revision', 'pago_rechazado'].includes(r.status) && (
              <Card>
                <h2 className="font-bold">Dirección de envío</h2>
                <p className="mt-2 text-sm text-slate-600">
                  Cuando aprobemos el pago de la reserva vas a ver acá la dirección de envío y las instrucciones para comprar.
                </p>
              </Card>
            )
          )}
          <Card>
            <h2 className="mb-4 font-bold">Historial</h2>
            <Timeline events={b.events} />
          </Card>
          {canCancel &&
            (confirmCancel ? (
              <Card className="ring-red-200">
                <p className="mb-3 text-sm">¿Seguro que querés cancelar esta reserva?</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="danger"
                    onClick={() =>
                      act.run(async () => {
                        await api.cancelReservation(r.id)
                        navigate('/mi-box')
                      })
                    }
                  >
                    Sí, cancelar
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmCancel(false)}>
                    No, volver
                  </Button>
                </div>
              </Card>
            ) : (
              <Button variant="ghost" block onClick={() => setConfirmCancel(true)}>
                Cancelar reserva
              </Button>
            ))}
        </aside>
      </div>
    </>
  )
}

export function PackagesPage() {
  const { api } = useApp()
  const { data, loading, error } = useAsync(() => api.listMyReservations(), [api])
  if (loading) return <Loading />
  if (error) return <Alert tone="danger">{error}</Alert>
  const withPkg = (data ?? []).filter((b) => b.pkg)
  return (
    <>
      <PageHeader title="Mis paquetes" subtitle="Todo lo que recibimos para vos." />
      {withPkg.length === 0 ? (
        <EmptyState title="Todavía no recibimos paquetes tuyos">Cuando llegue tu compra, la vas a ver acá con su foto.</EmptyState>
      ) : (
        <div className="space-y-4">
          {withPkg.map((b) => (
            <Card key={b.pkg!.id}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{b.purchase?.store ?? 'Compra sin registrar'}</p>
                  <p className="text-xs text-slate-500">Reserva {b.reservation.code}</p>
                </div>
                <OverallBadge status={b.overall} />
              </div>
              <PackageSummary b={b} />
              {b.balance && b.balance.pendingClp > 0 && (
                <p className="mt-3 text-sm font-semibold text-amber-700">Pendiente de pago: {formatMoney(b.balance.pendingClp, 'CLP')}</p>
              )}
              <div className="mt-4">
                <LinkButton to={`/mi-box/reservas/${b.reservation.id}`} variant="secondary" size="sm">
                  Ver detalle e historial
                </LinkButton>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  )
}


const WEEKDAY = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

export function PickupsPage() {
  const { api, settings } = useApp()
  const all = useAsync(() => Promise.all([api.listMyReservations(), api.listMyPickups()]), [api])
  const [selected, setSelected] = useState<string[]>([])
  const [date, setDate] = useState('')
  const [slot, setSlot] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const { error, run } = useActionError()
  if (all.loading && !all.data) return <Loading />
  if (all.error) return <Alert tone="danger">{all.error}</Alert>
  if (!settings || !all.data) return null
  const [bundles, pickups] = all.data
  const inPickup = new Set(pickups.filter((p) => p.pickup.status === 'solicitado' || p.pickup.status === 'confirmado').flatMap((p) => p.pickup.packageIds))
  const available = bundles.filter((b) => b.pkg?.storageStatus === 'en_almacenamiento' && !inPickup.has(b.pkg.id))
  // Hora de Santiago: hoy se ofrece sólo si quedan franjas que todavía no empezaron.
  const now = api.now()
  const today = isoDateInSantiago(now)
  const dates = pickupDates(21, settings.pickupHours, now)
  const slots = date ? availableSlots(date, settings.pickupHours, now) : []
  const blocked = available.filter((b) => selected.includes(b.pkg!.id) && b.balance?.blocked)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const ok = await run(() => api.createPickupRequest({ packageIds: selected, date, slot, notes: notes || undefined }))
    setBusy(false)
    if (ok) {
      setSelected([])
      setDate('')
      setSlot('')
      setNotes('')
      all.reload()
    }
  }

  return (
    <>
      <PageHeader title="Retiros" subtitle={`Retirás en ${settings.contact.commune}, ${settings.contact.city}. Te confirmamos el horario por WhatsApp.`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card as="section">
          <h2 className="mb-4 text-lg font-bold">Solicitar retiro</h2>
          {available.length === 0 ? (
            <EmptyState title="No tenés paquetes disponibles para retirar">Cuando recibamos tu compra, vas a poder agendar el retiro.</EmptyState>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {error && <Alert tone="danger">{error}</Alert>}
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-slate-700">Paquetes</legend>
                <div className="space-y-2">
                  {available.map((b) => (
                    <label key={b.pkg!.id} className="flex items-start gap-3 rounded-xl p-3 ring-1 ring-slate-200">
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4"
                        checked={selected.includes(b.pkg!.id)}
                        onChange={(e) => setSelected(e.target.checked ? [...selected, b.pkg!.id] : selected.filter((x) => x !== b.pkg!.id))}
                      />
                      <span className="text-sm">
                        <span className="font-mono font-semibold">{b.pkg!.code}</span> · {b.purchase?.store ?? b.reservation.code}
                        {b.balance?.blocked && <span className="block text-amber-700">Tiene saldo pendiente</span>}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Día" required>
                  {(id) => (
                    <Select id={id} required value={date} onChange={(e) => { setDate(e.target.value); setSlot('') }}>
                      <option value="">Elegí un día</option>
                      {dates.map((d) => (
                        <option key={d} value={d}>
                          {d === today ? 'Hoy, ' : ''}
                          {WEEKDAY[weekdayOf(d)]} {formatDate(d)}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Horario" required>
                  {(id) => (
                    <Select id={id} required value={slot} onChange={(e) => setSlot(e.target.value)} disabled={!date}>
                      <option value="">Elegí un horario</option>
                      {slots.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </Select>
                  )}
                </Field>
              </div>
              <Field label="Comentarios (opcional)" hint="Por ejemplo, si retira otra persona.">
                {(id) => <Textarea id={id} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}
              </Field>
              {blocked.length > 0 && (
                <Alert tone="warning">Podés pedir el turno, pero para entregarte el paquete tenés que tener los pagos al día.</Alert>
              )}
              <Button type="submit" disabled={!selected.length || !date || !slot} loading={busy}>
                Solicitar retiro
              </Button>
              <p className="text-xs text-slate-500">
                Los horarios están en hora de Santiago de Chile. Podés pedir para hoy si todavía quedan horarios por delante. La solicitud queda pendiente hasta que confirmemos la disponibilidad.
              </p>
            </form>
          )}
        </Card>
        <section>
          <h2 className="mb-3 text-lg font-bold">Tus solicitudes</h2>
          {pickups.length === 0 ? (
            <EmptyState title="Sin solicitudes" />
          ) : (
            <div className="space-y-3">
              {pickups.map(({ pickup: p, packages }) => (
                <Card key={p.id}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">
                      {formatDate(p.confirmedDate ?? p.requestedDate)} · {p.confirmedSlot ?? p.requestedSlot}
                    </p>
                    <PickupBadge status={p.status} />
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{packages.map((x) => x.pkg.code).join(', ')}</p>
                  {p.confirmedDate && (p.confirmedDate !== p.requestedDate || p.confirmedSlot !== p.requestedSlot) && (
                    <p className="mt-1 text-xs text-slate-500">
                      Pediste {formatDate(p.requestedDate)} {p.requestedSlot}
                    </p>
                  )}
                  {p.adminNotes && <p className="mt-2 text-sm text-slate-700">Nota: {p.adminNotes}</p>}
                  {(p.status === 'solicitado' || p.status === 'confirmado') && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="mt-2"
                      onClick={() =>
                        run(async () => {
                          await api.cancelPickupRequest(p.id)
                          all.reload()
                        })
                      }
                    >
                      Cancelar solicitud
                    </Button>
                  )}
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  )
}

export function ProfilePage() {
  const { api, user } = useApp()
  const [f, setF] = useState({
    firstName: user?.firstName ?? '',
    lastName: user?.lastName ?? '',
    phone: user?.phone ?? '',
    whatsapp: user?.whatsapp ?? '',
    country: user?.country ?? '',
    city: user?.city ?? '',
  })
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const { error, run } = useActionError()
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setSaved(false)
    setF({ ...f, [k]: e.target.value })
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const ok = await run(() => api.updateProfile(f))
    setBusy(false)
    if (ok) setSaved(true)
  }
  return (
    <>
      <PageHeader title="Mi perfil" subtitle={user?.email} />
      <Card className="max-w-xl">
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}
          {saved && <Alert tone="success">Datos guardados.</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Nombre" required value={f.firstName} onChange={set('firstName')} />
            <TextField label="Apellido" required value={f.lastName} onChange={set('lastName')} />
            <TextField label="Teléfono" type="tel" required value={f.phone} onChange={set('phone')} error={f.phone && !isPhone(f.phone) ? 'Teléfono inválido' : null} />
            <TextField label="WhatsApp" type="tel" required value={f.whatsapp} onChange={set('whatsapp')} error={f.whatsapp && !isPhone(f.whatsapp) ? 'WhatsApp inválido' : null} />
            <TextField label="País" required value={f.country} onChange={set('country')} />
            <TextField label="Ciudad" required value={f.city} onChange={set('city')} />
          </div>
          <Button type="submit" loading={busy}>
            Guardar
          </Button>
          <p className="text-sm text-slate-600">
            ¿Querés cambiar la contraseña?{' '}
            <Link to="/recuperar" className="font-medium text-brand-700 underline">
              Pedí un enlace de recuperación
            </Link>
            .
          </p>
        </form>
      </Card>
    </>
  )
}
