import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatFullDayTime } from '@/core/format/dates'
import { usePatientConsultations } from '../hooks/useConsultations'
import { PATIENT_CONSULTATIONS_LIMIT } from '../types'

/** Encadré « Consultations » de la fiche patient (soignants seulement). */
export function PatientConsultationsCard({ patientId }: { patientId: string }) {
  const canView = useCan('consultation.view')
  const { data, isPending, isError, error } = usePatientConsultations(patientId, canView)
  if (!canView) return null
  return (
    <section aria-labelledby="consultations-title" className="rounded-sm border border-slate-200 p-4">
      <h3 id="consultations-title" className="text-base font-semibold text-slate-800">Consultations</h3>
      {isPending ? (
        <p className="mt-2 text-sm text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="mt-2 text-sm text-red-800">{error.message}</p>
      ) : data.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">Aucune consultation.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {data.map((c) => (
            <li key={c.id} className="py-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Link to={`/consultations/${c.id}`} className="font-mono text-(--mod) underline">{c.consultation_number}</Link>
                <span className="text-slate-600">{formatFullDayTime(c.consultation_date)}</span>
                {c.status === 'ABANDONED' && (
                  <span className="rounded-sm bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-slate-800">abandonnée</span>
                )}
                {c.status === 'DRAFT' && (
                  <span className="rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">brouillon</span>
                )}
                <span className="ml-auto text-slate-600">{c.doctorName ?? '—'}</span>
              </div>
              <p className="text-slate-800">{c.primaryDiagnosis ?? c.reason ?? '—'}</p>
              {c.otherDiagnoses.length > 0 && <p className="text-slate-600">Associés : {c.otherDiagnoses.join(', ')}</p>}
              {c.abandon_reason && <p className="text-slate-600">Motif de l’abandon : {c.abandon_reason}</p>}
            </li>
          ))}
          {data.length >= PATIENT_CONSULTATIONS_LIMIT && (
            <li className="py-1.5 text-xs text-slate-600">Seules les {PATIENT_CONSULTATIONS_LIMIT} dernières sont listées ici ; les plus anciennes sont dans la chronologie.</li>
          )}
        </ul>
      )}
    </section>
  )
}
