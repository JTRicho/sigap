import { formatFcfa } from '@/modules/cash/components/money'
import type { StayBilling } from '../types'

/** Où en est le paiement, en une phrase. */
export function billingText(b: StayBilling, present: boolean): string {
  // Une facture qui ne correspond plus au séjour passe avant tout : « réglé » serait trompeur.
  const toCheck = b.mismatched_nights + b.mismatched_cares > 0 ? ' ; une facture est à vérifier par le directeur financier' : ''
  return stateText(b, present) + toCheck
}

function stateText(b: StayBilling, present: boolean): string {
  const left = [
    b.unbilled_nights > 0 && `${b.unbilled_nights} nuit${b.unbilled_nights > 1 ? 's' : ''}`,
    b.unbilled_cares > 0 && `${b.unbilled_cares} soin${b.unbilled_cares > 1 ? 's' : ''}`,
  ].filter(Boolean).join(' et ')
  const due = b.amount_due === null ? 'Une facture reste à payer' : b.amount_due > 0 ? `${formatFcfa(b.amount_due)} restent à payer sur une facture` : ''
  switch (b.status) {
    case 'TO_BILL': return [`À passer à la caisse : ${left}`, due].filter(Boolean).join(' ; ')
    case 'WAIVER_PENDING': return 'Dispense demandée : le responsable doit répondre'
    case 'DUE': return due
    case 'SETTLED': return present ? 'Réglé jusqu’à maintenant' : 'Tout est réglé'
    case 'NOTHING_DUE': return 'Rien à payer pour l’instant'
  }
}
