import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { FullScreenStatus } from '@/core/ui/FullScreenStatus'
import { useAuth } from './useAuth'

/** N'affiche son contenu qu'à une personne connectée, avec un profil chargé. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, error, retry, signOut } = useAuth()
  const location = useLocation()

  if (status === 'loading') return <FullScreenStatus message="Chargement de votre espace…" />
  if (status === 'signed_out') {
    return <Navigate to="/connexion" replace state={{ from: location.pathname + location.search }} />
  }
  if (status === 'error') {
    return (
      <FullScreenStatus message={error ?? 'Une erreur est survenue.'}>
        <button type="button" onClick={retry} className="rounded bg-white px-4 py-2 text-sm font-medium text-slate-900">
          Réessayer
        </button>
        <button type="button" onClick={() => void signOut()} className="rounded bg-shell-tile px-4 py-2 text-sm font-medium">
          Se déconnecter
        </button>
      </FullScreenStatus>
    )
  }
  return children
}
