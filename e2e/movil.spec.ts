import { expect, test, type Page } from '@playwright/test'

async function noHorizontalOverflow(page: Page, label: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(over, `desborde horizontal en ${label}`).toBeLessThanOrEqual(1)
}

async function login(page: Page, email: string, password: string) {
  await page.goto('/ingresar')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await page.waitForURL(/\/(mi-box|admin)/)
}

test('visualización móvil: páginas públicas, Mi Box y admin sin desbordes', async ({ page }, info) => {
  test.skip(info.project.name !== 'movil', 'Sólo en el perfil móvil')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const url of ['/', '/terminos', '/ingresar', '/registro', '/recuperar']) {
    await page.goto(url)
    await noHorizontalOverflow(page, url)
  }
  // menú móvil
  await page.goto('/')
  await page.getByRole('button', { name: 'Menú' }).click()
  await expect(page.locator('#menu-movil')).toBeVisible()
  // calculadora
  await page.locator('#calculadora').scrollIntoViewIfNeeded()
  await page.getByLabel('Peso (kg)').fill('4')
  await page.getByLabel('Largo (cm)').fill('30')
  await page.getByLabel('Ancho (cm)').fill('20')
  await page.getByLabel('Alto (cm)').fill('20')
  await expect(page.getByTestId('calc-result')).toContainText('Chico')

  await login(page, 'ana@demo.com', 'Demo1234')
  for (const url of ['/mi-box', '/mi-box/reservar', '/mi-box/paquetes', '/mi-box/retiros', '/mi-box/perfil']) {
    await page.goto(url)
    await page.waitForLoadState('networkidle')
    await noHorizontalOverflow(page, url)
  }
  await page.goto('/mi-box')
  await page.getByRole('link', { name: /TBX-/ }).first().click()
  await noHorizontalOverflow(page, 'detalle de reserva')
  await page.getByRole('button', { name: 'Salir' }).click()
  await page.waitForURL(/\/$/)

  await login(page, 'admin@tubox.demo', 'Admin1234')
  for (const url of ['/admin', '/admin/pagos', '/admin/recepcion', '/admin/inventario', '/admin/retiros', '/admin/clientes', '/admin/notificaciones', '/admin/configuracion']) {
    await page.goto(url)
    await page.waitForLoadState('networkidle')
    await noHorizontalOverflow(page, url)
  }
  expect(errors).toEqual([])
})
