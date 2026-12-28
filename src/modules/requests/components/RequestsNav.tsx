import { NavLink, useLocation } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'

const LINKS = [
  { to: '/demandes', label: 'Mes demandes', anyOf: ['store.request', 'pharmacy.request', 'purchasing.request'] },
  { to: '/achats/livraisons', label: 'Livraisons', anyOf: ['purchasing.request', 'purchasing.receive'] },
]

/** Onglets de qui fait des demandes sans tenir ni la pharmacie ni les achats. */
export function RequestsNav() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const links = LINKS.filter((l) => l.anyOf.some((code) => user?.permissions.includes(code)))
  if (links.length < 2) return null
  // Le détail d'une demande reste sous l'adresse du magasin, de la pharmacie ou des achats.
  const onRequest = /^\/(magasin|pharmacie|achats)\/(demandes|commandes)/.test(pathname)
  return (
    <nav aria-label="Demandes" className="-mt-1 mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {links.map((l) => (
        <NavLink key={l.to} to={l.to}
          className={({ isActive }) => `-mb-px border-b-2 px-3 py-1.5 text-sm ${isActive || (onRequest && l.to === '/demandes')
            ? 'border-(--mod) font-semibold text-(--mod)' : 'border-transparent text-slate-700 hover:text-slate-900'}`}>
          {l.label}
        </NavLink>
      ))}
    </nav>
  )
}
