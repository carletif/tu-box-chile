import { useApp } from '../../app/context'
import { Alert } from '../../components/ui'
import { formatMoney } from '../../domain/format'

export function TermsPage() {
  const { settings } = useApp()
  const s = settings
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-extrabold tracking-tight">Términos y condiciones</h1>
      <div className="mt-4">
        <Alert tone="warning" title="Borrador pendiente de revisión legal">
          Este texto es provisional y no constituye un contrato definitivo. Debe ser revisado por un profesional antes de
          publicarse.
        </Alert>
      </div>
      <div className="mt-8 space-y-6 text-slate-700 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-slate-900">
        <section>
          <h2>1. Servicio</h2>
          <p>
            Tu Box Chile ofrece la recepción y el almacenamiento temporal de compras realizadas en tiendas de Chile, para su
            retiro presencial en {s?.contact.commune ?? 'Las Condes'}, {s?.contact.city ?? 'Santiago de Chile'}. No incluye
            compras por cuenta del cliente (personal shopper) ni envíos.
          </p>
        </section>
        <section>
          <h2>2. Tarifas y categorías</h2>
          <p>Las tarifas se cobran por paquete y por cada período de {s?.periodDays ?? 30} días:</p>
          <ul className="mt-2 list-disc pl-6">
            {s?.categories.map((c) => (
              <li key={c.code}>
                {c.name}: {c.description} {formatMoney(c.priceClp, 'CLP')}.
              </li>
            ))}
          </ul>
          <p className="mt-2">
            Se aplica la categoría más pequeña que admita simultáneamente el peso y el volumen del paquete. Las condiciones
            vigentes al momento de reservar se mantienen para esa reserva.
          </p>
        </section>
        <section>
          <h2>3. Límites</h2>
          <p>
            No se admiten paquetes de más de {s?.limits.maxWeightKg ?? 25} kg, con algún lado mayor a{' '}
            {s?.limits.maxSideCm ?? 100} cm o cuya suma de largo, ancho y alto supere {s?.limits.maxSumCm ?? 200} cm. Si
            el paquete recibido corresponde a una categoría mayor que la reservada, la diferencia debe abonarse antes del
            retiro.
          </p>
        </section>
        <section>
          <h2>4. Pagos</h2>
          <p>
            El pago es anticipado, por transferencia bancaria, en pesos chilenos o argentinos. Las tarifas base están en
            CLP; para pagos en ARS se aplica el tipo de cambio informado por Tu Box Chile al generar el pago. Los
            comprobantes se validan manualmente.
          </p>
        </section>
        <section>
          <h2>5. Plazos</h2>
          <p>
            El período de almacenamiento comienza el día en que se recibe el paquete. Puede renovarse por períodos iguales
            hasta un máximo de {s?.maxStorageDays ?? 120} días. Se enviará un aviso previo al vencimiento. El tratamiento de
            paquetes no retirados al cumplirse el plazo máximo debe definirse en la versión final de estos términos.
          </p>
        </section>
        <section>
          <h2>6. Retiro</h2>
          <p>
            El retiro es presencial, previa coordinación de día y horario, sujeto a disponibilidad de agenda. Quien retire
            deberá identificarse. No se entregarán paquetes con saldos pendientes.
          </p>
        </section>
        <section>
          <h2>7. Contenido de los paquetes</h2>
          <p>
            El cliente declara el contenido y el valor de sus compras. Tu Box Chile no abre los paquetes y registra su
            estado exterior con fotografía al recibirlos. Pendiente de definir: artículos prohibidos, responsabilidad y
            seguros.
          </p>
        </section>
        <section>
          <h2>8. Datos personales</h2>
          <p>
            Los datos se usan para prestar el servicio y comunicarnos por WhatsApp o email. Pendiente de revisión según la
            normativa chilena y argentina de protección de datos.
          </p>
        </section>
      </div>
    </article>
  )
}
