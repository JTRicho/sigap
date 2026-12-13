import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { moduleColorVar, visibleModules } from '@/core/navigation/modules'
import { Icon } from '@/core/ui/Icon'
import { ModulePage } from '@/core/ui/ModulePage'

/** Tableau de bord : une grande tuile par module accessible. */
export function DashboardPage() {
  const { user } = useAuth()
  const modules = visibleModules(user?.permissions ?? [])
  const firstName = user?.displayName.split(' ')[0]

  return (
    <ModulePage color="queue" title="Tableau de bord" icon="grid">
      <h2 className="text-2xl font-light text-slate-800">Bonjour{firstName ? `, ${firstName}` : ''}</h2>
      <p className="mt-1 text-sm text-slate-600">Choisissez un espace de travail.</p>

      {modules.length === 0 ? (
        <p className="mt-8 rounded-md border border-dashed border-slate-300 p-6 text-slate-600">
          Aucun module ne vous est encore attribué. Contactez l'administrateur.
        </p>
      ) : (
        <ul className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-4">
          {modules.map((m) => (
            <li key={m.key}>
              <Link
                to={m.path}
                style={{ backgroundColor: moduleColorVar(m.color) }}
                className="flex aspect-square flex-col justify-between rounded-md p-4 text-white shadow transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-800"
              >
                <Icon name={m.icon} className="size-10 self-center opacity-95" />
                <span className="text-sm leading-tight font-semibold">{m.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </ModulePage>
  )
}
