import { useState, type ComponentType, type ReactNode } from 'react'
import { Outlet, useLocation } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { QueryProvider } from '@/core/data/QueryProvider'
import { AGENDA_PERMISSIONS, HR_PERMISSIONS, moduleColorVar, visibleModules } from '@/core/navigation/modules'
import { Icon } from '@/core/ui/Icon'
import { OpenRecordsProvider } from '@/core/workspace/OpenRecordsProvider'
import { clearOpenRecords } from '@/core/workspace/openRecordsStorage'
import { ContextPanel } from './ContextPanel'
import { DateTile } from './DateTile'
import { OpenRecordTabs } from './OpenRecordTabs'
import { RailTile } from './RailTile'

/** Question posée avant de quitter : le composant appelle `onLeave` tout de suite s'il n'y a rien à demander. */
export type SignOutStep = ComponentType<{ onLeave: () => void; onStay: () => void }>

interface AppShellProps {
  /** Message au-dessus de l'écran (rappel de prise de service…). Fourni par l'application : le cadre ne dépend d'aucun module. */
  notice?: ReactNode
  beforeSignOut?: SignOutStep
}

const OWN_SPACE = '/personnel/mon-dossier'
/** Écrans personnels, même pour qui gère aussi le personnel. */
const OWN_SCREENS = [OWN_SPACE, '/personnel/pointage']

/**
 * Cadre commun à tous les écrans, sur fond sombre :
 * menu en tuiles à gauche, carte de l'écran au centre, panneau de contexte à droite.
 */
export function AppShell({ notice, beforeSignOut: BeforeSignOut }: AppShellProps) {
  const { user, signOut } = useAuth()
  const { pathname } = useLocation()
  const [leaving, setLeaving] = useState(false)
  const can = (codes: string[]) => codes.some((code) => user?.permissions.includes(code))
  const modules = visibleModules(user?.permissions ?? [], user?.roleCodes)
  const inHr = pathname.startsWith('/personnel')
  const inOwnSpace = inHr && (!can(HR_PERMISSIONS) || OWN_SCREENS.includes(pathname))
  // Le détail d'une demande s'ouvre sous l'adresse de la pharmacie ou des achats, même pour qui n'a pas ces tuiles.
  const onOwnRequest = /^\/(pharmacie|achats)\//.test(pathname) && !modules.some((m) => pathname.startsWith(m.path))
  // Les paramètres du magasin ont leur propre tuile, sous l'adresse du magasin.
  const inStoreSettings = pathname.startsWith('/magasin/parametres') && modules.some((m) => m.key === 'storeSettings')
  const userId = user?.userId ?? 'anonyme'

  function handleSignOut() {
    setLeaving(false)
    // Poste partagé : on efface aussi les dossiers ouverts de cette personne.
    clearOpenRecords(userId)
    signOut().catch(() => undefined)
  }

  return (
    <QueryProvider key={userId}>
      <OpenRecordsProvider userId={userId}>
        <div className="flex h-dvh overflow-hidden bg-shell text-shell-text">
          <nav aria-label="Menu principal" className="flex w-24 shrink-0 flex-col items-center gap-2 py-3">
            <RailTile
              to="/"
              end
              label="Tableau de bord"
              shortLabel="Accueil"
              icon="grid"
              activeColor={moduleColorVar('queue')}
            />
            {can(['hr.self']) && (
              <RailTile to={OWN_SPACE} label="Mon dossier" shortLabel="Mon dossier" icon="user" activeColor={moduleColorVar('hr')} active={inOwnSpace} />
            )}
            <DateTile agenda={can(AGENDA_PERMISSIONS)} />
            <div className="my-0.5 h-px w-12 shrink-0 bg-shell-tile" aria-hidden="true" />
            {/* Seule la liste des modules défile : la déconnexion reste toujours visible. */}
            <div className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto">
              {modules.map((m) => (
                <RailTile
                  key={m.key}
                  to={m.path}
                  label={m.label}
                  shortLabel={m.shortLabel}
                  icon={m.icon}
                  activeColor={moduleColorVar(m.color)}
                  active={m.key === 'hr' ? inHr && !inOwnSpace : m.key === 'store' && inStoreSettings ? false : m.key === 'requests' && onOwnRequest ? true : undefined}
                />
              ))}
              <OpenRecordTabs />
            </div>
            <button
              type="button"
              onClick={() => (BeforeSignOut ? setLeaving(true) : handleSignOut())}
              disabled={leaving}
              title="Se déconnecter"
              aria-label="Se déconnecter"
              className="flex h-14 w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-sm bg-shell-deep text-shell-text transition hover:bg-shell-tile focus-visible:outline-2 focus-visible:outline-white"
            >
              <Icon name="logout" className="size-5" />
              <span className="text-[11.5px] leading-none">Quitter</span>
            </button>
          </nav>

          <main className="flex min-w-0 flex-1 flex-col gap-3 py-4 pr-4 lg:pr-0">
            {notice}
            <div className="min-h-0 flex-1">
              <Outlet />
            </div>
          </main>

          <aside aria-label="Contexte" className="hidden shrink-0 overflow-y-auto p-5 lg:block lg:w-64 xl:w-72">
            <ContextPanel />
          </aside>
          {leaving && BeforeSignOut && <BeforeSignOut onLeave={handleSignOut} onStay={() => setLeaving(false)} />}
        </div>
      </OpenRecordsProvider>
    </QueryProvider>
  )
}
