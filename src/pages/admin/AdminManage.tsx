import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApp, useAsync } from '../../app/context'
import { CATEGORY_NAME, CONCEPT_LABEL, OverallBadge, PaymentBadge, PickupBadge } from '../../components/domain-ui'
import { Alert, Badge, Button, Card, DataList, EmptyState, Field, Input, Loading, PageHeader, Select, Textarea, TextField, useActionError } from '../../components/ui'
import { formatDate, formatDateTime, formatMoney } from '../../domain/format'
import { NOTIFICATION_LABEL, whatsappLink } from '../../domain/notifications'
import type { NotificationStatus, Settings } from '../../domain/types'

export function AdminCustomers() {
  const { api } = useApp()
  const [q, setQ] = useState('')
  const { data, loading, error } = useAsync(() => api.admin.listCustomers(q), [api, q])
  return (
    <>
      <PageHeader title="Clientes" />
      <Input placeholder="Buscar por nombre, email, teléfono, ciudad o código de reserva" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar clientes" className="mb-4 max-w-lg" />
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <EmptyState title="Sin clientes" />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.map((c) => (
            <Link key={c.profile.id} to={`/admin/clientes/${c.profile.id}`} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:ring-brand-300">
              <p className="font-semibold">
                {c.profile.firstName} {c.profile.lastName}
              </p>
              <p className="text-sm text-slate-600">
                {c.profile.email} · {c.profile.city}, {c.profile.country}
              </p>
              <p className="mt-2 text-sm">
                {c.reservations} reservas · {c.packagesInStorage} en bodega
                {c.pendingClp > 0 && <span className="font-semibold text-amber-700"> · debe {formatMoney(c.pendingClp, 'CLP')}</span>}
              </p>
            </Link>
          ))}
        </div>
      )}
    </>
  )
}

