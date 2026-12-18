import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError, type SignUpInput } from '../api'
import { DemoApi } from './DemoApi'
import { MemoryPersistence } from './persistence'

const PW = 'Clave1234'
let clock = new Date('2026-12-10T15:00:00Z')
let api: DemoApi

const customer = (email: string): SignUpInput => ({
  email,
  password: PW,
  firstName: 'Ana',
  lastName: 'Prueba',
  phone: '+54 9 261 555 0000',
  whatsapp: '+54 9 261 555 0000',
  country: 'Argentina',
  city: 'Mendoza',
})

const pdf = () => new Blob(['%PDF-1.4 comprobante ficticio'], { type: 'application/pdf' })
const jpg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], { type: 'image/jpeg' })
const advance = (days: number) => (clock = new Date(clock.getTime() + days * 86_400_000))

async function expectError(p: Promise<unknown>, code: ApiError['code']) {
  await expect(p).rejects.toBeInstanceOf(ApiError)
  await p.catch((e: ApiError) => expect(e.code).toBe(code))
}

async function setup() {
  clock = new Date('2026-12-10T15:00:00Z')
  api = new DemoApi({ persistence: new MemoryPersistence(), clock: () => clock })
  await api.createUser({ ...customer('admin@tubox.test'), firstName: 'Admin' }, 'admin')
  api.addLocations([{ code: 'A-01', zone: 'A', capacityLiters: 500, active: true }])
}

async function asAdmin() {
  await api.signIn('admin@tubox.test', PW)
}

/** Cliente con reserva chica pagada y aprobada. */
async function approvedReservation(email = 'ana@test.com', category: 'CHICO' | 'MEDIANO' | 'GRANDE' = 'CHICO') {
  const me = await api.signUp(customer(email))
  const r = await api.createReservation({ categoryCode: category, currency: 'CLP' })
  const pay = (await api.getReservation(r.id)).payments[0]
  await api.uploadReceipt(pay.id, pdf(), 'comprobante.pdf')
  await asAdmin()
  await api.admin.reviewPayment(pay.id, { approve: true, receivedAmount: pay.amount })
  await api.signIn(email, PW)
  return { me, r, pay }
}

async function receive(reservationId: string, m = { weightKg: 2, lengthCm: 30, widthCm: 20, heightCm: 15 }) {
  await asAdmin()
  const loc = (await api.admin.listLocations())[0]
  return api.admin.receivePackage({ reservationId, locationId: loc.id, ...m }, { file: jpg(), name: 'foto.jpg' })
}

beforeEach(setup)

describe('autenticación', () => {
  it('registra un cliente, cierra e inicia sesión', async () => {
    const p = await api.signUp(customer('nuevo@test.com'))
    expect(p.role).toBe('customer')
    expect((await api.getCurrentUser())?.email).toBe('nuevo@test.com')
    await api.signOut()
    expect(await api.getCurrentUser()).toBeNull()
    await expectError(api.signIn('nuevo@test.com', 'otraClave1'), 'unauthenticated')
    await api.signIn('NUEVO@test.com', PW)
    expect((await api.getCurrentUser())?.id).toBe(p.id)
  })

  it('valida datos y no permite emails duplicados', async () => {
    await expectError(api.signUp({ ...customer('x@test.com'), password: 'corta' }), 'validation')
    await expectError(api.signUp({ ...customer('x@test.com'), phone: '12' }), 'validation')
    await api.signUp(customer('x@test.com'))
    await expectError(api.signUp(customer('x@test.com')), 'conflict')
  })

  it('recupera la contraseña con un token de un solo uso', async () => {
    await api.signUp(customer('olvido@test.com'))
    await api.signOut()
    expect(await api.requestPasswordReset('noexiste@test.com')).toEqual({})
    const { demoResetLink } = await api.requestPasswordReset('olvido@test.com')
    const token = new URLSearchParams(demoResetLink!.split('?')[1]).get('token')
    await api.completePasswordReset(token, 'NuevaClave99')
    await expectError(api.completePasswordReset(token, 'OtraClave99'), 'validation')
    await api.signIn('olvido@test.com', 'NuevaClave99')
  })

  it('un cliente no puede cambiarse el rol', async () => {
    await api.signUp(customer('rol@test.com'))
    const p = await api.updateProfile({ city: 'San Rafael', role: 'admin' } as never)
    expect(p.role).toBe('customer')
    expect(p.city).toBe('San Rafael')
  })
})

