import { BrowserRouter, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

// VITE_ROUTER=memory: navegación sin cambiar la URL, para vistas embebidas (demo publicada).
const Router = import.meta.env.VITE_ROUTER === 'memory' ? MemoryRouter : BrowserRouter
import { useEffect } from 'react'
import { AdminLayout, PortalLayout, PublicLayout } from './components/Layouts'
import { LinkButton } from './components/ui'
import { AdminAudit, AdminCustomerDetail, AdminCustomers, AdminNotifications, AdminSettings } from './pages/admin/AdminManage'
import {
  AdminDashboard,
  AdminInventory,
  AdminLabel,
  AdminPayments,
  AdminPickups,
  AdminReception,
  AdminReservationDetail,
} from './pages/admin/AdminOps'
import { AdminUnregistered } from './pages/admin/AdminUnregistered'
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage } from './pages/auth/AuthPages'
import {
  NewReservationPage,
  PackagesPage,
  PickupsPage,
  PortalHome,
  ProfilePage,
  ReservationDetailPage,
} from './pages/portal/PortalPages'
import { Landing } from './pages/public/Landing'
import { TermsPage } from './pages/public/Terms'

function ScrollManager() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
    else window.scrollTo(0, 0)
  }, [pathname, hash])
  return null
}

function NotFound() {
  return (
    <div className="mx-auto max-w-lg px-4 py-24 text-center">
      <h1 className="text-2xl font-bold">Página no encontrada</h1>
      <LinkButton to="/" className="mt-6">
        Volver al inicio
      </LinkButton>
    </div>
  )
}

export default function App() {
  return (
    <Router>
      <ScrollManager />
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<Landing />} />
          <Route path="terminos" element={<TermsPage />} />
          <Route path="ingresar" element={<LoginPage />} />
          <Route path="registro" element={<RegisterPage />} />
          <Route path="recuperar" element={<ForgotPasswordPage />} />
          <Route path="restablecer" element={<ResetPasswordPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="mi-box" element={<PortalLayout />}>
          <Route index element={<PortalHome />} />
          <Route path="reservar" element={<NewReservationPage />} />
          <Route path="reservas/:id" element={<ReservationDetailPage />} />
          <Route path="paquetes" element={<PackagesPage />} />
          <Route path="retiros" element={<PickupsPage />} />
          <Route path="perfil" element={<ProfilePage />} />
        </Route>
        <Route path="admin" element={<AdminLayout />}>
          <Route index element={<AdminDashboard />} />
          <Route path="pagos" element={<AdminPayments />} />
          <Route path="recepcion" element={<AdminReception />} />
          <Route path="sin-registro" element={<AdminUnregistered />} />
          <Route path="inventario" element={<AdminInventory />} />
          <Route path="reservas/:id" element={<AdminReservationDetail />} />
          <Route path="etiqueta/:id" element={<AdminLabel />} />
          <Route path="retiros" element={<AdminPickups />} />
          <Route path="clientes" element={<AdminCustomers />} />
          <Route path="clientes/:id" element={<AdminCustomerDetail />} />
          <Route path="notificaciones" element={<AdminNotifications />} />
          <Route path="configuracion" element={<AdminSettings />} />
          <Route path="auditoria" element={<AdminAudit />} />
        </Route>
      </Routes>
    </Router>
  )
}
