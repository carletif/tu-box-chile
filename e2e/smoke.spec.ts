import { expect, test } from '@playwright/test'

test('la página pública carga sin errores', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Comprá en Chile')
  await expect(page.locator('#tarifas')).toContainText('$3.000 CLP')
  expect(errors).toEqual([])
})