describe('reserva y pago', () => {
  it('reserva un paquete chico, carga comprobante y el admin aprueba', async () => {
    await api.signUp(customer('ana@test.com'))
    const r = await api.createReservation({ categoryCode: 'CHICO', currency: 'ARS' })
    expect(r.code).toMatch(/^TBX-[A-Z0-9]{6}$/)
    let b = await api.getReservation(r.id)
    expect(b.overall).toBe('pago_pendiente')
    expect(b.payments[0]).toMatchObject({ concept: 'reserva', amountClp: 3000, currency: 'ARS', amount: 4500, exchangeRate: 1.5 })

    await expectError(api.uploadReceipt(b.payments[0].id, new Blob(['<svg/>'], { type: 'image/svg+xml' }), 'x.svg'), 'validation')
    await api.uploadReceipt(b.payments[0].id, pdf(), 'transferencia.pdf')
    b = await api.getReservation(r.id)
    expect(b.overall).toBe('pago_en_revision')
    expect(b.receipts).toHaveLength(1)

    await asAdmin()
    await api.admin.reviewPayment(b.payments[0].id, { approve: true, receivedAmount: 4500, notes: 'OK' })
    await api.signIn('ana@test.com', PW)
    b = await api.getReservation(r.id)
    expect(b.overall).toBe('pago_aprobado')
    expect(b.payments[0]).toMatchObject({ status: 'aprobado', receivedAmount: 4500 })
    const types = b.events.map((e) => e.type)
    expect(types).toEqual(['reserva_creada', 'pago_pendiente', 'pago_en_revision', 'pago_aprobado'])
  })

  it('rechazo de pago con motivo y nuevo comprobante', async () => {
    await api.signUp(customer('ana@test.com'))
    const r = await api.createReservation({ categoryCode: 'CHICO', currency: 'CLP' })
    const pay = (await api.getReservation(r.id)).payments[0]
    await api.uploadReceipt(pay.id, pdf(), 'c.pdf')
    await asAdmin()
    await expectError(api.admin.reviewPayment(pay.id, { approve: false }), 'validation')
    await api.admin.reviewPayment(pay.id, { approve: false, notes: 'Importe incorrecto' })
    const notes = await api.admin.listNotifications('pendiente')
    expect(notes.some((n) => n.type === 'pago_rechazado' && n.body.includes('Importe incorrecto'))).toBe(true)
    await api.signIn('ana@test.com', PW)
    expect((await api.getReservation(r.id)).overall).toBe('pago_rechazado')
    await api.uploadReceipt(pay.id, pdf(), 'c2.pdf')
    expect((await api.getReservation(r.id)).overall).toBe('pago_en_revision')
  })

  it('no se puede registrar la compra antes de aprobar el pago', async () => {
    await api.signUp(customer('ana@test.com'))
    const r = await api.createReservation({ categoryCode: 'CHICO', currency: 'CLP' })
    await expectError(
      api.registerPurchase(r.id, { store: 'Falabella', orderNumber: '1', description: 'x', declaredValue: 1, declaredCurrency: 'CLP' }),
      'conflict',
    )
  })

  it('los cambios de tarifa no son retroactivos', async () => {
    await api.signUp(customer('ana@test.com'))
    const r = await api.createReservation({ categoryCode: 'CHICO', currency: 'CLP' })
    await asAdmin()
    const s = await api.getSettings()
    await api.admin.updateSettings({ categories: s.categories.map((c) => ({ ...c, priceClp: c.priceClp * 2 })), arsPerClp: 2 })
    await api.signIn('ana@test.com', PW)
    const b = await api.getReservation(r.id)
    expect(b.reservation.priceClp).toBe(3000)
    expect(b.payments[0].amount).toBe(3000)
    const r2 = await api.createReservation({ categoryCode: 'CHICO', currency: 'ARS' })
    expect((await api.getReservation(r2.id)).payments[0]).toMatchObject({ amountClp: 6000, amount: 12000 })
  })
})

