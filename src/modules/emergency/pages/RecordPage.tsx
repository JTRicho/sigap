import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { IssueDocumentLink } from '@/modules/documents/components/IssueDocumentLink'
import { useOpenRecords } from '@/core/workspace/useOpenRecords'
import { CorrectedDeathNotice } from '@/modules/hospitalization/components/DeathCorrection'
import { useCanCorrectDeath } from '@/modules/hospitalization/components/deathCorrectionRules'
import { isNoAllergy, stayPath } from '@/modules/hospitalization/components/hospitalizationDisplay'
import { DeceasedBadge, Field, Notice, Section, StaleNotice } from '@/modules/hospitalization/components/Parts'
import { ImagingOrdersCard } from '@/modules/imaging/components/ImagingOrdersCard'
import { LabOrdersCard } from '@/modules/laboratory/components/LabOrdersCard'
import { patientOpenRecord } from '@/modules/patients/components/patientDisplay'
import { PatientSurgeriesCard } from '@/modules/surgery/components/PatientSurgeriesCard'
import { PatientVitalsCard } from '@/modules/vitals/components/PatientVitalsCard'
import { PatientAllergiesLine } from '@/modules/patients/components/PatientAllergiesLine'
import { CaresSection } from '../components/CaresSection'
import { ARRIVAL_LABELS, CONSCIOUSNESS_LABELS, identityPath, triagePath, visitName, visitSexAge } from '../components/emergencyDisplay'
import { LevelBadge, UnknownBadge } from '../components/Parts'
import { billingText, consultationPath, isPresent, OUTCOME_LABELS, VISIT_STATUS_LABELS } from '../components/recordDisplay'
import { CorrectDeathPanel, DeparturePanel, OpenConsultationButton, OutcomePanel, RevokePanel, UpdatePanel } from '../components/RecordPanels'
import { useLevels } from '../hooks/useEmergency'
import { useBilling, useRecord } from '../hooks/useRecord'
import type { VisitRecord } from '../types'

type Panel = 'update' | 'outcome' | 'revoke' | 'departure' | 'death'
const LINK = 'inline-flex min-h-9 items-center rounded-sm px-3 py-2 text-sm font-medium'
const OUTLINE = `${LINK} border border-slate-300 bg-white text-slate-800 hover:bg-slate-50`

function Summary({ record }: { record: VisitRecord }) {
  const { visit: v, admission } = record
  const billing = useBilling(v.id)
  return (
    <dl className="grid gap-3 rounded-sm border border-slate-200 p-4 sm:grid-cols-3">
      <div className="sm:col-span-3"><Field label="Motif" value={v.reason} /></div>
      <Field label="Arrivé" value={`${formatDayTime(v.arrived_at)} (${ARRIVAL_LABELS[v.arrival_mode]})`} />
      <Field label="Accompagné par" value={v.accompanied_by} />
      <Field label="Place" value={v.location} />
      <Field label="Pris en charge" value={v.care_started_at && `${formatDayTime(v.care_started_at)} par ${record.careStartedByName ?? '—'}`} />
      {v.observation_since && <Field label="En observation depuis" value={formatDayTime(v.observation_since)} />}
      {v.status !== 'CANCELLED' && (
        <Field label="Paiement (n’empêche jamais les soins ni le départ)"
          value={billing.data ? billingText(billing.data) : billing.isError ? 'état illisible pour l’instant' : 'chargement…'} />
      )}
      {v.outcome && (
        <div className="space-y-1 sm:col-span-3">
          <Field label="Suite" value={[
            OUTCOME_LABELS[v.outcome], v.destination, v.died_at && `le ${formatDayTime(v.died_at)}`,
            v.outcome_at && `décidé le ${formatDayTime(v.outcome_at)} par ${record.outcomeByName ?? '—'}`,
          ].filter(Boolean).join(', ')} />
          {v.outcome_notes && <p className="whitespace-pre-line text-sm text-slate-800">{v.outcome_notes}</p>}
          {admission && <p className="text-sm"><Link to={stayPath(admission.id)} className="underline">Hospitalisation {admission.admission_number}</Link></p>}
        </div>
      )}
      {v.status === 'IN_CARE' && v.revoke_reason && v.revoke_reason !== v.death_correction_reason && <div className="sm:col-span-3"><Field label="Décision précédente annulée" value={v.revoke_reason} /></div>}
      {v.departed_at && <Field label="Parti" value={`${formatDayTime(v.departed_at)}, noté par ${record.departedByName ?? '—'}`} />}
      {v.cancelled_at && <div className="sm:col-span-3"><Field label="Annulée" value={`${formatDayTime(v.cancelled_at)} par ${record.cancelledByName ?? '—'} : ${v.cancel_reason ?? ''}`} /></div>}
    </dl>
  )
}

