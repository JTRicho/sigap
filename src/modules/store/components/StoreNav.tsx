import { NavLink } from 'react-router'

const LINKS = [
  { to: '/magasin', label: 'Stock', end: true },
  { to: '/magasin/demandes', label: 'Demandes' },
  { to: '/magasin/livraisons', label: 'Livraisons' },
  { to: '/magasin/entrees', label: 'Entrées' },
]

/** Onglets du magasin. */
export function StoreNav() {
  return (
    <nav aria-label="Magasin" className="-mt-1 mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {LINKS.map((l) => (
        <NavLink key={l.to} to={l.to} end={l.end}
          className={({ isActive }) => `-mb-px border-b-2 px-3 py-1.5 text-sm ${isActive
            ? 'border-(--mod) font-semibold text-(--mod)' : 'border-transparent text-slate-700 hover:text-slate-900'}`}>
          {l.label}
        </NavLink>
      ))}
    </nav>
  )
}
