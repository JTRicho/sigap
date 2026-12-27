import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { usePatientCares } from '../hooks/useCareSheet'
import { careText, isOpen } from './careSheetDisplay'

/** Sur le séjour : soins prescrits en consultation avant l'hospitalisation et encore à faire. */
export function OpenCaresNotice({ patientId }: { patientId: string }) {
  const canView = useCan('consultation.view')
  const { data } = usePatientCares(patientId, canView)
  const open = (data ?? []).filter(isOpen)
  if (open.length === 0) return null
  return (
    <p className="text-sm font-medium text-amber-900">
      Encore à faire depuis une consultation : {open.map(careText).join(' ; ')}. À reprendre dans le plan de soins ou à arrêter :{' '}
      <Link to={`/feuille-de-soins/${patientId}`} className="underline">voir la feuille de soins</Link>.
    </p>
  )
}
