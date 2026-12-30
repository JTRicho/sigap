import { NavLink, useLocation } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { RequestsNav } from '@/modules/requests/components/RequestsNav'

const LINKS: { to: string; label: string; anyOf: string[]; end?: boolean }[] = [
  { to: '/pharmacie', label: 'Stock', anyOf: ['pharmacy.view'], end: true },
  { to: '/pharmacie/demandes', label: 'Demandes', anyOf: ['pharmacy.view', 'pharmacy.dispense'] },
  { to: '/pharmacie/catalogue', label: 'Produits', anyOf: ['pharmacy.view'] },
  { to: '/pharmacie/repertoire', label: 'Répertoire national', anyOf: ['pharmacy.view'] },
  { to: '/pharmacie/receptions', label: 'Réceptions', anyOf: ['pharmacy.view'] },
  { to: '/magasin/parametres/lots', label: 'Lots du magasin', anyOf: ['store.release_medical'] },
  { to: '/pharmacie/inventaires', label: 'Inventaires', anyOf: ['pharmacy.inventory', 'pharmacy.inventory_approve'] },
  { to: '/pharmacie/tableau-de-bord', label: 'Tableau de bord', anyOf: ['pharmacy.reports'] },
  { to: '/pharmacie/etats', label: 'États', anyOf: ['pharmacy.reports'] },
  { to: '/pharmacie/fournisseurs', label: 'Fournisseurs', anyOf: ['pharmacy.view', 'pharmacy.supplier_approve', 'pharmacy.supplier_confirm'] },
  { to: '/pharmacie/responsable', label: 'Pharmacien responsable', anyOf: ['pharmacy.view', 'admin.manage_users'] },
]

/** Onglets de la pharmacie, selon les droits (confort d'affichage : la base décide). */
export function PharmacyNav() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  // La fiche d'un produit fait partie des « Produits ».
  const onProduct = pathname.startsWith('/pharmacie/produits/')
  const links = LINKS.filter((l) => l.anyOf.some((code) => user?.permissions.includes(code)))
  // Qui demande sans travailler à la pharmacie reste dans « Demandes ».
  if (links.length === 0) return <RequestsNav />
  if (links.length < 2) return null
  return (
    <nav aria-label="Pharmacie" className="-mt-1 mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {links.map((l) => (
        <NavLink key={l.to} to={l.to} end={l.end}
          className={({ isActive }) => `-mb-px border-b-2 px-3 py-1.5 text-sm ${isActive || (onProduct && l.to === '/pharmacie/catalogue')
            ? 'border-(--mod) font-semibold text-(--mod)' : 'border-transparent text-slate-700 hover:text-slate-900'}`}>
          {l.label}
        </NavLink>
      ))}
    </nav>
  )
}