function Triages({ record }: { record: VisitRecord }) {
  const levels = useLevels()
  const nameOf = (level: number) => levels.data?.find((l) => l.level === level)?.name
  return (
    <Section title="Tri">
      {record.triages.length === 0 ? <p className="text-sm text-slate-600">Pas encore trié.</p> : (
        <ul className="divide-y divide-slate-100 text-sm">
          {record.triages.map((t) => (
            <li key={t.id} className="space-y-0.5 py-2 text-slate-800">
              <p className="flex flex-wrap items-center gap-2">
                <LevelBadge level={t.level} name={nameOf(t.level)} />
                <span className="text-xs text-slate-600">le {formatDayTime(t.triaged_at)} par {t.authorName ?? '—'}</span>
              </p>
              {t.suggestion.length > 0 && <p>{t.suggestion.map((s) => s.label).join(' ; ')}</p>}
              {(t.consciousness || t.pain_score !== null) && (
                <p>{[t.consciousness && CONSCIOUSNESS_LABELS[t.consciousness], t.pain_score !== null && `douleur ${t.pain_score}/10`].filter(Boolean).join(' · ')}</p>
              )}
              {t.override_reason && (
                <p className="font-medium text-amber-900">
                  Moins grave que le niveau proposé{t.suggested_level && ` (${nameOf(t.suggested_level) ?? t.suggested_level})`} : {t.override_reason}
                </p>
              )}
              {t.notes && <p>{t.notes}</p>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

/** Dossier d'un passage : tri, consultation, soins, suite et départ. */
export function RecordPage() {
  const { visitId = '' } = useParams()
  return <Record key={visitId} visitId={visitId} />
}

function Record({ visitId }: { visitId: string }) {
  const { user } = useAuth()
  const canTreat = useCan('emergency.treat')
  const canTriage = useCan('emergency.triage')
  const canCorrectDeath = useCanCorrectDeath()
  const canSeeConsultations = useCan('consultation.view')
  const canRecordVitals = useCan('vitals.create')
  const levels = useLevels()
  const query = useRecord(visitId)
  const { data: record, isPending, error } = query
  const [panel, setPanel] = useState<Panel | null>(null)
  const [opening, setOpening] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  // Le patient devient le dossier en cours : le panneau de droite ne montre jamais un autre patient.
  const { open: openRecord } = useOpenRecords()
  const patient = record?.patient
  useEffect(() => {
    if (patient) openRecord(patientOpenRecord(patient))
  }, [patient, openRecord])

  if (!record || !patient) {
    return (
      <ModulePage color="emergency" title="Dossier des urgences" icon="alert">
        {isPending ? <p className="text-slate-600">Chargement…</p>
          : error ? <Notice tone="error">{error.message}</Notice>
            : <p className="text-slate-700">Ce passage est introuvable. <Link to="/urgences" className="underline">Retour au tableau</Link></p>}
      </ModulePage>
    )
  }
  const v = record.visit
  const present = isPresent(v)
  const deceased = patient.status === 'DECEASED'
  const consultation = record.consultations.find((c) => c.encounter_id === v.encounter_id && c.status !== 'ABANDONED')
  const draft = consultation?.status === 'DRAFT'
  // Décès enregistré ailleurs après une autre décision : le médecin annule puis déclare le décès.
  const deathToDeclare = v.status === 'ORIENTED' && deceased && v.outcome !== 'DECEASED'
  const allowed: { [P in Panel]: boolean } = {
    update: present && (canTriage || canTreat),
    outcome: v.status === 'IN_CARE' && canTreat && consultation?.status === 'SIGNED',
    revoke: v.status === 'ORIENTED' && canTreat && v.outcome !== 'DECEASED',
    departure: v.status === 'ORIENTED' && (canTriage || canTreat) && v.outcome !== 'HOSPITALIZED' && !deathToDeclare,
    death: v.outcome === 'DECEASED' && canCorrectDeath(v.outcome_by),
  }
  // On relit le dossier avant d'ouvrir : le panneau part de la dernière version.
  const open = (p: Panel) => {
    setOpening(true)
    setMessage(null)
    void query.refetch().finally(() => { setOpening(false); setPanel(p) })
  }
  const panelProps = { record, blocked: panel !== null && !allowed[panel], onClose: () => setPanel(null), onDone: (m: string) => { setPanel(null); setMessage(m) } }
  const version = { id: v.id, updatedAt: v.updated_at }

  return (
    <ModulePage color="emergency" title={`Urgences ${v.visit_number}`} icon="alert">
      <div className="max-w-6xl space-y-4">
        {/* Nom et allergies restent visibles pendant qu'on écrit plus bas. */}
        <div className="sticky -top-5 z-10 -mx-6 -mt-5 space-y-1 border-b border-slate-200 bg-white px-6 pb-3 pt-5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-light text-(--mod)"><Link to={`/patients/${patient.id}`} className="hover:underline">{visitName(patient)}</Link></h2>
            <LevelBadge level={v.triage_level} name={levels.data?.find((l) => l.level === v.triage_level)?.name} />
            {v.identity_pending && <UnknownBadge />}
            {deceased && <DeceasedBadge />}
            <span className="text-sm font-semibold text-slate-800">{VISIT_STATUS_LABELS[v.status]}</span>
            <Link to="/urgences" className="ml-auto text-sm underline">Retour au tableau</Link>
          </div>
          <p className="text-sm text-slate-700">{visitSexAge(patient)} · <span className="font-mono">{patient.patient_number}</span></p>
          <p className={`text-sm ${v.allergies === null ? 'font-semibold text-amber-900' : isNoAllergy(v.allergies) ? 'text-slate-700' : 'font-bold text-red-800'}`}>
            {v.allergies === null ? 'Allergies pas encore demandées' : `Allergies : ${v.allergies}`}
          </p>
          <PatientAllergiesLine patientId={patient.id} document={v.visit_number} />
        </div>
        <StaleNotice query={query} />
        <div role="status">{message && <Notice tone="info">{message}</Notice>}</div>
        {deathToDeclare && (
          <Notice tone="error">Ce patient est décédé depuis la décision. Le médecin annule la décision, puis déclare le décès.</Notice>
        )}
        {!panel && present && (
          <div className="flex flex-wrap items-start gap-2">
            {v.status === 'WAITING' && canTreat && <OpenConsultationButton mode="start" visit={version} name={visitName(patient)} />}
            {v.status === 'IN_CARE' && draft && canTreat && (
              <Link to={consultationPath(consultation.id, v.id)} className={`${LINK} bg-(--mod) text-white hover:brightness-95`}>
                {consultation.doctor_id === user?.userId ? 'Continuer la consultation' : `Consultation de ${consultation.doctorName ?? 'un confrère'}`}
              </Link>
            )}
            {allowed.outcome && <Button variant="module" disabled={opening} onClick={() => open('outcome')}>Décider la suite</Button>}
            {allowed.departure && <Button variant="module" disabled={opening} onClick={() => open('departure')}>Confirmer le départ</Button>}
            {v.status === 'IN_CARE' && consultation?.status === 'SIGNED' && canTreat && <OpenConsultationButton mode="restart" visit={version} name={visitName(patient)} />}
            {allowed.revoke && <Button variant="outline" disabled={opening} onClick={() => open('revoke')}>Annuler la décision</Button>}
            {canTriage && v.outcome !== 'DECEASED' && <Link to={triagePath(v.id)} className={OUTLINE}>{v.triage_level ? 'Trier de nouveau' : 'Trier'}</Link>}
            {canRecordVitals && !deceased && (
              <Link to={`/constantes/saisie?patient=${patient.id}&venue=${v.encounter_id}&urgence=${v.id}`} className={OUTLINE}>Prendre les constantes</Link>
            )}
            {allowed.update && <Button variant="outline" disabled={opening} onClick={() => open('update')}>Place, observation, allergies</Button>}
            {v.identity_pending && (canTriage || canTreat) && <Link to={identityPath(v.id)} className={OUTLINE}>Compléter l’identité</Link>}
          </div>
        )}
        {!panel && v.status !== 'WAITING' && !v.identity_pending && <IssueDocumentLink patientId={patient.id} consultation={consultation?.id} venue={v.encounter_id} />}
        {!panel && allowed.death && (
          <Button variant="outline" disabled={opening} onClick={() => open('death')}>Corriger un décès déclaré par erreur…</Button>
        )}
        {!panel && v.status === 'IN_CARE' && draft && canTreat && (
          <p className="text-sm text-slate-700">La suite se décide une fois la consultation signée.</p>
        )}
        {!panel && v.status === 'ORIENTED' && v.outcome === 'HOSPITALIZED' && !deathToDeclare && (
          <p className="text-sm text-slate-700">Le patient attend son lit : le passage se termine tout seul quand il y est installé.</p>
        )}
        {panel && !allowed[panel] && (
          <Notice tone="error">Ce passage a changé entre-temps : cette action n’est plus possible. Copiez votre texte si besoin, puis fermez.</Notice>
        )}
        {panel === 'update' && <UpdatePanel {...panelProps} />}
        {panel === 'outcome' && <OutcomePanel {...panelProps} />}
        {panel === 'revoke' && <RevokePanel {...panelProps} />}
        {panel === 'departure' && <DeparturePanel {...panelProps} />}
        {panel === 'death' && <CorrectDeathPanel {...panelProps} />}
        <CorrectedDeathNotice row={v} name={record.deathCorrectedByName} />
        <Summary record={record} />
        {v.status !== 'CANCELLED' && <CaresSection record={record} />}
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Triages record={record} />
          {canSeeConsultations && (
            <Section title="Consultations de ce passage">
              {record.consultations.length === 0 ? <p className="text-sm text-slate-600">Aucune pour l’instant.</p> : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {record.consultations.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-2 py-1.5">
                      <Link to={consultationPath(c.id, v.id)} className="font-mono text-(--mod) underline">{c.consultation_number}</Link>
                      <span className="text-slate-800">{c.doctorName ?? '—'}, le {formatDayTime(c.consultation_date)}</span>
                      <span className="ml-auto text-slate-600">{c.status === 'SIGNED' ? 'signée' : c.status === 'ABANDONED' ? 'abandonnée' : 'en cours'}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}
        </div>
        <PatientVitalsCard patientId={patient.id} birthDate={patient.birth_date} canRecord={false} />
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <LabOrdersCard patientId={patient.id} deceased={deceased} title="Examens de ce passage" canRequestHere={present && consultation !== undefined}
            origin={consultation && { consultationId: consultation.id }} filter={(o) => record.consultations.some((c) => c.id === o.consultation_id)} />
          <ImagingOrdersCard patientId={patient.id} deceased={deceased} title="Radiologie de ce passage" canRequestHere={present && consultation !== undefined}
            origin={consultation && { consultationId: consultation.id }} filter={(o) => record.consultations.some((c) => c.id === o.consultation_id)} />
          <PatientSurgeriesCard patientId={patient.id} deceased={deceased} />
        </div>
      </div>
    </ModulePage>
  )
}
