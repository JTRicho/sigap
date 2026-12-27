import { Link } from 'react-router'
import { formatDate, formatDayTime } from '@/core/format/dates'
import type { ConsultationDetail } from '../types'
import { CARE_LABELS } from '@/modules/hospitalization/components/careDisplay'
import { careText, rhythmText } from './careSheetDisplay'
import { SafetyAlerts } from './SafetyAlerts'
import { diagnosisLabel, medicationLabel, posology } from './consultationForm'

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1">
      <h3 className="text-sm font-semibold text-(--mod)">{title}</h3>
      {children}
    </section>
  )
}

const empty = <p className="text-sm text-slate-500">Non renseigné.</p>

/** Lecture d'une consultation (signée, ou brouillon d'un confrère). */
export function ConsultationView({ detail }: { detail: ConsultationDetail }) {
  const c = detail.consultation
  const primary = detail.diagnoses.filter((d) => d.diagnosis_type === 'PRIMARY')
  const secondary = detail.diagnoses.filter((d) => d.diagnosis_type === 'SECONDARY')
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-700">
        <span className="font-mono">{c.consultation_number}</span> · {formatDayTime(c.consultation_date)}
        {' · '}
        {c.status === 'SIGNED'
          ? `Signée par ${detail.signerName ?? '—'} le ${formatDayTime(c.signed_at as string)}`
          : c.status === 'ABANDONED'
            ? `Abandonnée par ${detail.doctorName ?? '—'} le ${formatDayTime(c.abandoned_at as string)}`
            : `Brouillon en cours de rédaction par ${detail.doctorName ?? '—'}`}
      </p>
      {c.status === 'ABANDONED' && (
        <section className="rounded-sm border-l-4 border-slate-500 bg-slate-100 px-3 py-2">
          <h3 className="text-sm font-semibold text-slate-900">Motif de l’abandon</h3>
          <p className="whitespace-pre-line">{c.abandon_reason}</p>
          {detail.prescription && (
            <p className="mt-1 text-sm text-slate-700">L’ordonnance ci-dessous n’a jamais été délivrée.</p>
          )}
        </section>
      )}
      <Block title="Motif">{c.reason ? <p className="whitespace-pre-line">{c.reason}</p> : empty}</Block>
      {c.history_of_illness && (
        <Block title="Histoire de la maladie"><p className="whitespace-pre-line">{c.history_of_illness}</p></Block>
      )}
      <Block title="Examen et observation">
        {c.clinical_notes ? <p className="whitespace-pre-line">{c.clinical_notes}</p> : empty}
      </Block>
      <Block title="Diagnostics">
        {detail.diagnoses.length === 0 ? empty : (
          <ul className="list-disc pl-5">
            {primary.map((d) => <li key={d.id}><span className="font-semibold">Principal :</span> {diagnosisLabel(d)}</li>)}
            {secondary.map((d) => <li key={d.id}>{diagnosisLabel(d)}</li>)}
          </ul>
        )}
      </Block>
      {detail.cares.length > 0 && (
        <Block title="Plan de traitement : soins à faire">
          <ol className="list-decimal pl-5">
            {detail.cares.map((x) => (
              <li key={x.id}>
                <span className="font-medium">{careText(x)}</span>
                <span className="text-slate-700"> ({CARE_LABELS[x.care_type].toLowerCase()}), {rhythmText(x)}</span>
                {x.instructions && <span className="block text-sm text-slate-700">{x.instructions}</span>}
                {x.status === 'STOPPED' && <span className="block text-sm font-medium text-amber-900">Arrêté : {x.stop_reason}</span>}
              </li>
            ))}
          </ol>
          {c.status === 'SIGNED' && (
            <Link to={`/feuille-de-soins/${c.patient_id}`} className="text-sm text-(--mod) underline">Voir la feuille de soins</Link>
          )}
        </Block>
      )}
      <Block title="Ordonnance">
        {!detail.prescription ? <p className="text-sm text-slate-500">Aucun médicament prescrit.</p> : (
          <>
            {detail.prescription.prescription_number && (
              <p className="text-sm text-slate-700">N° <span className="font-mono">{detail.prescription.prescription_number}</span></p>
            )}
            <ol className="list-decimal pl-5">
              {detail.prescription.items.map((i) => (
                <li key={i.id}>
                  <span className="font-medium">{medicationLabel(i)}</span>
                  {posology(i) && <span className="text-slate-700"> : {posology(i)}</span>}
                </li>
              ))}
            </ol>
            {detail.prescription.instructions && <p className="text-sm text-slate-700">{detail.prescription.instructions}</p>}
          </>
        )}
      </Block>
      {detail.safety && detail.safety.alerts.length > 0 && (
        <Block title={detail.safety.override_reason ? 'Prescrit malgré une alerte' : 'Alertes à la signature'}>
          <SafetyAlerts alerts={detail.safety.alerts} />
          {detail.safety.override_reason && (
            <p><span className="font-semibold">Raison du médecin :</span> {detail.safety.override_reason}</p>
          )}
        </Block>
      )}
      <Block title="Conduite à tenir">
        {c.treatment_plan ? <p className="whitespace-pre-line">{c.treatment_plan}</p> : empty}
        {c.follow_up_date && <p className="text-sm text-slate-700">Contrôle prévu le {formatDate(c.follow_up_date)}.</p>}
      </Block>
      {detail.addenda.length > 0 && (
        <Block title="Avenants">
          <ol className="space-y-2">
            {detail.addenda.map((a) => (
              <li key={a.id} className="rounded-sm border-l-4 border-(--mod) bg-slate-50 px-3 py-2">
                <p className="text-xs text-slate-600">{formatDayTime(a.created_at)} · {a.author_name ?? '—'}</p>
                <p className="whitespace-pre-line">{a.content}</p>
              </li>
            ))}
          </ol>
        </Block>
      )}
    </div>
  )
}
