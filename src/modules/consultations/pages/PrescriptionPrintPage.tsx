import { Link, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { DEMO_FACILITY_NAME, DEMO_TIMEZONE } from '@/core/config/app'
import { formatAge, formatDate, formatTimestampDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { patientFullName } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { medicationLabel, posology } from '../components/consultationForm'
import { useConsultation } from '../hooks/useConsultations'

const timeFormat = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: DEMO_TIMEZONE })

/** Ordonnance signée, prévue pour l'impression depuis le navigateur. */
export function PrescriptionPrintPage() {
  const { consultationId = '' } = useParams()
  const { user } = useAuth()
  const { data, isPending, isError, error } = useConsultation(consultationId)
  const patientQuery = usePatient(data?.consultation.patient_id ?? '')
  const patient = patientQuery.data?.patient
  const prescription = data?.prescription
  const printable = data?.consultation.status === 'SIGNED' && prescription?.prescription_number

  return (
    <ModulePage
      color="consultation"
      title="Ordonnance"
      icon="stethoscope"
      actions={printable && patient ? <Button variant="ghost" onClick={() => window.print()}>Imprimer</Button> : undefined}
      footer={<Link to={`/consultations/${consultationId}`} className="text-sm font-medium text-(--mod) underline">Retour à la consultation</Link>}
    >
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !data || !prescription ? (
        <p className="text-slate-700">Cette consultation n’a pas d’ordonnance.</p>
      ) : !printable ? (
        <p className="text-slate-700">
          {data.consultation.status === 'ABANDONED'
            ? 'Cette consultation a été abandonnée : son ordonnance n’a pas été délivrée.'
            : 'L’ordonnance sera imprimable une fois la consultation signée.'}
        </p>
      ) : patientQuery.isError ? (
        <p role="alert" className="text-red-800">{patientQuery.error.message}</p>
      ) : !patient ? (
        <p className="text-slate-600">Chargement…</p>
      ) : (
        <article className="sigap-print mx-auto max-w-xl space-y-5 text-sm text-slate-900">
          <header className="flex items-start justify-between gap-4 border-b border-slate-300 pb-3">
            <div>
              <p className="text-base font-semibold">{DEMO_FACILITY_NAME}</p>
              {user?.facilityName && <p className="text-slate-600">{user.facilityName}</p>}
              <p className="mt-1 font-semibold">{data.signerName}</p>
            </div>
            <div className="text-right">
              <p className="text-lg font-semibold">Ordonnance</p>
              <p className="font-mono">{prescription.prescription_number}</p>
              <p>
                Le {formatTimestampDate(prescription.prescription_date)} à{' '}
                {timeFormat.format(new Date(prescription.prescription_date as string))}
              </p>
            </div>
          </header>
          <p>
            <span className="text-slate-600">Patient : </span>
            <span className="font-semibold">{patientFullName(patient)}</span>
            {' · '}{/* Âge au jour de l'ordonnance (une réimpression garde l'âge d'alors). */}
            {formatAge(patient.birth_date, patient.birth_date_is_estimated, todayIso(new Date(prescription.prescription_date as string)))}
            {' · '}<span className="font-mono">{patient.patient_number}</span>
          </p>
          <ol className="list-decimal space-y-2 pl-5">
            {prescription.items.map((i) => (
              <li key={i.id}>
                <p className="font-semibold">{medicationLabel(i)}</p>
                {posology(i) && <p>{posology(i)}</p>}
              </li>
            ))}
          </ol>
          {prescription.instructions && <p className="whitespace-pre-line">{prescription.instructions}</p>}
          {data.consultation.follow_up_date && <p>À revoir le {formatDate(data.consultation.follow_up_date)}.</p>}
          <footer className="flex justify-end pt-8">
            <div className="w-56 border-t border-slate-400 pt-1 text-center text-slate-600">Signature et cachet</div>
          </footer>
        </article>
      )}
    </ModulePage>
  )
}
