import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type {
  BatchMovement, BatchRow, BatchStatusInput, MovementRow, PharmacistChoice, ProductInput, ProductRow, ProductStock, Responsible,
  ResponsibleRow, StockExitInput, StockRow, SupplierInput, SupplierRow,
} from '../types'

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

/** Les refus de doublon (23505) portent eux aussi un message clair rédigé par la base. */
function toError(error: Parameters<typeof toServiceError>[0]): ServiceError {
  return error.code === '23505' ? new ServiceError(error.message, error.code) : toServiceError(error)
}

/** Texte vide → absent. */
function opt(value: string): string | undefined {
  const t = value.trim()
  return t === '' ? undefined : t
}

/** Tous les produits du catalogue (actifs, suspendus, retirés). */
export async function listProducts(): Promise<ProductRow[]> {
  const { data, error } = await getSupabase().from('pharmacy_products').select('*').order('name').order('code')
  if (error) throw toServiceError(error)
  return data
}

export async function saveProduct(input: ProductInput): Promise<ProductRow> {
  const { data, error } = await getSupabase().rpc('save_pharmacy_product', {
    p_id: input.id as string,
    p_code: input.code,
    p_name: input.name,
    p_category: input.category,
    p_dispensing_unit: input.dispensingUnit,
    p_form: opt(input.form),
    p_strength: opt(input.strength),
    p_inn: opt(input.inn),
    p_brand_name: opt(input.brandName),
    p_medication_id: input.medicationId ?? undefined,
    p_requires_prescription: input.requiresPrescription,
    p_storage_conditions: opt(input.storageConditions),
    p_purchase_unit: opt(input.purchaseUnit),
    p_units_per_purchase_unit: input.unitsPerPurchaseUnit,
    p_minimum_stock: input.minimumStock,
    p_maximum_stock: input.maximumStock ?? undefined,
    p_status: input.status,
    p_status_reason: opt(input.statusReason),
    p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toError(error)
  return data
}

/** Délai d'alerte avant péremption (90 jours tant qu'il n'a pas été réglé). */
export async function getExpiryAlertDays(): Promise<number> {
  const { data, error } = await getSupabase().from('pharmacy_settings').select('expiry_alert_days').maybeSingle()
  if (error) throw toServiceError(error)
  return data?.expiry_alert_days ?? 90
}

export async function setExpiryAlertDays(days: number): Promise<void> {
  const { error } = await getSupabase().rpc('set_pharmacy_settings', { p_expiry_alert_days: days })
  if (error) throw toServiceError(error)
}

export async function listSuppliers(): Promise<SupplierRow[]> {
  const { data, error } = await getSupabase().from('pharmacy_suppliers').select('*').order('name')
  if (error) throw toServiceError(error)
  return data
}

export async function saveSupplier(input: SupplierInput): Promise<SupplierRow> {
  const { data, error } = await getSupabase().rpc('save_pharmacy_supplier', {
    p_id: input.id as string,
    p_name: input.name,
    p_supplier_type: input.supplierType,
    p_status: input.status,
    p_authorization_reference: opt(input.authorizationReference),
    p_authorization_expires_on: opt(input.authorizationExpiresOn),
    p_status_reason: input.status === 'SUSPENDED' ? opt(input.statusReason) : undefined,
    p_tax_id: opt(input.taxId),
    p_address: opt(input.address),
    p_phone: opt(input.phone),
    p_email: opt(input.email),
    p_contact_name: opt(input.contactName),
    p_contact_phone: opt(input.contactPhone),
    p_notes: opt(input.notes),
    p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toError(error)
  return data
}

/** Désignations du pharmacien responsable d'un établissement, la plus récente d'abord. */
export async function listResponsibles(facilityId: string): Promise<Responsible[]> {
  const { data, error } = await getSupabase()
    .from('pharmacy_responsibles')
    .select('*, pharmacist:profiles!pharmacy_responsibles_pharmacist_id_fkey(display_name), designator:profiles!pharmacy_responsibles_designated_by_fkey(display_name)')
    .eq('facility_id', facilityId)
    .order('starts_on', { ascending: false })
  if (error) throw toServiceError(error)
  return data.map(({ pharmacist, designator, ...r }) => ({
    ...(r as ResponsibleRow),
    pharmacist_name: pharmacist?.display_name ?? null,
    designated_by_name: designator?.display_name ?? null,
  }))
}

/** Comptes actifs avec le rôle de pharmacien dans l'établissement (lisibles par qui gère les comptes). */
export async function listPharmacists(facilityId: string): Promise<PharmacistChoice[]> {
  const { data, error } = await getSupabase()
    .from('user_roles')
    .select('user_id, facility_id, valid_from, valid_to, profile:profiles!user_roles_user_id_fkey(display_name, status), role:roles!inner(code, is_active)')
    .eq('status', 'ACTIVE')
    .eq('role.code', 'PHARMACIEN')
    .or(`facility_id.is.null,facility_id.eq.${facilityId}`)
  if (error) throw toServiceError(error)
  const now = new Date().toISOString()
  const seen = new Map<string, PharmacistChoice>()
  for (const r of data) {
    if (!r.role?.is_active || r.profile?.status !== 'ACTIVE' || r.valid_from > now) continue
    const prev = seen.get(r.user_id)
    // Plusieurs affectations : on garde celle qui dure le plus longtemps (sans fin d'abord).
    if (!prev || (prev.validTo != null && (r.valid_to == null || r.valid_to > prev.validTo))) {
      seen.set(r.user_id, { id: r.user_id, name: r.profile.display_name, validTo: r.valid_to })
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'))
}

export async function designateResponsible(input: {
  facilityId: string; pharmacistId: string; startsOn: string; licenseNumber: string; qualification: string; notes: string
}): Promise<void> {
  const { error } = await getSupabase().rpc('designate_pharmacy_responsible', {
    p_facility_id: input.facilityId,
    p_pharmacist_id: input.pharmacistId,
    p_starts_on: input.startsOn,
    p_license_number: input.licenseNumber,
    p_qualification: opt(input.qualification),
    p_notes: opt(input.notes),
  })
  if (error) throw toServiceError(error)
}

export async function endResponsibility(input: { id: string; endsOn: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('end_pharmacy_responsibility', {
    p_id: input.id, p_ends_on: input.endsOn, p_reason: input.reason,
  })
  if (error) throw toServiceError(error)
}
