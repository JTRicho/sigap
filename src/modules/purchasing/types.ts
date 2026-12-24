import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']

export type PurchaseKind = 'HEALTH' | 'GENERAL'
export type PurchasePriority = 'NORMAL' | 'URGENT'
export type Decision = 'APPROVED' | 'REFUSED' | 'CHANGES_REQUESTED'
/** Qualité au titre de laquelle une validation est donnée. */
export type Capacity = 'FINANCE' | 'DIRECTION'

export type RequestRow = Tables['purchase_requests']['Row']
export type RequestItemRow = Tables['purchase_request_items']['Row']
export type ApprovalRow = Tables['purchase_approvals']['Row']
export type SupplierRow = Tables['pharmacy_suppliers']['Row']

/** Validation vue dans une liste : juste de quoi savoir ce qui manque. */
export type ApprovalMark = Pick<ApprovalRow, 'capacity' | 'decision' | 'round' | 'decided_by' | 'purchase_order_id'>

export interface PurchaseRequest extends RequestRow {
  service_name: string | null
  requested_by_name: string | null
  ended_by_name: string | null
  item_count: number
  approvals: ApprovalMark[]
  /** Accords encore attendus, calculés par la base (vide si la demande n'est pas à valider). */
  missing: Capacity[]
  /** Demande du directeur : elle vaut accord de la direction, les finances la valident toujours. */
  requested_by_direction: boolean
}

export interface Approval extends ApprovalRow {
  decided_by_name: string | null
}

/** Ligne d'une demande, avec ce qui a déjà été commandé. */
export interface RequestItem extends RequestItemRow {
  quantity_ordered: number
  quantity_left: number
}

export interface RequestDetail {
  request: PurchaseRequest
  items: RequestItem[]
  approvals: Approval[]
}

/** Quelles demandes afficher : à valider, en cours, terminées. */
export type RequestView = 'TO_DECIDE' | 'OPEN' | 'ENDED'

export interface RequestLineInput {
  productId: string | null
  description: string
  unitLabel: string
  quantity: number
  estimatedUnitPrice: number
  notes: string
}

export interface RequestInput {
  reason: string
  serviceId: string | null
  neededBy: string | null
  priority: PurchasePriority
  lines: RequestLineInput[]
}

export interface SubmitRequestInput extends RequestInput {
  facilityId: string
  kind: PurchaseKind
  submissionId: string
}

export interface UpdateRequestInput extends RequestInput {
  id: string
  expectedUpdatedAt: string
}

export interface DecideRequestInput {
  id: string
  decision: Decision
  reason: string
  expectedUpdatedAt: string
}

/** Produit de la pharmacie, tel qu'il s'achète. */
export interface HealthProduct {
  id: string
  name: string
  code: string
  dispensing_unit: string
  purchase_unit: string | null
  units_per_purchase_unit: number
}

/** Produit passé sous son stock minimum. Le générateur de types croit toutes les colonnes non nulles. */
export interface PurchaseNeed {
  product_id: string
  name: string
  unit_label: string
  quantity_available: number
  minimum_stock: number
  quantity_expected: number
  suggested_quantity: number
  last_unit_cost: number | null
}

export interface ServiceOption {
  id: string
  name: string
}

export interface PurchasingSettings {
  highValueThreshold: number
  orderTolerancePercent: number
  quotesRequired: number
}

export interface GeneralSupplierInput {
  id: string | null
  name: string
  supplierType: string
  suspended: boolean
  statusReason: string
  taxId: string
  address: string
  phone: string
  email: string
  contactName: string
  contactPhone: string
  /** Texte saisi : vide = non convenu. */
  paymentDays: string
  notes: string
  expectedUpdatedAt: string | null
}