export function AdminCustomerDetail() {
  const { id } = useParams()
  const { api } = useApp()
  const { data, loading, error } = useAsync(() => api.admin.getCustomer(id!), [api, id])
  if (loading) return <Loading />
  if (error) return <Alert tone="danger">{error}</Alert>
  if (!data) return null
  const p = data.profile
  return (
    <>
      <PageHeader title={`${p.firstName} ${p.lastName}`} subtitle={`Cliente desde ${formatDate(p.createdAt)}`} />
      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <Card>
          <DataList
            items={[
              ['Email', p.email],
              ['Teléfono', p.phone],
              [
                'WhatsApp',
                <a href={whatsappLink(p.whatsapp, `Hola ${p.firstName}!`)} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">
                  {p.whatsapp}
                </a>,
              ],
              ['Ubicación', `${p.city}, ${p.country}`],
            ]}
          />
        </Card>
        <div className="space-y-6">
          <Card as="section">
            <h2 className="mb-3 font-bold">Reservas y paquetes</h2>
            {data.bundles.length === 0 ? (
              <p className="text-sm text-slate-500">Sin reservas.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.bundles.map((b) => (
                  <li key={b.reservation.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <Link to={`/admin/reservas/${b.reservation.id}`} className="hover:underline">
                      <span className="font-mono font-semibold">{b.reservation.code}</span> · {CATEGORY_NAME[b.reservation.categoryCode]}
                      {b.pkg && <span className="font-mono"> · {b.pkg.code}</span>}
                      {b.purchase && <> · {b.purchase.store}</>}
                    </Link>
                    <OverallBadge status={b.overall} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card as="section">
            <h2 className="mb-3 font-bold">Historial de pagos</h2>
            {data.payments.length === 0 ? (
              <p className="text-sm text-slate-500">Sin pagos.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.payments.map((r) => (
                  <li key={r.payment.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span>
                      {formatDate(r.payment.createdAt)} · {CONCEPT_LABEL[r.payment.concept]} · {formatMoney(r.payment.amount, r.payment.currency)} ·{' '}
                      <span className="font-mono">{r.reservation.code}</span>
                    </span>
                    <PaymentBadge status={r.payment.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card as="section">
            <h2 className="mb-3 font-bold">Historial de retiros</h2>
            {data.pickups.length === 0 ? (
              <p className="text-sm text-slate-500">Sin retiros.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.pickups.map((r) => (
                  <li key={r.pickup.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span>
                      {formatDate(r.pickup.confirmedDate ?? r.pickup.requestedDate)} {r.pickup.confirmedSlot ?? r.pickup.requestedSlot} ·{' '}
                      {r.packages.map((x) => x.pkg.code).join(', ')}
                    </span>
                    <PickupBadge status={r.pickup.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}

export function AdminNotifications() {
  const { api } = useApp()
  const [status, setStatus] = useState<NotificationStatus | 'todas'>('pendiente')
  const { data, loading, error, reload } = useAsync(() => api.admin.listNotifications(status), [api, status])
  const act = useActionError()
  const [checked, setChecked] = useState<number | null>(null)
  return (
    <>
      <PageHeader
        title="Notificaciones"
        subtitle="Cola de mensajes para enviar manualmente por WhatsApp Business. No se envía nada automáticamente."
        actions={
          <Button
            variant="secondary"
            onClick={() =>
              act.run(async () => {
                setChecked(await api.admin.runExpiryCheck())
                reload()
              })
            }
          >
            Revisar vencimientos
          </Button>
        }
      />
      {checked !== null && <div className="mb-4"><Alert tone="info">{checked === 0 ? 'No hay avisos nuevos de vencimiento.' : `Se agregaron ${checked} avisos a la cola.`}</Alert></div>}
      {act.error && <Alert tone="danger">{act.error}</Alert>}
      <Select aria-label="Estado" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="mb-4 w-auto">
        <option value="pendiente">Pendientes</option>
        <option value="enviada">Enviadas</option>
        <option value="descartada">Descartadas</option>
        <option value="todas">Todas</option>
      </Select>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <EmptyState title="No hay notificaciones en esta vista" />
      ) : (
        <div className="space-y-3">
          {data.map((n) => (
            <Card key={n.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  {NOTIFICATION_LABEL[n.type]} · {n.customer.firstName} {n.customer.lastName}
                </p>
                <Badge tone={n.status === 'pendiente' ? 'warning' : n.status === 'enviada' ? 'success' : 'neutral'}>{n.status}</Badge>
              </div>
              <p className="mt-2 rounded-xl bg-emerald-50 p-3 text-sm text-slate-800">{n.body}</p>
              <p className="mt-1 text-xs text-slate-500">
                {formatDateTime(n.createdAt)} · para {n.customer.whatsapp}
                {n.sentAt && <> · marcada como enviada {formatDateTime(n.sentAt)}</>}
              </p>
              {n.status === 'pendiente' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <a href={whatsappLink(n.customer.whatsapp, n.body)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded-xl bg-[#1f9d55] px-3 py-1.5 text-sm font-semibold text-white">
                    Abrir en WhatsApp
                  </a>
                  <Button size="sm" variant="secondary" onClick={() => navigator.clipboard?.writeText(n.body)}>
                    Copiar texto
                  </Button>
                  <Button size="sm" onClick={() => act.run(async () => { await api.admin.setNotificationStatus(n.id, 'enviada'); reload() })}>
                    Marcar enviada
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => act.run(async () => { await api.admin.setNotificationStatus(n.id, 'descartada'); reload() })}>
                    Descartar
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  )
}

export function AdminSettings() {
  const { api, settings, reloadSettings } = useApp()
  const [draft, setDraft] = useState<Settings | null>(settings ? structuredClone(settings) : null)
  // La configuración se recarga al iniciar sesión: completa lo que sólo ve administración.
  useEffect(() => {
    if (settings && (!draft || (!draft.shipping && settings.shipping))) setDraft(structuredClone(settings))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings])
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const { error, run } = useActionError()
  const [offset, setOffset] = useState(String(api.admin.getClockOffsetDays?.() ?? 0))
  const [confirmReset, setConfirmReset] = useState(false)
  const navigate = useNavigate()
  if (!draft) return <Loading />
  const upd = (fn: (s: Settings) => void) => {
    const n = structuredClone(draft)
    fn(n)
    setDraft(n)
    setSaved(false)
  }
  const save = async () => {
    setBusy(true)
    const ok = await run(() => api.admin.updateSettings(draft))
    setBusy(false)
    if (ok) {
      setSaved(true)
      await reloadSettings()
    }
  }
  const num = (v: string) => (v === '' ? NaN : Number(v))
  return (
    <>
      <PageHeader title="Configuración" subtitle="Los cambios de tarifa sólo aplican a reservas nuevas." actions={<Button onClick={save} loading={busy}>Guardar cambios</Button>} />
      {error && <div className="mb-4"><Alert tone="danger">{error}</Alert></div>}
      {saved && <div className="mb-4"><Alert tone="success">Configuración guardada.</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card as="section">
          <h2 className="mb-4 font-bold">Tarifas y categorías</h2>
          <div className="space-y-4">
            {draft.categories.map((c, i) => (
              <div key={c.code} className="grid grid-cols-3 gap-3">
                <TextField label={`${c.name}: tarifa CLP`} type="number" min="1" value={String(c.priceClp)} onChange={(e) => upd((s) => (s.categories[i].priceClp = num(e.target.value)))} />
                <TextField label="Peso máx. (kg)" type="number" min="0.1" step="0.1" value={String(c.maxWeightKg)} onChange={(e) => upd((s) => (s.categories[i].maxWeightKg = num(e.target.value)))} />
                <TextField
                  label="Volumen máx. (L)"
                  type="number"
                  min="1"
                  placeholder="Sin tope"
                  value={c.maxLiters === null ? '' : String(c.maxLiters)}
                  onChange={(e) => upd((s) => (s.categories[i].maxLiters = e.target.value === '' ? null : num(e.target.value)))}
                />
              </div>
            ))}
          </div>
        </Card>
        <Card as="section">
          <h2 className="mb-4 font-bold">Límites generales y plazos</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <TextField label="Peso máx. (kg)" type="number" value={String(draft.limits.maxWeightKg)} onChange={(e) => upd((s) => (s.limits.maxWeightKg = num(e.target.value)))} />
            <TextField label="Lado máx. (cm)" type="number" value={String(draft.limits.maxSideCm)} onChange={(e) => upd((s) => (s.limits.maxSideCm = num(e.target.value)))} />
            <TextField label="Suma máx. (cm)" type="number" value={String(draft.limits.maxSumCm)} onChange={(e) => upd((s) => (s.limits.maxSumCm = num(e.target.value)))} />
            <TextField label="Días por período" type="number" value={String(draft.periodDays)} onChange={(e) => upd((s) => (s.periodDays = num(e.target.value)))} />
            <TextField label="Días máximos" type="number" value={String(draft.maxStorageDays)} onChange={(e) => upd((s) => (s.maxStorageDays = num(e.target.value)))} />
            <TextField label="Aviso previo (días)" type="number" value={String(draft.expiryNoticeDays)} onChange={(e) => upd((s) => (s.expiryNoticeDays = num(e.target.value)))} />
            <TextField label="Capacidad bodega (L)" type="number" value={String(draft.warehouseCapacityLiters)} onChange={(e) => upd((s) => (s.warehouseCapacityLiters = num(e.target.value)))} />
          </div>
        </Card>
        <Card as="section">
          <h2 className="mb-4 font-bold">Tipo de cambio</h2>
          <TextField
            label="Pesos argentinos por 1 peso chileno"
            type="number"
            step="0.0001"
            min="0"
            hint={`Última actualización: ${formatDateTime(draft.arsRateUpdatedAt)}`}
            value={String(draft.arsPerClp)}
            onChange={(e) => upd((s) => (s.arsPerClp = num(e.target.value)))}
          />
        </Card>
        <Card as="section">
          <h2 className="mb-4 font-bold">Contacto</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="WhatsApp (formato internacional, sin +)" value={draft.contact.whatsapp} onChange={(e) => upd((s) => (s.contact.whatsapp = e.target.value))} />
            <TextField label="Email" value={draft.contact.email} onChange={(e) => upd((s) => (s.contact.email = e.target.value))} />
            <TextField label="Dirección" value={draft.contact.addressLine} onChange={(e) => upd((s) => (s.contact.addressLine = e.target.value))} />
            <TextField label="Comuna" value={draft.contact.commune} onChange={(e) => upd((s) => (s.contact.commune = e.target.value))} />
          </div>
        </Card>
        <Card as="section">
          <h2 className="mb-1 font-bold">Dirección de envío para las tiendas</h2>
          <p className="mb-4 text-sm text-slate-600">El cliente la ve recién cuando se aprueba el pago de su reserva, junto con las instrucciones.</p>
          {draft.shipping ? (
            <div className="space-y-3">
              <TextField label="Calle y número" value={draft.shipping.addressLine} onChange={(e) => upd((s) => (s.shipping!.addressLine = e.target.value))} />
              <div className="grid gap-3 sm:grid-cols-3">
                <TextField label="Comuna" value={draft.shipping.commune} onChange={(e) => upd((s) => (s.shipping!.commune = e.target.value))} />
                <TextField label="Ciudad" value={draft.shipping.city} onChange={(e) => upd((s) => (s.shipping!.city = e.target.value))} />
                <TextField label="Región" value={draft.shipping.region} onChange={(e) => upd((s) => (s.shipping!.region = e.target.value))} />
              </div>
              <TextField label="Teléfono para el despacho" value={draft.shipping.phone} onChange={(e) => upd((s) => (s.shipping!.phone = e.target.value))} />
              <TextField label="Referencia para el repartidor" value={draft.shipping.reference} onChange={(e) => upd((s) => (s.shipping!.reference = e.target.value))} />
              <Field label="Instrucciones de compra" hint="Una por línea, en orden.">
                {(id) => (
                  <Textarea
                    id={id}
                    rows={6}
                    value={draft.shipping!.instructions.join('\n')}
                    onChange={(e) => upd((s) => (s.shipping!.instructions = e.target.value.split('\n')))}
                  />
                )}
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={draft.shipping.isPlaceholder} onChange={(e) => upd((s) => (s.shipping!.isPlaceholder = e.target.checked))} />
                Son datos de prueba (se avisa al cliente)
              </label>
            </div>
          ) : (
            <p className="text-sm text-slate-500">Cargando…</p>
          )}
        </Card>
        <Card as="section" className="lg:col-span-2">
          <h2 className="mb-4 font-bold">Datos bancarios</h2>
          <div className="grid gap-6 md:grid-cols-2">
            {draft.bankAccounts.map((a, i) => (
              <div key={a.currency} className="space-y-3">
                <p className="font-semibold">Cuenta en {a.currency}</p>
                {(['bankName', 'accountHolder', 'accountType', 'accountNumber', 'taxId', 'alias', 'email'] as const).map((k) => (
                  <TextField
                    key={k}
                    label={{ bankName: 'Banco', accountHolder: 'Titular', accountType: 'Tipo de cuenta', accountNumber: 'Número / CBU', taxId: 'RUT / CUIT', alias: 'Alias', email: 'Email' }[k]}
                    value={a[k] ?? ''}
                    onChange={(e) => upd((s) => { s.bankAccounts[i][k] = e.target.value; s.bankAccounts[i].isPlaceholder = false })}
                  />
                ))}
                {a.isPlaceholder && <p className="text-xs text-amber-700">Datos de ejemplo. Al editarlos se dejan de mostrar como “de prueba”.</p>}
              </div>
            ))}
          </div>
        </Card>
        <Card as="section" className="lg:col-span-2">
          <h2 className="mb-4 font-bold">Horarios de retiro</h2>
          <div className="space-y-3">
            {draft.pickupHours.map((h, i) => (
              <div key={h.weekday} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <label className="flex w-36 items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={h.enabled} onChange={(e) => upd((s) => (s.pickupHours[i].enabled = e.target.checked))} />
                  {['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'][h.weekday]}
                </label>
                <Input
                  aria-label={`Horarios día ${h.weekday}`}
                  value={h.slots.join(', ')}
                  onChange={(e) => upd((s) => (s.pickupHours[i].slots = e.target.value.split(',').map((x) => x.trim()).filter(Boolean)))}
                  disabled={!h.enabled}
                />
              </div>
            ))}
            <p className="text-xs text-slate-500">Formato: 10:00-11:00, 11:00-12:00</p>
          </div>
        </Card>
        {api.mode === 'demo' && (
          <Card as="section" className="lg:col-span-2 ring-amber-300">
            <h2 className="mb-2 font-bold">Herramientas de demostración</h2>
            <p className="mb-4 text-sm text-slate-600">Adelantá el reloj para probar vencimientos y renovaciones. Sólo existe en modo demo.</p>
            <div className="flex flex-wrap items-end gap-3">
              <TextField label="Días adelantados" type="number" min="0" max="365" value={offset} onChange={(e) => setOffset(e.target.value)} />
              <Button variant="secondary" onClick={() => run(async () => { await api.admin.setClockOffsetDays!(Number(offset)); navigate('/admin') })}>
                Aplicar
              </Button>
              {/* Confirmación en la página (sin window.confirm, que algunos navegadores embebidos bloquean). */}
              {confirmReset ? (
                <>
                  <Button
                    variant="danger"
                    onClick={() =>
                      run(async () => {
                        await api.admin.resetDemo!()
                        navigate('/')
                      })
                    }
                  >
                    Sí, borrar y recargar la demo
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmReset(false)}>
                    Cancelar
                  </Button>
                </>
              ) : (
                <Button variant="danger" onClick={() => setConfirmReset(true)}>
                  Restablecer datos de demo
                </Button>
              )}
            </div>
          </Card>
        )}
      </div>
    </>
  )
}

export function AdminAudit() {
  const { api } = useApp()
  const { data, loading, error } = useAsync(() => api.admin.listAudit(300), [api])
  const [q, setQ] = useState('')
  if (loading) return <Loading />
  if (error) return <Alert tone="danger">{error}</Alert>
  const rows = (data ?? []).filter((r) => !q || `${r.action} ${r.entity} ${r.entityId}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <PageHeader title="Auditoría" subtitle="Últimos 300 cambios registrados." />
      <Input placeholder="Filtrar por acción o entidad" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filtrar" className="mb-4 max-w-sm" />
      <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2">Fecha</th>
              <th className="px-4 py-2">Acción</th>
              <th className="px-4 py-2">Entidad</th>
              <th className="px-4 py-2">Detalle</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap px-4 py-2">{formatDateTime(r.createdAt)}</td>
                <td className="px-4 py-2 font-mono text-xs">{r.action}</td>
                <td className="px-4 py-2 text-xs">
                  {r.entity} <span className="text-slate-400">{r.entityId.slice(0, 8)}</span>
                </td>
                <td className="max-w-md truncate px-4 py-2 text-xs text-slate-600" title={r.details ? JSON.stringify(r.details) : ''}>
                  {r.details && r.action !== 'settings.update' ? JSON.stringify(r.details) : r.action === 'settings.update' ? 'Configuración modificada' : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
