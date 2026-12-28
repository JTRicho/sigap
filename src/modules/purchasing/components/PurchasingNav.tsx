import { NavLink } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { useInvoices } from '../hooks/useInvoices'
import { useOrders } from '../hooks/useOrders'
import { awaitsMe } from './orderChecks'

const LINKS = [
  { to: '/achats/demandes', label: 'Demandes d’achat' },
  { to: '/achats/commandes', label: 'Commandes' },
  { to: '/achats/livraisons', label: 'Livraisons' },
  { to: '/achats/factures', label: 'Factures' },
  { to: '/achats/fournisseurs', label: 'Fournisseurs' },
  { to: '/achats/regles', label: 'Règles d’achat' },
]

/** Onglets de qui suit les achats ; un simple demandeur a ceux de « Demandes ». */
export function PurchasingNav() {
  const { user } = useAuth()
  const finance = useCan('purchasing.approve')
  const direction = useCan('purchasing.approve_high')
  const signs = useCan('purchasing.sign_order')
  // Celui qui valide arrive sur les demandes : l'onglet lui dit qu'une commande ou une facture l'attend aussi.
  const waiting = useOrders(finance || direction || signs ? user?.facilityId ?? '' : '', 'TO_DECIDE', '')
  const payer = useCan('purchasing.approve_invoice')
  const invoices = useInvoices(payer || direction ? user?.facilityId ?? '' : '', 'TO_DECIDE', '')
  const counts: Record<string, number> = {
    '/achats/commandes': waiting.data?.filter(awaitsMe).length ?? 0,
    '/achats/factures': invoices.data?.filter((i) => i.can_decide).length ?? 0,
  }
  const advises = useCan('purchasing.advise_medical')
  const links = advises ? [...LINKS, { to: '/achats/avis', label: 'Avis médicaux' }] : LINKS
  return (
    <nav aria-label="Achats" className="-mt-1 mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {links.map((l) => (
        <NavLink key={l.to} to={l.to}
          className={({ isActive }) => `-mb-px border-b-2 px-3 py-1.5 text-sm ${isActive
            ? 'border-(--mod) font-semibold text-(--mod)' : 'border-transparent text-slate-700 hover:text-slate-900'}`}>
          {l.label}
          {counts[l.to] > 0 && (
            <span className="ml-1.5 rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">{counts[l.to]} {l.to === '/achats/commandes' && signs ? 'à signer' : l.to === '/achats/commandes' ? 'à accepter' : 'à valider'}</span>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
