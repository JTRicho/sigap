import { Navigate } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { BedBoardPage } from './BedBoardPage'

/** Accueil du module : le tableau des lits, ou les chambres pour l'administrateur (il ne voit pas les patients). */
export function HospitalizationIndex() {
  return useCan('hospitalization.view') ? <BedBoardPage /> : <Navigate to="/hospitalisation/chambres" replace />
}
