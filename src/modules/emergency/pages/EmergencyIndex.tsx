import { Navigate } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { EmergencyBoardPage } from './EmergencyBoardPage'

/** Accueil du module : le tableau, ou les réglages du tri pour l'administrateur (il ne voit pas les patients). */
export function EmergencyIndex() {
  return useCan('emergency.view') ? <EmergencyBoardPage /> : <Navigate to="/urgences/reglages" replace />
}