describe('compra y recepción', () => {
  it('registra la compra y recibe el paquete con foto, ubicación y período de 30 días', async () => {
    const { r } = await approvedReservation()
    await api.registerPurchase(
      r.id,
      { store: 'Paris.cl', orderNumber: 'PA-123', trackingNumber: 'TRK1', description: 'Zapatillas', declaredValue: 45990, declaredCurrency: 'CLP', estimatedDelivery: '2026-12-15' },
      { file: pdf(), name: 'factura.pdf' },
    )
    await api.markInTransit(r.id)
    expect((await api.getReservation(r.id)).overall).toBe('paquete_en_camino')
    const res = await receive(r.id)
    expect(res.admitted).toBe(true)
    expect(res.pkg).toMatchObject({ actualCategory: 'CHICO', volumeLiters: 9, storageStatus: 'en_almacenamiento' })
    expect(res.pkg.code).toMatch(/^PKG-/)
    expect(res.differencePayment).toBeUndefined()
    await api.signIn('ana@test.com', PW)
    const b = await api.getReservation(r.id)
    expect(b.overall).toBe('paquete_recibido')
    expect(b.daysRemaining).toBe(30)
    expect(b.location?.code).toBe('A-01')
    expect(b.pkg?.photoFileId).toBeTruthy()
    expect(await api.getFileUrl(b.pkg!.photoFileId!)).toContain('memory://')
    advance(2)
    expect((await api.getReservation(r.id)).overall).toBe('en_almacenamiento')
  })

  it('paquete que supera la categoría contratada genera diferencia y bloquea la entrega', async () => {
    const { r } = await approvedReservation()
    const res = await receive(r.id, { weightKg: 12, lengthCm: 50, widthCm: 40, heightCm: 30 })
    expect(res.pkg.actualCategory).toBe('GRANDE')
    expect(res.differencePayment).toMatchObject({ concept: 'diferencia_categoria', amountClp: 6000, status: 'pendiente' })
    await api.signIn('ana@test.com', PW)
    const b = await api.getReservation(r.id)
    expect(b.overall).toBe('diferencia_pendiente')
    expect(b.balance?.blocked).toBe(true)

    const pk = await api.createPickupRequest({ packageIds: [res.pkg.id], date: '2026-12-12', slot: '10:00-11:00' })
    await asAdmin()
    await api.admin.confirmPickup(pk.id, {})
    await expectError(api.admin.registerDelivery(pk.id, { receiverName: 'Ana', receiverDocument: '30111222' }), 'conflict')

    // paga la diferencia y se puede entregar
    await api.signIn('ana@test.com', PW)
    await api.uploadReceipt(res.differencePayment!.id, pdf(), 'dif.pdf')
    await asAdmin()
    await api.admin.reviewPayment(res.differencePayment!.id, { approve: true, receivedAmount: res.differencePayment!.amount })
    clock = new Date('2026-12-12T14:00:00Z') // 11:00 en Santiago, dentro del turno
    await api.admin.registerDelivery(pk.id, { receiverName: 'Ana Prueba', receiverDocument: '30111222' })
    await api.signIn('ana@test.com', PW)
    const done = await api.getReservation(r.id)
    expect(done.overall).toBe('entregado')
    expect(done.reservation.status).toBe('finalizada')
  })

  it('paquete que supera los límites generales no se admite', async () => {
    const { r } = await approvedReservation()
    const res = await receive(r.id, { weightKg: 30, lengthCm: 120, widthCm: 50, heightCm: 50 })
    expect(res.admitted).toBe(false)
    expect(res.pkg.storageStatus).toBe('rechazado')
    expect(res.pkg.rejectionReasons).toHaveLength(3)
    expect(res.pkg.locationId).toBeUndefined()
    const notes = await api.admin.listNotifications()
    expect(notes.some((n) => n.type === 'paquete_rechazado')).toBe(true)
    // la reserva sigue disponible para recibir otro bulto válido
    const ok = await receive(r.id)
    expect(ok.admitted).toBe(true)
  })

  it('no recibe paquetes para reservas sin pago aprobado', async () => {
    await api.signUp(customer('ana@test.com'))
    const r = await api.createReservation({ categoryCode: 'CHICO', currency: 'CLP' })
    await asAdmin()
    await expectError(api.admin.receivePackage({ reservationId: r.id, weightKg: 1, lengthCm: 10, widthCm: 10, heightCm: 10 }), 'conflict')
  })
})

