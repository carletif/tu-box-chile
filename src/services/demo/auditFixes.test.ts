// Pruebas específicas de las correcciones de la auditoría independiente (modo demo).
// Las mismas reglas se prueban en Postgres en tests/sql/20_audit_fixes.sql.
import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError, type SignUpInput } from '../api'
import { DemoApi } from './DemoApi'
import { MemoryPersistence } from './persistence'

const PW = 'Clave1234'
// Jueves 10-dic-2026, 12:00 en Santiago.
let clock = new Date('2026-12-10T15:00:00Z')
let api: DemoApi

const customer = (email: string, firstName = 'Ana'): SignUpInput => ({
  email,
  password: PW,
  firstName,
  lastName: 'Prueba',
  phone: '+54 9 261 555 0000',
  whatsapp: '+54 9 261 555 0000',
  country: 'Argentina',
  city: 'Mendoza',
})
const pdf = () => new Blob(['%PDF-1.4 ficticio'], { type: 'application/pdf' })
const jpg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], { type: 'image/jpeg' })
const M = { weightKg: 2, lengthCm: 30, widthCm: 20, heightCm: 15 } // 9 L, Chico

async function expectError(p: Promise<unknown>, code: ApiError['code'], msg?: RegExp) {
  const e = await p.then(
    () => null,
    (x) => x,
  )
  expect(e).toBeInstanceOf(ApiError)
  expect((e as ApiError).code).toBe(code)
  if (msg) expect((e as ApiError).message).toMatch(msg)
}

const asAdmin = () => api.signIn('admin@tubox.test', PW)
let locId = ''
let smallLocId = ''

beforeEach(async () => {
  clock = new Date('2026-12-10T15:00:00Z')
  api = new DemoApi({ persistence: new MemoryPersistence(), clock: () => clock })
  await api.createUser({ ...customer('admin@tubox.test'), firstName: 'Admin' }, 'admin')
  api.addLocations([
    { code: 'A-01', zone: 'A', capacityLiters: 500, active: true },
    { code: 'B-01', zone: 'B', capacityLiters: 30, active: true },
  ])
  locId = api.rawDb.locations[0].id
  smallLocId = api.rawDb.locations[1].id
})

async function reservationInReview(email = 'ana@test.com', category: 'CHICO' | 'MEDIANO' | 'GRANDE' = 'CHICO', currency: 'CLP' | 'ARS' = 'CLP') {
  if (!api.rawDb.profiles.some((p) => p.email === email)) await api.signUp(customer(email))
  else await api.signIn(email, PW)
  const r = await api.createReservation({ categoryCode: category, currency })
  const pay = (await api.getReservation(r.id)).payments[0]
  await api.uploadReceipt(pay.id, pdf(), 'comprobante.pdf')
  return { r, pay }
}

async function approved(email = 'ana@test.com', category: 'CHICO' | 'MEDIANO' | 'GRANDE' = 'CHICO') {
  const { r, pay } = await reservationInReview(email, category)
  await asAdmin()
  await api.admin.reviewPayment(pay.id, { approve: true, receivedAmount: pay.amount })
  return r
}

async function stored(email = 'ana@test.com') {
  const r = await approved(email)
  await asAdmin()
  const res = await api.admin.receivePackage({ reservationId: r.id, locationId: locId, ...M }, { file: jpg(), name: 'f.jpg' })
  return { r, pkg: res.pkg }
}

describe('1. pagos con importe insuficiente', () => {
  it('no aprueba si se recibió menos de lo exigido (ARS redondeado hacia arriba)', async () => {
    const { r, pay } = await reservationInReview('ana@test.com', 'MEDIANO', 'ARS')
    expect(pay.amount).toBe(9000)
    await asAdmin()
    await expectError(api.admin.reviewPayment(pay.id, { approve: true, receivedAmount: 8999 }), 'validation', /menor que el exigido.*Faltan \$1 ARS/)
    await expectError(api.admin.reviewPayment(pay.id, { approve: true }), 'validation', /importe efectivamente recibido/)
    await expectError(api.admin.reviewPayment(pay.id, { approve: true, receivedAmount: 0 }), 'validation')
    const still = (await api.admin.listPayments()).find((x) => x.payment.id === pay.id)!.payment
    expect(still).toMatchObject({ status: 'en_revision' })
    expect(still.reviewedAt).toBeUndefined()
    // Rechazar indicando la diferencia sigue siendo posible.
    await api.admin.reviewPayment(pay.id, { approve: false, notes: 'Llegaron $8.999 ARS: faltan $1 ARS' })
    await api.signIn('ana@test.com', PW)
    expect((await api.getReservation(r.id)).reservation.status).toBe('pago_rechazado')
  })

  it('aprueba con el importe exacto o mayor y lo registra', async () => {
    const { pay } = await reservationInReview()
    await asAdmin()
    await api.admin.reviewPayment(pay.id, { approve: true, receivedAmount: 3100 })
    const row = (await api.admin.listPayments()).find((x) => x.payment.id === pay.id)!
    expect(row.payment).toMatchObject({ status: 'aprobado', receivedAmount: 3100 })
  })
})

