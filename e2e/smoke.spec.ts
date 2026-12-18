import { expect, test } from '@playwright/test'

test('la página pública carga sin errores', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Comprá en Chile')
  // Auditoría, punto 9: el mensaje apunta a toda la Argentina, no sólo a Mendoza.
  await expect(page.getByText('Para quienes viajan de Argentina a Chile')).toBeVisible()
  await expect(page.getByText('Para quienes viajan de Mendoza a Santiago')).toHaveCount(0)
  await expect(page.locator('#tarifas')).toContainText('$3.000 CLP')
  expect(errors).toEqual([])
})
