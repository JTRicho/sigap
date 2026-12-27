import type { Database } from '@/core/supabase/database.types'

type Functions = Database['public']['Functions']
type Rows<F extends keyof Functions> = Functions[F]['Returns'] extends (infer R)[] ? R : never

export type PaymentMethod = 'CASH' | 'CHEQUE' | 'TRANSFER' | 'MOBILE_MONEY'
export type PaymentView = 'TO_SIGN' | 'TO_PAY' | 'DONE' | 'ENDED'
export type PaymentStatus = 'TO_SIGN' | 'TO_PAY' | 'PAID' | 'REFUSED' | 'CANCELLED'
export type DocumentStatus = 'TO_CONFIRM' | 'CONFIRMED' | 'REFUSED' | 'CANCELLED'

/** Banque, caisse ou compte mobile money, avec son solde en comptabilité. */
export type TreasuryAccount = Rows<'treasury_accounts'>
/** Facture qui a son bon à payer et n'est pas entièrement payée ou engagée. */
export type InvoiceToPay = Rows<'supplier_invoices_to_pay'>
/** Bon à remettre en espèces, vu par le caissier. */
export type CashPayment = Rows<'cash_payments_to_make'>
/** Espèces sorties d'une session de caisse. */
export type CashPayout = Omit<Rows<'cash_session_payouts'>, 'end_reason' | 'reference'> & { end_reason: string | null; reference: string | null }
/** Facture dont un assureur doit encore une part. */
export type InsurerInvoice = Omit<Rows<'insurer_open_invoices'>, 'prior_authorization_number'> & { prior_authorization_number: string | null }

export interface PaidInvoice {
  invoice_id: string
  invoice_number: string
  supplier_reference: string
  invoice_date: string
  total_amount: number
  amount: number
}

export interface SupplierPayment {
  id: string
  payment_number: string
  supplier_id: string
  supplier_name: string
  method: PaymentMethod
  account_name: string | null
  amount: number
  /** Pris en plus par la banque ou l'opérateur. */
  fees: number
  reference: string | null
  beneficiary: string | null
  notes: string | null
  /** Il faut la signature du directeur financier et celle du directeur. */
  direction_required: boolean
  status: PaymentStatus
  recorded_by: string
  recorded_by_name: string | null
  recorded_at: string
  finance_by_name: string | null
  finance_at: string | null
  direction_by_name: string | null
  direction_at: string | null
  paid_on: string | null
  paid_by_name: string | null
  ended_by_name: string | null
  ended_at: string | null
  end_reason: string | null
  /** La signature de la personne connectée est attendue. */
  can_sign: boolean
  /** Espèces : la caisse qui a payé est encore ouverte. */
  session_open: boolean
  lines: PaidInvoice[]
}

/** Ce que règlements d'assureurs et mouvements de fonds ont en commun. */
export interface ConfirmedDocument {
  id: string
  status: DocumentStatus
  amount: number
  reference: string
  notes: string | null
  recorded_by: string
  recorded_by_name: string | null
  recorded_at: string
  confirmed_by_name: string | null
  confirmed_at: string | null
  ended_by_name: string | null
  ended_at: string | null
  end_reason: string | null
}

export interface SettledInvoice {
  invoice_number: string
  invoice_date: string
  patient_name: string
  insurer_amount: number
  amount: number
  loss_amount: number
  loss_reason: string | null
}

export interface InsurerSettlement extends ConfirmedDocument {
  settlement_number: string
  insurer_name: string
  account_name: string
  received_on: string
  fees: number
  loss_amount: number
  other_amount: number
  other_note: string | null
  lines: SettledInvoice[]
}

export interface FundsTransfer extends ConfirmedDocument {
  transfer_number: string
  from_name: string
  to_name: string
  operation_date: string
  fees: number
}

export interface PaymentInput {
  facilityId: string
  supplierId: string
  method: PaymentMethod
  accountId: string | null
  reference: string
  beneficiary: string
  notes: string
  lines: { invoice_id: string; amount: number }[]
  submissionId: string
}

export interface SettlementInput {
  facilityId: string
  insurerId: string
  accountId: string
  receivedOn: string
  reference: string
  amount: number
  fees: number
  otherAmount: number
  otherNote: string
  notes: string
  lines: { invoice_id: string; amount: number; loss_amount: number; loss_reason: string | null }[]
  submissionId: string
}

export interface TransferInput {
  facilityId: string
  fromId: string
  toId: string
  date: string
  amount: number
  fees: number
  reference: string
  notes: string
  submissionId: string
}
