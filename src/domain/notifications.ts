import type { NotificationType } from './types'

export interface TemplateVars {
  nombre: string
  reserva?: string
  paquete?: string
  importe?: string
  fecha?: string
  dias?: number
  motivo?: string
  categoria?: string
  horario?: string
  direccion?: string
}

export const NOTIFICATION_LABEL: Record<NotificationType, string> = {
  pago_aprobado: 'Pago aprobado',
  pago_rechazado: 'Pago rechazado',
  paquete_recibido: 'Paquete recibido',
  paquete_rechazado: 'Paquete no admitido',
  diferencia_categoria: 'Diferencia de categoría',
  proximo_vencimiento: 'Próximo vencimiento',
  renovacion_pendiente: 'Renovación pendiente',
  retiro_confirmado: 'Retiro confirmado',
  retiro_rechazado: 'Retiro no disponible',
  paquete_entregado: 'Paquete entregado',
}

/** Plantillas para envío manual por WhatsApp Business. */
export function renderTemplate(type: NotificationType, v: TemplateVars): string {
  const hola = `Hola ${v.nombre}! Te escribimos de Tu Box Chile.`
  switch (type) {
    case 'pago_aprobado':
      return `${hola} Aprobamos tu pago de ${v.importe} para la reserva ${v.reserva}. Ya podés registrar tu compra en Mi Box.`
    case 'pago_rechazado':
      return `${hola} No pudimos validar el comprobante de la reserva ${v.reserva}. Motivo: ${v.motivo ?? 'sin detalle'}. Podés cargar un nuevo comprobante desde Mi Box.`
    case 'paquete_recibido':
      return `${hola} Recibimos tu paquete ${v.paquete} (reserva ${v.reserva}). Queda guardado hasta el ${v.fecha}. Podés ver la foto en Mi Box.`
    case 'paquete_rechazado':
      return `${hola} El paquete de la reserva ${v.reserva} no pudo ser admitido: ${v.motivo}. Contactanos para coordinar.`
    case 'diferencia_categoria':
      return `${hola} Tu paquete ${v.paquete} corresponde a la categoría ${v.categoria}. Hay una diferencia de ${v.importe} que tenés que abonar antes del retiro.`
    case 'proximo_vencimiento':
      return `${hola} El almacenamiento de tu paquete ${v.paquete} vence el ${v.fecha} (faltan ${v.dias} días). Podés renovar 30 días más o coordinar el retiro desde Mi Box.`
    case 'renovacion_pendiente':
      return `${hola} El período de tu paquete ${v.paquete} venció. Para mantenerlo guardado, aboná la renovación de ${v.importe} desde Mi Box.`
    case 'retiro_confirmado':
      return `${hola} Confirmamos tu retiro para el ${v.fecha}, ${v.horario}, en ${v.direccion}. Traé tu documento de identidad.`
    case 'retiro_rechazado':
      return `${hola} No tenemos disponibilidad para el retiro que pediste. ${v.motivo ?? ''} Elegí otro horario desde Mi Box.`
    case 'paquete_entregado':
      return `${hola} Entregamos tu paquete ${v.paquete}. ¡Gracias por elegirnos y buen viaje!`
  }
}

/** Enlace wa.me con el texto precargado (el envío lo hace una persona manualmente). */
export function whatsappLink(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, '')
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}
