import { useApp } from '../../app/context'
import { WhatsAppIcon } from '../../components/Brand'
import { Calculator } from '../../components/Calculator'
import { buttonClass, LinkButton, Loading } from '../../components/ui'
import { formatMoney } from '../../domain/format'
import { whatsappLink } from '../../domain/notifications'
import { convertFromClp } from '../../domain/pricing'

const STEPS = [
  { t: 'Reservá tu lugar', d: 'Creá tu cuenta en Mi Box, elegí el tamaño de tu paquete y pagá por transferencia en pesos chilenos o argentinos.' },
  { t: 'Comprá en Chile', d: 'Hacé tu compra online y usá nuestra dirección en Las Condes como destino. Registrá el pedido en Mi Box.' },
  { t: 'Lo recibimos y guardamos', d: 'Cuando llega, lo pesamos, medimos y fotografiamos. Ves la foto y la fecha de vencimiento desde Mi Box.' },
  { t: 'Retirá en Santiago', d: 'Cuando viajes, pedí un turno de retiro. Atendemos los siete días de la semana con coordinación previa.' },
]

const FAQ = [
  ['¿Cuánto tiempo guardan mi paquete?', 'Cada período es de 30 días y empieza a correr el día que recibimos el paquete. Podés renovar por períodos de 30 días hasta un máximo de 120 días.'],
  ['¿Cómo pago?', 'Por transferencia bancaria anticipada, en pesos chilenos (CLP) o argentinos (ARS). Las tarifas están en CLP y, si pagás en ARS, usamos el tipo de cambio publicado en Mi Box al momento de reservar. Subís el comprobante y lo validamos manualmente.'],
  ['¿Qué pasa si mi paquete es más grande de lo que reservé?', 'Al recibirlo lo medimos y pesamos. Si corresponde a una categoría mayor, vas a ver la diferencia en Mi Box y tenés que abonarla antes del retiro.'],
  ['¿Hay paquetes que no reciben?', 'No recibimos paquetes de más de 25 kg, con algún lado de más de 100 cm o cuya suma de largo, ancho y alto supere los 200 cm.'],
  ['¿Dónde y cuándo retiro?', 'En Las Condes, Santiago. Pedís el día y horario desde Mi Box y te confirmamos la disponibilidad. Te pasamos la dirección exacta al confirmar.'],
  ['¿Qué pasa si se vence el plazo?', 'Te avisamos antes del vencimiento por WhatsApp. Si se vence, tenés que abonar la renovación para poder retirar.'],
  ['¿Hacen compras por mí o envían a Argentina?', 'Por ahora no. Nos dedicamos a recibir y guardar tus compras hasta que las retirás personalmente en Santiago.'],
]

