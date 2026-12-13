import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']
export type CashSession = Tables['cash_sessions']['Row']
export type CashRegister = Tables['cash_registers']['Row']
export type CatalogItem = Tables['service_catalog']['Row']
export type PaymentMethod = Tables['payment_methods']['Row']
export type Invoice = Tables['invoices']['Row']
export type InvoiceItem = Tables['invoice_items']['Row']
export type Payment = Tables['payments']['Row']

/** Un encaissement de la session, avec le patient, le mode et la facture. */
export interface SessionPayment {
  id: string
  payment_number: string
  amount: number
  status: string
  paid_at: string
  /** Qui a encaissé (on n'annule pas son propre encaissement). */
  received_by: string
  /** Paiement annulé : motif et responsable. */
  cancel_reason: string | null
  cancelled_by_name: string | null
  method_name: string
  method_type: string
  patient_name: string
  invoice_id: string | null
  invoice_number: string | null
}

/** Ligne en préparation à l'écran (avant encaissement). */
export interface DraftLine {
  serviceId: string
  quantity: number
}

/** Réponse de create_invoice_and_pay. */
export interface PaymentResult {
  invoice_id: string
  invoice_number: string
  status: string
  payment_id: string
  payment_number: string
  total_amount: number
  amount_received: number | null
  change_given: number | null
}

/** Tout ce qu'il faut pour imprimer un reçu. */
export interface Receipt {
  invoice: Invoice
  items: InvoiceItem[]
  patient: { last_name: string; first_name: string; middle_name: string | null; patient_number: string } | null
  issuedByName: string | null
  payment: (Payment & { method_name: string }) | null
}
