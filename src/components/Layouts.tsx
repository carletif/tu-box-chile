import { useState, type ReactNode } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../app/context'
import type { Role } from '../domain/types'
import { Logo, WhatsAppFloating } from './Brand'
import { Badge, buttonClass, cx, Loading } from './ui'

function DemoBanner() {
  const { api } = useApp()
  useLocation() // se vuelve a dibujar al navegar (p. ej. después de adelantar el reloj)
  if (api.mode !== 'demo') return null
  const offset = api.admin.getClockOffsetDays?.() ?? 0
  return (
    <div className="no-print bg-amber-100 px-4 py-1.5 text-center text-xs font-medium text-amber-900">
      Modo demostración: datos ficticios guardados sólo en este navegador. No se realizan pagos ni envíos reales.
      {offset > 0 && <strong> Reloj adelantado {offset} días.</strong>}
    </div>
  )
}

export function PublicLayout() {
  const { user, settings } = useApp()
  const [open, setOpen] = useState(false)
  const nav = [
    ['/#como-funciona', 'Cómo funciona'],
    ['/#tarifas', 'Tarifas'],
    ['/#calculadora', 'Calculadora'],
    ['/#preguntas', 'Preguntas'],
  ]
  return (
    <div className="flex min-h-screen flex-col">
      <DemoBanner />
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Logo />
          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-700 md:flex" aria-label="Principal">
            {nav.map(([to, label]) => (
              <a key={to} href={to} className="hover:text-brand-700">
                {label}
              </a>
            ))}
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            {user ? (
              <Link to={user.role === 'admin' ? '/admin' : '/mi-box'} className={buttonClass('primary', 'sm')}>
                {user.role === 'admin' ? 'Panel admin' : 'Ir a Mi Box'}
              </Link>
            ) : (
              <>
                <Link to="/ingresar" className={buttonClass('ghost', 'sm')}>
                  Ingresar
                </Link>
                <Link to="/registro" className={buttonClass('accent', 'sm')}>
                  Crear cuenta
                </Link>
              </>
            )}
          </div>
          <button
            className="rounded-lg p-2 text-slate-700 md:hidden"
            aria-expanded={open}
            aria-controls="menu-movil"
            onClick={() => setOpen((o) => !o)}
          >
            <span className="sr-only">Menú</span>
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
        {open && (
          <div id="menu-movil" className="border-t border-slate-200 px-4 pb-4 md:hidden">
            <nav className="flex flex-col py-2" aria-label="Principal móvil">
              {nav.map(([to, label]) => (
                <a key={to} href={to} onClick={() => setOpen(false)} className="py-2.5 font-medium text-slate-700">
                  {label}
                </a>
              ))}
            </nav>
            {user ? (
              <Link to={user.role === 'admin' ? '/admin' : '/mi-box'} className={buttonClass('primary', 'md', true)}>
                {user.role === 'admin' ? 'Panel admin' : 'Ir a Mi Box'}
              </Link>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Link to="/ingresar" className={buttonClass('secondary', 'md', true)}>
                  Ingresar
                </Link>
                <Link to="/registro" className={buttonClass('accent', 'md', true)}>
                  Crear cuenta
                </Link>
              </div>
            )}
          </div>
        )}
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="bg-brand-950 text-brand-100">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-3">
          <div>
            <Logo light />
            <p className="mt-3 text-sm text-brand-200">Comprá en Chile. Nosotros guardamos tu pedido.</p>
          </div>
          <div className="text-sm">
            <p className="font-semibold text-white">Retiro</p>
            <p className="mt-2 text-brand-200">
              {settings?.contact.commune}, {settings?.contact.city}
            </p>
            <p className="text-brand-200">Todos los días, con turno previo.</p>
          </div>
          <div className="text-sm">
            <p className="font-semibold text-white">Información</p>
            <ul className="mt-2 space-y-1 text-brand-200">
              <li>
                <Link to="/terminos" className="hover:text-white">
                  Términos y condiciones
                </Link>
              </li>
              <li>
                <a href="/#preguntas" className="hover:text-white">
                  Preguntas frecuentes
                </a>
              </li>
              <li>
                <Link to="/ingresar" className="hover:text-white">
                  Mi Box
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <p className="border-t border-brand-900 py-4 text-center text-xs text-brand-300">
          © {new Date().getFullYear()} Tu Box Chile · Identidad visual provisional
        </p>
      </footer>
      {settings && <WhatsAppFloating phone={settings.contact.whatsapp} />}
    </div>
  )
}

