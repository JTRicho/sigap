import { Navigate } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { PharmacyStockPage } from './PharmacyStockPage'

/**
 * Accueil : le stock pour qui le suit ; les demandes des services pour qui les sert sans voir le
 * stock ; les fournisseurs à agréer pour le médecin-chef ; ses propres demandes pour un soignant ; le
 * pharmacien responsable pour l'administrateur.
 */
export function PharmacyHome() {
  const canView = useCan('pharmacy.view')
  const canRequests = useCan('pharmacy.request')
  const canDispense = useCan('pharmacy.dispense')
  const canAdmin = useCan('admin.manage_users')
  const canReports = useCan('pharmacy.reports')
  const canApprove = useCan('pharmacy.supplier_approve')
  const canConfirm = useCan('pharmacy.supplier_confirm')
  if (canView) return <PharmacyStockPage />
  if (canDispense) return <Navigate to="/pharmacie/demandes" replace />
  if (canReports) return <Navigate to="/pharmacie/tableau-de-bord" replace />
  if (canApprove || canConfirm) return <Navigate to="/pharmacie/fournisseurs" replace />
  if (canAdmin) return <Navigate to="/pharmacie/responsable" replace />
  if (canRequests) return <Navigate to="/demandes" replace />
  return <Navigate to="/pharmacie/responsable" replace />
}
