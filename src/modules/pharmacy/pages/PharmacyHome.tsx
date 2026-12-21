import { Navigate } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { PharmacyStockPage } from './PharmacyStockPage'

/**
 * Accueil : le stock pour qui le suit ; les demandes pour les soignants et qui sert sans voir le
 * stock ; le pharmacien responsable pour l'administrateur.
 */
export function PharmacyHome() {
  const canView = useCan('pharmacy.view')
  const canRequests = useCan('pharmacy.request')
  const canDispense = useCan('pharmacy.dispense')
  const canReports = useCan('pharmacy.reports')
  if (canView) return <PharmacyStockPage />
  if (canRequests || canDispense) return <Navigate to="/pharmacie/demandes" replace />
  if (canReports) return <Navigate to="/pharmacie/tableau-de-bord" replace />
  return <Navigate to="/pharmacie/responsable" replace />
}
