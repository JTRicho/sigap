import { addDays } from '@/modules/appointments/components/appointmentDisplay'
import { toLocalInput, toTimestamp } from '@/modules/hr/components/scheduleDisplay'
import type { IssueInput } from '../services/documentService'
import type { DocumentDraft, DocumentKind, DocumentSources, MedicalDocument } from '../types'

export const EMPTY_DRAFT: DocumentDraft = {
  kind: '', exam: '', admissionId: '', encounterId: '', body: '', diagnosisRequested: false, diagnosis: '', restFrom: '', restDays: '',
  extendsId: '', confirmLong: false, careFrom: '', careTo: '', diedAt: '', examinedAt: '', legalObstacle: '', replaceReason: '',
}

export const LONG_REST_DAYS = 30
export const canHaveDiagnosis = (kind: DocumentDraft['kind']) => kind === 'REST' || kind === 'HOSPITALIZATION' || kind === 'CARE'

/** Pourquoi ce document n'est pas possible pour ce patient, ou null. */
export function unavailable(kind: DocumentKind, s: DocumentSources, deceased: boolean, replacing: boolean): string | null {
  const noExam = !s.consultations?.length && !s.emergencies?.length && !s.admissions?.length
  switch (kind) {
    case 'GENERAL': return noExam ? 'Aucun examen par vous, ni passage aux urgences, ni séjour.' : null
    case 'REST':
      if (deceased) return 'Patient décédé.'
      return noExam ? 'Aucun examen par vous, ni passage aux urgences, ni séjour.' : null
    case 'HOSPITALIZATION': return s.admissions?.length ? null : 'Le patient n’a jamais été installé dans un lit.'
    case 'CARE': return s.care_days?.length ? null : 'Aucun soin noté dans le dossier.'
    case 'PRESENCE': return s.encounters.length ? null : 'Aucune venue enregistrée.'
    case 'DEATH':
      if (!deceased) return 'Le décès n’est pas déclaré dans SIGAP.'
      if (!s.death) return 'Le lieu du décès n’est pas noté dans le dossier.'
      return s.death.issued_number && !replacing ? `Déjà délivré : ${s.death.issued_number}.` : null
  }
}

type Origin = { consultation: string | null; sejour: string | null; urgence: string | null; venue: string | null }

