import { NavLink } from 'react-router'
import { useCan } from '@/core/auth/useAuth'

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-9 items-center rounded-sm px-3 py-2 text-sm font-medium text-white/95 hover:bg-white/15 ${isActive ? 'bg-white/20 underline underline-offset-4' : ''}`

/** Onglets du module Finances, dans le bandeau : seulement ceux que le rôle permet. */
export function FinanceTabs() {
  const canValidate = useCan('cash.validate_session')
  const canForceClose = useCan('cash.force_close')
  const canSessions = canValidate || canForceClose
  const canCancelInvoice = useCan('billing.cancel')
  const canCancelPayment = useCan('payment.cancel')
  const canRefund = canCancelInvoice && canCancelPayment
  const canPrices = useCan('billing.manage_prices')
  const canToggle = useCan('billing.toggle_services')
  const canInsurers = useCan('insurance.manage')
  return (
    <nav aria-label="Finances" className="flex gap-1">
      {canSessions && <NavLink to="/finances" end className={tabClass}>Sessions de caisse</NavLink>}
      {canRefund && <NavLink to="/finances/remboursements" className={tabClass}>Remboursements</NavLink>}
      {canRefund && <NavLink to="/finances/normalisation" className={tabClass}>Normalisation</NavLink>}
      {(canPrices || canToggle) && <NavLink to="/finances/catalogue" className={tabClass}>Catalogue des prix</NavLink>}
      {canPrices && <NavLink to="/finances/types-de-venue" className={tabClass}>Types de venue</NavLink>}
      {canPrices && <NavLink to="/finances/hospitalisation" className={tabClass}>Hospitalisation et urgences</NavLink>}
      {canPrices && <NavLink to="/finances/articles" className={tabClass}>Articles de soins</NavLink>}
      {canInsurers && <NavLink to="/finances/assureurs" className={tabClass}>Assureurs</NavLink>}
    </nav>
  )
}