describe('2. retiros en el mismo día (hora de Santiago)', () => {
  it('permite pedir para hoy una franja futura y rechaza una ya pasada', async () => {
    const { pkg } = await stored()
    await api.signIn('ana@test.com', PW)
    await expectError(api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-10', slot: '11:00-12:00' }), 'validation', /ya pasó/)
    const pk = await api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-10', slot: '15:00-16:00' })
    expect(pk.requestedDate).toBe('2026-12-10')
  })

  it('a las 16:30 de Santiago ya no ofrece la franja de las 16:00 pero sí la de las 17:00', async () => {
    const { pkg } = await stored()
    clock = new Date('2026-12-10T19:30:00Z') // 16:30 en Santiago
    await api.signIn('ana@test.com', PW)
    await expectError(api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-10', slot: '16:00-17:00' }), 'validation')
    await api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-10', slot: '17:00-18:00' })
  })

  it('el admin puede reprogramar a la franja en curso, pero no a una terminada', async () => {
    const { pkg } = await stored()
    await api.signIn('ana@test.com', PW)
    const pk = await api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-11', slot: '10:00-11:00' })
    await asAdmin()
    clock = new Date('2026-12-10T15:30:00Z') // 12:30
    await expectError(api.admin.confirmPickup(pk.id, { date: '2026-12-10', slot: '11:00-12:00' }), 'validation')
    await api.admin.confirmPickup(pk.id, { date: '2026-12-10', slot: '12:00-13:00' })
  })
})

describe('3. factura obligatoria', () => {
  it('no registra la compra sin factura y conserva la cargada al editar', async () => {
    const r = await approved()
    await api.signIn('ana@test.com', PW)
    const input = { store: 'Paris', orderNumber: 'P-1', description: 'Zapatillas', declaredValue: 100, declaredCurrency: 'CLP' as const }
    await expectError(api.registerPurchase(r.id, input), 'validation', /factura/)
    await api.registerPurchase(r.id, input, { file: pdf(), name: 'factura.pdf' })
    const edited = await api.registerPurchase(r.id, { ...input, trackingNumber: 'TRK-9' })
    expect(edited.invoiceFileId).toBeTruthy()
    expect(edited.trackingNumber).toBe('TRK-9')
  })
})

describe('4. foto exterior y ubicación obligatorias', () => {
  it('exige foto y ubicación, o una excepción justificada', async () => {
    const r = await approved()
    await asAdmin()
    await expectError(api.admin.receivePackage({ reservationId: r.id, locationId: locId, ...M }), 'validation', /foto exterior/)
    await expectError(api.admin.receivePackage({ reservationId: r.id, ...M }, { file: jpg(), name: 'f.jpg' }), 'validation', /ubicación/)
    await expectError(api.admin.receivePackage({ reservationId: r.id, locationId: locId, photoException: 'no anda', ...M }), 'validation')
    const res = await api.admin.receivePackage({ reservationId: r.id, photoException: 'Cámara sin batería, foto mañana', locationException: 'Queda en mostrador hasta liberar estante', ...M })
    expect(res.pkg).toMatchObject({ photoException: 'Cámara sin batería, foto mañana', locationException: 'Queda en mostrador hasta liberar estante', storageStatus: 'en_almacenamiento' })
    const audit = (await api.admin.listAudit()).find((a) => a.action === 'package.receive')!
    expect(audit.details).toMatchObject({ photoException: expect.any(String), locationException: expect.any(String) })
    // Después se resuelven: foto y ubicación cierran las excepciones.
    await api.admin.setPackagePhoto(res.pkg.id, { file: jpg(), name: 'f.jpg' })
    await api.admin.movePackage(res.pkg.id, locId)
    const b = await api.getReservation(r.id)
    expect(b.pkg).toMatchObject({ photoException: undefined, locationException: undefined, locationId: locId })
    expect(b.pkg?.photoFileId).toBeTruthy()
  })

  it('un paquete rechazado se registra sin exigir foto ni ubicación', async () => {
    const r = await approved()
    await asAdmin()
    const res = await api.admin.receivePackage({ reservationId: r.id, weightKg: 26, lengthCm: 10, widthCm: 10, heightCm: 10 })
    expect(res.admitted).toBe(false)
  })
})

describe('5. sin entregas anticipadas', () => {
  it('antes del turno exige reprogramar o una autorización registrada', async () => {
    const { r, pkg } = await stored()
    await api.signIn('ana@test.com', PW)
    const pk = await api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-12', slot: '10:00-11:00' })
    await asAdmin()
    await api.admin.confirmPickup(pk.id, {})
    await expectError(api.admin.registerDelivery(pk.id, { receiverName: 'Ana', receiverDocument: '30111222' }), 'conflict', /reprogramá el retiro o registrá la autorización/)
    await expectError(api.admin.registerDelivery(pk.id, { receiverName: 'Ana', receiverDocument: '30111222', earlyDeliveryReason: 'urgente' }), 'conflict')
    await api.admin.registerDelivery(pk.id, { receiverName: 'Ana', receiverDocument: '30111222', earlyDeliveryReason: 'Adelanta el viaje; autoriza la encargada' })
    const row = (await api.admin.listPickups('entregado'))[0]
    expect(row.pickup).toMatchObject({ earlyDeliveryReason: 'Adelanta el viaje; autoriza la encargada', earlyDeliveryAuthorizedBy: expect.any(String) })
    expect((await api.admin.listAudit()).some((a) => a.action === 'pickup.early_delivery_authorized')).toBe(true)
    expect((await api.getReservation(r.id)).events.some((e) => e.type === 'entrega_anticipada')).toBe(true)
  })

  it('reprogramando al turno actual se entrega sin autorización extra', async () => {
    const { pkg } = await stored()
    await api.signIn('ana@test.com', PW)
    const pk = await api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-12', slot: '10:00-11:00' })
    await asAdmin()
    await api.admin.confirmPickup(pk.id, {})
    await api.admin.confirmPickup(pk.id, { date: '2026-12-10', slot: '12:00-13:00' }) // en curso
    await api.admin.registerDelivery(pk.id, { receiverName: 'Ana', receiverDocument: '30111222' })
    expect((await api.admin.listPickups('entregado'))[0].pickup.earlyDeliveryReason).toBeUndefined()
  })
})

describe('6. capacidad de bodega', () => {
  it('cuenta paquetes guardados y reservas activas al reservar', async () => {
    await asAdmin()
    await api.admin.updateSettings({ warehouseCapacityLiters: 100 })
    await api.signUp(customer('ana@test.com'))
    await api.createReservation({ categoryCode: 'MEDIANO', currency: 'CLP' }) // 80 L comprometidos
    await api.createReservation({ categoryCode: 'CHICO', currency: 'CLP' }) // 100 L
    await expectError(api.createReservation({ categoryCode: 'CHICO', currency: 'CLP' }), 'conflict', /no tenemos lugar/)
    await asAdmin()
    const d = await api.admin.dashboard()
    expect(d).toMatchObject({ reservedLiters: 100, committedLiters: 100, occupancyPct: 100 })
  })

  it('una reserva cancelada libera su lugar', async () => {
    await asAdmin()
    await api.admin.updateSettings({ warehouseCapacityLiters: 30 })
    await api.signUp(customer('ana@test.com'))
    const r = await api.createReservation({ categoryCode: 'CHICO', currency: 'CLP' })
    await expectError(api.createReservation({ categoryCode: 'CHICO', currency: 'CLP' }), 'conflict')
    await api.cancelReservation(r.id)
    await api.createReservation({ categoryCode: 'CHICO', currency: 'CLP' })
  })

  it('una reserva Grande compromete el máximo de los límites (296,3 L)', async () => {
    await asAdmin()
    await api.admin.updateSettings({ warehouseCapacityLiters: 300 })
    await api.signUp(customer('ana@test.com'))
    await api.createReservation({ categoryCode: 'GRANDE', currency: 'CLP' })
    await expectError(api.createReservation({ categoryCode: 'CHICO', currency: 'CLP' }), 'conflict')
  })

  it('controla la capacidad de cada ubicación al recibir y al mover', async () => {
    const r = await approved()
    await asAdmin()
    await expectError(
      api.admin.receivePackage({ reservationId: r.id, locationId: smallLocId, weightKg: 2, lengthCm: 40, widthCm: 30, heightCm: 30 }, { file: jpg(), name: 'f.jpg' }),
      'conflict',
      /no tiene lugar/,
    )
    const res = await api.admin.receivePackage({ reservationId: r.id, locationId: locId, weightKg: 2, lengthCm: 40, widthCm: 30, heightCm: 30 }, { file: jpg(), name: 'f.jpg' })
    await expectError(api.admin.movePackage(res.pkg.id, smallLocId), 'conflict')
  })
})

describe('7. EdiPro y paquetes sin registro previo', () => {
  it('no repite un EdiPro (normalizado) entre paquetes', async () => {
    const r1 = await approved('ana@test.com')
    const r2 = await approved('bruno@test.com')
    await asAdmin()
    const a = await api.admin.receivePackage({ reservationId: r1.id, locationId: locId, ediproId: ' edp 100 ', ...M }, { file: jpg(), name: 'f.jpg' })
    expect(a.pkg.ediproId).toBe('EDP100')
    await expectError(api.admin.receivePackage({ reservationId: r2.id, locationId: locId, ediproId: 'EDP100', ...M }, { file: jpg(), name: 'f.jpg' }), 'conflict', /ya está registrado/)
    await expectError(api.admin.receivePackage({ reservationId: r2.id, locationId: locId, ediproId: '#$', ...M }, { file: jpg(), name: 'f.jpg' }), 'validation')
  })

  it('registra un paquete sin reserva, lo asigna y pasa a recepción normal', async () => {
    const r = await approved()
    await asAdmin()
    await expectError(api.admin.registerUnregistered({ labelName: 'A. PRUEBA', ...M, locationId: locId }), 'validation', /foto/)
    const u = await api.admin.registerUnregistered({ labelName: 'A. PRUEBA', trackingNumber: 'TRK-1', ediproId: 'EDP-9', ...M, locationId: locId }, { file: jpg(), name: 'f.jpg' })
    expect(u.code).toMatch(/^SRG-/)
    // Su EdiPro y su volumen quedan tomados mientras está pendiente.
    const r2 = await approved('bruno@test.com')
    await asAdmin()
    await expectError(api.admin.receivePackage({ reservationId: r2.id, locationId: locId, ediproId: 'edp-9', ...M }, { file: jpg(), name: 'f.jpg' }), 'conflict')
    expect((await api.admin.listLocations())[0].usedLiters).toBe(9)
    // Los clientes no lo ven.
    await api.signIn('ana@test.com', PW)
    await expectError(api.admin.listUnregistered(), 'forbidden')
    await asAdmin()
    const res = await api.admin.assignUnregistered(u.id, r.id)
    expect(res.pkg).toMatchObject({ ediproId: 'EDP-9', storageStatus: 'en_almacenamiento', reservationId: r.id })
    expect(res.pkg.photoFileId).toBe(u.photoFileId)
    const after = (await api.admin.listUnregistered('todos')).find((x) => x.id === u.id)!
    expect(after).toMatchObject({ status: 'asignado', reservationId: r.id, packageId: res.pkg.id })
    await api.signIn('ana@test.com', PW)
    const b = await api.getReservation(r.id)
    expect(b.reservation.status).toBe('paquete_recibido')
    expect(await api.getFileUrl(b.pkg!.photoFileId!)).toBeTruthy() // la clienta ve su foto
    await asAdmin()
    await expectError(api.admin.closeUnregistered(u.id, { status: 'devuelto', notes: 'Devuelto al courier' }), 'conflict')
  })

  it('cierra un sin registro como devuelto con detalle obligatorio', async () => {
    await asAdmin()
    const u = await api.admin.registerUnregistered({ labelName: 'DESCONOCIDO', ...M, photoException: 'Caja mojada, no se fotografía', locationException: 'En recepción hasta devolverlo' })
    await expectError(api.admin.closeUnregistered(u.id, { status: 'devuelto', notes: 'corto' }), 'validation')
    await api.admin.closeUnregistered(u.id, { status: 'devuelto', notes: 'Devuelto al courier, guía 123' })
    expect((await api.admin.listUnregistered('devuelto'))[0].resolutionNotes).toContain('guía 123')
  })
})

describe('8. dirección de envío e instrucciones', () => {
  it('sólo se muestran con el pago de la reserva aprobado', async () => {
    const { r, pay } = await reservationInReview()
    expect((await api.getReservation(r.id)).shipping).toBeUndefined()
    expect((await api.getSettings()).shipping).toBeUndefined() // el cliente no la lee de la configuración
    await asAdmin()
    expect((await api.getSettings()).shipping?.addressLine).toBeTruthy()
    await api.admin.reviewPayment(pay.id, { approve: true, receivedAmount: pay.amount })
    await api.signIn('ana@test.com', PW)
    const b = await api.getReservation(r.id)
    expect(b.shipping?.addressLine).toBeTruthy()
    expect(b.shipping?.instructions.length).toBeGreaterThanOrEqual(3)
  })

  it('el visitante no ve la dirección y el admin no puede dejarla incompleta', async () => {
    await api.signOut()
    expect((await api.getSettings()).shipping).toBeUndefined()
    await asAdmin()
    const s = await api.getSettings()
    await expectError(api.admin.updateSettings({ shipping: { ...s.shipping!, addressLine: ' ' } }), 'validation')
    await expectError(api.admin.updateSettings({ shipping: { ...s.shipping!, instructions: [''] } }), 'validation')
  })
})
