// Circuito para paquetes que llegan a bodega sin una reserva identificable.
// 1) Se registran con foto, ubicación y datos de la etiqueta; 2) se buscan coincidencias;
// 3) se asignan a una reserva con pago aprobado (pasa a recepción normal) o se cierran como devuelto/descartado.

import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp, useAsync } from '../../app/context'
import { CATEGORY_NAME, FileLink } from '../../components/domain-ui'
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Loading, Modal, PageHeader, Select, Textarea, TextField, useActionError } from '../../components/ui'
import { formatDate, formatDateTime } from '../../domain/format'
import { ediproProblem, isJustified, MIN_JUSTIFICATION, normalizeEdipro, UNREGISTERED_HOLD_DAYS } from '../../domain/operations'
import type { UnregisteredPackage } from '../../domain/types'
import type { ReservationBundle } from '../../services/api'
import { PlacementFields } from './AdminOps'

const EMPTY = {
  labelName: '',
  sender: '',
  trackingNumber: '',
  ediproId: '',
  description: '',
  weightKg: '',
  lengthCm: '',
  widthCm: '',
  heightCm: '',
  receivedAt: '',
  notes: '',
  locationId: '',
  photoException: '',
  locationException: '',
}

/** Coincidencias posibles entre un paquete sin registro y las reservas que esperan paquete. */
function matches(u: UnregisteredPackage, b: ReservationBundle): string[] {
  const out: string[] = []
  const norm = (x?: string) => (x ?? '').toLowerCase().replace(/\s+/g, '')
  if (u.trackingNumber && norm(b.purchase?.trackingNumber) === norm(u.trackingNumber)) out.push('mismo seguimiento')
  const label = norm(u.labelName)
  if (label && (label.includes(norm(b.reservation.code)) || label.includes(norm(`${b.customer.firstName}${b.customer.lastName}`)))) out.push('nombre o código en la etiqueta')
  if (u.sender && b.purchase?.store && norm(b.purchase.store).includes(norm(u.sender))) out.push('misma tienda')
  return out
}

function NewUnregisteredForm({ onDone }: { onDone: () => void }) {
  const { api } = useApp()
  const locs = useAsync(() => api.admin.listLocations(), [api])
  const [f, setF] = useState(EMPTY)
  const [photo, setPhoto] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const { error, run } = useActionError()
  const edipro = normalizeEdipro(f.ediproId)
  const ediproError = f.ediproId ? ediproProblem(edipro) : null
  const dims = [f.weightKg, f.lengthCm, f.widthCm, f.heightCm].map(Number)
  const volume = dims.slice(1).every((x) => x > 0) ? Math.round(((dims[1] * dims[2] * dims[3]) / 1000) * 100) / 100 : undefined
  const missing = (!photo && !isJustified(f.photoException)) || (!f.locationId && !isJustified(f.locationException))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const ok = await run(() =>
      api.admin.registerUnregistered(
        {
          labelName: f.labelName,
          sender: f.sender || undefined,
          trackingNumber: f.trackingNumber || undefined,
          ediproId: edipro,
          description: f.description || undefined,
          weightKg: dims[0],
          lengthCm: dims[1],
          widthCm: dims[2],
          heightCm: dims[3],
          receivedAt: f.receivedAt ? new Date(f.receivedAt).toISOString() : undefined,
          notes: f.notes || undefined,
          locationId: f.locationId || undefined,
          photoException: !photo && f.photoException.trim() ? f.photoException.trim() : undefined,
          locationException: !f.locationId && f.locationException.trim() ? f.locationException.trim() : undefined,
        },
        photo ? { file: photo, name: photo.name } : undefined,
      ),
    )
    setBusy(false)
    if (ok) {
      setF(EMPTY)
      setPhoto(null)
      onDone()
    }
  }

  if (locs.loading && !locs.data) return <Loading />
  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Nombre en la etiqueta" required maxLength={120} value={f.labelName} onChange={(e) => setF({ ...f, labelName: e.target.value })} hint="Tal como figura, aunque esté incompleto." />
        <TextField label="Remitente o tienda" maxLength={120} value={f.sender} onChange={(e) => setF({ ...f, sender: e.target.value })} />
        <TextField label="Número de seguimiento" maxLength={120} value={f.trackingNumber} onChange={(e) => setF({ ...f, trackingNumber: e.target.value })} />
        <TextField
          label="Identificador EdiPro"
          hint={edipro ? `Se guarda como ${edipro}. No puede repetirse.` : 'Si tiene. No puede repetirse.'}
          error={ediproError}
          value={f.ediproId}
          onChange={(e) => setF({ ...f, ediproId: e.target.value })}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <TextField label="Peso (kg)" type="number" step="0.01" min="0" required value={f.weightKg} onChange={(e) => setF({ ...f, weightKg: e.target.value })} />
        <TextField label="Largo (cm)" type="number" step="0.1" min="0" required value={f.lengthCm} onChange={(e) => setF({ ...f, lengthCm: e.target.value })} />
        <TextField label="Ancho (cm)" type="number" step="0.1" min="0" required value={f.widthCm} onChange={(e) => setF({ ...f, widthCm: e.target.value })} />
        <TextField label="Alto (cm)" type="number" step="0.1" min="0" required value={f.heightCm} onChange={(e) => setF({ ...f, heightCm: e.target.value })} />
      </div>
      <PlacementFields
        locations={locs.data ?? []}
        volumeLiters={volume}
        required
        value={f}
        onChange={(v) => setF({ ...f, ...v })}
        photo={photo}
        onPhoto={setPhoto}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Fecha y hora de recepción" type="datetime-local" hint="Vacío = ahora." value={f.receivedAt} onChange={(e) => setF({ ...f, receivedAt: e.target.value })} />
        <TextField label="Contenido aparente" maxLength={500} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </div>
      <Field label="Observaciones">{(id) => <Textarea id={id} maxLength={1000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />}</Field>
      <Button type="submit" loading={busy} disabled={!f.labelName.trim() || dims.some((x) => !(x > 0)) || !!ediproError || missing}>
        Registrar paquete sin registro
      </Button>
    </form>
  )
}

