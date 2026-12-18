import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../../app/context'
import { AuthShell } from '../../components/Layouts'
import { Alert, Button, Field, Select, TextField, useActionError } from '../../components/ui'
import { isEmail, isPhone, passwordProblems } from '../../domain/validation'

function safeNext(next: string | null, fallback: string) {
  // Sólo rutas internas: evita redirecciones abiertas.
  return next && next.startsWith('/') && !next.startsWith('//') ? next : fallback
}

export function LoginPage() {
  const { api } = useApp()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const { error, run } = useActionError()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const p = await run(() => api.signIn(email, password))
    setBusy(false)
    if (p) navigate(safeNext(params.get('next'), p.role === 'admin' ? '/admin' : '/mi-box'), { replace: true })
  }

  return (
    <AuthShell title="Ingresá a Mi Box" subtitle="Consultá tus reservas, paquetes y retiros.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="danger">{error}</Alert>}
        <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField
          label="Contraseña"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" block loading={busy}>
          Ingresar
        </Button>
        <div className="flex justify-between text-sm">
          <Link to="/recuperar" className="font-medium text-brand-700 hover:underline">
            Olvidé mi contraseña
          </Link>
          <Link to="/registro" className="font-medium text-brand-700 hover:underline">
            Crear cuenta
          </Link>
        </div>
      </form>
      {api.mode === 'demo' && (
        <div className="mt-6 rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
          <p className="font-semibold text-slate-800">Cuentas de demostración</p>
          <p className="mt-1">Cliente: ana@demo.com · Demo1234</p>
          <p>Cliente: bruno@demo.com · Demo1234</p>
          <p>Administrador: admin@tubox.demo · Admin1234</p>
        </div>
      )}
    </AuthShell>
  )
}

const COUNTRIES = ['Argentina', 'Chile', 'Otro']

