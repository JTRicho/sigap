import { Navigate } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { PharmacyStockPage } from './PharmacyStockPage'

/**
 * Accueil : le stock pour qui le suit ; les demandes des services pour qui les sert sans voir le
 * stock ; ses propres demandes pour un soignant ; le pharmacien responsable pour l'administrateur.
 */
export function PharmacyHome() {
  const canView = useCan('pharmacy.view')
  const canRequests = useCan('pharmacy.request')
  const canDispense = useCan('pharmacy.dispense')
  const canAdmin = useCan('admin.manage_users')
  const canReports = useCan('pharmacy.reports')
  if (canView) return <PharmacyStockPage />
  if (canDispense) return <Navigate to="/pharmacie/demandes" replace />
  if (canReports) return <Navigate to="/pharmacie/tableau-de-bord" replace />
  if (canAdmin) return <Navigate to="/pharmacie/responsable" replace />
  if (canRequests) return <Navigate to="/demandes" replace />
  return <Navigate to="/pharmacie/responsable" replace />
}
