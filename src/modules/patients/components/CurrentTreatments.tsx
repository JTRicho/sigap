import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime, formatTimestampDate } from '@/core/format/dates'
import { PatientCareSheet } from '@/modules/consultations/components/PatientCareSheet'
import { recordPath } from '@/modules/emergency/components/recordDisplay'
import { CARE_LABELS, scheduleText } from '@/modules/hospitalization/components/careDisplay'
import { stayPath } from '@/modules/hospitalization/components/hospitalizationDisplay'
import { useCareOrders } from '@/modules/hospitalization/hooks/useCare'
import { usePatientAdmissions } from '@/modules/hospitalization/hooks/useHospitalization'
import { useMedicalSummary } from '../hooks/useMedicalSummary'
import { useTimeline } from '../hooks/useTimeline'
import { pendingText, prescribedText } from './timelineDisplay'

const PRESCRIPTIONS = 5

function Card({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-sm border border-slate-200 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={id} className="mr-auto text-base font-semibold text-slate-800">{title}</h3>
        {aside}
      </div>
      <div className="mt-2">{children}</div>
    </section>
  )
}

/** Attente ou refus de la base, avant de montrer une liste. */
function state(query: { isPending: boolean; isError: boolean; error: Error | null }): ReactNode {
  if (query.isPending) return <p className="text-slate-600">Chargement…</p>
  return query.isError ? <p role="alert" className="text-red-800">{query.error?.message}</p> : null
}

function LongTermTreatments({ patientId }: { patientId: string }) {
  const summary = useMedicalSummary(patientId, true)
  const active = (summary.data?.treatments ?? []).filter((t) => t.status === 'ACTIVE')
  const none = summary.data?.none?.no_current_treatments_at
  return (
    <Card id="long-term-title" title="Traitements au long cours"
      aside={<Link to={`/patients/${patientId}?onglet=resume`} className="text-(--mod) underline">Compléter dans le résumé médical</Link>}>
      {state(summary) ?? (active.length === 0 ? (
        <p className="text-slate-700">
          {none ? `Aucun traitement en cours, dit le ${formatTimestampDate(none)}.` : 'Non renseigné : posez la question au patient.'}
        </p>
      ) : (
        <ul className="space-y-1">
          {active.map((t) => (
            <li key={t.id}>
              <span className="font-semibold">{t.medication?.name ?? t.free_text}</span>
              {[t.posology, t.reason && `pour : ${t.reason}`, t.started_on && `depuis le ${formatDate(t.started_on)}`]
                .filter(Boolean).map((part) => ` · ${part}`).join('')}
            </li>
          ))}
        </ul>
      ))}
    </Card>
  )
}

function StayCares({ admissionId, number }: { admissionId: string; number: string }) {
  const orders = useCareOrders(admissionId)
  const active = (orders.data ?? []).filter((o) => o.status === 'ACTIVE' && (!o.end_at || Date.parse(o.end_at) > orders.dataUpdatedAt))
  return (
    <Card id="stay-cares-title" title="Soins prescrits pendant le séjour en cours"
      aside={<Link to={stayPath(admissionId)} className="text-(--mod) underline">Ouvrir le séjour {number}</Link>}>
      {state(orders) ?? (active.length === 0 ? (
        <p className="text-slate-700">Aucun soin prescrit en cours.</p>
      ) : (
        <ul className="space-y-1">
          {active.map((o) => (
            <li key={o.id}>
              <span className="font-semibold">{o.label}</span>
              {[CARE_LABELS[o.care_type], o.dose, o.route, scheduleText(o),
                Date.parse(o.start_at) > orders.dataUpdatedAt && o.schedule_type !== 'ONCE' && `à partir du ${formatFullDayTime(o.start_at)}`, o.instructions].filter(Boolean).map((part) => ` · ${part}`).join('')}
            </li>
          ))}
        </ul>
      ))}
    </Card>
  )
}

