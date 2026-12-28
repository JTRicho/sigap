import { Navigate } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { useCan } from '@/core/auth/useAuth'
import { SessionsPage } from './SessionsPage'

/** Accueil du module : les sessions, ou le catalogue (puis les assureurs) pour qui ne gère que ceux-ci. */
export function FinanceIndex() {
  const canValidate = useCan('cash.validate_session')
  const canForceClose = useCan('cash.force_close')
  const canSessions = canValidate || canForceClose
  const canPrices = useCan('billing.manage_prices')
  const canToggle = useCan('billing.toggle_services')
  const canInsurers = useCan('insurance.manage')
  if (!canSessions && (canPrices || canToggle)) return <Navigate to="/finances/catalogue" replace />
  if (!canSessions && canInsurers) return <Navigate to="/finances/assureurs" replace />
  return (
    <RequirePermission anyOf={['cash.validate_session', 'cash.force_close']} what="le contrôle des sessions de caisse">
      <SessionsPage />
    </RequirePermission>
  )
}
