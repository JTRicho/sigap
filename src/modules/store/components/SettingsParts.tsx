import type { ReactNode } from 'react'
import { Link, useMatch } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'

/** Cadre d'un écran de réglage : retour à la page d'accueil des paramètres. */
export function SettingsPage({ title, children }: { title: string; children: ReactNode }) {
  const home = useMatch({ path: '/magasin/parametres', end: true }) !== null
  // L'administrateur n'ouvre que les destinations.
  const storekeeper = useCan('store.manage_settings')
  return (
    <ModulePage color="store" icon="settings" title={`Magasin : ${title}`}>
      {!home && storekeeper && <p className="-mt-1 mb-4 print:hidden"><Link className="text-sm text-(--mod) underline" to="/magasin/parametres">← Tous les paramètres</Link></p>}
      {children}
    </ModulePage>
  )
}