export function Landing() {
  const { settings, user } = useApp()
  if (!settings) return <Loading />
  const ctaTo = user ? (user.role === 'admin' ? '/admin' : '/mi-box/reservar') : '/registro'
  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-brand-900 text-white">
        <div aria-hidden className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-700/60 blur-3xl" />
        <div aria-hidden className="absolute -bottom-32 left-10 h-72 w-72 rounded-full bg-accent-500/20 blur-3xl" />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:py-24 md:grid-cols-[1.2fr_1fr] md:items-center">
          <div>
            <p className="inline-flex rounded-full bg-white/10 px-3 py-1 text-sm font-medium text-brand-100 ring-1 ring-white/20">
              Para quienes viajan de Mendoza a Santiago
            </p>
            <h1 className="mt-5 text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
              Comprá en Chile.
              <br />
              <span className="text-accent-400">Nosotros guardamos tu pedido.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-brand-100">
              Recibimos tus compras online de tiendas chilenas en Las Condes y las guardamos de forma segura hasta que viajes a
              retirarlas.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <LinkButton to={ctaTo} variant="accent" size="lg">
                Reservá tu lugar
              </LinkButton>
              <a href="#tarifas" className={buttonClass('secondary', 'lg')}>
                Ver tarifas
              </a>
            </div>
          </div>
          <div className="rounded-3xl bg-white/5 p-6 ring-1 ring-white/15">
            <ul className="space-y-4">
              {[
                ['Desde ' + formatMoney(settings.categories[0].priceClp, 'CLP'), 'por paquete cada 30 días'],
                ['Pagás en CLP o ARS', 'por transferencia bancaria'],
                ['Foto de tu paquete', 'apenas lo recibimos'],
                ['Retiro los 7 días', 'con turno previo en Las Condes'],
              ].map(([a, b]) => (
                <li key={a} className="flex items-start gap-3">
                  <span aria-hidden className="mt-1 flex h-6 w-6 flex-none items-center justify-center rounded-full bg-accent-500 text-sm font-bold">
                    ✓
                  </span>
                  <span>
                    <span className="block font-semibold">{a}</span>
                    <span className="text-sm text-brand-200">{b}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Servicio */}
      <section className="mx-auto max-w-6xl px-4 py-16">
        <div className="grid gap-6 md:grid-cols-3">
          {[
            ['Recepción', 'Usá nuestra dirección en Santiago para tus compras en tiendas online chilenas.'],
            ['Almacenamiento', 'Tu paquete queda identificado con un código único, ubicado en bodega y con registro de cada movimiento.'],
            ['Retiro coordinado', 'Elegís el día y horario. Confirmamos la agenda y te esperamos con tu paquete listo.'],
          ].map(([t, d]) => (
            <div key={t} className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
              <h2 className="text-lg font-bold text-brand-900">{t}</h2>
              <p className="mt-2 text-slate-600">{d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Cómo funciona */}
      <section id="como-funciona" className="scroll-mt-20 bg-white py-16">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">Cómo funciona</h2>
          <p className="mt-2 text-slate-600">Cuatro pasos, todo desde tu celular.</p>
          <ol className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.t} className="relative rounded-2xl bg-slate-50 p-6 ring-1 ring-slate-200">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-700 text-lg font-bold text-white">{i + 1}</span>
                <h3 className="mt-4 font-bold text-slate-900">{s.t}</h3>
                <p className="mt-2 text-sm text-slate-600">{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Tarifas */}
      <section id="tarifas" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16">
        <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">Tarifas</h2>
        <p className="mt-2 text-slate-600">Por paquete y por cada período de 30 días. Aplicamos la categoría más chica que admita el peso y el volumen.</p>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {settings.categories.map((c, i) => (
            <div
              key={c.code}
              className={
                i === 1
                  ? 'relative rounded-3xl bg-brand-800 p-7 text-white shadow-lg ring-2 ring-brand-800'
                  : 'rounded-3xl bg-white p-7 shadow-sm ring-1 ring-slate-200'
              }
            >
              <h3 className="text-lg font-bold">{c.name}</h3>
              <p className={i === 1 ? 'mt-1 text-sm text-brand-100' : 'mt-1 text-sm text-slate-500'}>
                {c.maxLiters ? `Hasta ${c.maxLiters} litros` : `Más de ${settings.categories[i - 1]?.maxLiters ?? 80} litros`} ·{' '}
                {c.maxLiters ? `hasta ${c.maxWeightKg} kg` : `hasta ${c.maxWeightKg} kg`}
              </p>
              <p className="mt-6 text-4xl font-extrabold">{formatMoney(c.priceClp, 'CLP')}</p>
              <p className={i === 1 ? 'text-sm text-brand-100' : 'text-sm text-slate-500'}>
                ≈ {formatMoney(convertFromClp(c.priceClp, 'ARS', settings.arsPerClp), 'ARS')} · cada 30 días
              </p>
              <p className={i === 1 ? 'mt-5 text-sm text-brand-50' : 'mt-5 text-sm text-slate-600'}>{c.description}</p>
              <LinkButton to={ctaTo} variant={i === 1 ? 'accent' : 'secondary'} block className="mt-6">
                Reservá {c.name.toLowerCase()}
              </LinkButton>
            </div>
          ))}
        </div>
        <ul className="mt-8 grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
          <li>• Peso máximo: {settings.limits.maxWeightKg} kg por paquete.</li>
          <li>• Ningún lado puede superar {settings.limits.maxSideCm} cm.</li>
          <li>• Largo + ancho + alto: máximo {settings.limits.maxSumCm} cm.</li>
          <li>• Almacenamiento máximo: {settings.maxStorageDays} días.</li>
          <li>• Si el paquete supera la categoría reservada, se cobra la diferencia antes del retiro.</li>
          <li>• Valores en ARS de referencia: tipo de cambio fijado por Tu Box Chile.</li>
        </ul>
      </section>

      {/* Calculadora */}
      <section id="calculadora" className="scroll-mt-20 bg-white py-16">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">Calculá tu categoría</h2>
          <p className="mt-2 mb-8 text-slate-600">Usá las medidas de la caja en la que te van a enviar la compra.</p>
          <Calculator settings={settings} />
        </div>
      </section>

      {/* FAQ */}
      <section id="preguntas" className="mx-auto max-w-3xl scroll-mt-20 px-4 py-16">
        <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">Preguntas frecuentes</h2>
        <div className="mt-8 divide-y divide-slate-200 rounded-2xl bg-white ring-1 ring-slate-200">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-slate-900">
                {q}
                <span aria-hidden className="text-brand-600 transition group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-3 text-slate-600">{a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-6xl px-4 pb-20">
        <div className="flex flex-col items-start gap-6 rounded-3xl bg-accent-500 p-8 text-white sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl font-extrabold">¿Tenés dudas antes de comprar?</h2>
            <p className="mt-1 text-accent-50">Escribinos por WhatsApp y te ayudamos a elegir la categoría.</p>
          </div>
          <a
            href={whatsappLink(settings.contact.whatsapp, 'Hola! Tengo una consulta sobre Tu Box Chile.')}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 font-semibold text-accent-700 hover:bg-accent-50"
          >
            <WhatsAppIcon /> Consultar por WhatsApp
          </a>
        </div>
      </section>
    </>
  )
}
