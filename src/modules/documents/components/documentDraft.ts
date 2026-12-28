import { addDays } from '@/modules/appointments/components/appointmentDisplay'
import { toLocalInput, toTimestamp } from '@/modules/hr/components/scheduleDisplay'
import { formatFullDayTime, todayIso } from '@/core/format/dates'
import type { IssueInput } from '../services/documentService'
import type { DocumentDraft, DocumentKind, DocumentSources, MedicalDocument } from '../types'

export const EMPTY_DRAFT: DocumentDraft = {
  kind: '', exam: '', admissionId: '', encounterId: '', stillPresent: '', body: '', diagnosisRequested: false, diagnosis: '', restFrom: '', restDays: '',
  extendsId: '', confirmLong: false, careFrom: '', careTo: '', diedAt: '', examinedAt: '', legalObstacle: '', replaceReason: '',
  deliveryId: '', reportId: '', surgeryId: '', purpose: '', activity: '', conclusion: '', limits: '', returnOn: '', declared: '', occurredOn: '', incapacityDays: '', requisition: '',
}

/** Examens faits par la personne connectée, du plus récent au plus ancien : on ne certifie pas l'examen d'un confrère. */
export function examOptions(s: DocumentSources): { value: string; at: string; label: string }[] {
  return [
    ...(s.consultations ?? []).map((c) => ({ value: `consultation:${c.id}`, at: c.examined_at, label: `Votre consultation du ${formatFullDayTime(c.examined_at)}${c.draft ? ' (en cours)' : ''}` })),
    ...(s.admissions ?? []).flatMap((a) => a.exams.map((at) => ({ value: `sejour:${a.id}|${at}`, at, label: `Votre visite du ${formatFullDayTime(at)}, pendant le séjour` }))),
    ...(s.antenatal_visits ?? []).map((v) => ({ value: `cpn:${v.id}`, at: v.examined_at, label: `Votre consultation prénatale du ${formatFullDayTime(v.examined_at)}` })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

/** Venue du jour pas terminée : le patient est peut-être déjà parti sans que ce soit noté. */
export const mustSayPresent = (d: DocumentDraft, s: DocumentSources, deceased: boolean, today: string) => {
  const visit = s.encounters.find((e) => e.id === d.encounterId)
  return d.kind === 'PRESENCE' && !deceased && !!visit && !visit.closed_at && todayIso(new Date(visit.arrived_at)) === today
}

/** Documents qui disent ce que le signataire a vu : il choisit son examen. */
export const needsExam = (kind: DocumentDraft['kind']) =>
  ['GENERAL', 'REST', 'PREGNANCY', 'FITNESS', 'INJURY', 'WORK_ACCIDENT', 'WORK_RETURN'].includes(kind)
export const LONG_REST_DAYS = 30
export const canHaveDiagnosis = (kind: DocumentDraft['kind']) => kind === 'REST' || kind === 'HOSPITALIZATION' || kind === 'CARE'

const NO_EXAM = 'Vous n’avez pas examiné ce patient : ni consultation, ni visite pendant un séjour.'
const NO_PREGNANCY_EXAM = 'Vous n’avez pas examiné cette patiente : ni consultation, ni consultation prénatale.'
const already = (rows: { number: string | null }[], replacing: boolean) =>
  !replacing && rows.length > 0 && rows.every((r) => r.number) ? `Déjà délivré : ${rows[0].number}. Imprimez un duplicata, ou remplacez-le si le dossier a été complété depuis.` : null

export const signedConsultations = (s: DocumentSources) => (s.consultations ?? []).filter((c) => !c.draft)

/** Pourquoi ce document n'est pas possible pour ce patient, ou null. */
export function unavailable(kind: DocumentKind, s: DocumentSources, deceased: boolean, replacing: boolean): string | null {
  if (s.identity_pending) return 'Identité provisoire : complétez-la d’abord.'
  const noExam = !examOptions(s).length
  switch (kind) {
    case 'GENERAL': return noExam ? NO_EXAM : null
    case 'REST':
      if (deceased) return 'Patient décédé.'
      return noExam ? NO_EXAM : null
    case 'HOSPITALIZATION': return s.admissions?.length ? null : 'Le patient n’a jamais été installé dans un lit.'
    case 'CARE': return s.care_days?.length ? null : 'Aucun soin noté dans le dossier.'
    case 'PRESENCE': return s.encounters.length ? null : 'Aucune venue enregistrée.'
    case 'DEATH':
      if (!deceased) return 'Le décès n’est pas déclaré dans SIGAP.'
      if (!s.death) return 'Le lieu du décès n’est pas noté dans le dossier.'
      return s.death.issued_number && !replacing ? `Déjà délivré : ${s.death.issued_number}.` : null
    case 'PREGNANCY':
      if (deceased) return 'Patiente décédée.'
      if (!s.pregnancy) return 'Aucune grossesse en cours dans SIGAP.'
      if (!s.pregnancy.due_on) return 'Terme prévu non noté : complétez le dossier de grossesse.'
      return noExam ? NO_PREGNANCY_EXAM : null
    case 'DELIVERY':
      return s.deliveries?.length ? already(s.deliveries.map((d) => ({ number: d.issued_number })), replacing) : 'Aucun accouchement enregistré.'
    case 'FITNESS':
    case 'WORK_RETURN':
      if (deceased) return 'Patient décédé.'
      return noExam ? NO_EXAM : null
    case 'INJURY':
    case 'WORK_ACCIDENT': return noExam ? NO_EXAM : null
    case 'MEDICAL_REPORT': {
      if (deceased) return 'Patient décédé.'
      const signed = signedConsultations(s)
      return signed.length ? already(signed.map((c) => ({ number: c.report_number })), replacing) : 'Vous n’avez signé aucune consultation de ce patient.'
    }
    case 'OPERATIVE_REPORT':
      if (deceased) return 'Patient décédé.'
      return s.surgeries?.length ? already(s.surgeries.map((x) => ({ number: x.issued_number })), replacing) : 'Vous n’avez signé aucun compte rendu opératoire de ce patient.'
  }
}

type Origin = { consultation: string | null; sejour: string | null; venue: string | null; accouchement?: string | null; intervention?: string | null }

/** Départ du formulaire : l'examen d'où l'on vient, sinon le plus récent. */
export function initialDraft(s: DocumentSources, origin: Origin, today: string): DocumentDraft {
  const exams = examOptions(s)
  const from = exams.find((x) => (origin.consultation && x.value === `consultation:${origin.consultation}`) || (origin.sejour && x.value.startsWith(`sejour:${origin.sejour}|`)))
  const deliveries = s.deliveries ?? []
  const surgeries = s.surgeries ?? []
  const reports = signedConsultations(s)
  const lastCare = s.care_days?.[0]?.day ?? ''
  return {
    ...EMPTY_DRAFT,
    exam: from?.value ?? exams[0]?.value ?? '',
    admissionId: s.admissions?.find((a) => a.id === origin.sejour)?.id ?? s.admissions?.[0]?.id ?? '',
    encounterId: s.encounters.find((e) => e.id === origin.venue)?.id ?? s.encounters[0]?.id ?? '',
    // Celui d'où l'on vient, sinon le plus récent qui n'a pas encore son document.
    deliveryId: (deliveries.find((d) => d.id === origin.accouchement) ?? deliveries.find((d) => !d.issued_number) ?? deliveries[0])?.id ?? '',
    surgeryId: (surgeries.find((x) => x.id === origin.intervention) ?? surgeries.find((x) => !x.issued_number) ?? surgeries[0])?.id ?? '',
    reportId: (reports.find((c) => c.id === origin.consultation) ?? reports.find((c) => !c.report_number) ?? reports[0])?.id ?? '',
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
    exam: !needsExam(d.kind) ? base.exam : d.consultation_id ? `consultation:${d.consultation_id}` : d.antenatal_visit_id ? `cpn:${d.antenatal_visit_id}` : d.admission_id ? `sejour:${d.admission_id}|${f.examined_at ?? ''}` : base.exam,
    admissionId: d.admission_id ?? base.admissionId,
    encounterId: d.encounter_id ?? base.encounterId,
    body: f.body ?? '',
    diagnosis: f.diagnosis ?? '',
    diagnosisRequested: f.diagnosis_requested ?? f.diagnosis !== undefined,
    restFrom: f.rest_from ?? base.restFrom,
    restDays: f.rest_days ? String(f.rest_days) : '',
    extendsId: d.extends_document_id ?? '',
    careFrom: days[0]?.day ?? base.careFrom,
    careTo: days.at(-1)?.day ?? base.careTo,
    diedAt: f.died_at ? toLocalInput(f.died_at) : base.diedAt,
    examinedAt: f.examined_at ? toLocalInput(f.examined_at) : '',
    legalObstacle: f.legal_obstacle === undefined ? '' : f.legal_obstacle ? 'oui' : 'non',
    deliveryId: d.delivery_id ?? base.deliveryId,
    surgeryId: d.surgery_id ?? base.surgeryId,
    reportId: d.kind === 'MEDICAL_REPORT' ? d.consultation_id ?? base.reportId : base.reportId,
    purpose: f.purpose ?? '',
    activity: f.activity ?? '',
    conclusion: f.conclusion ?? '',
    limits: f.limits ?? '',
    returnOn: f.return_on ?? base.returnOn,
    declared: f.declared ?? '',
    occurredOn: f.occurred_on ?? '',
    incapacityDays: f.incapacity_days === undefined ? '' : String(f.incapacity_days),
    requisition: f.requisition ?? '',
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
  if (needsExam(d.kind) && !d.exam) return 'Choisissez l’examen sur lequel s’appuie le certificat.'
  if (d.kind === 'GENERAL' && !d.body.trim()) return 'Écrivez ce que vous avez constaté.'
  if (d.kind === 'FITNESS') {
    if (!d.purpose) return 'Dites si l’aptitude est sportive ou professionnelle.'
    if (!d.activity.trim()) return 'Écrivez le sport ou le poste concerné.'
    if (!d.conclusion) return 'Choisissez la conclusion.'
    if (d.conclusion === 'LIMITED' && !d.limits.trim()) return 'Écrivez les réserves.'
  }
  if (d.kind === 'WORK_RETURN' && !d.returnOn) return 'Indiquez la date de reprise.'
  if (d.kind === 'INJURY' || d.kind === 'WORK_ACCIDENT') {
    if (d.kind === 'WORK_ACCIDENT' && !d.occurredOn) return 'Indiquez la date de l’accident.'
    if (!d.declared.trim()) return 'Écrivez ce que le patient déclare.'
    if (!d.body.trim()) return 'Écrivez ce que vous avez constaté.'
    const days = Number(d.incapacityDays || 0)
    if (!Number.isInteger(days) || days < 0 || days > 365) return 'L’incapacité se compte en jours, de 0 à 365.'
  }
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
  const source = d.exam.split(':')[0]
  const [id, visitedAt] = d.exam.slice(source.length + 1).split('|')
  return {
    p_patient_id: patientId,
    p_kind: kind,
    ...(needsExam(kind) && {
      p_consultation_id: source === 'consultation' ? id : undefined,
      p_admission_id: source === 'sejour' ? id : undefined,
      p_examined_at: source === 'sejour' ? visitedAt || undefined : undefined,
      p_antenatal_visit_id: source === 'cpn' ? id : undefined,
    }),
    ...(kind === 'GENERAL' && { p_body: d.body }),
    ...(kind === 'REST' && {
      p_rest_from: d.restFrom, p_rest_days: Number(d.restDays), p_extends_id: d.extendsId || undefined, p_confirm_long: d.confirmLong,
    }),
    ...(kind === 'HOSPITALIZATION' && { p_admission_id: d.admissionId }),
    ...(kind === 'CARE' && { p_care_from: d.careFrom, p_care_to: d.careTo }),
    ...(kind === 'PRESENCE' && { p_encounter_id: d.encounterId, p_still_present: d.stillPresent === '' ? undefined : d.stillPresent === 'oui' }),
    ...(kind === 'DEATH' && {
      p_died_at: toTimestamp(d.diedAt), p_examined_at: toTimestamp(d.examinedAt), p_legal_obstacle: d.legalObstacle === 'oui',
    }),
    ...(kind === 'DELIVERY' && { p_delivery_id: d.deliveryId }),
    ...(kind === 'MEDICAL_REPORT' && { p_consultation_id: d.reportId, p_diagnosis_requested: d.diagnosisRequested }),
    ...(kind === 'OPERATIVE_REPORT' && { p_surgery_id: d.surgeryId }),
    ...(kind === 'FITNESS' && {
      p_details: { purpose: d.purpose, activity: d.activity, conclusion: d.conclusion, limits: d.conclusion === 'LIMITED' ? d.limits : null },
    }),
    ...(kind === 'WORK_RETURN' && { p_details: { return_on: d.returnOn, limits: d.limits.trim() || null } }),
    ...((kind === 'INJURY' || kind === 'WORK_ACCIDENT') && {
      p_body: d.body,
      p_details: {
        declared: d.declared, incapacity_days: d.incapacityDays === '' ? null : Number(d.incapacityDays),
        ...(kind === 'WORK_ACCIDENT' && { occurred_on: d.occurredOn }),
        ...(kind === 'INJURY' && { requisition: d.requisition.trim() || null }),
      },
    }),
    ...(canHaveDiagnosis(kind) && d.diagnosisRequested && { p_diagnosis: d.diagnosis, p_diagnosis_requested: true }),
    ...(replacesId && { p_replaces_id: replacesId, p_replace_reason: d.replaceReason }),
  }
}
