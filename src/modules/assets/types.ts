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
