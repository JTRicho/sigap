import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']
type Functions = Database['public']['Functions']

/**
 * Une ligne de l'état du stock (un produit). Le générateur de types croit non nulles toutes les
 * colonnes d'un RETURNS TABLE : on rétablit celles qui peuvent être vides.
 */
export type StockRow = Omit<Functions['pharmacy_stock']['Returns'][number], 'inn' | 'form' | 'strength' | 'maximum_stock' | 'next_expiry'> & {
  inn: string | null
  form: string | null
  strength: string | null
  maximum_stock: number | null
  next_expiry: string | null
}

export type BatchStatus = 'AVAILABLE' | 'QUARANTINE' | 'SUSPENDED' | 'RECALLED' | 'DAMAGED'
export type ExitType = 'LOSS' | 'DAMAGE' | 'EXPIRY' | 'RECALL'
export type MovementType =
  | 'RECEIPT' | 'RECEIPT_CANCEL' | 'ISSUE_SERVICE' | 'ISSUE_PATIENT' | 'SERVICE_RETURN' | 'TRANSFER_OUT' | 'TRANSFER_IN'
  | 'LOSS' | 'DAMAGE' | 'EXPIRY' | 'RECALL' | 'ADJUSTMENT'

export type ProductRow = Tables['pharmacy_products']['Row']
export type BatchRow = Tables['pharmacy_batches']['Row']
export type MovementRow = Tables['pharmacy_stock_movements']['Row']

/** Mouvement affiché dans l'historique d'un lot. */
export interface BatchMovement extends MovementRow {
  performed_by_name: string | null
}

/** Produit avec ses lots dans l'établissement. */
export interface ProductStock {
  product: ProductRow
  batches: BatchRow[]
  /** Délai d'alerte avant péremption, en jours (paramètre de la pharmacie, 90 par défaut). */
  expiryAlertDays: number
}

export interface BatchStatusInput {
  batchId: string
  status: BatchStatus
  reason: string
  expectedUpdatedAt: string
}

export interface StockExitInput {
  batchId: string
  type: ExitType
  /** Vide pour péremption ou rappel = tout le reste du lot. */
  quantity: number | null
  reason: string
  occurredOn: string | null
  documentReference: string
  requestId: string
}
