import { CARE_LABELS } from '@/modules/hospitalization/components/careDisplay'
import type { EmergencyToBill, EmergencyToBillItem, ForfaitToBill } from '../types'

const isFree = (i: EmergencyToBillItem) => (i.unit_price ?? 0) === 0 && (i.insured_price ?? 0) === 0

/** « Consultation d'urgence », « Injection : 2 soins » */
export const emergencyItemText = (i: EmergencyToBillItem) => (i.kind === 'CONSULTATION'
  ? (i.name ?? 'Consultation d’urgence')
  : `${i.name ?? (i.care_type ? CARE_LABELS[i.care_type] : 'Soins')} : ${i.quantity} soin${i.quantity > 1 ? 's' : ''}`)

/** Pourquoi une ligne ne peut pas être encaissée, ou null. */
export function emergencyItemProblem(i: EmergencyToBillItem): string | null {
  if (i.service_id === null) {
    return `Aucun prix réglé pour : ${i.kind === 'CONSULTATION' ? 'consultation d’urgence' : `soin « ${i.care_type ? CARE_LABELS[i.care_type] : '?'} »`}`
  }
  return i.service_active ? null : `« ${i.name} » est retiré du catalogue`
}

/** La base refuse une facture dont un acte n'a pas de prix, ou entièrement gratuite. */
export const emergencyPayable = (t: EmergencyToBill) => t.items.every((i) => emergencyItemProblem(i) === null) && !t.items.every(isFree)

/** Prépare la facture : lignes fixes, limitées à ce que la liste a montré. */
export function emergencyToForfait(t: EmergencyToBill): ForfaitToBill {
  const billable = t.items.flatMap((i) => (i.service_id ? [{ ...i, service_id: i.service_id }] : []))
  return {
    kind: 'emergency', id: t.visit_id, number: t.visit_number,
    // Un acte sans prix laisse la liste vide : l'écran explique au lieu de facturer une partie sans le dire.
    serviceIds: billable.length === t.items.length ? billable.map((i) => i.service_id) : [],
    quantities: Object.fromEntries(billable.map((i) => [i.service_id, i.quantity])),
    emergencyUntil: t.as_of,
    left: t.remaining > 0 ? 'le reste du passage (100 soins d’un même type au plus par facture)' : null,
  }
}

/** Montant au tarif non assuré, taxe comprise (sans les lignes sans prix). */
export const emergencyTotal = (t: EmergencyToBill) =>
  t.items.reduce((sum, i) => sum + Math.round(((i.unit_price ?? 0) * i.quantity * (100 + (i.tax_rate ?? 0))) / 100), 0)
