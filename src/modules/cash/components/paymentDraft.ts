import type { PaymentMethod, Refund } from '../types'
import { formatFcfa, parseAmount } from './money'

export interface PaymentDraft {
  methodId: string
  receivedText: string
  reference: string
}

export function firstDraft(methods: PaymentMethod[]): PaymentDraft {
  return { methodId: methods.find((m) => m.method_type === 'CASH')?.id ?? methods[0]?.id ?? '', receivedText: '', reference: '' }
}

/** Message si le mode, la référence ou le montant remis manque, sinon null. */
export function paymentDraftError(draft: PaymentDraft, methods: PaymentMethod[], amount: number | null): string | null {
  const method = methods.find((m) => m.id === draft.methodId)
  if (!method) return 'Choisissez le mode de paiement.'
  const received = parseAmount(draft.receivedText)
  if (method.method_type === 'CASH' && amount !== null && (received === null || received < amount)) return `Saisissez le montant remis (au moins ${formatFcfa(amount)}).`
  if (method.requires_reference && !draft.reference.trim()) return `Saisissez la référence de la transaction ${method.name}.`
  return null
}

/** Message si le versement n'est pas valable, sinon null. */
export function installmentError(amountText: string, due: number): string | null {
  const amount = parseAmount(amountText)
  return amount === null || amount < 1 || amount >= due ? `Indiquez le versement d’aujourd’hui, entre 1 et ${formatFcfa(due - 1)}.` : null
}

/** Ce qui est remboursé : une facture, ou une avance qui n'a pas servi. */
export function refundObject(r: Pick<Refund, 'invoice_number' | 'payment_number'>): string {
  return r.invoice_number ? `facture ${r.invoice_number}` : `avance ${r.payment_number ?? ''}`
}
