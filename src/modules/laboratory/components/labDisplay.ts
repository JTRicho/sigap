import type { LabBillingStatus, LabContactMethod, LabItemStatus, LabOrderStatus, LabSection } from '../types'

export const SECTION_LABELS: Record<LabSection, string> = {
  HEMATOLOGY: 'Hématologie',
  BIOCHEMISTRY: 'Biochimie',
  SEROLOGY: 'Sérologie',
  PARASITOLOGY: 'Parasitologie',
  MICROBIOLOGY: 'Bactériologie',
  URINE: 'Urines',
  HORMONOLOGY: 'Hormonologie',
  OTHER: 'Autres',
}
export const SECTION_ORDER: LabSection[] = [
  'HEMATOLOGY', 'PARASITOLOGY', 'BIOCHEMISTRY', 'SEROLOGY', 'HORMONOLOGY', 'URINE', 'MICROBIOLOGY', 'OTHER',
]

export const SAMPLE_LABELS: Record<string, string> = {
  BLOOD_EDTA: 'Tube violet (EDTA)',
  BLOOD_DRY: 'Tube sec',
  BLOOD_CITRATE_ESR: 'Tube citrate 1:4, bouchon noir (VS)',
  BLOOD_CITRATE_COAG: 'Tube citrate 1:9, bouchon bleu (coagulation)',
  BLOOD_FLUORIDE: 'Tube fluorure',
  CAPILLARY: 'Sang capillaire (doigt)',
  URINE: 'Urines',
  STOOL: 'Selles',
  SWAB: 'Écouvillon',
  OTHER: 'Autre',
}

export const ORDER_STATUS_LABELS: Record<LabOrderStatus, string> = {
  REQUESTED: 'Demandée',
  IN_PROGRESS: 'En cours au laboratoire',
  PARTIAL: 'Résultats partiels',
  COMPLETED: 'Terminée',
  CANCELLED: 'Annulée',
}
export const ORDER_STATUS_TONES: Record<LabOrderStatus, string> = {
  REQUESTED: 'bg-slate-100 text-slate-800',
  IN_PROGRESS: 'bg-sky-100 text-sky-900',
  PARTIAL: 'bg-amber-100 text-amber-900',
  COMPLETED: 'bg-emerald-100 text-emerald-900',
  CANCELLED: 'bg-slate-200 text-slate-700 line-through',
}

export const ITEM_STATUS_LABELS: Record<LabItemStatus, string> = {
  PENDING: 'À prélever',
  COLLECTED: 'Prélevé',
  ENTERED: 'Résultat en attente de validation',
  VALIDATED: 'Résultat validé',
  NOT_DONE: 'Non réalisé',
}

export const BILLING_LABELS: Record<LabBillingStatus, string> = {
  NOT_BILLED: 'À payer à la caisse',
  DUE: 'Facturée, reste à payer',
  WAIVER_PENDING: 'Dispense demandée, en attente',
  PAID: 'Payée',
  WAIVED: 'Dispense accordée',
  DEFERRED: 'À encaisser plus tard (accord de la caisse)',
}

/** Le service peut faire l'examen : payé, dispensé, ou accord de la caisse pour payer plus tard. */
export const isCleared = (status: string | undefined) => status === 'PAID' || status === 'WAIVED' || status === 'DEFERRED'

/** Paiement en clair. Un examen non réalisé n'est pas facturé : s'il n'y a que cela, rien à payer. */
export function paymentDisplay(status: LabBillingStatus, allNotDone: boolean): { label: string; toPay: boolean } {
  if (allNotDone && (status === 'NOT_BILLED' || status === 'DEFERRED')) return { label: 'Rien à payer', toPay: false }
  // Facturé avant : la base refuse désormais le paiement et la dispense.
  if (allNotDone && (status === 'DUE' || status === 'WAIVER_PENDING')) return { label: 'Rien à payer : facture à annuler', toPay: false }
  return { label: BILLING_LABELS[status] ?? status, toPay: !isCleared(status) }
}

/** Délai habituel en clair (« 30 min », « 2 h », « 3 j »). */
export function formatTurnaround(minutes: number | null): string {
  if (minutes === null) return ''
  if (minutes < 60) return `${minutes} min`
  if (minutes < 1440) return `${Math.round(minutes / 60)} h`
  return `${Math.round(minutes / 1440)} j`
}

/** Demandes lues pour l'encadré du dossier du patient. */
export const PATIENT_ORDERS_LIMIT = 50

/** Comment la personne a été prévenue d'une valeur critique. */
export const CONTACT_METHOD_LABELS: Record<LabContactMethod, string> = {
  PHONE: 'par téléphone',
  IN_PERSON: 'en personne',
  OTHER: 'autre moyen',
}
