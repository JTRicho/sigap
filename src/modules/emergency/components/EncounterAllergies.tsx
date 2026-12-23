import { useCan } from '@/core/auth/useAuth'
import { isNoAllergy } from '@/modules/hospitalization/components/hospitalizationDisplay'
import { useVisitOfEncounter } from '../hooks/useRecord'

/** Allergies notées aux urgences, rappelées au médecin qui rédige la consultation de ce passage. */
export function EncounterAllergies({ encounterId }: { encounterId: string }) {
  const canSee = useCan('emergency.view_record')
  const { data: visit, isError } = useVisitOfEncounter(encounterId, canSee)
  if (isError && !visit) return <p role="alert" className="mt-1 text-sm font-semibold text-red-800">Allergies notées aux urgences illisibles : vérifiez avant de prescrire.</p>
  if (!visit) return null
  if (visit.allergies === null) return <p className="mt-1 text-sm font-semibold text-amber-900">Allergies pas encore demandées : posez la question avant de prescrire.</p>
  return (
    <p className={`mt-1 text-sm ${isNoAllergy(visit.allergies) ? 'text-slate-700' : 'font-bold text-red-800'}`}>Allergies : {visit.allergies}</p>
  )
}
