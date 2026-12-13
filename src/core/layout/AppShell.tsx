import { Outlet } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { moduleColorVar, visibleModules } from '@/core/navigation/modules'
import { Icon } from '@/core/ui/Icon'
import { ContextPanel } from './ContextPanel'
import { DateTile } from './DateTile'
import { RailTile } from './RailTile'

/**
 * Cadre commun à tous les écrans, sur fond sombre :
 * menu en tuiles à gauche, carte de l'écran au centre, panneau de contexte à droite.
 */
export function AppShell() {
  const { user, signOut } = useAuth()
  const modules = visibleModules(user?.permissions ?? [])

  return (
    <div className="flex h-dvh overflow-hidden bg-shell text-shell-text">
      <nav aria-label="Menu principal" className="flex w-24 shrink-0 flex-col items-center gap-3 overflow-y-auto py-4">
        <RailTile to="/" end label="Tableau de bord" icon="grid" activeColor="var(--color-brand-600)" />
        <DateTile />
        <div className="my-1 h-px w-12 bg-shell-tile" aria-hidden="true" />
        {modules.map((m) => (
          <RailTile
            key={m.key}
            to={m.path}
            label={m.label}
            shortLabel={m.shortLabel}
            icon={m.icon}
            activeColor={moduleColorVar(m.color)}
          />
        ))}
        <button
          type="button"
          onClick={() => void signOut()}
          title="Se déconnecter"
          aria-label="Se déconnecter"
          className="mt-auto flex size-12 shrink-0 items-center justify-center rounded-md bg-shell-deep text-shell-muted transition hover:bg-shell-tile hover:text-white focus-visible:outline-2 focus-visible:outline-white"
        >
          <Icon name="logout" className="size-5" />
        </button>
      </nav>

      <main className="min-w-0 flex-1 py-4 pr-4 lg:pr-0">
        <Outlet />
      </main>

      <aside aria-label="Contexte" className="hidden w-72 shrink-0 overflow-y-auto p-5 lg:block">
        <ContextPanel />
      </aside>
    </div>
  )
}
