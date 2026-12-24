import { NavLink } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { useOrders } from '../hooks/useOrders'

const EVERYONE = [
  { to: '/achats/demandes', label: 'Demandes d’achat' },
  { to: '/achats/livraisons', label: 'Livraisons' },
]
const ALL = [
  EVERYONE[0],
  { to: '/achats/commandes', label: 'Commandes' },
  EVERYONE[1],
  { to: '/achats/fournisseurs', label: 'Fournisseurs' },
  { to: '/achats/regles', label: 'Règles d’achat' },
]

/** Onglets des achats. Un simple demandeur n'a que ses demandes et leurs livraisons. */
export function PurchasingNav() {
  const canView = useCan('purchasing.view')
  const { user } = useAuth()
  const finance = useCan('purchasing.approve')
  const direction = useCan('purchasing.approve_high')
  // Celui qui valide arrive sur les demandes : l'onglet lui dit qu'une commande l'attend aussi.
  const waiting = useOrders(canView && (finance || direction) ? user?.facilityId ?? '' : '', 'TO_DECIDE', '')
  const count = waiting.data?.filter((o) => o.can_decide).length ?? 0
  return (
    <nav aria-label="Achats" className="-mt-1 mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {(canView ? ALL : EVERYONE).map((l) => (
        <NavLink key={l.to} to={l.to}
          className={({ isActive }) => `-mb-px border-b-2 px-3 py-1.5 text-sm ${isActive
            ? 'border-(--mod) font-semibold text-(--mod)' : 'border-transparent text-slate-700 hover:text-slate-900'}`}>
          {l.label}
          {l.to === '/achats/commandes' && count > 0 && (
            <span className="ml-1.5 rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">{count} à valider</span>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
