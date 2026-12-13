import type { Destination, SafetyPhase, SurgeryStatus, TeamRole, TimeEvent, Urgency } from '../types'

export const STATUS_LABELS: Record<SurgeryStatus, string> = {
  REQUESTED: 'À programmer',
  SCHEDULED: 'Programmée',
  IN_PROGRESS: 'En salle',
  COMPLETED: 'Sortie de salle',
  CLOSED: 'Close',
  CANCELLED: 'Annulée',
}

export const STATUS_TONES: Record<SurgeryStatus, string> = {
  REQUESTED: 'bg-amber-100 text-amber-900',
  SCHEDULED: 'bg-sky-100 text-sky-900',
  IN_PROGRESS: 'bg-red-100 text-red-900',
  COMPLETED: 'bg-violet-100 text-violet-900',
  CLOSED: 'bg-slate-100 text-slate-800',
  CANCELLED: 'bg-slate-100 text-slate-600 line-through',
}

export const URGENCY_LABELS: Record<Urgency, string> = {
  ELECTIVE: 'Programmée (non urgente)',
  URGENT: 'Urgente',
  EMERGENCY: 'Urgence vitale',
}

export const DESTINATION_LABELS: Record<Destination, string> = {
  WARD: 'Service d’hospitalisation',
  HOME: 'Domicile',
  ICU: 'Réanimation',
  TRANSFER: 'Transfert vers un autre établissement',
  DECEASED: 'Décédé',
}

export const TEAM_ROLE_LABELS: Record<TeamRole, string> = {
  SURGEON: 'Chirurgien',
  ANESTHETIST: 'Anesthésiste',
  ASSISTANT: 'Aide opératoire',
  NURSE: 'Infirmier de bloc',
  OTHER: 'Autre',
}

export const DECISION_LABELS: Record<string, string> = { FIT: 'Apte', UNFIT: 'Inapte', DEFERRED: 'À revoir' }

export const ANESTHESIA_TYPES: { value: string; label: string }[] = [
  { value: 'GENERAL', label: 'Anesthésie générale' },
  { value: 'SPINAL', label: 'Rachianesthésie' },
  { value: 'EPIDURAL', label: 'Péridurale' },
  { value: 'LOCAL', label: 'Anesthésie locale' },
  { value: 'SEDATION', label: 'Sédation' },
]

export const TIME_EVENTS: { event: TimeEvent; label: string; column: 'anesthesia_start_at' | 'incision_at' | 'closure_at' | 'patient_out_room_at' }[] = [
  { event: 'ANESTHESIA_START', label: 'Début de l’anesthésie', column: 'anesthesia_start_at' },
  { event: 'INCISION', label: 'Incision', column: 'incision_at' },
  { event: 'CLOSURE', label: 'Fermeture', column: 'closure_at' },
  { event: 'PATIENT_OUT', label: 'Sortie de salle', column: 'patient_out_room_at' },
]

export interface ChecklistItem {
  key: string
  label: string
  /** « Sans objet » permis. */
  allowsNa: boolean
}

/** Check-list de sécurité de l'OMS : mêmes clés que app.safety_check_items en base. */
export const CHECKLIST: Record<SafetyPhase, { title: string; items: ChecklistItem[] }> = {
  SIGN_IN: {
    title: 'Avant l’anesthésie',
    items: [
      { key: 'identity_confirmed', label: 'Identité du patient confirmée', allowsNa: false },
      { key: 'site_marked', label: 'Site opératoire marqué', allowsNa: true },
      { key: 'consent_signed', label: 'Consentement signé', allowsNa: false },
      { key: 'anesthesia_safety_check', label: 'Matériel et médicaments d’anesthésie vérifiés', allowsNa: false },
      { key: 'pulse_oximeter_working', label: 'Oxymètre de pouls en place et fonctionnel', allowsNa: false },
      { key: 'allergies_checked', label: 'Allergies vérifiées', allowsNa: false },
      { key: 'airway_risk_prepared', label: 'Risque d’intubation difficile évalué, matériel prêt', allowsNa: false },
      { key: 'blood_loss_risk_prepared', label: 'Risque de saignement évalué (sang disponible si besoin)', allowsNa: false },
    ],
  },
  TIME_OUT: {
    title: 'Avant l’incision',
    items: [
      { key: 'team_introduced', label: 'Membres de l’équipe présentés (nom et fonction)', allowsNa: false },
      { key: 'patient_procedure_site_confirmed', label: 'Patient, intervention et site confirmés à voix haute', allowsNa: false },
      { key: 'antibiotic_prophylaxis', label: 'Antibioprophylaxie faite dans l’heure', allowsNa: true },
      { key: 'critical_events_reviewed', label: 'Étapes critiques, durée et pertes prévues annoncées', allowsNa: false },
      { key: 'imaging_displayed', label: 'Imagerie essentielle affichée', allowsNa: true },
    ],
  },
  SIGN_OUT: {
    title: 'Avant la sortie de salle',
    items: [
      { key: 'procedure_recorded', label: 'Intervention réalisée notée', allowsNa: false },
      { key: 'counts_correct', label: 'Compte des compresses, aiguilles et instruments exact', allowsNa: false },
      { key: 'specimens_labelled', label: 'Prélèvements étiquetés au nom du patient', allowsNa: true },
      { key: 'equipment_problems_addressed', label: 'Problèmes de matériel signalés', allowsNa: false },
      { key: 'recovery_concerns_reviewed', label: 'Consignes pour le réveil et les suites transmises', allowsNa: false },
    ],
  },
}

export const PHASES: SafetyPhase[] = ['SIGN_IN', 'TIME_OUT', 'SIGN_OUT']

/** Décalage horaire du Bénin (UTC+1, sans heure d'été). */
const BENIN_OFFSET = '+01:00'

/** « 2026-12-14T08:30 » (champ date et heure, heure du Bénin) → horodatage ISO. */
export function localInputToIso(value: string): string {
  return `${value}:00${BENIN_OFFSET}`
}

/** Horodatage → « 2026-12-14T08:30 » pour un champ date et heure (heure du Bénin). */
export function isoToLocalInput(iso: string): string {
  const date = new Date(new Date(iso).getTime() + 60 * 60 * 1000)
  return date.toISOString().slice(0, 16)
}

/** « 08:30 » à l'heure du Bénin. */
export function formatTime(iso: string | null | undefined): string {
  if (!iso) return ''
  return isoToLocalInput(iso).slice(11, 16)
}

/** « 1 h 30 », « 45 min ». */
export function formatDuration(minutes: number | null | undefined): string {
  if (!minutes) return ''
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m} min`
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`
}

/** Réponses de la check-list à envoyer : « YES » ou « NA » pour chaque point. */
export function checklistAnswers(phase: SafetyPhase, answers: Record<string, 'YES' | 'NA' | ''>): Record<string, string> | null {
  const out: Record<string, string> = {}
  for (const item of CHECKLIST[phase].items) {
    const value = answers[item.key]
    if (value !== 'YES' && !(value === 'NA' && item.allowsNa)) return null
    out[item.key] = value
  }
  return out
}
