import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { ageInYears } from '@/core/format/dates'
import { usePatientVitals } from '../hooks/useVitals'
import { VitalsTable } from './VitalsTable'

interface PatientVitalsCardProps {
  patientId: string
  birthDate: string
  /** Faux pour un patient inactif ou décédé : historique seulement. */
  canRecord: boolean
}

/** Encadré « Constantes » de la fiche patient : dernières mesures et lien de saisie. */
export function PatientVitalsCard({ patientId, birthDate, canRecord }: PatientVitalsCardProps) {
  const canView = useCan('vitals.view')
  const canCreate = useCan('vitals.create')
  const canUpdate = useCan('vitals.update')
  const { data, isPending, isError, error } = usePatientVitals(patientId, canView)
  if (!canView) return null
  const isAdult = ageInYears(birthDate) >= 15

  return (
    <section aria-labelledby="vitals-title" className="rounded-sm border border-slate-200 p-4">
      <div className="flex items-center gap-3">
        <h3 id="vitals-title" className="text-base font-semibold text-slate-800">Constantes</h3>
        {canCreate && canRecord && (
          <Link
            to={`/constantes/saisie?patient=${patientId}`}
            className="ml-auto text-sm font-medium text-(--mod) underline hover:bg-slate-100"
          >
            Saisir des constantes
          </Link>
        )}
      </div>
      {isPending ? (
        <p className="mt-2 text-sm text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="mt-2 text-sm text-red-800">{error.message}</p>
      ) : data.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">Aucune constante enregistrée.</p>
      ) : (
        <div className="mt-2">
          <VitalsTable
            rows={data}
            caption="Dernières constantes du patient"
            isAdult={() => isAdult}
            action={
              canUpdate
                ? (row) => (
                    <Link to={`/constantes/${row.id}/corriger`} className="text-xs font-medium text-(--mod) underline">
                      Corriger
                    </Link>
                  )
                : undefined
            }
          />
          {!isAdult && <p className="mt-1 text-xs text-slate-500">Patient de moins de 15 ans : pas de repère adulte affiché.</p>}
        </div>
      )}
    </section>
  )
}
