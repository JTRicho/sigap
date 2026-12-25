import { formatFcfa } from '@/modules/cash/components/money'
import type { AnyOutcome, Care, EmergencyBilling, Outcome, Visit } from '../types'

export const VISIT_STATUS_LABELS: Record<Visit['status'], string> = {
  WAITING: 'Attend le médecin',
  IN_CARE: 'Pris en charge',
  ORIENTED: 'Suite décidée',
  CLOSED: 'Parti des urgences',
  CANCELLED: 'Arrivée annulée',
}

export const OUTCOME_LABELS: Record<AnyOutcome, string> = {
  HOME: 'Retour à la maison',
  HOSPITALIZED: 'Hospitalisation dans la clinique',
  SURGERY: 'Bloc opératoire',
  MATERNITY: 'Maternité',
  TRANSFERRED: 'Transfert vers un autre établissement',
  AGAINST_ADVICE: 'Sortie contre avis médical',
  ABSCONDED: 'Parti sans prévenir',
  DECEASED: 'Décès',
  LEFT_WITHOUT_BEING_SEEN: 'Parti sans voir le médecin',
  REDIRECTED: 'Renvoyé en consultation ordinaire',
}
/** Suites que le médecin peut choisir. */
export const OUTCOMES: Outcome[] = ['HOME', 'HOSPITALIZED', 'SURGERY', 'MATERNITY', 'TRANSFERRED', 'AGAINST_ADVICE', 'ABSCONDED', 'DECEASED']

export const recordPath = (visitId: string) => `/urgences/${visitId}`
/** « urgence » : après la consultation, on revient au dossier des urgences. */
export const consultationPath = (consultationId: string, visitId: string) => `/consultations/${consultationId}?urgence=${visitId}`

export const isPresent = (v: Pick<Visit, 'status'>) => v.status === 'WAITING' || v.status === 'IN_CARE' || v.status === 'ORIENTED'

/** Un soin oublié se note encore 24 heures après le départ. */
export function canStillNote(v: Pick<Visit, 'status' | 'departed_at'>, now = Date.now()): boolean {
  return isPresent(v) || (v.status === 'CLOSED' && v.departed_at !== null && now - Date.parse(v.departed_at) < 24 * 3_600_000)
}

export type CareGroup = 'todo' | 'verbal' | 'done' | 'closed'
/** À faire, fait mais ordre oral à confirmer ou contesté, noté, annulé ou erroné. */
export function careGroup(c: Pick<Care, 'status' | 'verbal_status'>): CareGroup {
  if (c.status === 'ORDERED') return 'todo'
  if (c.status === 'CANCELLED' || c.status === 'ENTERED_IN_ERROR') return 'closed'
  return c.verbal_status === 'PENDING' || c.verbal_status === 'DISPUTED' ? 'verbal' : 'done'
}

/** « Ceftriaxone, 2 g, Intraveineuse » */
export const careText = (c: Pick<Care, 'label' | 'dose' | 'route'>) => [c.label, c.dose, c.route].filter(Boolean).join(', ')

/** Où en est le paiement, en une phrase. */
export function billingText(b: EmergencyBilling): string {
  const left = [
    b.unbilled_consultation && 'la consultation d’urgence',
    b.unbilled_cares > 0 && `${b.unbilled_cares} soin${b.unbilled_cares > 1 ? 's' : ''}`,
  ].filter(Boolean).join(' et ')
  const due = b.amount_due === null ? 'Une facture reste à payer' : b.amount_due > 0 ? `${formatFcfa(b.amount_due)} restent à payer sur une facture` : ''
  const state = {
    TO_BILL: [`À passer à la caisse : ${left}`, due].filter(Boolean).join(' ; '),
    WAIVER_PENDING: 'Dispense demandée : le responsable doit répondre',
    DUE: due,
    SETTLED: 'Réglé jusqu’à maintenant',
    NOTHING_DUE: 'Rien à payer pour l’instant',
  }[b.status]
  // Un soin facturé puis signalé en erreur : « réglé » serait trompeur.
  return b.mismatched_cares > 0 ? `${state} ; une facture est à vérifier par le directeur financier` : state
}
