import { formatDate } from '@/core/format/dates'
import { parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { awaitingSignature, CASH_LIMIT } from '@/modules/treasury/components/treasuryChecks'
import type { PaymentMethod } from '@/modules/treasury/types'
import type { AdvanceRoom, DueKind, SalaryAdvance, StaffDue, StaffPayment } from '../types'
import { monthText } from './payrollDisplay'

export const DUE_LABELS: Record<DueKind, string> = { SALARY: 'Salaires', ADVANCE: 'Avances accordées', CNSS: 'CNSS', TAX: 'Impôts sur les salaires' }

type Tone = 'amber' | 'green' | 'red' | 'slate'

/** Où en est une avance : [couleur, texte]. */
export function advanceState(a: SalaryAdvance): [Tone, string] {
  if (a.status === 'REFUSED') return ['red', 'Refusée']
  if (a.status === 'CANCELLED') return ['slate', 'Annulée']
  if (a.status === 'REQUESTED') return ['amber', 'Attend la direction']
  if (a.payment_status !== 'PAID' && a.is_stopped) return ['red', 'À annuler : départ ou fin de contrat']
  if (a.payment_status === 'PAID' && a.is_stopped && a.repaid < a.amount) return ['red', 'Départ ou fin de contrat : reste à réclamer']
  if (a.payment_status !== 'PAID') return ['amber', a.payment_status === null ? 'Accordée, à payer' : 'Accordée, paiement en cours']
  return a.repaid >= a.amount ? ['green', 'Remboursée'] : ['green', 'Payée']
}

/** « retenue sur 2 paies », et ce qui reste une fois payée. */
export function advanceText(a: SalaryAdvance): string {
  const months = `retenue sur ${a.months} paie${a.months > 1 ? 's' : ''}`
  if (a.payment_status !== 'PAID') return months
  const left = a.amount - a.repaid
  return left <= 0 ? `versée le ${formatDate(a.paid_on as string)}, entièrement retenue` : `versée le ${formatDate(a.paid_on as string)}, ${months} ; reste ${formatFcfa(left)}`
}

export function checkAdvance(d: { employeeId: string; amount: string; months: string }, room: AdvanceRoom | undefined, resending = false): string | null {
  if (!d.employeeId) return 'Choisissez la personne.'
  if (!room) return 'La limite n’est pas encore lue : attendez un instant.'
  const amount = parseWhole(d.amount)
  if (!amount) return 'Indiquez un montant en FCFA, sans virgule.'
  // Une demande renvoyée après une coupure est peut-être déjà comptée dans la limite : la base tranche.
  if (amount > room.available && !resending) return `Il reste ${formatFcfa(room.available)} possibles.`
  return Number(d.months) >= 1 ? null : 'Choisissez sur combien de paies l’avance sera retenue.'
}

export const dueName = (d: StaffDue) => d.employee_name ?? DUE_LABELS[d.kind]
export const dueDetail = (d: StaffDue) => (d.month ? monthText(d.month) : 'avance')

export interface StaffPaymentDraft { method: PaymentMethod | ''; accountId: string; reference: string }

/** Moyens possibles pour ce qui est payé. */
export function methodsFor(kind: DueKind): PaymentMethod[] {
  return kind === 'SALARY' || kind === 'ADVANCE' ? ['TRANSFER', 'MOBILE_MONEY', 'CHEQUE', 'CASH'] : ['TRANSFER', 'CHEQUE']
}

/** Premier problème d'un paiement en préparation, ou null (mêmes règles que la base). */
export function checkStaffPayment(d: StaffPaymentDraft, chosen: StaffDue[]): string | null {
  if (chosen.length === 0) return 'Cochez au moins une ligne.'
  if (!d.method) return 'Choisissez le moyen de paiement.'
  const person = chosen[0].kind === 'SALARY' || chosen[0].kind === 'ADVANCE'
  if (person && chosen.length > 1 && (d.method === 'CASH' || d.method === 'CHEQUE')) return 'Des espèces ou un chèque paient une seule ligne à la fois : cochez-en une, ou choisissez un virement ou le mobile money.'
  if (d.method === 'CASH') return chosen[0].amount >= CASH_LIMIT ? 'À partir de 100 000 FCFA, payez par chèque, virement ou mobile money.' : null
  if (!d.accountId) return 'Choisissez le compte qui paie.'
  return d.method === 'CHEQUE' && !d.reference.trim() ? 'Indiquez le numéro du chèque.' : null
}

export type PaymentsView = 'DUE' | 'TO_SIGN' | 'TO_PAY' | 'PAID' | 'ENDED'
export const inView = (p: StaffPayment, view: PaymentsView) => (view === 'ENDED' ? p.status === 'REFUSED' || p.status === 'CANCELLED' : p.status === view)

/** « À payer » désigne déjà ce qui n'est pas préparé. */
export const readyLabel = (p: StaffPayment) => (p.method === 'CASH' ? 'À la caisse' : 'Prêt à partir')

/** Ce qu'il reste à faire ; vide si c'est terminé. */
export function staffNextStep(p: StaffPayment): string {
  if (p.status === 'TO_SIGN') return `Attend ${awaitingSignature(p)}${p.direction_required ? ' (il faut deux personnes différentes)' : ''}.`
  if (p.status !== 'TO_PAY') return ''
  return p.method === 'CASH' ? 'Attend le passage à la caisse.' : 'Signé : le comptable note la date dès que le paiement est parti.'
}