/** Soins prescrits aux urgences et pas encore faits. */
function EmergencyCares({ patientId }: { patientId: string }) {
  const timeline = useTimeline(patientId, ['EMERGENCY'], 5)
  if (timeline.isError) return <p role="alert" className="text-sm text-red-800">{timeline.error.message}</p>
  return timeline.data?.map((e) => e.kind === 'EMERGENCY' && e.details.pending_cares && (
    <Card key={e.ref_id} id={`emergency-cares-${e.ref_id}`} title="Soins prescrits aux urgences, pas encore faits"
      aside={<Link to={recordPath(e.ref_id)} className="text-(--mod) underline">Ouvrir le dossier des urgences</Link>}>
      <ul className="space-y-1">{e.details.pending_cares.map((c, i) => <li key={i}>{pendingText(c)}</li>)}</ul>
    </Card>
  ))
}

function RecentPrescriptions({ patientId }: { patientId: string }) {
  const timeline = useTimeline(patientId, ['PRESCRIPTION'], PRESCRIPTIONS)
  return (
    <Card id="prescriptions-title" title="Dernières ordonnances"
      aside={<Link to={`/patients/${patientId}?onglet=documents`} className="text-(--mod) underline">Toutes les ordonnances</Link>}>
      {state(timeline) ?? (timeline.data?.length === 0 ? (
        <p className="text-slate-700">Aucune ordonnance signée.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {timeline.data?.map((e) => e.kind === 'PRESCRIPTION' && (
            <li key={e.ref_id} className="py-1.5">
              <p className="text-slate-600">
                <Link to={`/consultations/${e.details.consultation_id}/ordonnance`} className="font-mono text-(--mod) underline">{e.ref_number}</Link>
                {` du ${formatTimestampDate(e.occurred_at)}${e.author_name ? `, ${e.author_name}` : ''}`}
              </p>
              <ul className="list-disc pl-5">
                {e.details.items.map((item, i) => <li key={i}>{prescribedText(item)}</li>)}
              </ul>
            </li>
          ))}
        </ul>
      ))}
    </Card>
  )
}

/** Ce que le patient reçoit en ce moment : traitements au long cours, soins du séjour et de la consultation, dernières ordonnances. */
export function CurrentTreatments({ patientId, patientName }: { patientId: string; patientName: string }) {
  const canViewStay = useCan('hospitalization.view_record')
  const canViewConsultations = useCan('consultation.view')
  const canViewEmergency = useCan('emergency.view_record')
  const admissions = usePatientAdmissions(patientId, canViewStay)
  const stay = admissions.data?.find((a) => a.status === 'ADMITTED' || a.status === 'DISCHARGE_ORDERED')
  const hidden = [
    !canViewStay && 'les soins prescrits en hospitalisation', !canViewEmergency && 'les soins prescrits aux urgences',
    !canViewConsultations && 'les ordonnances et les soins prescrits en consultation',
  ].filter(Boolean)
  return (
    <>
      {hidden.length > 0 && (
        <p className="text-sm text-amber-900">Votre profil ne permet pas de lire ici : {hidden.join(', ')}. Le patient peut recevoir d’autres traitements que ceux affichés.</p>
      )}
      <LongTermTreatments patientId={patientId} />
      {canViewEmergency && <EmergencyCares patientId={patientId} />}
      {canViewStay && (admissions.isPending ? (
        <p className="text-sm text-slate-600">Chargement des séjours…</p>
      ) : admissions.isError ? (
        <p role="alert" className="text-sm text-red-800">{admissions.error.message}</p>
      ) : stay ? (
        <StayCares admissionId={stay.id} number={stay.admission_number} />
      ) : (
        <p className="text-sm text-slate-600">Pas de séjour d’hospitalisation en cours.</p>
      ))}
      {canViewConsultations && <PatientCareSheet patientId={patientId} patientName={patientName} />}
      {canViewConsultations && <RecentPrescriptions patientId={patientId} />}
    </>
  )
}
