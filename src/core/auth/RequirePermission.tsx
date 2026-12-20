import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ModulePage } from '@/core/ui/ModulePage'
import { useAuth } from './useAuth'

/** « à » contracté devant l’article : au stock, aux factures, à la pharmacie. */
function withA(what: string) {
  if (what.startsWith('le ')) return `au ${what.slice(3)}`
  if (what.startsWith('les ')) return `aux ${what.slice(4)}`
  return `à ${what}`
}

/** Page affichée quand le rôle ne donne pas accès à un écran. */
export function AccessDenied({ what }: { what: string }) {
  return (
    <ModulePage color="admin" title="Accès non autorisé" icon="lock">
      <p className="text-slate-700">
        Votre rôle ne donne pas accès {withA(what)}. Si vous pensez que c'est une erreur, contactez
        l'administrateur.
      </p>
      <Link
        to="/"
        className="mt-5 inline-flex min-h-9 items-center rounded-sm bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
      >
        Retour au tableau de bord
      </Link>
    </ModulePage>
  )
}

/**
 * N'affiche son contenu que si l'utilisateur a AU MOINS UNE des permissions.
 * Confort d'affichage seulement : la base refuse de toute façon ce qui n'est pas permis.
 */
export function RequirePermission({
  anyOf,
  what,
  children,
}: {
  anyOf: string[]
  what: string
  children: ReactNode
}) {
  const { user } = useAuth()
  const allowed = anyOf.some((code) => user?.permissions.includes(code))
  return allowed ? children : <AccessDenied what={what} />
}
