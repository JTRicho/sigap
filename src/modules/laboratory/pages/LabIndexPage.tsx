import { Navigate } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { LabWorklistPage } from './LabWorklistPage'

/** Le personnel du laboratoire arrive sur sa liste de travail ; les prescripteurs, sur les résultats de leurs demandes. */
export function LabIndexPage() {
  const collect = useCan('lab.collect')
  const enter = useCan('lab.enter_result')
  const validate = useCan('lab.validate')
  const request = useCan('lab.request')
  return collect || enter || validate || !request ? <LabWorklistPage /> : <Navigate to="/examens" replace />
}
