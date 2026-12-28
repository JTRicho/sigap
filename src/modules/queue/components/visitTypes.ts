import type { Reorientation, VisitType } from '../types'

/** Pourquoi personne ne peut recevoir ce type de venue aujourd'hui, ou null si un praticien est disponible. */
export function unavailableText(type: VisitType): string | null {
  if (type.receivers.some((r) => r.status === 'OPEN')) return null
  if (type.receivers.length === 0) return 'Aucun praticien ne reçoit ce type de venue dans cet établissement.'
  const people = type.receivers.map((r) => `${r.name} (${r.status === 'ABSENT' ? 'absent' : 'pas de consultation à cette heure'})`)
  return `Aucun praticien disponible aujourd’hui pour ce type de venue : ${people.join(', ')}.`
}

/** Ce qui se passe après une réorientation, sans montant. */
export function reorientationText(patient: string, r: Reorientation): string {
  const done = `${patient} : réorienté vers « ${r.visit_type_name} ».`
  if (r.price === 'TO_PAY') {
    return r.sent_to_cashier
      ? `${done} Il doit d’abord payer un complément : envoyez-le à la caisse.`
      : `${done} Un complément est à payer à la caisse.`
  }
  if (r.price === 'OVERPAID') return `${done} Il a payé plus que le nouveau prix : le directeur financier peut ordonner un remboursement.`
  return done
}
