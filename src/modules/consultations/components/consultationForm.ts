import type { DraftPayload } from '../services/consultationService'
import { careProblem, isDrug } from '@/modules/hospitalization/components/careDisplay'
import { parseWhole } from '@/modules/pharmacy/components/pharmacyChecks'
import {
  newCare, newDiagnosis, newItem,
  type CareInput, type ConsultationDetail, type ConsultationFormValues, type DiagnosisInput, type ItemInput, type PastPrescription,
} from '../types'

const blank = (s: string) => s.trim() === ''
const orNull = (s: string) => (blank(s) ? null : s.trim())

function isEmptyDiagnosis(d: DiagnosisInput): boolean {
  return blank(d.diagnosisId) && blank(d.freeText)
}

function diagnosisJson(d: DiagnosisInput, type: 'PRIMARY' | 'SECONDARY'): Record<string, string> {
  return blank(d.diagnosisId)
    ? { free_text: d.freeText.trim(), diagnosis_type: type }
    : { diagnosis_id: d.diagnosisId, diagnosis_type: type }
}

/** Ligne de soin ajoutée puis laissée vide : ignorée. */
export function isEmptyCare({ what, instructions }: CareInput): boolean {
  return [what.type, what.label, what.dose, what.route, instructions].every(blank)
}

/** Ce qui manque à un soin, ou null. */
export function careIssue(c: CareInput): string | null {
  if (isEmptyCare(c)) return null
  const issue = careProblem(c.what)
  if (issue) return issue
  const sessions = parseWhole(c.sessions)
  if (!sessions || sessions > 60) return 'Indiquez le nombre de fois, entre 1 et 60.'
  if (sessions > 1 && c.interval === '') return 'Choisissez le rythme du soin.'
  return null
}

function careJson({ what, instructions, sessions, interval, startsOn }: CareInput): Record<string, string | number> {
  const drug = what.type !== '' && isDrug(what.type)
  const count = parseWhole(sessions) ?? 0
  return {
    care_type: what.type, label: what.label.trim(), sessions_planned: count,
    ...(count > 1 && interval !== '' && { interval_hours: Number(interval) }),
    ...(drug && what.productId !== '' && { product_id: what.productId }),
    ...(drug && !blank(what.dose) && { dose: what.dose.trim() }),
    ...(drug && !blank(what.route) && { route: what.route.trim() }),
    ...(startsOn !== '' && { starts_on: startsOn }),
    ...(!blank(instructions) && { instructions: instructions.trim() }),
  }
}

export function isEmptyItem(i: ItemInput): boolean {
  return Object.entries(i).every(([field, value]) => field === 'key' || blank(value))
}

/** Ce qui empêche d'ajouter un médicament à l'ordonnance, ou null. La posologie peut être complétée plus tard. */
export function itemIssue(i: ItemInput): string | null {
  if (!blank(i.pending)) return `« ${i.pending} » n’est pas encore choisi : prenez une ligne de la liste ou « Écrire en clair ».`
  return drugOfItem(i) === '' ? 'Choisissez le médicament.' : null
}

/** Dose, fréquence ou durée laissées vides. */
export const missingPosology = (i: ItemInput): string[] =>
  ([['dose', i.dosage], ['fréquence', i.frequency], ['durée', i.duration]] as const).filter(([, v]) => blank(v)).map(([label]) => label)

/** Le médicament d'une ligne envoyée, pour rattacher ses alertes à la bonne ligne même si l'ordre change. */
export const drugOf = (json: Record<string, string>): string => json.medication_id ?? json.free_text ?? ''
export const drugOfItem = (i: ItemInput): string => i.medicationId || i.freeText.trim()

/** Un médicament ou un diagnostic tapé sans être choisi : le premier trouvé, ou null. */
export function pendingText(values: ConsultationFormValues): string | null {
  return [values.primary, ...values.secondary, ...values.items].find((x) => !blank(x.pending))?.pending ?? null
}

function itemJson(i: ItemInput): Record<string, string> {
  const json: Record<string, string> = blank(i.medicationId)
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
    historyOfIllness: orNull(values.historyOfIllness),
    clinicalNotes: orNull(values.clinicalNotes),
    treatmentPlan: orNull(values.treatmentPlan),
    followUpDate: orNull(values.followUpDate),
    diagnoses,
    items,
    cares: values.cares.filter((c) => !isEmptyCare(c)).map(careJson),
    // Le champ des consignes n'est affiché que s'il y a au moins une ligne de médicament :
    // sans ligne, il est caché et ignoré ; avec des lignes vides, la base explique le refus.
    prescriptionInstructions: values.items.length > 0 ? orNull(values.prescriptionInstructions) : null,
  }
}

/** Consultation enregistrée → saisie de l'écran. */
export function fromDetail(detail: ConsultationDetail): ConsultationFormValues {
  const c = detail.consultation
  const toInput = (d: ConsultationDetail['diagnoses'][number]): DiagnosisInput =>
    ({ ...newDiagnosis(), diagnosisId: d.diagnosis_id ?? '', code: d.diagnosis?.code ?? '', name: d.diagnosis?.name ?? '', freeText: d.free_text ?? '' })
  const primary = detail.diagnoses.find((d) => d.diagnosis_type === 'PRIMARY')
  return {
    reason: c.reason ?? '',
    historyOfIllness: c.history_of_illness ?? '',
    clinicalNotes: c.clinical_notes ?? '',
    treatmentPlan: c.treatment_plan ?? '',
    followUpDate: c.follow_up_date ?? '',
    primary: primary ? toInput(primary) : newDiagnosis(),
    secondary: detail.diagnoses.filter((d) => d.diagnosis_type === 'SECONDARY').map(toInput),
    cares: detail.cares.map((x) => ({
      ...newCare(),
      what: { type: x.care_type, productId: x.product_id ?? '', label: x.label, dose: x.dose ?? '', route: x.route ?? '' },
      instructions: x.instructions ?? '',
      sessions: String(x.sessions_planned),
      interval: x.interval_hours === null ? '' : String(x.interval_hours),
      startsOn: x.starts_on ?? '',
    })),
    items: (detail.prescription?.items ?? []).map((i) => ({
      ...newItem(),
      medicationId: i.medication_id ?? '',
      name: i.medication ? medicationName(i.medication) : '',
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

/**
 * Renouvelle une ordonnance : ses médicaments s'ajoutent, sauf ceux déjà là. Un médicament retiré du
 * référentiel est repris en clair. Vingt lignes au plus.
 */
export function renewItems(items: ItemInput[], past: PastPrescription): { items: ItemInput[]; added: number; skipped: number } {
  const kept = items.filter((i) => !isEmptyItem(i))
  const known = new Set(kept.map(itemKey))
  const next = past.items.map((i): ItemInput => {
    const active = !!i.medication?.is_active && !!i.medication_id
    const name = i.medication ? medicationName(i.medication) : ''
    return {
      ...newItem(),
      medicationId: active ? (i.medication_id as string) : '',
      name: active ? name : '',
      freeText: active ? '' : i.free_text ?? name,
      dosage: i.dosage ?? '', frequency: i.frequency ?? '', route: i.route ?? '',
      duration: i.duration ?? '', quantity: i.quantity ?? '', instructions: i.instructions ?? '',
    }
  }).filter((i) => !known.has(itemKey(i))).slice(0, 20 - kept.length)
  return { items: [...kept, ...next], added: next.length, skipped: past.items.length - next.length }
}
const itemKey = (i: ItemInput) => i.medicationId || i.freeText.trim().toLowerCase()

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
