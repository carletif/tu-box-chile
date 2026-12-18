import { expect, test, type Page } from '@playwright/test'

// Correcciones de la auditoría independiente, a través de la interfaz (modo demo, datos ficticios).

async function login(page: Page, email: string, password: string) {
  await page.goto('/ingresar')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await page.waitForURL(/\/(mi-box|admin)/)
}

test('paquete sin registro previo: coincidencia por seguimiento y asignación', async ({ page }, info) => {
  test.skip(info.project.name !== 'escritorio')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await login(page, 'admin@tubox.demo', 'Admin1234')
  await page.goto('/admin/recepcion')
  await page.getByRole('link', { name: /Paquetes sin registro/ }).click()
  await expect(page.getByRole('heading', { name: 'Paquetes sin registro previo' })).toBeVisible()
  const card = page.locator('div.rounded-2xl').filter({ hasText: 'B. DIAZ' })
  await expect(card).toContainText('Posible coincidencia')
  await card.getByRole('button', { name: 'Asignar a una reserva' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.locator('label').filter({ hasText: 'Coincide: mismo seguimiento' }).click()
  await dlg.getByRole('button', { name: 'Asignar e ingresar' }).click()
  await expect(page).toHaveURL(/\/admin\/reservas\//)
  await expect(page.getByText('EDP-20001')).toBeVisible()
  await page.goto('/admin/sin-registro')
  await expect(page.getByText('No hay paquetes sin registro pendientes')).toBeVisible()
  expect(errors).toEqual([])
})

test('recepción: sin foto ni ubicación no se puede admitir; la excepción se justifica', async ({ page }, info) => {
  test.skip(info.project.name !== 'escritorio')
  await login(page, 'admin@tubox.demo', 'Admin1234')
  await page.goto('/admin/recepcion')
  await page.getByRole('button', { name: /TBX-/ }).first().click()
  await page.getByLabel('Peso (kg)').fill('1')
  await page.getByLabel('Largo (cm)').fill('20')
  await page.getByLabel('Ancho (cm)').fill('20')
  await page.getByLabel('Alto (cm)').fill('20')
  const submit = page.getByRole('button', { name: 'Registrar recepción' })
  await expect(page.getByText(/falta la foto exterior y la ubicación/)).toBeVisible()
  await expect(submit).toBeDisabled()
  await page.getByLabel('Motivo para no cargar foto').fill('Cámara sin batería, se carga mañana')
  await page.getByLabel('Motivo para no asignar ubicación').fill('Queda en mostrador hasta liberar estante')
  await expect(submit).toBeEnabled()
})

test('entrega anticipada: exige la autorización con motivo', async ({ page }, info) => {
  test.skip(info.project.name !== 'escritorio')
  await login(page, 'admin@tubox.demo', 'Admin1234')
  await page.goto('/admin/retiros')
  const card = page.locator('div.rounded-2xl').filter({ hasText: 'Ana García' }).filter({ has: page.getByRole('button', { name: 'Registrar entrega' }) }).first()
  await card.getByRole('button', { name: 'Registrar entrega' }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg).toContainText('Entrega anticipada')
  await dlg.getByLabel('Documento').fill('DNI 00.000.001')
  const btn = dlg.getByRole('button', { name: 'Autorizar y entregar' })
  await expect(btn).toBeDisabled()
  await dlg.getByLabel(/Autorización de entrega anticipada/).fill('Adelanta el viaje; autoriza la encargada')
  await expect(btn).toBeEnabled()
})
