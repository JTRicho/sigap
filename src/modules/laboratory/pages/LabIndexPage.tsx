import { useCan } from '@/core/auth/useAuth'
import { LabHomePage } from './LabHomePage'
import { LabWorklistPage } from './LabWorklistPage'

/** Le personnel du laboratoire arrive sur sa liste de travail ; les prescripteurs, sur l'accueil. */
export function LabIndexPage() {
  const collect = useCan('lab.collect')
  const enter = useCan('lab.enter_result')
  return collect || enter ? <LabWorklistPage /> : <LabHomePage />
}