export function RegisterPage() {
  const { api } = useApp()
  const navigate = useNavigate()
  const [f, setF] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    whatsapp: '',
    sameWhatsapp: true,
    country: 'Argentina',
    city: 'Mendoza',
    password: '',
    password2: '',
    terms: false,
  })
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const { error, run } = useActionError()
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  const errs = {
    firstName: f.firstName.trim() ? null : 'Ingresá tu nombre.',
    lastName: f.lastName.trim() ? null : 'Ingresá tu apellido.',
    email: isEmail(f.email) ? null : 'Ingresá un email válido.',
    phone: isPhone(f.phone) ? null : 'Ingresá un teléfono con código de país, ej. +54 9 261 555 0000.',
    whatsapp: f.sameWhatsapp || isPhone(f.whatsapp) ? null : 'Ingresá un WhatsApp válido.',
    city: f.city.trim() ? null : 'Ingresá tu ciudad.',
    password: passwordProblems(f.password).length ? `Necesita ${passwordProblems(f.password).join(', ')}.` : null,
    password2: f.password === f.password2 ? null : 'Las contraseñas no coinciden.',
    terms: f.terms ? null : 'Tenés que aceptar los términos.',
  }
  const show = (k: keyof typeof errs) => (touched ? errs[k] : null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (Object.values(errs).some(Boolean)) return
    setBusy(true)
    const p = await run(() =>
      api.signUp({
        email: f.email,
        password: f.password,
        firstName: f.firstName,
        lastName: f.lastName,
        phone: f.phone,
        whatsapp: f.sameWhatsapp ? f.phone : f.whatsapp,
        country: f.country,
        city: f.city,
      }),
    )
    setBusy(false)
    if (p) navigate('/mi-box', { replace: true })
  }

  return (
    <AuthShell title="Creá tu cuenta" subtitle="Es gratis. Pagás sólo cuando reservás un lugar.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Nombre" autoComplete="given-name" required value={f.firstName} onChange={set('firstName')} error={show('firstName')} />
          <TextField label="Apellido" autoComplete="family-name" required value={f.lastName} onChange={set('lastName')} error={show('lastName')} />
        </div>
        <TextField label="Email" type="email" autoComplete="email" required value={f.email} onChange={set('email')} error={show('email')} />
        <TextField label="Teléfono" type="tel" autoComplete="tel" required placeholder="+54 9 261 555 0000" value={f.phone} onChange={set('phone')} error={show('phone')} />
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={f.sameWhatsapp} onChange={(e) => setF({ ...f, sameWhatsapp: e.target.checked })} className="h-4 w-4 rounded" />
          Mi WhatsApp es el mismo número
        </label>
        {!f.sameWhatsapp && (
          <TextField label="WhatsApp" type="tel" required value={f.whatsapp} onChange={set('whatsapp')} error={show('whatsapp')} />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="País" required>
            {(id) => (
              <Select id={id} value={f.country} onChange={set('country')}>
                {COUNTRIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            )}
          </Field>
          <TextField label="Ciudad" autoComplete="address-level2" required value={f.city} onChange={set('city')} error={show('city')} />
        </div>
        <TextField
          label="Contraseña"
          type="password"
          autoComplete="new-password"
          required
          hint="Mínimo 8 caracteres, con letras y números."
          value={f.password}
          onChange={set('password')}
          error={show('password')}
        />
        <TextField label="Repetí la contraseña" type="password" autoComplete="new-password" required value={f.password2} onChange={set('password2')} error={show('password2')} />
        <div>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={f.terms} onChange={(e) => setF({ ...f, terms: e.target.checked })} className="mt-0.5 h-4 w-4 rounded" />
            <span>
              Acepto los{' '}
              <Link to="/terminos" target="_blank" className="font-medium text-brand-700 underline">
                términos y condiciones
              </Link>
              .
            </span>
          </label>
          {show('terms') && <p className="mt-1 text-sm text-red-700">{errs.terms}</p>}
        </div>
        <Button type="submit" block loading={busy}>
          Crear cuenta
        </Button>
        <p className="text-center text-sm text-slate-600">
          ¿Ya tenés cuenta?{' '}
          <Link to="/ingresar" className="font-medium text-brand-700 hover:underline">
            Ingresá
          </Link>
        </p>
      </form>
    </AuthShell>
  )
}

export function ForgotPasswordPage() {
  const { api } = useApp()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState<null | { demoResetLink?: string }>(null)
  const [busy, setBusy] = useState(false)
  const { error, run } = useActionError()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const r = await run(() => api.requestPasswordReset(email))
    setBusy(false)
    if (r) setSent(r)
  }
  return (
    <AuthShell title="Recuperá tu contraseña" subtitle="Te enviamos un enlace para crear una nueva.">
      {sent ? (
        <div className="space-y-4">
          <Alert tone="success">Si el email está registrado, vas a recibir un enlace para restablecer la contraseña.</Alert>
          {sent.demoResetLink && (
            <Alert tone="warning" title="Modo demostración">
              No se envían emails. Usá este enlace simulado:{' '}
              <Link to={sent.demoResetLink} className="font-semibold underline">
                restablecer contraseña
              </Link>
            </Alert>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <TextField label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" block loading={busy}>
            Enviar enlace
          </Button>
        </form>
      )}
    </AuthShell>
  )
}

export function ResetPasswordPage() {
  const { api } = useApp()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const { error, run } = useActionError()
  const [done, setDone] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const ok = await run(async () => {
      await api.completePasswordReset(params.get('token'), pw)
      return true
    })
    setBusy(false)
    if (ok) setDone(true)
  }
  return (
    <AuthShell title="Nueva contraseña">
      {done ? (
        <div className="space-y-4">
          <Alert tone="success">Listo, ya podés ingresar con tu nueva contraseña.</Alert>
          <Button block onClick={() => navigate('/ingresar')}>
            Ingresar
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <TextField label="Nueva contraseña" type="password" autoComplete="new-password" required hint="Mínimo 8 caracteres, con letras y números." value={pw} onChange={(e) => setPw(e.target.value)} />
          <Button type="submit" block loading={busy}>
            Guardar contraseña
          </Button>
        </form>
      )}
    </AuthShell>
  )
}
