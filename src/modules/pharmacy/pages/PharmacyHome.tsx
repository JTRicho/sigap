import { Navigate } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { PharmacyStockPage } from './PharmacyStockPage'

/** Accueil : le stock ; l'administrateur (qui ne voit pas le stock) va au pharmacien responsable. */
export function PharmacyHome() {
  const canView = useCan('pharmacy.view')
  return canView ? <PharmacyStockPage /> : <Navigate to="/pharmacie/responsable" replace />
}