describe('renovaciones y vencimientos', () => {
  it('aviso previo, vencimiento a los 30 días y renovación', async () => {
    const { r } = await approvedReservation()
    const { pkg } = await receive(r.id)
    advance(26) // faltan 4 días
    expect(await api.admin.runExpiryCheck()).toBe(1)
    expect(await api.admin.runExpiryCheck()).toBe(0) // idempotente
    advance(5) // día 31: vencido
    await api.admin.runExpiryCheck()
    const notes = await api.admin.listNotifications()
    expect(notes.map((n) => n.type)).toEqual(expect.arrayContaining(['proximo_vencimiento', 'renovacion_pendiente']))

    await api.signIn('ana@test.com', PW)
    let b = await api.getReservation(r.id)
    expect(b.overall).toBe('vencido')
    expect(b.balance?.blocked).toBe(true)
    const pay = await api.requestRenewal(pkg.id, 'ARS')
    expect(pay).toMatchObject({ concept: 'renovacion', amountClp: 3000, amount: 4500 })
    await expectError(api.requestRenewal(pkg.id, 'CLP'), 'conflict') // ya hay una pendiente
    await api.uploadReceipt(pay.id, pdf(), 'renov.pdf')
    await asAdmin()
    await api.admin.reviewPayment(pay.id, { approve: true, receivedAmount: pay.amount })
    await api.signIn('ana@test.com', PW)
    b = await api.getReservation(r.id)
    expect(b.periods.map((p) => p.status)).toEqual(['pagado', 'pagado'])
    // el período 2 empieza donde terminó el 1 (continuo)
    expect(b.periods[1].startsAt).toBe(b.periods[0].endsAt)
    expect(b.daysRemaining).toBe(29)
    expect(b.balance?.blocked).toBe(false)
    expect(b.overall).toBe('en_almacenamiento')
  })

  it('no permite superar los 120 días', async () => {
    const { r } = await approvedReservation()
    const { pkg } = await receive(r.id)
    for (let i = 0; i < 3; i++) {
      await api.signIn('ana@test.com', PW)
      const pay = await api.requestRenewal(pkg.id, 'CLP')
      await api.uploadReceipt(pay.id, pdf(), 'r.pdf')
      await asAdmin()
      await api.admin.reviewPayment(pay.id, { approve: true, receivedAmount: pay.amount })
    }
    await api.signIn('ana@test.com', PW)
    const b = await api.getReservation(r.id)
    expect(b.periods).toHaveLength(4)
    expect(b.canRenew).toBe(false)
    await expectError(api.requestRenewal(pkg.id, 'CLP'), 'conflict')
  })
})

