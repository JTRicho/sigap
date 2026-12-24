import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']

export type AccountRow = Tables['accounting_accounts']['Row']
export type EntryRow = Tables['accounting_entries']['Row']
export type PeriodRow = Tables['accounting_periods']['Row']
export type SettingsRow = Tables['accounting_settings']['Row']
export type ThirdPartyRow = Tables['accounting_third_parties']['Row']
export type YearRow = Tables['fiscal_years']['Row']
export type ReopeningRow = Tables['accounting_period_reopenings']['Row']
type TemplateRow = Tables['accounting_entry_templates']['Row']
type OpeningDocumentRow = Tables['accounting_opening_documents']['Row']

/** Sortes de tiers suivis par un compte collectif. */
export type AuxiliaryType = 'PATIENT' | 'INSURER' | 'SUPPLIER' | 'STAFF' | 'OTHER'

export interface Journal {
  id: string
  code: string
  name: string
  accepts_manual: boolean
}

export type ToPostReason = 'READY' | 'CHOOSE_ACCOUNT' | 'DECIDE_SHORTAGE' | 'OPENING_BALANCE' | 'NO_OPEN_PERIOD' | 'ERROR'

/** Document qui n'est pas encore en comptabilité. */
export interface ToPost {
  source_type: string
  source_id: string
  source_event: 'POST' | 'CANCEL'
  operation_date: string
  reference: string
  party: string | null
  amount: number
  /** Somme à répartir entre les comptes (facture de fournisseur) ; négative si la déduction dépasse la facture. */
  cost_amount: number | null
  reason: ToPostReason
  message: string | null
  suggested_account_id: string | null
  /** Ce que paie une facture de fournisseur. */
  detail: string | null
}

export type EntryView = 'TO_VALIDATE' | 'POSTED' | 'ENDED'

export interface EntryLine {
  line_number: number
  account_id: string
  account_number: string
  account_name: string
  auxiliary_id: string | null
  auxiliary_name: string | null
  description: string | null
  debit: number
  credit: number
}

export interface Entry extends EntryRow {
  journal_code: string
  journal_name: string
  recorded_by_name: string | null
  posted_by_name: string | null
  decided_by_name: string | null
  /** Écriture d'origine, pour une contre-passation. */
  reversal_of_number: string | null
  reversed_by_number: string | null
  lines: EntryLine[]
}

export interface EntryInput {
  facilityId: string
  journalCode: string
  documentDate: string
  reference: string
  description: string
  lines: { accountId: string; auxiliaryId: string | null; debit: number; credit: number; description: string }[]
  submissionId: string
}

export interface Party {
  id: string
  name: string
}

export interface TemplateLine {
  line_number: number
  account_id: string
  side: 'DEBIT' | 'CREDIT'
  amount: number | null
  description: string | null
}

export interface Template extends TemplateRow {
  journal_code: string
  lines: TemplateLine[]
}

export interface Usage {
  code: string
  method_name: string | null
  account_id: string | null
  account_class: number
  auxiliary_type: string | null
  is_optional: boolean
  default_code: string | null
}

export interface PeriodCheck {
  code: string
  is_blocking: boolean
  items: number
  detail: string | null
}

export interface BalanceRow {
  /** Vide : résultat des exercices précédents. */
  account_id: string | null
  account_number: string
  account_name: string
  opening_debit: number
  opening_credit: number
  debit: number
  credit: number
  closing_debit: number
  closing_credit: number
}

export interface LedgerRow {
  entry_id: string | null
  entry_number: string | null
  entry_date: string
  journal_code: string | null
  document_reference: string | null
  description: string
  auxiliary_name: string | null
  debit: number
  credit: number
  balance: number
}

export interface PartyBalance {
  auxiliary_id: string
  auxiliary_name: string | null
  account_number: string
  debit: number
  credit: number
  balance: number
}

export interface OpeningDocument extends OpeningDocumentRow {
  settled_by_name: string | null
}

/** Ligne du bilan ; `side` : ASSETS (actif) ou LIABILITIES (passif). */
export interface SheetRow {
  side: 'ASSETS' | 'LIABILITIES'
  code: string
  label: string
  is_total: boolean
  gross: number
  /** Amortissements et dépréciations. */
  reduction: number
  net: number
  /** Fin de l'année précédente ; vide si elle n'est pas dans SIGAP. */
  previous_net: number | null
}

/** Ligne du compte de résultat : un produit est positif, une charge négative. */
export interface IncomeRow {
  code: string
  label: string
  is_total: boolean
  amount: number
  previous_amount: number | null
}

export interface AgingRow {
  auxiliary_id: string
  auxiliary_name: string | null
  account_number: string
  /** Positif : le tiers doit ; négatif : la clinique doit. */
  balance: number
  up_to_30: number
  up_to_60: number
  up_to_90: number
  over_90: number
  oldest_date: string
  /** Une part vient des soldes de départ : l'âge réel est plus grand. */
  from_opening: boolean
}

export interface JournalLine {
  entry_id: string
  line_number: number
  entry_date: string
  posted_at: string
  journal_code: string
  entry_number: string
  document_date: string
  document_reference: string
  description: string
  account_number: string
  account_name: string
  auxiliary_name: string | null
  debit: number
  credit: number
  /** Écriture qui solde les charges et produits en fin d'année. */
  is_closing: boolean
}

export interface JournalTotal {
  month: string
  journal_code: string
  journal_name: string
  entries: number
  debit: number
  credit: number
}

export interface Reopening extends ReopeningRow {
  reopened_by_name: string | null
}
