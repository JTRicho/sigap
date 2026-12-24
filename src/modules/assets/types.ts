import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']

export type AssetStatus = 'TO_VALIDATE' | 'ACTIVE' | 'REFUSED' | 'CANCELLED' | 'DISPOSED'
export type Method = 'LINEAR' | 'DECLINING' | 'NONE'
export type Condition = 'WORKING' | 'BROKEN' | 'REPAIR' | 'IDLE'
export type Funding = 'OWN' | 'LOAN' | 'LEASE' | 'GRANT' | 'DONATION'

/** Achat passé sur un compte d'immobilisation, pas encore entièrement inscrit au registre. */
export interface PurchaseLine {
  entry_line_id: string
  entry_id: string
  entry_number: string
  document_date: string
  document_reference: string
  description: string
  account_id: string
  account_number: string
  account_name: string
  supplier_id: string | null
  supplier_name: string | null
  /** Bien d'avant SIGAP, venu des soldes de départ. */
  is_opening: boolean
  amount: number
  registered_amount: number
  remaining_amount: number
  ignored_reason: string | null
  items: { description: string; quantity: number }[] | null
}

export interface Category extends Omit<Tables['asset_categories']['Row'], 'default_method'> {
  default_method: Method
  asset_account_number: string
  asset_account_name: string
  depreciation_account_number: string | null
  depreciation_account_name: string | null
}

export interface CategoryInput {
  id: string | null
  code: string
  name: string
  assetAccountId: string
  depreciationAccountId: string | null
  method: Method
  lifeMonths: number | null
  isActive: boolean
  updatedAt: string | null
}

/** Une ligne du registre. */
export interface RegisterRow {
  asset_id: string
  asset_number: string
  name: string
  tag: string | null
  category_name: string
  account_number: string
  service_name: string | null
  location: string | null
  condition: Condition
  acquisition_date: string
  in_service_date: string | null
  cost: number
  accumulated: number
  net_value: number
  booked_to: string | null
  method: Method
  life_months: number | null
  status: AssetStatus
  has_pending_plan: boolean
  has_pending_disposal: boolean
  parent_asset_number: string | null
  supplier_name: string | null
  recorded_by_name: string | null
  decided_by_name: string | null
  updated_at: string
}

/** Achat d'où vient une partie de la valeur d'un bien. */
export interface AssetSource {
  entry_line_id: string
  amount: number
  line_amount: number
  account_id: string
  entry_id: string
  entry_number: string | null
  document_reference: string
  document_date: string
  description: string
  is_opening: boolean
}

type AssetRow = Tables['assets']['Row']

/** Fiche complète. */
export interface Asset extends Omit<AssetRow, 'status' | 'method' | 'condition' | 'funding'> {
  status: AssetStatus
  method: Method
  condition: Condition
  funding: Funding
  category_name: string
  account_number: string
  account_name: string
  supplier_name: string | null
  service_name: string | null
  recorded_by_name: string | null
  decided_by_name: string | null
  cancelled_by_name: string | null
  sources: AssetSource[]
}

/** Plan d'amortissement : le premier vient de la fiche, les suivants sont des mises en service ou des révisions. */
export interface AssetPlan extends Omit<Tables['asset_plans']['Row'], 'method'> {
  method: Method
  asset_number: string
  asset_name: string
  /** Vide : la demande est une mise en service. */
  asset_in_service_date: string | null
  asset_opening_date: string | null
  asset_opening_accumulated: number
  recorded_by_name: string | null
  decided_by_name: string | null
}

export type Revision = Pick<AssetPlan, 'asset_id' | 'method' | 'life_months' | 'from_date'>

export interface AssetMovement {
  id: string
  moved_on: string
  service_name: string | null
  location: string | null
  custodian: string | null
  condition: Condition
  note: string | null
  created_by_name: string | null
}

export interface ScheduleRow {
  start_date: string
  end_date: string
  opening_net: number
  depreciation: number
  accumulated: number
  closing_net: number
  /** Déjà passé en comptabilité par SIGAP. */
  booked: number
}

export interface AccountCheck {
  account_id: string
  account_number: string
  account_name: string
  ledger_balance: number
  register_balance: number
  difference: number
}

/** Champs d'une fiche tels que la base les attend. */
export type AssetValues = Record<string, string | number | null | { entry_line_id: string; amount: number }[]>

export type DisposalType = 'SALE' | 'SCRAP' | 'LOSS' | 'DONATION'
export type DisposalStatus = 'TO_VALIDATE' | 'CONFIRMED' | 'REFUSED' | 'CANCELLED'

