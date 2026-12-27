import { parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import type { CashPayout, InsurerInvoice, InvoiceToPay, PaymentMethod, SupplierPayment, TreasuryAccount } from '../types'

export const METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Espèces, à la caisse',
  CHEQUE: 'Chèque',
  TRANSFER: 'Virement',
  MOBILE_MONEY: 'Mobile money',
}

export const REFERENCE_LABELS: Record<Exclude<PaymentMethod, 'CASH'>, string> = {
  CHEQUE: 'Numéro du chèque',
  TRANSFER: 'Numéro du virement',
  MOBILE_MONEY: 'Numéro de la transaction',
}

/** Montant à partir duquel la loi interdit les espèces. */
export const CASH_LIMIT = 100_000

/** Comptes d'où peut partir ce paiement (mêmes règles que la base). */
export function accountsFor(method: PaymentMethod | '', accounts: TreasuryAccount[]): TreasuryAccount[] {
  if (method === 'MOBILE_MONEY') return accounts.filter((a) => a.account_number.startsWith('55'))
  if (method === 'CHEQUE' || method === 'TRANSFER') return accounts.filter((a) => /^5[23]/.test(a.account_number))
  return []
}

/** Comptes où peut arriver le règlement d'un assureur. */
export function receivingAccounts(accounts: TreasuryAccount[]): TreasuryAccount[] {
  return accounts.filter((a) => /^(513|5[23]|55)/.test(a.account_number))
}

export function accountOptions(accounts: TreasuryAccount[]): { value: string; label: string }[] {
  return accounts.map((a) => ({ value: a.account_id, label: `${a.account_name} (${a.account_number})` }))
}

/** Montants tapés, par facture ; absent : la facture n'est pas choisie. */
export type Amounts = Record<string, string>

export function amountsTotal(amounts: Amounts): number {
  return Object.values(amounts).reduce((sum, text) => sum + (parseWhole(text) ?? 0), 0)
}

export interface PaymentDraft {
  method: PaymentMethod | ''
  accountId: string
  reference: string
  beneficiary: string
  amounts: Amounts
}

/** Premier problème d'un paiement en préparation, ou null. */
export function checkPayment(d: PaymentDraft, invoices: InvoiceToPay[]): string | null {
  const chosen = invoices.filter((i) => d.amounts[i.invoice_id] !== undefined)
  if (chosen.length === 0) return 'Cochez au moins une facture.'
  if (chosen.length > 100) return 'Un paiement règle 100 factures au plus : faites-en plusieurs.'
  for (const i of chosen) {
    const amount = parseWhole(d.amounts[i.invoice_id])
    if (!amount) return `Facture ${i.supplier_reference} : indiquez un montant en FCFA, sans virgule.`
    if (amount > i.remaining_amount) return `Facture ${i.supplier_reference} : il ne reste que ${formatFcfa(i.remaining_amount)} à payer.`
    if (d.method === 'CASH' && i.total_amount >= CASH_LIMIT) return `Facture ${i.supplier_reference} : son total atteint 100 000 FCFA, la loi interdit de la payer en espèces, même en partie.`
  }
  if (!d.method) return 'Choisissez le moyen de paiement.'
  if (d.method === 'CASH') {
    if (amountsTotal(d.amounts) >= CASH_LIMIT) return 'La loi interdit de payer 100 000 FCFA ou plus en espèces : choisissez un autre moyen.'
    return d.beneficiary.trim() ? null : 'Indiquez qui viendra chercher les espèces.'
  }
  if (!d.accountId) return 'Choisissez le compte qui paie.'
  return d.method === 'CHEQUE' && !d.reference.trim() ? 'Indiquez le numéro du chèque.' : null
}

/** Ce que l'assureur a payé et ce que la clinique abandonne sur une facture, tels que tapés. */
export interface SettledDraft { amount: string; loss: string; reason: string }

export interface SettlementDraft {
  amount: string
  /** Retenus en route par la banque ou l'opérateur. */
  fees: string
  otherAmount: string
  otherNote: string
  accountId: string
  reference: string
  lines: Record<string, SettledDraft>
}

function whole(text: string): number | null {
  return text.trim() === '' ? 0 : parseWhole(text)
}

