import { useState, type CSSProperties, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { AuthError } from '@/core/auth/authService'
import { useAuth } from '@/core/auth/useAuth'
import { APP_NAME, APP_TAGLINE, DEMO_FACILITY_NAME } from '@/core/config/app'
import { Button } from '@/core/ui/Button'
import { Icon } from '@/core/ui/Icon'
import { TextField } from '@/core/ui/TextField'

/** Page où revenir après connexion : uniquement une adresse interne à l'application. */
function safeReturnPath(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//') || from === '/connexion') {
    return '/'
  }
  return from
}

/** Écran de connexion (adresse e-mail + mot de passe). */
export function LoginPage() {
  const { status, signIn } = useAuth()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Connecté (ou profil en erreur) : on quitte l'écran de connexion. En cas d'erreur de
  // profil, l'écran suivant affiche le message avec « Réessayer » et « Se déconnecter ».
  if (status === 'signed_in' || status === 'error') {
    return <Navigate to={safeReturnPath(location.state)} replace />
  }
  // Mot de passe accepté, profil en cours de chargement : le formulaire reste bloqué.
  const busy = submitting || status === 'loading'

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!email.trim() || !password) {
      setError('Saisissez votre adresse e-mail et votre mot de passe.')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await signIn(email, password)
    } catch (signInError) {
      setError(
        signInError instanceof AuthError
          ? signInError.message
          : 'Connexion impossible pour le moment. Réessayez.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  const style = { '--mod': 'var(--color-mod-queue)' } as CSSProperties
  return (
    <div className="flex min-h-dvh items-center justify-center bg-shell px-4 py-10">
      <div style={style} className="w-full max-w-md overflow-hidden rounded-sm bg-white shadow-2xl">
        <header className="flex items-center gap-3 bg-(--mod) px-6 py-4 text-white">
          <Icon name="lock" className="size-5" />
          <h1 className="text-lg font-semibold">Connexion</h1>
        </header>
        <div className="px-8 pt-7 pb-8">
          <p className="text-3xl font-bold tracking-tight text-(--mod)">{APP_NAME}</p>
          <p className="mt-1 text-sm text-slate-600">{APP_TAGLINE}</p>
          <p className="mt-0.5 text-sm font-medium text-slate-800">{DEMO_FACILITY_NAME}</p>

          <form onSubmit={handleSubmit} noValidate className="mt-7 space-y-4">
            <TextField
              label="Adresse e-mail"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
            />
            <TextField
              label="Mot de passe"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
            />
            {error && (
              <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                {error}
              </p>
            )}
            <Button type="submit" variant="module" className="w-full py-2.5 text-base" disabled={busy}>
              {busy ? 'Connexion…' : 'Se connecter'}
            </Button>
          </form>
          <p className="mt-6 text-center text-xs text-slate-500">
            Accès réservé au personnel de l'établissement. Mot de passe oublié : contactez l'administrateur.
          </p>
        </div>
      </div>
    </div>
  )
}
