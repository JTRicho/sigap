import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { BatchMovement, BatchRow, BatchStatusInput, MovementRow, ProductStock, StockExitInput, StockRow } from '../types'

/** État du stock de l'établissement : un produit par ligne, avec ses alertes. */
export async function getStock(facilityId: string): Promise<StockRow[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_stock', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

/** Un produit et ses lots dans l'établissement (lots vides compris, les plus proches de la péremption d'abord). */
export async function getProductStock(productId: string, facilityId: string): Promise<ProductStock> {
  const supabase = getSupabase()
  const [product, batches, settings] = await Promise.all([
    supabase.from('pharmacy_products').select('*').eq('id', productId).maybeSingle(),
    supabase.from('pharmacy_batches').select('*').eq('product_id', productId).eq('facility_id', facilityId)
      .order('expiry_date').order('batch_number'),
    supabase.from('pharmacy_settings').select('expiry_alert_days').maybeSingle(),
  ])
  if (product.error) throw toServiceError(product.error)
  if (batches.error) throw toServiceError(batches.error)
  if (settings.error) throw toServiceError(settings.error)
  if (!product.data) throw new Error('Ce produit n’existe pas ou ne fait pas partie de votre organisation.')
  return { product: product.data, batches: batches.data as BatchRow[], expiryAlertDays: settings.data?.expiry_alert_days ?? 90 }
}

/** Historique d'un lot, le plus récent d'abord (les HISTORY_LIMIT derniers mouvements). */
export const HISTORY_LIMIT = 200

export async function listBatchMovements(batchId: string): Promise<BatchMovement[]> {
  const { data, error } = await getSupabase()
    .from('pharmacy_stock_movements')
    .select('*, performer:profiles!pharmacy_stock_movements_performed_by_fkey(display_name)')
    .eq('batch_id', batchId)
    .order('performed_at', { ascending: false })
    .limit(HISTORY_LIMIT)
  if (error) throw toServiceError(error)
  return data.map(({ performer, ...m }) => ({ ...(m as MovementRow), performed_by_name: performer?.display_name ?? null }))
}

export async function setBatchStatus(input: BatchStatusInput): Promise<void> {
  const { error } = await getSupabase().rpc('set_pharmacy_batch_status', {
    p_batch_id: input.batchId,
    p_status: input.status,
    p_reason: input.reason,
    p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}

export async function recordStockExit(input: StockExitInput): Promise<void> {
  const { error } = await getSupabase().rpc('record_pharmacy_stock_exit', {
    p_batch_id: input.batchId,
    p_movement_type: input.type,
    p_quantity: input.quantity ?? undefined,
    p_reason: input.reason.trim() || undefined,
    p_occurred_on: input.occurredOn ?? undefined,
    p_document_reference: input.documentReference.trim() || undefined,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
}
