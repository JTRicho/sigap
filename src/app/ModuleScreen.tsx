import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { APP_MODULES, visibleModules } from '@/core/navigation/modules'
import { Icon } from '@/core/ui/Icon'
import { ModulePage } from '@/core/ui/ModulePage'

/** Écran d'un module (contenu provisoire tant que le module n'est pas construit). */
export function ModuleScreen({ moduleKey }: { moduleKey: string }) {
  const { user } = useAuth()
  const module = APP_MODULES.find((m) => m.key === moduleKey)
  if (!module) return null

  const allowed = visibleModules(user?.permissions ?? []).some((m) => m.key === moduleKey)
  if (!allowed) {
    return (
      <ModulePage color="admin" title="Accès non autorisé" icon="lock">
        <p className="text-slate-700">
          Votre rôle ne donne pas accès à l'espace « {module.label} ». Si vous pensez que c'est une erreur,
          contactez l'administrateur.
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

  return (
    <ModulePage color={module.color} title={module.label} icon={module.icon}>
      <p className="text-slate-700">{module.description}</p>
      <div className="mt-8 flex flex-col items-center gap-3 rounded-md border border-dashed border-(--mod) bg-[color-mix(in_oklab,var(--mod)_5%,white)] px-6 py-12 text-center">
        <Icon name={module.icon} className="size-12 text-(--mod)" />
        <p className="font-semibold text-(--mod)">Cet écran arrive dans une prochaine étape.</p>
      </div>
    </ModulePage>
  )
}