/** Sortie d'un bien : demandée par le comptable, validée par le directeur financier. */
export interface Disposal extends Omit<Tables['asset_disposals']['Row'], 'disposal_type' | 'status'> {
  disposal_type: DisposalType
  status: DisposalStatus
  asset_number: string
  asset_name: string
  recorded_by_name: string | null
  confirmed_by_name: string | null
  ended_by_name: string | null
}

/** Ce que vaut un bien un jour donné. */
export interface DisposalPreview {
  cost: number
  accumulated: number
  net_value: number
}

/** Bien dont la facture a été annulée et dont la fiche reste à annuler. */
export interface CancelledPurchase {
  asset_id: string
  asset_number: string
  asset_name: string
  asset_status: AssetStatus
  document_reference: string
}

export type InventoryStatus = 'OPEN' | 'SUBMITTED' | 'CLOSED' | 'CANCELLED'

export interface InventoryRow {
  inventory_id: string
  inventory_number: string
  count_date: string
  service_name: string | null
  status: InventoryStatus
  opened_by_name: string | null
  decided_by_name: string | null
  decided_at: string | null
  total: number
  counted: number
  missing: number
  /** Vus ailleurs que prévu, ou dans un autre état. */
  changed: number
  extras: number
}

/** Un bien à retrouver : où il devait être, puis ce qui a été vu. */
export interface InventoryLine {
  asset_id: string
  asset_number: string
  name: string
  tag: string | null
  serial_number: string | null
  category_name: string
  asset_status: AssetStatus
  cost: number
  net_value: number
  has_disposal: boolean
  expected_service_id: string | null
  expected_service_name: string | null
  expected_location: string | null
  expected_condition: Condition
  /** Hors de la liste de départ : vu ici alors qu'on ne l'y attendait pas. */
  added: boolean
  /** Sa fiche en sait plus (changée depuis, ou recompté ailleurs) : la validation n'y reporte pas l'écart. */
  skipped: boolean
  /** Vide : pas encore compté. */
  result: 'FOUND' | 'MISSING' | null
  found_service_id: string | null
  found_service_name: string | null
  found_location: string | null
  found_condition: Condition | null
  note: string | null
  counted_by_name: string | null
  counted_at: string | null
}

export interface Inventory {
  id: string
  inventory_number: string
  count_date: string
  status: InventoryStatus
  updated_at: string
  service_id: string | null
  service_name: string | null
  opened_by_name: string | null
  submitted_by_name: string | null
  submitted_at: string | null
  decided_by_name: string | null
  decided_at: string | null
  return_reason: string | null
  cancel_reason: string | null
  /** La personne connectée a compté : elle ne valide pas. */
  has_counted: boolean
  counters: string[]
  lines: InventoryLine[]
  extras: { id: string; description: string; location: string | null }[]
}

export interface CountInput {
  asset_id: string
  result: 'FOUND' | 'MISSING' | null
  service_id?: string | null
  location?: string | null
  condition?: Condition
  note?: string | null
}

/** Un bien dans le tableau d'une période. */
export interface PeriodAsset {
  asset_id: string
  asset_number: string
  name: string
  category_name: string
  account_number: string
  account_name: string
  depreciation_account_number: string | null
  acquisition_date: string
  in_service_date: string | null
  cost_start: number
  cost_in: number
  cost_out: number
  accumulated_start: number
  accumulated_in: number
  accumulated_out: number
}

export interface PeriodDisposal {
  disposal_id: string
  disposal_number: string
  asset_id: string
  asset_number: string
  name: string
  disposal_type: DisposalType
  disposal_date: string
  cost: number
  accumulated: number
  price: number
  /** Sortie d'une année précédente, annulée pendant celle-ci : montants négatifs. */
  is_reversal: boolean
}

export interface PeriodReport {
  assets: PeriodAsset[]
  disposals: PeriodDisposal[]
  ledger: LedgerBalance[]
  /** Comptes du bilan qui ne sont pas dans ce tableau (en cours, avances, titres et prêts). */
  excluded: LedgerBalance[]
}

export interface LedgerBalance { account_number: string; account_name: string; balance: number }

/** Dernier inventaire validé de chaque bien. */
export type LastCounts = Record<string, { count_date: string; result: 'FOUND' | 'MISSING' }>

/** Déplacement : seuls les champs présents changent. */
export interface PlaceChanges {
  service_id?: string | null
  location?: string | null
  custodian?: string | null
  condition?: Condition
}