describe('retiros', () => {
  it('solicitud, confirmación, reprogramación y entrega', async () => {
    const { r } = await approvedReservation()
    const { pkg } = await receive(r.id)
    await api.signIn('ana@test.com', PW)
    await expectError(api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-10', slot: '10:00-11:00' }), 'validation') // hoy, franja ya pasada (son las 12:00 en Santiago)
    await expectError(api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-12', slot: '03:00-04:00' }), 'validation')
    const pk = await api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-12', slot: '10:00-11:00' })
    expect((await api.getReservation(r.id)).overall).toBe('retiro_solicitado')
    await expectError(api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-13', slot: '10:00-11:00' }), 'conflict')
    await asAdmin()
    await expectError(api.admin.registerDelivery(pk.id, { receiverName: 'Ana', receiverDocument: '1' }), 'conflict') // sin confirmar
    await api.admin.confirmPickup(pk.id, {})
    await api.admin.confirmPickup(pk.id, { date: '2026-12-13', slot: '11:00-12:00' }) // reprogramar
    const rows = await api.admin.listPickups('confirmado')
    expect(rows[0].pickup).toMatchObject({ confirmedDate: '2026-12-13', confirmedSlot: '11:00-12:00' })
    await api.signIn('ana@test.com', PW)
    expect((await api.getReservation(r.id)).overall).toBe('retiro_confirmado')
    await asAdmin()
    clock = new Date('2026-12-13T14:30:00Z') // 11:30 en Santiago: turno 11:00-12:00
    await api.admin.registerDelivery(pk.id, { receiverName: 'Ana Prueba', receiverDocument: '30111222' })
    const notes = await api.admin.listNotifications()
    expect(notes.map((n) => n.type)).toEqual(expect.arrayContaining(['retiro_confirmado', 'paquete_entregado']))
    const inv = await api.admin.listInventory({ status: 'entregado' })
    expect(inv).toHaveLength(1)
  })

  it('bloquea la entrega si el almacenamiento venció sin renovar', async () => {
    const { r } = await approvedReservation()
    const { pkg } = await receive(r.id)
    advance(29)
    await api.signIn('ana@test.com', PW)
    const pk = await api.createPickupRequest({ packageIds: [pkg.id], date: '2027-01-11', slot: '10:00-11:00' })
    await asAdmin()
    await api.admin.confirmPickup(pk.id, {})
    advance(3) // ahora vencido
    await expectError(api.admin.registerDelivery(pk.id, { receiverName: 'Ana', receiverDocument: '1' }), 'conflict')
  })
})

describe('seguridad y aislamiento', () => {
  it('un cliente no puede ver ni modificar datos de otro cliente', async () => {
    const { r, pay } = await approvedReservation('ana@test.com')
    const { pkg } = await receive(r.id)
    await api.signOut()
    await api.signUp({ ...customer('bruno@test.com'), firstName: 'Bruno' })
    await expectError(api.getReservation(r.id), 'forbidden')
    await expectError(api.uploadReceipt(pay.id, pdf(), 'x.pdf'), 'forbidden')
    await expectError(api.requestRenewal(pkg.id, 'CLP'), 'forbidden')
    await expectError(api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-12', slot: '10:00-11:00' }), 'forbidden')
    await expectError(api.getFileUrl(pkg.photoFileId!), 'forbidden')
    await expectError(api.cancelReservation(r.id), 'forbidden')
    expect(await api.listMyReservations()).toHaveLength(0)
  })

  it('un cliente o un visitante no acceden a funciones administrativas', async () => {
    await expectError(api.admin.dashboard(), 'unauthenticated')
    await api.signUp(customer('ana@test.com'))
    await expectError(api.admin.dashboard(), 'forbidden')
    await expectError(api.admin.listCustomers(), 'forbidden')
    await expectError(api.admin.listPayments(), 'forbidden')
    await expectError(api.admin.updateSettings({ arsPerClp: 9 }), 'forbidden')
    await expectError(api.admin.setClockOffsetDays!(10), 'forbidden')
    expect((await api.getSettings()).arsPerClp).toBe(1.5)
  })

  it('registra auditoría de las acciones relevantes', async () => {
    const { r } = await approvedReservation()
    await receive(r.id)
    const log = await api.admin.listAudit()
    const actions = log.map((l) => l.action)
    expect(actions).toEqual(expect.arrayContaining(['reservation.create', 'payment.create', 'payment.receipt_uploaded', 'payment.approve', 'package.receive']))
    expect(log.every((l) => l.createdAt)).toBe(true)
  })
})

describe('dashboard', () => {
  it('calcula indicadores', async () => {
    const { r } = await approvedReservation()
    await receive(r.id, { weightKg: 12, lengthCm: 50, widthCm: 40, heightCm: 30 })
    const d = await api.admin.dashboard()
    expect(d.packagesInStorage).toBe(1)
    expect(d.activeReservations).toBe(1)
    expect(d.incomeClpTotal).toBe(3000)
    expect(d.pendingBalanceClp).toBe(6000)
    expect(d.occupiedLiters).toBe(60)
    expect(d.occupancyPct).toBe(1)
  })
})

describe('casos extremos (fase 2)', () => {
  it('un pago aprobado no se puede volver a revisar ni recibir comprobantes', async () => {
    const { pay } = await approvedReservation()
    await asAdmin()
    await expectError(api.admin.reviewPayment(pay.id, { approve: false, notes: 'x' }), 'conflict')
    await api.signIn('ana@test.com', PW)
    await expectError(api.uploadReceipt(pay.id, pdf(), 'otra.pdf'), 'conflict')
    await expectError(api.changePaymentCurrency(pay.id, 'ARS'), 'conflict')
  })

  it('no se aprueba un pago sin comprobante', async () => {
    await api.signUp(customer('ana@test.com'))
    const r = await api.createReservation({ categoryCode: 'CHICO', currency: 'CLP' })
    const pay = (await api.getReservation(r.id)).payments[0]
    await asAdmin()
    await expectError(api.admin.reviewPayment(pay.id, { approve: true }), 'conflict')
  })

  it('cambio de moneda recalcula el importe con el tipo de cambio vigente', async () => {
    await api.signUp(customer('ana@test.com'))
    const r = await api.createReservation({ categoryCode: 'MEDIANO', currency: 'CLP' })
    const pay = (await api.getReservation(r.id)).payments[0]
    const p2 = await api.changePaymentCurrency(pay.id, 'ARS')
    expect(p2).toMatchObject({ currency: 'ARS', amount: 9000, amountClp: 6000 })
  })

  it('no se puede cancelar una reserva con el paquete ya recibido', async () => {
    const { r } = await approvedReservation()
    await receive(r.id)
    await api.signIn('ana@test.com', PW)
    await expectError(api.cancelReservation(r.id), 'conflict')
  })

  it('no se recibe un paquete en una reserva cancelada', async () => {
    await api.signUp(customer('ana@test.com'))
    const r = await api.createReservation({ categoryCode: 'CHICO', currency: 'CLP' })
    await api.cancelReservation(r.id)
    await asAdmin()
    const loc = (await api.admin.listLocations())[0]
    await expect(api.admin.receivePackage({ reservationId: r.id, locationId: loc.id, weightKg: 1, lengthCm: 10, widthCm: 10, heightCm: 10 })).rejects.toBeInstanceOf(ApiError)
  })

  it('no se recibe un segundo paquete en la misma reserva', async () => {
    const { r } = await approvedReservation()
    await receive(r.id)
    await expectError(receive(r.id).then(() => undefined), 'conflict')
  })

  it('no acepta fecha de recepción futura', async () => {
    const { r } = await approvedReservation()
    await asAdmin()
    const loc = (await api.admin.listLocations())[0]
    await expectError(
      api.admin.receivePackage({ reservationId: r.id, locationId: loc.id, weightKg: 1, lengthCm: 10, widthCm: 10, heightCm: 10, receivedAt: '2027-01-30T10:00:00Z' }).then(() => undefined),
      'validation',
    )
  })

  it('renovación de un paquete reclasificado se cobra a la categoría real', async () => {
    const { r } = await approvedReservation()
    const res = await receive(r.id, { weightKg: 7, lengthCm: 30, widthCm: 30, heightCm: 30 }) // Mediano
    expect(res.differencePayment?.amountClp).toBe(3000)
    await api.signIn('ana@test.com', PW)
    const ren = await api.requestRenewal(res.pkg.id, 'CLP')
    expect(ren.amountClp).toBe(6000)
  })

  it('la diferencia de categoría también se puede pagar en ARS', async () => {
    const { r } = await approvedReservation()
    const res = await receive(r.id, { weightKg: 12, lengthCm: 30, widthCm: 30, heightCm: 30 }) // Grande
    await api.signIn('ana@test.com', PW)
    const p = await api.changePaymentCurrency(res.differencePayment!.id, 'ARS')
    expect(p).toMatchObject({ amountClp: 6000, amount: 9000 })
  })

  it('pedido de retiro: día deshabilitado, más de 60 días, paquete ajeno o vacío', async () => {
    const { r } = await approvedReservation()
    const { pkg } = await receive(r.id)
    await asAdmin()
    const s = await api.getSettings()
    await api.admin.updateSettings({ pickupHours: s.pickupHours.map((h) => (h.weekday === 6 ? { ...h, enabled: false } : h)) })
    await api.signIn('ana@test.com', PW)
    await expectError(api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-12', slot: '10:00-11:00' }), 'validation') // sábado
    await expectError(api.createPickupRequest({ packageIds: [pkg.id], date: '2027-03-01', slot: '10:00-11:00' }), 'validation')
    await expectError(api.createPickupRequest({ packageIds: [], date: '2026-12-14', slot: '10:00-11:00' }), 'validation')
  })

  it('el cliente puede cancelar su solicitud de retiro y pedir otra', async () => {
    const { r } = await approvedReservation()
    const { pkg } = await receive(r.id)
    await api.signIn('ana@test.com', PW)
    const pk = await api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-14', slot: '10:00-11:00' })
    await api.cancelPickupRequest(pk.id)
    await api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-15', slot: '10:00-11:00' })
  })

  it('no se entrega dos veces el mismo retiro', async () => {
    const { r } = await approvedReservation()
    const { pkg } = await receive(r.id)
    await api.signIn('ana@test.com', PW)
    const pk = await api.createPickupRequest({ packageIds: [pkg.id], date: '2026-12-14', slot: '10:00-11:00' })
    await asAdmin()
    await api.admin.confirmPickup(pk.id, {})
    clock = new Date('2026-12-14T14:00:00Z')
    await api.admin.registerDelivery(pk.id, { receiverName: 'Ana', receiverDocument: '30111222' })
    await expectError(api.admin.registerDelivery(pk.id, { receiverName: 'Ana', receiverDocument: '30111222' }), 'conflict')
    await expectError(api.admin.confirmPickup(pk.id, {}), 'conflict')
  })

  it('el admin no puede guardar una configuración incoherente', async () => {
    await asAdmin()
    const s = await api.getSettings()
    await expectError(api.admin.updateSettings({ categories: s.categories.map((c) => (c.code === 'CHICO' ? { ...c, maxLiters: 200 } : c)) }), 'validation')
    expect((await api.getSettings()).categories.find((c) => c.code === 'CHICO')?.maxLiters).toBe(20)
  })
})
