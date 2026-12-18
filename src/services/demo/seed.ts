// Datos ficticios para el modo demostración. Ninguna persona ni dato es real.
import type { CategoryCode, Currency } from '../../domain/types'
import { isoDateInSantiago, weekdayOf } from '../../domain/format'
import type { DemoApi } from './DemoApi'

export const DEMO_ACCOUNTS = {
  admin: { email: 'admin@tubox.demo', password: 'Admin1234' },
  customerPassword: 'Demo1234',
}

/** PDF mínimo válido con una línea de texto. */
export function makePdf(text: string): Blob {
  const safe = text.replace(/[()\\]/g, '')
  const content = `BT /F1 14 Tf 40 760 Td (${safe}) Tj ET`
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  // Cabecera armada en tiempo de ejecución (el código fuente no incluye la firma literal de PDF).
  let out = new TextDecoder().decode(new Uint8Array([37, 80, 68, 70])) + '-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  offsets.forEach((o) => (out += `${String(o).padStart(10, '0')} 00000 n \n`))
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return new Blob([out], { type: 'application/pdf' })
}

function photoSvg(label: string, hue: number): Blob {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360">
<rect width="480" height="360" fill="hsl(${hue},25%,88%)"/>
<path d="M120 130 240 80l120 50v120l-120 50-120-50z" fill="hsl(32,45%,62%)" stroke="hsl(32,40%,40%)" stroke-width="4"/>
<path d="M120 130 240 180l120-50M240 180v120" fill="none" stroke="hsl(32,40%,40%)" stroke-width="4"/>
<rect x="250" y="200" width="80" height="40" fill="white" opacity=".85" transform="skewY(-22) translate(0 100)"/>
<text x="240" y="340" font-family="sans-serif" font-size="18" text-anchor="middle" fill="#334">${label} · foto de ejemplo</text>
</svg>`
  return new Blob([svg], { type: 'image/svg+xml' })
}

interface Persona {
  firstName: string
  lastName: string
  email: string
  phone: string
  city: string
}

const PEOPLE: Persona[] = [
  { firstName: 'Ana', lastName: 'García', email: 'ana@demo.com', phone: '+54 9 261 555 0101', city: 'Mendoza' },
  { firstName: 'Bruno', lastName: 'Díaz', email: 'bruno@demo.com', phone: '+54 9 261 555 0102', city: 'Godoy Cruz' },
  { firstName: 'Carla', lastName: 'Pérez', email: 'carla@demo.com', phone: '+54 9 261 555 0103', city: 'Luján de Cuyo' },
]

/**
 * Crea un escenario completo usando la propia API (mismas reglas que la app).
 * `setClock` permite simular que cada paso ocurrió en el pasado.
 */
export async function seedDemo(api: DemoApi, setClock: (d: Date | null) => void) {
  const now = Date.now()
  const daysAgo = (d: number) => new Date(now - d * 86_400_000)
  const pdf = (t: string) => makePdf(t)

  setClock(daysAgo(60))
  const admin = await api.createUser(
    {
      email: DEMO_ACCOUNTS.admin.email,
      password: DEMO_ACCOUNTS.admin.password,
      firstName: 'Equipo',
      lastName: 'Tu Box',
      phone: '+56 9 0000 0000',
      whatsapp: '+56 9 0000 0000',
      country: 'Chile',
      city: 'Santiago',
    },
    'admin',
  )
  api.addLocations(
    ['A-01', 'A-02', 'A-03', 'B-01', 'B-02', 'C-01'].map((code) => ({ code, zone: code[0], capacityLiters: code[0] === 'C' ? 2000 : 800, active: true })),
  )
  const locs = api.rawDb.locations
  const ids: Record<string, string> = {}
  for (const p of PEOPLE) {
    const prof = await api.createUser({ ...p, password: DEMO_ACCOUNTS.customerPassword, whatsapp: p.phone, country: 'Argentina' })
    ids[p.email] = prof.id
  }

  const asCustomer = (email: string) => api.actAs(ids[email])
  const asAdmin = () => api.actAs(admin.id)

  async function reservation(email: string, cat: CategoryCode, cur: Currency, at: number) {
    setClock(daysAgo(at))
    asCustomer(email)
    const r = await api.createReservation({ categoryCode: cat, currency: cur })
    return r
  }
  async function pay(resId: string, at: number, approve = true) {
    setClock(daysAgo(at))
    const b = await api.getReservation(resId)
    asCustomer(b.customer.email)
    await api.uploadReceipt(b.payments[0].id, pdf(`Comprobante ficticio ${b.reservation.code}`), `transferencia-${b.reservation.code}.pdf`)
    if (approve) {
      asAdmin()
      await api.admin.reviewPayment(b.payments[0].id, { approve: true, notes: 'Transferencia verificada (demo)', receivedAmount: b.payments[0].amount })
    }
  }
  async function purchase(resId: string, at: number, store: string, desc: string, value: number, transit = true) {
    setClock(daysAgo(at))
    const b = await api.getReservation(resId)
    asCustomer(b.customer.email)
    await api.registerPurchase(
      resId,
      { store, orderNumber: `${store.slice(0, 2).toUpperCase()}-${Math.floor(100000 + Math.random() * 899999)}`, trackingNumber: `CL${Math.floor(1e9 + Math.random() * 8e9)}`, description: desc, declaredValue: value, declaredCurrency: 'CLP' },
      { file: pdf(`Factura ficticia ${store}`), name: `factura-${store.toLowerCase()}.pdf` },
    )
    if (transit) await api.markInTransit(resId)
  }
  let edipro = 10_000
  async function receive(resId: string, at: number, m: [number, number, number, number], loc: number, hue: number) {
    setClock(daysAgo(at))
    asAdmin()
    // La foto de ejemplo es SVG (la app real exige JPG/PNG/WEBP): se registra con excepción y se reemplaza enseguida.
    const r = await api.admin.receivePackage({
      reservationId: resId,
      weightKg: m[0],
      lengthCm: m[1],
      widthCm: m[2],
      heightCm: m[3],
      locationId: locs[loc].id,
      ediproId: `EDP-${++edipro}`,
      photoException: 'Foto de ejemplo cargada por la demo',
    })
    r.pkg.photoFileId = await api.putSeedFile(r.pkg.customerId, photoSvg(r.pkg.code, hue), `${r.pkg.code}.svg`)
    r.pkg.photoException = undefined
    return r
  }

  // Ana: paquete guardado hace 10 días; otra reserva con pago en revisión; otra con diferencia de categoría.
  const a1 = await reservation('ana@demo.com', 'CHICO', 'ARS', 16)
  await pay(a1.id, 15)
  await purchase(a1.id, 14, 'Falabella', 'Zapatillas running talle 39', 59990)
  await receive(a1.id, 10, [1.8, 35, 25, 14], 0, 190)

  const a2 = await reservation('ana@demo.com', 'MEDIANO', 'CLP', 1)
  await pay(a2.id, 0.5, false)

  const a3 = await reservation('ana@demo.com', 'CHICO', 'CLP', 8)
  await pay(a3.id, 7)
  await purchase(a3.id, 6, 'Paris', 'Freidora de aire 5 L', 69990)
  await receive(a3.id, 3, [6.2, 40, 35, 38], 3, 30)

  // Bruno: paquete por vencer con retiro solicitado; reserva en camino.
  const b1 = await reservation('bruno@demo.com', 'MEDIANO', 'ARS', 30)
  await pay(b1.id, 29)
  await purchase(b1.id, 28, 'Ripley', 'Campera y dos buzos', 89990)
  await receive(b1.id, 27, [3.4, 45, 35, 30], 1, 150)

  const b2 = await reservation('bruno@demo.com', 'CHICO', 'CLP', 4)
  await pay(b2.id, 3)
  await purchase(b2.id, 2, 'Mercado Libre Chile', 'Auriculares inalámbricos', 34990)

  // Carla: paquete vencido sin renovar; uno ya entregado; una reserva recién creada.
  const c1 = await reservation('carla@demo.com', 'CHICO', 'ARS', 40)
  await pay(c1.id, 39)
  await purchase(c1.id, 38, 'Lider', 'Juego de sábanas', 24990)
  await receive(c1.id, 33, [1.2, 30, 25, 10], 2, 260)

  const c2 = await reservation('carla@demo.com', 'GRANDE', 'CLP', 55)
  await pay(c2.id, 54)
  await purchase(c2.id, 53, 'Sodimac', 'Silla de escritorio desarmada', 119990)
  const c2pkg = await receive(c2.id, 50, [14, 70, 60, 30], 5, 90)

  await reservation('carla@demo.com', 'MEDIANO', 'ARS', 0.2)

  // Retiros: usan el reloj real para validar fechas futuras.
  setClock(null)
  const future = (days: number) => {
    let d = isoDateInSantiago(new Date(now + days * 86_400_000))
    const hours = api.rawDb.settings.pickupHours
    while (!hours.find((h) => h.weekday === weekdayOf(d))?.enabled) d = isoDateInSantiago(new Date(new Date(d).getTime() + 86_400_000))
    return d
  }
  // Horario válido para ese día (los domingos hay menos franjas): el preferido si existe, si no el primero.
  const slotFor = (date: string, preferred: string) => {
    const slots = api.rawDb.settings.pickupHours.find((h) => h.weekday === weekdayOf(date))?.slots ?? []
    return slots.includes(preferred) ? preferred : slots[0]
  }
  asCustomer('bruno@demo.com')
  const b1b = await api.getReservation(b1.id)
  await api.createPickupRequest({ packageIds: [b1b.pkg!.id], date: future(2), slot: slotFor(future(2), '11:00-12:00'), notes: 'Viajo el fin de semana' })

  // Entrega histórica de Carla (registrada con fechas pasadas).
  setClock(daysAgo(49))
  asCustomer('carla@demo.com')
  const carlaDate = isoDateInSantiago(daysAgo(47))
  const pk = await api.createPickupRequest({ packageIds: [c2pkg.pkg.id], date: carlaDate, slot: slotFor(carlaDate, '16:00-17:00') })
  asAdmin()
  await api.admin.confirmPickup(pk.id, {})
  setClock(daysAgo(46)) // el día siguiente al turno: no es una entrega anticipada
  await api.admin.registerDelivery(pk.id, { receiverName: 'Carla Pérez', receiverDocument: 'DNI 00.000.003' })

  // Ana confirma retiro de su primer paquete.
  setClock(null)
  asCustomer('ana@demo.com')
  const a1b = await api.getReservation(a1.id)
  const pkA = await api.createPickupRequest({ packageIds: [a1b.pkg!.id], date: future(4), slot: slotFor(future(4), '10:00-11:00') })
  asAdmin()
  await api.admin.confirmPickup(pkA.id, {})

  // Paquete que llegó sin registro previo: coincide por seguimiento con la compra de Bruno.
  setClock(daysAgo(1))
  asAdmin()
  const b2b = await api.getReservation(b2.id)
  const unreg = await api.admin.registerUnregistered({
    labelName: 'B. DIAZ',
    sender: 'Mercado Libre Chile',
    trackingNumber: b2b.purchase?.trackingNumber,
    ediproId: 'EDP-20001',
    description: 'Caja chica, etiqueta sin código de reserva',
    weightKg: 0.6,
    lengthCm: 20,
    widthCm: 15,
    heightCm: 10,
    locationId: locs[4].id,
    photoException: 'Foto de ejemplo cargada por la demo',
  })
  const unregRow = api.rawDb.unregistered.find((u) => u.id === unreg.id)!
  unregRow.photoFileId = await api.putSeedFile(admin.id, photoSvg(unreg.code, 300), `${unreg.code}.svg`)
  unregRow.photoException = undefined

  // Marcar como enviadas las notificaciones viejas para que la cola muestre sólo lo reciente.
  const cutoff = new Date(now - 5 * 86_400_000).toISOString()
  api.rawDb.notifications.forEach((n) => {
    if (n.createdAt < cutoff) {
      n.status = 'enviada'
      n.sentAt = n.createdAt
    }
  })
  await api.admin.runExpiryCheck()
  api.actAs(null)
  await api.signOut()
}
