import type { DraftPayload } from '../services/consultationService'
import {
  EMPTY_DIAGNOSIS, EMPTY_ITEM, FREE_TEXT,
  type ConsultationDetail, type ConsultationFormValues, type DiagnosisInput, type ItemInput,
} from '../types'

const blank = (s: string) => s.trim() === ''
const orNull = (s: string) => (blank(s) ? null : s.trim())

function isEmptyDiagnosis(d: DiagnosisInput): boolean {
  return blank(d.diagnosisId) || (d.diagnosisId === FREE_TEXT && blank(d.freeText))
}

function diagnosisJson(d: DiagnosisInput, type: 'PRIMARY' | 'SECONDARY'): Record<string, string> {
  return d.diagnosisId === FREE_TEXT
    ? { free_text: d.freeText.trim(), diagnosis_type: type }
    : { diagnosis_id: d.diagnosisId, diagnosis_type: type }
}

function isEmptyItem(i: ItemInput): boolean {
  return Object.entries(i).every(([key, value]) => key === 'medicationId' ? blank(value) || value === FREE_TEXT : blank(value))
}

function itemJson(i: ItemInput): Record<string, string> {
  const json: Record<string, string> = i.medicationId === FREE_TEXT || blank(i.medicationId)
    ? { free_text: i.freeText.trim() }
    : { medication_id: i.medicationId }
  for (const [key, column] of [
    ['dosage', 'dosage'], ['frequency', 'frequency'], ['route', 'route'],
    ['duration', 'duration'], ['quantity', 'quantity'], ['instructions', 'instructions'],
  ] as const) {
    if (!blank(i[key])) json[column] = i[key].trim()
  }
  return json
}

/** Saisie de l'écran → données de save_consultation_draft (les lignes vides sont ignorées). */
export function toPayload(values: ConsultationFormValues): DraftPayload {
  const diagnoses: Record<string, string>[] = []
  if (!isEmptyDiagnosis(values.primary)) diagnoses.push(diagnosisJson(values.primary, 'PRIMARY'))
  for (const d of values.secondary) {
    if (!isEmptyDiagnosis(d)) diagnoses.push(diagnosisJson(d, 'SECONDARY'))
  }
  const items = values.items.filter((i) => !isEmptyItem(i)).map(itemJson)
  return {
    reason: orNull(values.reason),
    clinicalNotes: orNull(values.clinicalNotes),
    treatmentPlan: orNull(values.treatmentPlan),
    followUpDate: orNull(values.followUpDate),
    diagnoses,
    items,
    // Le champ des consignes n'est affiché que s'il y a au moins une ligne de médicament :
    // sans ligne, il est caché et ignoré ; avec des lignes vides, la base explique le refus.
    prescriptionInstructions: values.items.length > 0 ? orNull(values.prescriptionInstructions) : null,
  }
}

/** Consultation enregistrée → saisie de l'écran. */
export function fromDetail(detail: ConsultationDetail): ConsultationFormValues {
  const c = detail.consultation
  const toInput = (d: ConsultationDetail['diagnoses'][number]): DiagnosisInput =>
    d.diagnosis_id ? { diagnosisId: d.diagnosis_id, freeText: '' } : { diagnosisId: FREE_TEXT, freeText: d.free_text ?? '' }
  const primary = detail.diagnoses.find((d) => d.diagnosis_type === 'PRIMARY')
  return {
    reason: c.reason ?? '',
    clinicalNotes: c.clinical_notes ?? '',
    treatmentPlan: c.treatment_plan ?? '',
    followUpDate: c.follow_up_date ?? '',
    primary: primary ? toInput(primary) : EMPTY_DIAGNOSIS,
    secondary: detail.diagnoses.filter((d) => d.diagnosis_type === 'SECONDARY').map(toInput),
    items: (detail.prescription?.items ?? []).map((i) => ({
      medicationId: i.medication_id ?? FREE_TEXT,
      freeText: i.free_text ?? '',
      dosage: i.dosage ?? '',
      frequency: i.frequency ?? '',
      route: i.route ?? '',
      duration: i.duration ?? '',
      quantity: i.quantity ?? '',
      instructions: i.instructions ?? '',
    })),
    prescriptionInstructions: detail.prescription?.instructions ?? '',
  }
}

export { EMPTY_DIAGNOSIS, EMPTY_ITEM }

/** Libellé d'un diagnostic enregistré. */
export function diagnosisLabel(d: ConsultationDetail['diagnoses'][number]): string {
  return d.diagnosis ? `${d.diagnosis.code} — ${d.diagnosis.name}` : (d.free_text ?? '')
}

/** Nom d'un médicament du référentiel, sans répéter dosage ni forme s'ils y sont déjà. */
export function medicationName(m: { name: string; strength: string | null; form: string | null }): string {
  const extra = [m.strength, m.form].filter((x): x is string => !!x && !m.name.toLowerCase().includes(x.toLowerCase()))
  return [m.name, ...extra].join(', ')
}

/** Libellé d'un médicament enregistré. */
export function medicationLabel(i: NonNullable<ConsultationDetail['prescription']>['items'][number]): string {
  return i.medication ? medicationName(i.medication) : (i.free_text ?? '')
}

/** Posologie lisible d'une ligne d'ordonnance. */
export function posology(i: { dosage: string | null; frequency: string | null; route: string | null; duration: string | null; quantity: string | null; instructions: string | null }): string {
  return [i.dosage, i.frequency, i.route, i.duration && `pendant ${i.duration}`, i.quantity && `qté : ${i.quantity}`, i.instructions]
    .filter(Boolean).join(', ')
}
