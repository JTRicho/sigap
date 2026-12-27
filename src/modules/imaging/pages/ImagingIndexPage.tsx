import { Navigate } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { ImagingWorklistPage } from './ImagingWorklistPage'

/** Le personnel de la radiologie arrive sur sa liste de travail ; les médecins, sur les résultats de leurs demandes. */
export function ImagingIndexPage() {
  const perform = useCan('imaging.perform')
  const report = useCan('imaging.report')
  const request = useCan('imaging.request')
  return perform || report || !request ? <ImagingWorklistPage /> : <Navigate to="/examens" replace />
}
