import { NavLink } from 'react-router'
import { useCan } from '@/core/auth/useAuth'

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
  return (
    <nav aria-label="Achats" className="-mt-1 mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {(canView ? ALL : EVERYONE).map((l) => (
        <NavLink key={l.to} to={l.to}
          className={({ isActive }) => `-mb-px border-b-2 px-3 py-1.5 text-sm ${isActive
            ? 'border-(--mod) font-semibold text-(--mod)' : 'border-transparent text-slate-700 hover:text-slate-900'}`}>
          {l.label}
        </NavLink>
      ))}
    </nav>
  )
}
