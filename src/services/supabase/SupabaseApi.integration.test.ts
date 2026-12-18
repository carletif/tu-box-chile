// Prueba de integración contra el proyecto Supabase de DESARROLLO, con cuentas ficticias.
// Se omite si no están las variables (ver .env.example). Ejecutar con: npm run test:supabase
// Crea datos ficticios nuevos en cada corrida (no borra nada).
import { createClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../api'
import { SupabaseApi } from './SupabaseApi'

const URL = process.env.VITE_SUPABASE_URL
const KEY = process.env.VITE_SUPABASE_ANON_KEY
const PW = process.env.SUPABASE_TEST_PASSWORD
const enabled = Boolean(URL && KEY && PW && process.env.RUN_SUPABASE_TESTS === '1')

const pdf = () => new Blob(['%PDF-1.4 comprobante ficticio de prueba'], { type: 'application/pdf' })
const jpg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70])], { type: 'image/jpeg' })

/** Fecha (YYYY-MM-DD) de Santiago dentro de `days` días. */
function santiagoDate(days: number) {
  const d = new Date(Date.now() + days * 86_400_000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(d)
}

async function expectError(p: Promise<unknown>, codes: ApiError['code'][]) {
  const err = await p.then(
    () => null,
    (e) => e,
  )
  expect(err, 'se esperaba un error').toBeInstanceOf(ApiError)
  expect(codes).toContain((err as ApiError).code)
}

async function login(email: string) {
  const api = new SupabaseApi(URL!, KEY!)
  await api.signIn(email, PW!)
  return api
}

describe.skipIf(!enabled)('Supabase (proyecto de desarrollo, datos ficticios)', () => {
  it('flujo completo con RLS, Storage privado y RPC', { timeout: 120_000 }, async () => {
    const anon = new SupabaseApi(URL!, KEY!)
    const settings = await anon.getSettings()
    expect(settings.categories.map((c) => c.priceClp)).toEqual([3000, 6000, 9000])
    expect(settings.bankAccounts).toEqual([]) // datos bancarios sólo para usuarios autenticados
    await expectError(anon.admin.dashboard(), ['unauthenticated', 'forbidden'])

    const ana = await login('ana@tubox.test')
    const bruno = await login('bruno@tubox.test')
    const admin = await login('admin@tubox.test')
    expect((await ana.getCurrentUser())?.role).toBe('customer')
    expect((await admin.getCurrentUser())?.role).toBe('admin')
    expect((await ana.getSettings()).bankAccounts.length).toBeGreaterThan(0)

    // Reserva chica + comprobante privado
    const r = await ana.createReservation({ categoryCode: 'CHICO', currency: 'ARS' })
    expect(r.priceClp).toBe(3000)
    let b = await ana.getReservation(r.id)
    const pay = b.payments[0]
    expect(pay).toMatchObject({ currency: 'ARS', amountClp: 3000, amount: 4500, status: 'pendiente' })
    await ana.uploadReceipt(pay.id, pdf(), 'comprobante.pdf')
    b = await ana.getReservation(r.id)
    expect(b.payments[0].status).toBe('en_revision')
    const receiptId = b.receipts[0].fileId
    expect(receiptId).toMatch(/^receipts:/)
    expect(await ana.getFileUrl(receiptId)).toContain('token=')

    // Aislamiento: otro cliente no ve ni usa los datos de Ana
    await expectError(bruno.getReservation(r.id), ['forbidden', 'not_found'])
    await expectError(bruno.getFileUrl(receiptId), ['forbidden', 'not_found'])
    await expectError(bruno.uploadReceipt(pay.id, pdf(), 'x.pdf'), ['forbidden', 'not_found'])
    expect((await bruno.listMyReservations()).some((x) => x.reservation.id === r.id)).toBe(false)
    await expectError(ana.admin.reviewPayment(pay.id, { approve: true }), ['forbidden'])
    await expectError(ana.admin.listCustomers(), ['forbidden'])
    // Intento directo de escalar el rol saltando la app (cliente Supabase crudo)
    const raw = createClient(URL!, KEY!, { auth: { persistSession: false } })
    const { data: auth } = await raw.auth.signInWithPassword({ email: 'ana@tubox.test', password: PW! })
    const { error: roleErr } = await raw.from('profiles').update({ role: 'admin' }).eq('id', auth.user!.id)
    expect(roleErr?.code).toBe('42501')
    const { data: others } = await raw.from('profiles').select('id')
    expect(others).toHaveLength(1) // sólo su propio perfil
    await raw.auth.signOut({ scope: 'local' })
    expect((await ana.getCurrentUser())?.role).toBe('customer')

    // No puede registrar la compra antes de la aprobación
    const purchase = { store: 'Tienda ficticia', orderNumber: 'TEST-001', description: 'Producto de prueba', declaredValue: 10000, declaredCurrency: 'CLP' as const }
    await expectError(ana.registerPurchase(r.id, purchase), ['conflict', 'validation'])

    // Admin aprueba
    await admin.admin.reviewPayment(pay.id, { approve: true, notes: 'Prueba automatizada' })
    expect((await admin.admin.listPayments({ status: 'aprobado' })).some((p) => p.payment.id === pay.id)).toBe(true)

    // Compra con factura privada
    await ana.registerPurchase(r.id, purchase, { file: pdf(), name: 'factura.pdf' })
    await ana.markInTransit(r.id)
    expect((await ana.getReservation(r.id)).overall).toBe('paquete_en_camino')

    // Recepción: supera la categoría contratada → diferencia de $6.000 (GRANDE)
    const loc = (await admin.admin.listLocations())[0]
    await expectError(
      admin.admin.receivePackage({ reservationId: r.id, weightKg: 1, lengthCm: 10, widthCm: 10, heightCm: 10, receivedAt: new Date(Date.now() + 3 * 86_400_000).toISOString() }),
      ['validation'],
    )
    // Configuración incoherente: rechazada antes de guardar
    const cur = await admin.getSettings()
    await expectError(admin.admin.updateSettings({ categories: cur.categories.map((c) => (c.code === 'CHICO' ? { ...c, maxLiters: 500 } : c)) }), ['validation'])
    expect((await admin.getSettings()).categories.find((c) => c.code === 'CHICO')?.maxLiters).toBe(20)
    const rec = await admin.admin.receivePackage(
      { reservationId: r.id, weightKg: 12, lengthCm: 50, widthCm: 40, heightCm: 30, locationId: loc.id },
      { file: jpg(), name: 'foto.jpg' },
    )
    expect(rec.admitted).toBe(true)
    expect(rec.pkg.actualCategory).toBe('GRANDE')
    expect(rec.differencePayment).toMatchObject({ concept: 'diferencia_categoria', amountClp: 6000 })
    b = await ana.getReservation(r.id)
    expect(b.overall).toBe('diferencia_pendiente')
    expect(b.daysRemaining).toBe(30)
    expect(await ana.getFileUrl(b.pkg!.photoFileId!)).toContain('token=')
    await expectError(bruno.getFileUrl(b.pkg!.photoFileId!), ['forbidden', 'not_found'])

    // Retiro: se solicita, pero la entrega queda bloqueada por saldo
    const pk = await ana.createPickupRequest({ packageIds: [rec.pkg.id], date: santiagoDate(2), slot: '11:00-12:00' })
    await expectError(bruno.cancelPickupRequest(pk.id), ['forbidden', 'not_found'])
    await admin.admin.confirmPickup(pk.id, {})
    await expectError(admin.admin.registerDelivery(pk.id, { receiverName: 'Ana Ficticia', receiverDocument: '00000000' }), ['conflict'])

    // Paga la diferencia → se entrega
    await ana.uploadReceipt(rec.differencePayment!.id, pdf(), 'diferencia.pdf')
    await admin.admin.reviewPayment(rec.differencePayment!.id, { approve: true })
    await admin.admin.registerDelivery(pk.id, { receiverName: 'Ana Ficticia', receiverDocument: '00000000' })
    b = await ana.getReservation(r.id)
    expect(b.overall).toBe('entregado')

    // Paquete fuera de límites generales: se rechaza
    const r2 = await ana.createReservation({ categoryCode: 'MEDIANO', currency: 'CLP' })
    const pay2 = (await ana.getReservation(r2.id)).payments[0]
    await ana.uploadReceipt(pay2.id, pdf(), 'comprobante2.pdf')
    await admin.admin.reviewPayment(pay2.id, { approve: true })
    const bad = await admin.admin.receivePackage({ reservationId: r2.id, weightKg: 30, lengthCm: 120, widthCm: 50, heightCm: 50 })
    expect(bad.admitted).toBe(false)
    expect(bad.pkg.storageStatus).toBe('rechazado')

    // Panel admin
    const stats = await admin.admin.dashboard()
    expect(stats.incomeClpTotal).toBeGreaterThanOrEqual(9000)
    expect((await admin.admin.listNotifications('todas')).length).toBeGreaterThan(0)
    expect((await admin.admin.listAudit()).length).toBeGreaterThan(0)

    await Promise.all([ana.signOut(), bruno.signOut(), admin.signOut()])
  })
})
