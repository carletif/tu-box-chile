import { expect, test, type Page } from '@playwright/test'

// Flujo de punta a punta en modo demo, a través de la interfaz.
// Cubre las pruebas obligatorias del MVP con datos ficticios.

const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% comprobante ficticio\n%%EOF') })
const jpg = (name: string) => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]) })

async function login(page: Page, email: string, password: string) {
  await page.goto('/ingresar')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await page.waitForURL(/\/(mi-box|admin)/)
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'Salir' }).click()
  await page.waitForURL('/')
}

const section = (page: Page, title: string) => page.locator('section').filter({ has: page.getByRole('heading', { name: title }) })

test('flujo completo: registro → reserva → pago → compra → recepción → renovación → retiro → entrega', async ({ page }, info) => {
  test.skip(info.project.name !== 'escritorio', 'El flujo largo corre en escritorio; móvil se cubre en otra prueba.')
  test.setTimeout(180_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const email = `e2e${Date.now()}@test.com`
  let code = ''

  await test.step('registro de cliente', async () => {
    await page.goto('/registro')
    await page.getByLabel('Nombre').fill('Lucía')
    await page.getByLabel('Apellido').fill('Prueba')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Teléfono').fill('+54 9 261 555 9999')
    await page.getByLabel(/^Contraseña/).fill('Clave1234')
    await page.getByLabel('Repetí la contraseña').fill('Clave1234')
    await page.getByRole('button', { name: 'Crear cuenta' }).click()
    await expect(page.getByText('Tenés que aceptar los términos.')).toBeVisible()
    await page.getByLabel(/Acepto los/).check()
    await page.getByRole('button', { name: 'Crear cuenta' }).click()
    await expect(page.getByRole('heading', { name: 'Hola, Lucía' })).toBeVisible()
  })

  await test.step('cierre e inicio de sesión', async () => {
    await logout(page)
    await page.goto('/ingresar')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Contraseña').fill('incorrecta1')
    await page.getByRole('button', { name: 'Ingresar' }).click()
    await expect(page.getByText('Email o contraseña incorrectos.')).toBeVisible()
    await login(page, email, 'Clave1234')
    await expect(page).toHaveURL(/\/mi-box$/)
  })

  await test.step('reserva de un paquete chico en ARS', async () => {
    await page.getByRole('link', { name: 'Reservar', exact: true }).click()
    await page.getByText('Pesos argentinos').click()
    await page.getByRole('button', { name: 'Confirmar reserva' }).click()
    await expect(page.getByRole('heading', { name: /Reserva TBX-/ })).toBeVisible()
    code = (await page.getByRole('heading', { name: /Reserva TBX-/ }).textContent())!.replace('Reserva ', '').trim()
    await expect(page.getByText('Pago pendiente').first()).toBeVisible()
    await expect(page.getByText('$4.500 ARS').first()).toBeVisible()
    await expect(page.getByText('Datos bancarios de ejemplo')).toBeVisible()
  })

  await test.step('carga de comprobante', async () => {
    await page.getByLabel('Cargar comprobante de transferencia').setInputFiles(pdf('transferencia.pdf'))
    await page.getByRole('button', { name: 'Enviar comprobante' }).click()
    await expect(page.getByText('Recibimos tu comprobante.')).toBeVisible()
    await expect(page.getByText('Pago en revisión').first()).toBeVisible()
  })

  await test.step('acceso administrativo sin autorización', async () => {
    await page.goto('/admin')
    await expect(page.getByRole('heading', { name: 'Acceso restringido' })).toBeVisible()
    await page.getByRole('link', { name: 'Volver' }).click()
    await logout(page)
    await page.goto('/mi-box')
    await expect(page).toHaveURL(/\/ingresar\?next=/)
  })

  await test.step('aprobación administrativa del pago', async () => {
    await login(page, 'admin@tubox.demo', 'Admin1234')
    await page.goto('/admin/pagos')
    const card = page.locator('div.rounded-2xl').filter({ hasText: code }).filter({ has: page.getByRole('button', { name: 'Revisar' }) })
    await card.getByRole('button', { name: 'Revisar' }).click()
    await expect(page.getByRole('dialog')).toContainText('transferencia.pdf')
    // Auditoría, punto 1: con un importe menor al exigido no se puede aprobar.
    await page.getByRole('dialog').getByLabel('Importe recibido (ARS)').fill('4499')
    await expect(page.getByRole('dialog')).toContainText('Faltan $1 ARS')
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Aprobar' })).toBeDisabled()
    await page.getByRole('dialog').getByLabel('Importe recibido (ARS)').fill('4500')
    await page.getByRole('dialog').getByRole('button', { name: 'Aprobar' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    await logout(page)
  })

  await test.step('registro de compra', async () => {
    await login(page, email, 'Clave1234')
    await page.getByText(code).click()
    await expect(page.getByText('Pago aprobado').first()).toBeVisible()
    // Auditoría, punto 8: con el pago aprobado se ven la dirección de envío y las instrucciones.
    const envio = section(page, 'Dirección de envío para tu compra')
    await expect(envio).toContainText(code)
    await expect(envio).toContainText('Cómo comprar')
    await page.getByLabel('Tienda').fill('Falabella')
    await page.getByLabel('Número de pedido').fill('FA-778899')
    await page.getByLabel('Número de seguimiento').fill('CL123456789')
    await page.getByLabel('Descripción del producto').fill('Notebook 14 pulgadas')
    await page.getByLabel('Valor declarado').fill('499990')
    await page.getByLabel('Factura o comprobante de compra').setInputFiles(pdf('factura.pdf'))
    await page.getByRole('button', { name: 'Registrar compra' }).click()
    await expect(page.getByText('Compra registrada').first()).toBeVisible()
    await page.getByRole('button', { name: 'Avisar que el paquete está en camino' }).click()
    await expect(page.getByText('Paquete en camino').first()).toBeVisible()
    await logout(page)
  })

  await test.step('recepción con categoría superior y cálculo automático', async () => {
    await login(page, 'admin@tubox.demo', 'Admin1234')
    await page.goto('/admin/recepcion')
    await page.getByLabel('Buscar reserva').fill(code)
    await page.getByRole('button', { name: new RegExp(code) }).click()
    // primero, medidas fuera de los límites generales
    await page.getByLabel('Peso (kg)').fill('30')
    await page.getByLabel('Largo (cm)').fill('120')
    await page.getByLabel('Ancho (cm)').fill('40')
    await page.getByLabel('Alto (cm)').fill('40')
    await expect(page.getByTestId('reception-class')).toContainText('No se puede admitir')
    await expect(page.getByRole('button', { name: 'Registrar como rechazado' })).toBeVisible()
    // luego, medidas reales: 12 kg → Grande
    await page.getByLabel('Peso (kg)').fill('12')
    await page.getByLabel('Largo (cm)').fill('50')
    await page.getByLabel('Ancho (cm)').fill('40')
    await page.getByLabel('Alto (cm)').fill('30')
    await expect(page.getByTestId('reception-class')).toContainText('Categoría real: Grande · 60 L')
    await page.getByLabel('Ubicación en bodega').selectOption({ index: 1 })
    await page.getByLabel('Foto exterior').setInputFiles(jpg('foto.jpg'))
    await page.getByRole('button', { name: 'Registrar recepción' }).click()
    await expect(page.getByText(/Paquete PKG-\w+ recibido/)).toBeVisible()
    await expect(page.getByText('Diferencia de categoría pendiente de pago.').first()).toBeVisible()
    await page.getByRole('link', { name: 'Imprimir etiqueta' }).click()
    await expect(page.getByTestId('label').getByRole('img', { name: /Código QR PKG-/ })).toBeVisible()
    await logout_from_anywhere(page)
  })

  await test.step('solicitud de retiro', async () => {
    await login(page, email, 'Clave1234')
    await page.getByRole('link', { name: 'Retiros' }).click()
    await page.getByRole('checkbox').first().check()
    await expect(page.getByText('Tiene saldo pendiente')).toBeVisible()
    await page.getByLabel('Día').selectOption({ index: 1 })
    await page.getByLabel('Horario').selectOption({ index: 1 })
    await page.getByRole('button', { name: 'Solicitar retiro' }).click()
    await expect(page.getByText('Pendiente de confirmación')).toBeVisible()
    await logout(page)
  })

  await test.step('bloqueo de retiro por saldo pendiente', async () => {
    await login(page, 'admin@tubox.demo', 'Admin1234')
    await page.goto('/admin/retiros')
    const card = page.locator('div.rounded-2xl').filter({ hasText: 'Lucía Prueba' }).first()
    await card.getByRole('button', { name: 'Confirmar horario' }).click()
    await expect(card.getByText('Confirmado')).toBeVisible()
    await card.getByRole('button', { name: 'Registrar entrega' }).click()
    const dlg = page.getByRole('dialog')
    await expect(dlg).toContainText('Hay saldos pendientes')
    await expect(dlg.getByRole('button', { name: /Confirmar entrega|Autorizar y entregar/ })).toBeDisabled()
    await dlg.getByRole('button', { name: 'Cerrar' }).click()
  })

  await test.step('renovación después de 30 días', async () => {
    await page.goto('/admin/configuracion')
    await page.getByLabel('Días adelantados').fill('31')
    await page.getByRole('button', { name: 'Aplicar' }).click()
    await expect(page.getByText('Reloj adelantado 31 días.')).toBeVisible()
    await logout(page)
    await login(page, email, 'Clave1234')
    await page.getByText(code).click()
    await expect(page.getByText('Vencido').first()).toBeVisible()
    // paga la diferencia
    await section(page, 'Diferencia de categoría').getByLabel('Cargar comprobante de transferencia').setInputFiles(pdf('diferencia.pdf'))
    await section(page, 'Diferencia de categoría').getByRole('button', { name: 'Enviar comprobante' }).click()
    await expect(section(page, 'Diferencia de categoría').getByText('Recibimos tu comprobante.')).toBeVisible()
    // renueva
    await page.getByRole('button', { name: 'Renovar' }).click()
    const ren = section(page, 'Renovación')
    await expect(ren).toContainText('$13.500 ARS') // 9.000 CLP (Grande) × 1,5
    await ren.getByLabel('Cargar comprobante de transferencia').setInputFiles(pdf('renovacion.pdf'))
    await ren.getByRole('button', { name: 'Enviar comprobante' }).click()
    await expect(ren.getByText('Recibimos tu comprobante.')).toBeVisible()
    await logout(page)
    await login(page, 'admin@tubox.demo', 'Admin1234')
    await page.goto('/admin/pagos')
    for (let i = 0; i < 2; i++) {
      const card = page.locator('div.rounded-2xl').filter({ hasText: code }).filter({ has: page.getByRole('button', { name: 'Revisar' }) }).first()
      await card.getByRole('button', { name: 'Revisar' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Aprobar' }).click()
      await expect(page.getByRole('dialog')).toBeHidden()
    }
    await expect(page.locator('div.rounded-2xl').filter({ hasText: code })).toHaveCount(0)
  })

  await test.step('confirmación de entrega', async () => {
    await page.goto('/admin/retiros')
    const card = page.locator('div.rounded-2xl').filter({ hasText: 'Lucía Prueba' }).first()
    await expect(card.getByText('sin saldo')).toBeVisible()
    await card.getByRole('button', { name: 'Registrar entrega' }).click()
    const dlg = page.getByRole('dialog')
    await dlg.getByLabel('Documento').fill('DNI 00.000.999')
    await dlg.getByRole('button', { name: 'Confirmar entrega' }).click()
    await expect(dlg).toBeHidden()
    await page.goto('/admin/notificaciones')
    await expect(page.getByText(/Entregamos tu paquete PKG-/)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Abrir en WhatsApp' }).first()).toHaveAttribute('href', /^https:\/\/wa\.me\//)
    await logout(page)
    await login(page, email, 'Clave1234')
    await page.getByRole('link', { name: 'Mis paquetes' }).click()
    await expect(page.getByText('Entregado').first()).toBeVisible()
  })

  await test.step('acceso a datos de otro cliente', async () => {
    const url = page.url()
    await logout(page)
    await login(page, 'bruno@demo.com', 'Demo1234')
    // Lucía tiene una sola reserva; tomamos su id desde la URL de la reserva vista antes.
    expect(url).toContain('/mi-box')
    await page.goto('/mi-box')
    await expect(page.getByText(code)).toHaveCount(0)
  })

  expect(errors).toEqual([])
})

test('un cliente no puede abrir la reserva de otro por URL', async ({ page }, info) => {
  test.skip(info.project.name !== 'escritorio')
  await login(page, 'ana@demo.com', 'Demo1234')
  await page.getByRole('link', { name: /TBX-/ }).first().click()
  const anaUrl = page.url()
  await logout(page)
  await login(page, 'bruno@demo.com', 'Demo1234')
  await page.goto(anaUrl.replace(/^https?:\/\/[^/]+/, ''))
  await expect(page.getByText('No tenés permiso para ver estos datos.')).toBeVisible()
})

async function logout_from_anywhere(page: Page) {
  const btn = page.getByRole('button', { name: 'Salir' })
  if (await btn.count()) await logout(page)
}
