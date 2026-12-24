import { useCan } from '@/core/auth/useAuth'
import { ImagingResultsPage } from './ImagingResultsPage'
import { ImagingWorklistPage } from './ImagingWorklistPage'

/** Le personnel de la radiologie arrive sur sa liste de travail ; les médecins, sur les comptes rendus à voir. */
export function ImagingIndexPage() {
  const perform = useCan('imaging.perform')
  const report = useCan('imaging.report')
  const request = useCan('imaging.request')
  return perform || report || !request ? <ImagingWorklistPage /> : <ImagingResultsPage />
}
