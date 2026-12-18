import type { PickupHours, ServiceCategory, Settings } from './types'

export const DEFAULT_CATEGORIES: ServiceCategory[] = [
  {
    code: 'CHICO',
    name: 'Chico',
    maxLiters: 20,
    maxWeightKg: 5,
    priceClp: 3000,
    sortOrder: 1,
    description: 'Hasta 20 litros y 5 kg. Ideal para ropa, calzado o electrónica chica.',
  },
  {
    code: 'MEDIANO',
    name: 'Mediano',
    maxLiters: 80,
    maxWeightKg: 10,
    priceClp: 6000,
    sortOrder: 2,
    description: 'Hasta 80 litros y 10 kg. Para cajas medianas o varias compras juntas.',
  },
  {
    code: 'GRANDE',
    name: 'Grande',
    maxLiters: null,
    maxWeightKg: 25,
    priceClp: 9000,
    sortOrder: 3,
    description: 'Más de 80 litros o más de 10 kg, hasta 25 kg.',
  },
]

const SLOTS = ['10:00-11:00', '11:00-12:00', '12:00-13:00', '15:00-16:00', '16:00-17:00', '17:00-18:00']

export const DEFAULT_PICKUP_HOURS: PickupHours[] = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday,
  enabled: true,
  slots: weekday === 0 ? ['11:00-12:00', '12:00-13:00'] : SLOTS,
}))

export function defaultSettings(now = new Date()): Settings {
  return {
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    limits: { maxWeightKg: 25, maxSideCm: 100, maxSumCm: 200 },
    periodDays: 30,
    maxStorageDays: 120,
    arsPerClp: 1.5,
    arsRateUpdatedAt: now.toISOString(),
    bankAccounts: [
      {
        currency: 'CLP',
        bankName: 'Banco de ejemplo (Chile)',
        accountHolder: 'Tu Box Chile SpA (dato de prueba)',
        accountType: 'Cuenta corriente',
        accountNumber: '00-000-00000-00',
        taxId: 'RUT 00.000.000-0',
        email: 'pagos@ejemplo.cl',
        isPlaceholder: true,
      },
      {
        currency: 'ARS',
        bankName: 'Banco de ejemplo (Argentina)',
        accountHolder: 'Titular de prueba',
        accountType: 'Caja de ahorro en pesos',
        accountNumber: 'CBU 0000000000000000000000',
        taxId: 'CUIT 00-00000000-0',
        alias: 'TUBOX.EJEMPLO.ARS',
        isPlaceholder: true,
      },
    ],
    pickupHours: DEFAULT_PICKUP_HOURS.map((h) => ({ ...h, slots: [...h.slots] })),
    expiryNoticeDays: 5,
    warehouseCapacityLiters: 6000,
    contact: {
      whatsapp: '56900000000',
      email: 'hola@ejemplo.cl',
      addressLine: 'Dirección exacta a confirmar al coordinar el retiro',
      commune: 'Las Condes',
      city: 'Santiago de Chile',
      mapsNote: 'Te enviamos la dirección exacta por WhatsApp al confirmar el retiro.',
    },
  }
}