export function settledTotal(d: Pick<SettlementDraft, 'lines' | 'otherAmount'>): number {
  return Object.values(d.lines).reduce((sum, l) => sum + (whole(l.amount) ?? 0), whole(d.otherAmount) ?? 0)
}

export function settlementLines(d: Pick<SettlementDraft, 'lines'>) {
  return Object.entries(d.lines).map(([invoice_id, l]) => ({ invoice_id, amount: whole(l.amount) ?? 0, loss_amount: whole(l.loss) ?? 0, loss_reason: l.reason.trim() || null }))
}

/** Premier problème d'un règlement en saisie, ou null. */
export function checkSettlement(d: SettlementDraft, invoices: InsurerInvoice[]): string | null {
  if (!d.accountId) return 'Choisissez où l’argent est arrivé.'
  if (!d.reference.trim()) return 'Indiquez le numéro du virement ou du chèque de l’assureur.'
  const amount = parseWhole(d.amount)
  if (amount === null) return 'Indiquez la somme reçue en FCFA, sans virgule.'
  const fees = whole(d.fees)
  if (fees === null || (fees > 0 && fees >= amount)) return 'Indiquez des frais en FCFA, plus petits que la somme reçue.'
  const chosen = invoices.filter((i) => d.lines[i.invoice_id])
  if (chosen.length > 500) return 'Un règlement couvre 500 factures au plus : saisissez-en plusieurs.'
  for (const i of chosen) {
    const l = d.lines[i.invoice_id]
    const [paid, loss] = [whole(l.amount), whole(l.loss)]
    if (paid === null || loss === null || paid + loss === 0) return `Facture ${i.invoice_number} : indiquez des montants en FCFA, sans virgule.`
    if (paid + loss > i.remaining_amount) return `Facture ${i.invoice_number} : l’assureur ne doit que ${formatFcfa(i.remaining_amount)}.`
    if (loss > 0 && !l.reason.trim()) return `Facture ${i.invoice_number} : dites pourquoi la clinique abandonne cette somme.`
    if (loss === 0 && l.reason.trim()) return `Facture ${i.invoice_number} : indiquez la somme abandonnée, ou effacez le motif.`
  }
  const other = whole(d.otherAmount)
  if (other === null) return 'Somme sans facture : indiquez un montant en FCFA, sans virgule.'
  if (other > 0 && !d.otherNote.trim()) return 'Dites ce que paie la somme sans facture dans SIGAP.'
  if (other === 0 && d.otherNote.trim()) return 'Indiquez la somme sans facture, ou effacez ce qu’elle paie.'
  if (chosen.length === 0 && other === 0) return 'Cochez au moins une facture.'
  const total = settledTotal(d)
  return total === amount + fees ? null : `L’assureur a payé ${formatFcfa(amount + fees)}${fees > 0 ? ', frais compris' : ''}, mais vous avez réparti ${formatFcfa(total)}.`
}

/** Qui doit encore signer, en toutes lettres. */
export function awaitingSignature(p: Pick<SupplierPayment, 'direction_required' | 'finance_at' | 'direction_at'>): string {
  if (!p.direction_required) return 'la signature du directeur financier ou du directeur'
  if (p.finance_at) return 'la signature du directeur'
  return p.direction_at ? 'la signature du directeur financier' : 'les signatures du directeur financier et du directeur'
}

/** Ce qu'il reste à faire pour un paiement, en une phrase ; vide s'il est terminé. */
export function nextStep(p: SupplierPayment): string {
  if (p.status === 'TO_SIGN') return `Attend ${awaitingSignature(p)}.`
  if (p.status !== 'TO_PAY') return ''
  return p.method === 'CASH' ? 'Attend le passage à la caisse.' : 'Signé : le comptable note la date dès que le paiement est parti.'
}

/** Espèces sorties d'une session : ce que le tiroir a en moins. */
export function payoutsTotal(payouts: CashPayout[] | undefined): number {
  return (payouts ?? []).filter((p) => p.status === 'PAID' && p.method_type === 'CASH').reduce((sum, p) => sum + p.amount, 0)
}

/** Remboursements par mobile money ou carte : ils ne sortent pas du tiroir. */
export function otherPayoutsTotal(payouts: CashPayout[] | undefined): number {
  return (payouts ?? []).filter((p) => p.status === 'PAID' && p.method_type !== 'CASH').reduce((sum, p) => sum + p.amount, 0)
}