export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { user, authReady } = useApp()
  const loc = useLocation()
  if (!authReady) return <Loading />
  if (!user) return <Navigate to={`/ingresar?next=${encodeURIComponent(loc.pathname)}`} replace />
  if (user.role !== role)
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <h1 className="text-xl font-bold">Acceso restringido</h1>
        <p className="mt-2 text-slate-600">No tenés permisos para ver esta sección.</p>
        <Link to={user.role === 'admin' ? '/admin' : '/mi-box'} className={cx(buttonClass('primary'), 'mt-6')}>
          Volver
        </Link>
      </div>
    )
  return <>{children}</>
}

function UserMenu() {
  const { api, user } = useApp()
  const navigate = useNavigate()
  return (
    <div className="flex items-center gap-3">
      <span className="hidden text-sm text-slate-600 sm:inline">
        {user?.firstName} {user?.lastName}
      </span>
      {user?.role === 'admin' && <span className="hidden sm:inline-flex"><Badge tone="info">Admin</Badge></span>}
      <button
        className={buttonClass('secondary', 'sm')}
        onClick={async () => {
          await api.signOut()
          navigate('/')
        }}
      >
        Salir
      </button>
    </div>
  )
}

const tabClass = ({ isActive }: { isActive: boolean }) =>
  cx(
    'whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium',
    isActive ? 'bg-brand-50 text-brand-800' : 'text-slate-600 hover:bg-slate-100',
  )

export function PortalLayout() {
  const links: [string, string][] = [
    ['/mi-box', 'Resumen'],
    ['/mi-box/reservar', 'Reservar'],
    ['/mi-box/paquetes', 'Mis paquetes'],
    ['/mi-box/retiros', 'Retiros'],
    ['/mi-box/perfil', 'Perfil'],
  ]
  return (
    <RequireRole role="customer">
      <div className="min-h-screen">
        <DemoBanner />
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <Logo to="/mi-box" />
              <span className="rounded-md bg-accent-100 px-2 py-0.5 text-xs font-bold text-accent-700">Mi Box</span>
            </div>
            <UserMenu />
          </div>
          <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4 pb-2" aria-label="Mi Box">
            {links.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === '/mi-box'} className={tabClass}>
                {label}
              </NavLink>
            ))}
          </nav>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-6">
          <Outlet />
        </main>
      </div>
    </RequireRole>
  )
}

export function AdminLayout() {
  const links: [string, string][] = [
    ['/admin', 'Dashboard'],
    ['/admin/pagos', 'Pagos'],
    ['/admin/recepcion', 'Recepción'],
    ['/admin/inventario', 'Inventario'],
    ['/admin/retiros', 'Retiros'],
    ['/admin/clientes', 'Clientes'],
    ['/admin/notificaciones', 'Notificaciones'],
    ['/admin/configuracion', 'Configuración'],
    ['/admin/auditoria', 'Auditoría'],
  ]
  return (
    <RequireRole role="admin">
      <div className="min-h-screen">
        <DemoBanner />
        <header className="no-print border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <Logo to="/admin" />
              <span className="rounded-md bg-brand-100 px-2 py-0.5 text-xs font-bold text-brand-800">Admin</span>
            </div>
            <UserMenu />
          </div>
          <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2" aria-label="Administración">
            {links.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === '/admin'} className={tabClass}>
                {label}
              </NavLink>
            ))}
          </nav>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6">
          <Outlet />
        </main>
      </div>
    </RequireRole>
  )
}

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-md px-4 py-10 sm:py-16">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
      {subtitle && <p className="mt-1 text-slate-600">{subtitle}</p>}
      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">{children}</div>
    </div>
  )
}
