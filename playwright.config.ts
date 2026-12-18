import { defineConfig, devices } from '@playwright/test'

// Usa el Chrome instalado en el sistema (CHROME_PATH) o el canal "chrome" si existe.
const executablePath = process.env.CHROME_PATH ?? (process.platform === 'linux' ? '/usr/bin/google-chrome' : undefined)

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    launchOptions: { executablePath, args: ['--no-sandbox'] },
    locale: 'es-AR',
    timezoneId: 'America/Santiago',
  },
  webServer: {
    command: 'npx vite build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'escritorio', use: { ...devices['Desktop Chrome'], executablePath } as never },
    { name: 'movil', use: { ...devices['Pixel 7'], executablePath } as never },
  ],
})
