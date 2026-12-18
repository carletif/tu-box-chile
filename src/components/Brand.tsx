import { Link } from 'react-router-dom'
import { whatsappLink } from '../domain/notifications'
import { cx } from './ui'

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={cx('h-9 w-9', className)} aria-hidden>
      <rect width="40" height="40" rx="11" className="fill-brand-700" />
      <path d="M10 15.5 20 10l10 5.5v11L20 32l-10-5.5z" fill="none" stroke="white" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M10 15.5 20 21l10-5.5M20 21v11" fill="none" stroke="white" strokeWidth="2.4" strokeLinejoin="round" />
      <circle cx="31" cy="10" r="4" className="fill-accent-500" />
    </svg>
  )
}

export function Logo({ to = '/', light }: { to?: string; light?: boolean }) {
  return (
    <Link to={to} className="flex items-center gap-2.5" aria-label="Tu Box Chile, inicio">
      <LogoMark />
      <span className={cx('text-lg font-extrabold leading-none tracking-tight', light ? 'text-white' : 'text-brand-900')}>
        Tu Box <span className="text-accent-500">Chile</span>
      </span>
    </Link>
  )
}

export function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cx('h-5 w-5', className)} fill="currentColor" aria-hidden>
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
    </svg>
  )
}

export function WhatsAppFloating({ phone }: { phone: string }) {
  return (
    <a
      href={whatsappLink(phone, 'Hola! Quiero consultar por el servicio de Tu Box Chile.')}
      target="_blank"
      rel="noopener noreferrer"
      className="no-print fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full bg-[#1f9d55] px-4 py-3 font-semibold text-white shadow-lg hover:bg-[#188046]"
    >
      <WhatsAppIcon />
      <span className="hidden sm:inline">Escribinos</span>
      <span className="sr-only sm:hidden">Escribinos por WhatsApp</span>
    </a>
  )
}
