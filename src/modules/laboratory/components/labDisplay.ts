import type { LabBillingStatus, LabItemStatus, LabOrderStatus, LabSection } from '../types'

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
  BLOOD_EDTA: 'tube violet (EDTA)',
  BLOOD_DRY: 'tube sec',
  BLOOD_CITRATE: 'tube citrate',
  BLOOD_FLUORIDE: 'tube fluorure',
  CAPILLARY: 'piqûre au doigt',
  URINE: 'urines',
  STOOL: 'selles',
  SWAB: 'écouvillon',
  OTHER: 'autre',
}

export const ORDER_STATUS_LABELS: Record<LabOrderStatus, string> = {
  REQUESTED: 'Demandée',
  IN_PROGRESS: 'En cours au laboratoire',
  PARTIAL: 'Résultats partiels',
  COMPLETED: 'Résultats complets',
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
}

/** Délai habituel en clair (« 30 min », « 2 h », « 3 j »). */
export function formatTurnaround(minutes: number | null): string {
  if (minutes === null) return ''
  if (minutes < 60) return `${minutes} min`
  if (minutes < 1440) return `${Math.round(minutes / 60)} h`
  return `${Math.round(minutes / 1440)} j`
}
