import { Outlet } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { QueryProvider } from '@/core/data/QueryProvider'
import { moduleColorVar, visibleModules } from '@/core/navigation/modules'
import { Icon } from '@/core/ui/Icon'
import { OpenRecordsProvider } from '@/core/workspace/OpenRecordsProvider'
import { clearOpenRecords } from '@/core/workspace/openRecordsStorage'
import { ContextPanel } from './ContextPanel'
import { DateTile } from './DateTile'
import { OpenRecordTabs } from './OpenRecordTabs'
import { RailTile } from './RailTile'

/**
 * Cadre commun à tous les écrans, sur fond sombre :
 * menu en tuiles à gauche, carte de l'écran au centre, panneau de contexte à droite.
 */
export function AppShell() {
  const { user, signOut } = useAuth()
  const modules = visibleModules(user?.permissions ?? [])
  const userId = user?.userId ?? 'anonyme'

  function handleSignOut() {
    // Poste partagé : on efface aussi les dossiers ouverts de cette personne.
    clearOpenRecords(userId)
    signOut().catch(() => undefined)
  }

  return (
    <QueryProvider key={userId}>
      <OpenRecordsProvider userId={userId}>
        <div className="flex h-dvh overflow-hidden bg-shell text-shell-text">
          <nav aria-label="Menu principal" className="flex w-24 shrink-0 flex-col items-center gap-2.5 py-4">
            <RailTile
              to="/"
              end
              label="Tableau de bord"
              shortLabel="accueil"
              icon="grid"
              activeColor={moduleColorVar('queue')}
            />
            <DateTile />
            <div className="my-0.5 h-px w-12 shrink-0 bg-shell-tile" aria-hidden="true" />
            {/* Seule la liste des modules défile : la déconnexion reste toujours visible. */}
            <div className="flex min-h-0 flex-1 flex-col items-center gap-2.5 overflow-y-auto">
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
              <OpenRecordTabs />
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              title="Se déconnecter"
              aria-label="Se déconnecter"
              className="flex h-14 w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-sm bg-shell-deep text-shell-text transition hover:bg-shell-tile focus-visible:outline-2 focus-visible:outline-white"
            >
              <Icon name="logout" className="size-5" />
              <span className="text-[11.5px] leading-none">quitter</span>
            </button>
          </nav>

          <main className="min-w-0 flex-1 py-4 pr-4 lg:pr-0">
            <Outlet />
          </main>

          <aside aria-label="Contexte" className="hidden shrink-0 overflow-y-auto p-5 lg:block lg:w-64 xl:w-72">
            <ContextPanel />
          </aside>
        </div>
      </OpenRecordsProvider>
    </QueryProvider>
  )
}