function ResolveActions({ u, awaiting, onDone }: { u: UnregisteredPackage; awaiting: ReservationBundle[]; onDone: () => void }) {
  const { api } = useApp()
  const navigate = useNavigate()
  const [mode, setMode] = useState<null | 'asignar' | 'cerrar'>(null)
  const [resId, setResId] = useState('')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<'devuelto' | 'descartado'>('devuelto')
  const [notes, setNotes] = useState('')
  const { error, run, setError } = useActionError()
  const term = q.trim().toLowerCase()
  const options = awaiting
    .map((b) => ({ b, why: matches(u, b) }))
    .filter(
      ({ b }) =>
        !term ||
        [b.reservation.code, b.customer.firstName, b.customer.lastName, b.purchase?.store, b.purchase?.trackingNumber].filter(Boolean).some((x) => x!.toLowerCase().includes(term)),
    )
    .sort((a, z) => z.why.length - a.why.length)
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => { setError(null); setMode('asignar') }}>
          Asignar a una reserva
        </Button>
        <Button size="sm" variant="ghost" onClick={() => { setError(null); setMode('cerrar') }}>
          Devolver o descartar
        </Button>
      </div>
      <Modal open={mode === 'asignar'} onClose={() => setMode(null)} title={`Asignar ${u.code}`}>
        <div className="space-y-3 text-sm">
          <p className="text-slate-600">
            Elegí la reserva (con pago aprobado) a la que corresponde. Se ingresa como una recepción normal: se calcula la categoría real, se cobra la diferencia si la hay y el plazo corre desde la recepción (o desde la reserva, si se hizo después).
          </p>
          {error && <Alert tone="danger">{error}</Alert>}
          <Input placeholder="Buscar por código, cliente, tienda o seguimiento" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar reserva" />
          <ul className="max-h-72 space-y-2 overflow-y-auto">
            {options.length === 0 && <li className="text-slate-500">No hay reservas esperando paquete.</li>}
            {options.map(({ b, why }) => (
              <li key={b.reservation.id}>
                <label className={`flex cursor-pointer items-start gap-3 rounded-xl p-3 ring-1 ${resId === b.reservation.id ? 'bg-brand-50 ring-2 ring-brand-600' : 'ring-slate-200'}`}>
                  <input type="radio" name="reserva" className="mt-1" checked={resId === b.reservation.id} onChange={() => setResId(b.reservation.id)} />
                  <span>
                    <span className="font-mono font-semibold">{b.reservation.code}</span> · {CATEGORY_NAME[b.reservation.categoryCode]} · {b.customer.firstName} {b.customer.lastName}
                    {b.purchase && <span className="block text-slate-500">{b.purchase.store}{b.purchase.trackingNumber && ` · seguimiento ${b.purchase.trackingNumber}`}</span>}
                    {why.length > 0 && <span className="block font-medium text-emerald-700">Coincide: {why.join(', ')}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <Button
            disabled={!resId}
            onClick={async () => {
              const res = await run(() => api.admin.assignUnregistered(u.id, resId))
              if (res) navigate(`/admin/reservas/${resId}?recibido=1`)
            }}
          >
            Asignar e ingresar
          </Button>
        </div>
      </Modal>
      <Modal open={mode === 'cerrar'} onClose={() => setMode(null)} title={`Cerrar ${u.code}`}>
        <div className="space-y-3 text-sm">
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label="Resolución">
            {(id) => (
              <Select id={id} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                <option value="devuelto">Devuelto al remitente o courier</option>
                <option value="descartado">Descartado</option>
              </Select>
            )}
          </Field>
          <Field label="Detalle" required hint={`Por ejemplo, guía de devolución o quién lo autorizó. Mínimo ${MIN_JUSTIFICATION} caracteres.`}>
            {(id) => <Textarea id={id} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
          <Button
            variant="danger"
            disabled={!isJustified(notes)}
            onClick={async () => {
              const ok = await run(async () => {
                await api.admin.closeUnregistered(u.id, { status, notes })
                return true
              })
              if (ok) {
                setMode(null)
                onDone()
              }
            }}
          >
            Confirmar
          </Button>
        </div>
      </Modal>
    </>
  )
}

export function AdminUnregistered() {
  const { api } = useApp()
  const data = useAsync(() => Promise.all([api.admin.listUnregistered('todos'), api.admin.listReservationsAwaitingPackage()]), [api])
  const [showForm, setShowForm] = useState(false)
  const now = api.now().getTime()
  const [all, awaiting] = data.data ?? [[], []]
  const pending = all.filter((u) => u.status === 'pendiente')
  const resolved = all.filter((u) => u.status !== 'pendiente').sort((a, z) => (z.resolvedAt ?? '').localeCompare(a.resolvedAt ?? ''))
  return (
    <>
      <PageHeader
        title="Paquetes sin registro previo"
        subtitle="Lo que llega a bodega sin una reserva que se pueda identificar."
        actions={
          <Button onClick={() => setShowForm(!showForm)} variant={showForm ? 'ghost' : 'primary'}>
            {showForm ? 'Cerrar formulario' : 'Registrar paquete sin registro'}
          </Button>
        }
      />
      <Card className="mb-6">
        <h2 className="font-bold">Procedimiento</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-700">
          <li>Buscá primero en Recepción por código TBX, nombre, tienda o seguimiento. Si aparece la reserva, recibilo ahí.</li>
          <li>Si no aparece, registralo acá con el nombre de la etiqueta, seguimiento, EdiPro, peso, medidas, foto exterior y ubicación. No se entrega a nadie.</li>
          <li>Revisá a diario las coincidencias: cuando el cliente registre la compra o haga la reserva, asignalo y pasa a recepción normal.</li>
          <li>Si a los {UNREGISTERED_HOLD_DAYS} días nadie lo reclamó, coordiná la devolución con el courier o la tienda y cerralo indicando la guía o el motivo.</li>
        </ol>
      </Card>
      {showForm && (
        <Card as="section" className="mb-6">
          <h2 className="mb-4 font-bold">Nuevo paquete sin registro</h2>
          <NewUnregisteredForm
            onDone={() => {
              setShowForm(false)
              data.reload()
            }}
          />
        </Card>
      )}
      {data.error && <Alert tone="danger">{data.error}</Alert>}
      {data.loading && !data.data ? (
        <Loading />
      ) : pending.length === 0 ? (
        <EmptyState title="No hay paquetes sin registro pendientes" />
      ) : (
        <div className="space-y-3">
          {pending.map((u) => {
            const days = Math.floor((now - new Date(u.receivedAt).getTime()) / 86_400_000)
            const candidates = awaiting.filter((b) => matches(u, b).length > 0)
            return (
              <Card key={u.id}>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="text-sm">
                    <p className="font-semibold">
                      <span className="font-mono">{u.code}</span> · {u.labelName}
                    </p>
                    <p className="text-slate-600">
                      {[u.sender, u.trackingNumber && `seguimiento ${u.trackingNumber}`, u.ediproId && `EdiPro ${u.ediproId}`].filter(Boolean).join(' · ') || 'Sin datos de origen'}
                    </p>
                    <p className="text-slate-600">
                      {u.weightKg} kg · {u.lengthCm}×{u.widthCm}×{u.heightCm} cm · {u.volumeLiters} L · recibido {formatDateTime(u.receivedAt)}
                    </p>
                    {u.photoFileId ? <FileLink fileId={u.photoFileId} label="Ver foto" /> : <p className="text-amber-700">Sin foto: {u.photoException}</p>}
                    {u.locationException && <p className="text-amber-700">Sin ubicación: {u.locationException}</p>}
                    {candidates.length > 0 && (
                      <p className="mt-1 font-medium text-emerald-700">Posible coincidencia: {candidates.map((b) => b.reservation.code).join(', ')}</p>
                    )}
                  </div>
                  <Badge tone={days >= UNREGISTERED_HOLD_DAYS ? 'danger' : 'warning'}>
                    {days >= UNREGISTERED_HOLD_DAYS ? `${days} días: coordinar devolución` : `${days} días en espera`}
                  </Badge>
                </div>
                <div className="mt-3">
                  <ResolveActions u={u} awaiting={awaiting} onDone={data.reload} />
                </div>
              </Card>
            )
          })}
        </div>
      )}
      {resolved.length > 0 && (
        <>
          <h2 className="mt-8 mb-3 font-bold">Resueltos</h2>
          <ul className="divide-y divide-slate-200 rounded-2xl bg-white text-sm ring-1 ring-slate-200">
            {resolved.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span>
                  <span className="font-mono">{u.code}</span> · {u.labelName} · {formatDate(u.resolvedAt)} · {u.resolutionNotes}
                </span>
                <Badge tone={u.status === 'asignado' ? 'success' : 'neutral'}>{u.status === 'asignado' ? 'Asignado' : u.status === 'devuelto' ? 'Devuelto' : 'Descartado'}</Badge>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
