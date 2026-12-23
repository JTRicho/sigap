import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { DEMO_FACILITY_NAME } from '@/core/config/app'
import { formatDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { DISCHARGE_LABELS, formatFullDateTime, stayPath } from '../components/hospitalizationDisplay'
import { useAdmission } from '../hooks/useHospitalization'
import { useStayRecord } from '../hooks/useStayRecord'

/** Compte rendu de sortie imprimable, remis au patient ou à l'établissement d'accueil. */
export function DischargeReportPage() {
  const { admissionId = '' } = useParams()
  const { user } = useAuth()
  const [printedAt, setPrintedAt] = useState(() => new Date().toISOString())
  // L'heure imprimée est celle de l'impression, pas celle de l'ouverture de la page.
  useEffect(() => {
    const refresh = () => flushSync(() => setPrintedAt(new Date().toISOString()))
    window.addEventListener('beforeprint', refresh)
    return () => window.removeEventListener('beforeprint', refresh)
  }, [])
  const admission = useAdmission(admissionId)
  const record = useStayRecord(admissionId)
  const a = admission.data?.admission
  const patient = admission.data?.patient
  const facility = admission.data?.facility
  const discharge = record.data?.discharges.find((d) => d.status === 'SIGNED')
  const error = admission.error ?? record.error
  const ready = a && patient && discharge && !error

  return (
    <ModulePage
      color="hospitalization"
      title="Compte rendu d’hospitalisation"
      icon="bed"
      actions={ready ? <Button variant="ghost" onClick={() => window.print()}>Imprimer</Button> : undefined}
      footer={<Link to={stayPath(admissionId)} className="text-sm font-medium text-(--mod) underline">Retour au séjour</Link>}
    >
      {error ? (
        <p role="alert" className="text-red-800">Impression impossible. {error.message}</p>
      ) : admission.isPending || record.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : !ready ? (
        <p className="text-slate-700">Aucun compte rendu signé pour ce séjour : rien à imprimer.</p>
      ) : (
        <article className="sigap-print mx-auto max-w-2xl space-y-4 text-sm text-slate-900">
          <header className="flex flex-wrap justify-between gap-2 border-b-2 border-slate-800 pb-2">
            <div>
              <p className="text-base font-semibold">{facility?.name ?? user?.facilityName ?? DEMO_FACILITY_NAME}</p>
              {facility?.address && <p className="text-slate-700">{facility.address}</p>}
              {facility?.phone && <p className="text-slate-700">Tél. {facility.phone}</p>}
              <p className="text-slate-700">{admission.data?.serviceName}</p>
            </div>
            <div className="text-right">
              <p className="text-lg font-semibold">Compte rendu d’hospitalisation</p>
              <p className="font-mono">{a.admission_number}</p>
            </div>
          </header>
          <dl className="grid grid-cols-[10rem_1fr] gap-y-0.5">
            <dt className="text-slate-600">Patient</dt>
            <dd className="font-semibold">{patientFullName(patient)} ({patient.patient_number})</dd>
            <dt className="text-slate-600">Sexe, âge</dt>
            <dd>{patientSexAge(patient)}, né(e) le {formatDate(patient.birth_date)}{patient.birth_date_is_estimated ? ' (estimé)' : ''}</dd>
            <dt className="text-slate-600">Entrée</dt><dd>{a.admitted_at ? formatFullDateTime(a.admitted_at) : '—'}</dd>
            <dt className="text-slate-600">Sortie</dt>
            <dd>
              {a.discharged_at ? formatFullDateTime(a.discharged_at) : 'décidée, départ pas encore confirmé'}
              {' '}({DISCHARGE_LABELS[discharge.discharge_type]}{discharge.destination ? ` : ${discharge.destination}` : ''})
            </dd>
            {discharge.died_at && (<><dt className="text-slate-600">Décès</dt><dd>{formatFullDateTime(discharge.died_at)}</dd></>)}
            <dt className="text-slate-600">Médecin responsable</dt><dd>{admission.data?.doctorName ?? '—'}</dd>
            <dt className="text-slate-600">Allergies</dt><dd className="font-semibold">{a.allergies ?? 'non renseignées'}</dd>
          </dl>
          <Block title="Motif d’hospitalisation" text={a.reason} />
          <Block title="Diagnostic de sortie" text={discharge.final_diagnosis} />
          <Block title="Compte rendu" text={discharge.summary} />
          {discharge.follow_up_instructions && <Block title="Consignes et traitement à la maison" text={discharge.follow_up_instructions} />}
          {discharge.addenda.map((x) => (
            <Block key={x.id} title={`Avenant du ${formatFullDateTime(x.created_at)}, ${x.authorName ?? '—'}`} text={x.content} />
          ))}
          <footer className="space-y-6 border-t border-slate-400 pt-2">
            <p>Signé dans SIGAP le {formatFullDateTime(discharge.signed_at)} par <strong>{discharge.doctorName ?? '—'}</strong>.</p>
            <p>Signature et cachet :</p>
            <p className="pt-8 text-xs text-slate-700">
              Imprimé le {formatFullDateTime(printedAt)}{user?.displayName ? ` par ${user.displayName}` : ''}.
            </p>
          </footer>
        </article>
      )}
    </ModulePage>
  )
}

function Block({ title, text }: { title: string; text: string }) {
  return (
    <section>
      <h3 className="border-b border-slate-400 font-semibold">{title}</h3>
      <p className="whitespace-pre-wrap break-words pt-1">{text}</p>
    </section>
  )
}