/** Départ du formulaire : l'examen d'où l'on vient, sinon le plus récent. */
export function initialDraft(s: DocumentSources, origin: Origin, today: string): DocumentDraft {
  const asked = [['consultation', origin.consultation, s.consultations], ['urgence', origin.urgence, s.emergencies], ['sejour', origin.sejour, s.admissions]] as const
  const from = asked.find(([, id, rows]) => id && rows?.some((r) => r.id === id))
  const latest = [
    ...(s.consultations ?? []).map((c) => ({ key: `consultation:${c.id}`, at: c.examined_at })),
    ...(s.emergencies ?? []).map((v) => ({ key: `urgence:${v.id}`, at: v.examined_at })),
    ...(s.admissions ?? []).map((a) => ({ key: `sejour:${a.id}`, at: a.discharged_at ?? new Date().toISOString() })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
  const lastCare = s.care_days?.[0]?.day ?? ''
  return {
    ...EMPTY_DRAFT,
    exam: from ? `${from[0]}:${from[1]}` : (latest?.key ?? ''),
    admissionId: s.admissions?.find((a) => a.id === origin.sejour)?.id ?? s.admissions?.[0]?.id ?? '',
    encounterId: s.encounters.find((e) => e.id === origin.venue)?.id ?? s.encounters[0]?.id ?? '',
    restFrom: today,
    careFrom: lastCare,
    careTo: lastCare,
    diedAt: s.death?.died_at ? toLocalInput(s.death.died_at) : '',
  }
}

/** Correction : on repart du document à remplacer. */
export function draftFrom(d: MedicalDocument, base: DocumentDraft): DocumentDraft {
  const f = d.content.facts
  const days = f.care_days ?? []
  return {
    ...base,
    kind: d.kind,
    exam: d.consultation_id ? `consultation:${d.consultation_id}` : d.emergency_visit_id ? `urgence:${d.emergency_visit_id}`
      : d.admission_id ? `sejour:${d.admission_id}` : base.exam,
    admissionId: d.admission_id ?? base.admissionId,
    encounterId: d.encounter_id ?? base.encounterId,
    body: f.body ?? '',
    diagnosis: f.diagnosis ?? '',
    diagnosisRequested: f.diagnosis !== undefined,
    restFrom: f.rest_from ?? base.restFrom,
    restDays: f.rest_days ? String(f.rest_days) : '',
    extendsId: d.extends_document_id ?? '',
    careFrom: days[0]?.day ?? base.careFrom,
    careTo: days.at(-1)?.day ?? base.careTo,
    diedAt: f.died_at ? toLocalInput(f.died_at) : base.diedAt,
    examinedAt: f.examined_at ? toLocalInput(f.examined_at) : '',
    legalObstacle: f.legal_obstacle === undefined ? '' : f.legal_obstacle ? 'oui' : 'non',
  }
}

/** Dernier jour de repos, premier jour compris ; vide tant que la saisie est incomplète. */
export function restUntil(d: Pick<DocumentDraft, 'restFrom' | 'restDays'>): string {
  const days = Number(d.restDays)
  return d.restFrom && Number.isInteger(days) && days >= 1 && days <= 365 ? addDays(d.restFrom, days - 1) : ''
}

/** Contrôles avant l'aperçu ; la base refait les mêmes et connaît le dossier. */
export function draftProblem(d: DocumentDraft, replacing: boolean): string | null {
  if (!d.kind) return 'Choisissez le document à délivrer.'
  if ((d.kind === 'GENERAL' || d.kind === 'REST') && !d.exam) return 'Choisissez l’examen sur lequel s’appuie le certificat.'
  if (d.kind === 'GENERAL' && !d.body.trim()) return 'Écrivez ce que vous avez constaté.'
  if (d.kind === 'REST') {
    if (!restUntil(d)) return 'Indiquez le premier jour de repos et sa durée (1 à 365 jours).'
    if (Number(d.restDays) > LONG_REST_DAYS && !d.confirmLong) return `Ce repos dure plus de ${LONG_REST_DAYS} jours : cochez la confirmation.`
  }
  if (d.kind === 'CARE' && (!d.careFrom || !d.careTo)) return 'Indiquez la période des soins.'
  if (d.kind === 'DEATH') {
    if (!d.diedAt || !d.examinedAt) return 'Indiquez l’heure du décès et celle du constat.'
    if (!d.legalObstacle) return 'Dites s’il existe un obstacle judiciaire à l’inhumation.'
  }
  if (canHaveDiagnosis(d.kind) && d.diagnosisRequested && !d.diagnosis.trim()) return 'Écrivez le diagnostic, ou décochez la demande du patient.'
  if (replacing && !d.replaceReason.trim()) return 'Indiquez le motif du remplacement.'
  return null
}

/** Seules les réponses utiles au document choisi partent : un diagnostic décoché ne part jamais. */
export function toIssueInput(d: DocumentDraft, patientId: string, replacesId: string | null): IssueInput {
  const kind = d.kind as DocumentKind
  const [source, id] = d.exam.split(':')
  return {
    p_patient_id: patientId,
    p_kind: kind,
    ...((kind === 'GENERAL' || kind === 'REST') && {
      p_consultation_id: source === 'consultation' ? id : undefined,
      p_emergency_visit_id: source === 'urgence' ? id : undefined,
      p_admission_id: source === 'sejour' ? id : undefined,
    }),
    ...(kind === 'GENERAL' && { p_body: d.body }),
    ...(kind === 'REST' && {
      p_rest_from: d.restFrom, p_rest_days: Number(d.restDays), p_extends_id: d.extendsId || undefined, p_confirm_long: d.confirmLong,
    }),
    ...(kind === 'HOSPITALIZATION' && { p_admission_id: d.admissionId }),
    ...(kind === 'CARE' && { p_care_from: d.careFrom, p_care_to: d.careTo }),
    ...(kind === 'PRESENCE' && { p_encounter_id: d.encounterId }),
    ...(kind === 'DEATH' && {
      p_died_at: toTimestamp(d.diedAt), p_examined_at: toTimestamp(d.examinedAt), p_legal_obstacle: d.legalObstacle === 'oui',
    }),
    ...(canHaveDiagnosis(kind) && d.diagnosisRequested && { p_diagnosis: d.diagnosis, p_diagnosis_requested: true }),
    ...(replacesId && { p_replaces_id: replacesId, p_replace_reason: d.replaceReason }),
  }
}
