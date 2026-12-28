import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { Json } from '@/core/supabase/database.types'
import type {
  NationalProduct, NationalProductImport, NationalProductLine, NationalProductRow, NationalProductSearch,
  AvailabilityRow, CareService, Handover, RecordReturnInput, ReturnRow, ItemBatch, PatientAdministration, PatientItem, RecordAdministrationInput, ServiceItem, HandoverRow, PharmacyRequest, Receiver, ReviewRequestInput, ServeRequestInput, RequestDetail, RequestItem, RequestRow, SubmitRequestInput, UpdateRequestInput,
  BatchMovement, BatchRow, BatchStatusInput, MovementRow, PharmacistChoice, ProductInput, ProductRow, ProductStock, Receipt,
  ActConsumptionRow, BatchReportRow, DashboardRow, InventoryReportRow, MovementReportRow, PatientConsumptionRow, ReceiptReportRow, ReportPeriod, ServiceIssueRow,
  Inventory, InventoryCountInput, InventoryDetail, InventoryLine, InventoryRow, StartInventoryInput,
  ReceiptDetail, ReceiptInput, ReceiptLineInput, ReceiptRow, Responsible, ResponsibleRow, StockExitInput, StockRow, SupplierInput, SupplierRow, SupplierWithApprovers,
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
    p_national_product_id: input.nationalProductId ?? undefined,
  })
  if (error) throw toError(error)
  return data
}

export const NATIONAL_PAGE_SIZE = 50

/** Répertoire national : une page de résultats (sans texte, toute la liste). */
export async function searchNationalProducts(search: NationalProductSearch): Promise<NationalProductRow[]> {
  const { data, error } = await getSupabase().rpc('search_national_products', {
    p_query: search.query,
    p_status: search.status || undefined,
    p_vaccines_only: search.vaccinesOnly,
    p_limit: NATIONAL_PAGE_SIZE,
    p_offset: search.page * NATIONAL_PAGE_SIZE,
  })
  if (error) throw toServiceError(error)
  return data as NationalProductRow[]
}

export async function getNationalProduct(id: string): Promise<NationalProduct | null> {
  const { data, error } = await getSupabase().from('national_products').select('*').eq('id', id).maybeSingle()
  if (error) throw toServiceError(error)
  return data
}

/** Dernière liste importée (null tant qu'il n'y en a pas). */
export async function getLastNationalImport(): Promise<NationalProductImport | null> {
  const { data, error } = await getSupabase().from('national_product_imports').select('*')
    .order('extracted_on', { ascending: false }).order('imported_at', { ascending: false }).limit(1).maybeSingle()
  if (error) throw toServiceError(error)
  return data
}

export async function importNationalProducts(input: { extractedOn: string; lines: NationalProductLine[] }): Promise<NationalProductImport> {
  const { data, error } = await getSupabase().rpc('import_national_products', {
    p_extracted_on: input.extractedOn, p_rows: input.lines as unknown as Json,
  })
  if (error) throw toServiceError(error)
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

/** Fournisseurs de produits de santé ; les autres fournisseurs sont tenus par les achats. */
export async function listSuppliers(): Promise<SupplierWithApprovers[]> {
  const { data, error } = await getSupabase()
    .from('pharmacy_suppliers')
    .select('*, first_approver:profiles!pharmacy_suppliers_first_approved_by_fkey(display_name), approver:profiles!pharmacy_suppliers_approved_by_fkey(display_name)')
    .eq('supplies_health_products', true)
    .order('name')
  if (error) throw toServiceError(error)
  return data.map(({ first_approver, approver, ...s }) => ({
    ...(s as SupplierRow),
    first_approver_name: first_approver?.display_name ?? null,
    approver_name: approver?.display_name ?? null,
  }))
}

/** Premier accord : le médecin-chef agrée (ou renouvelle) avec le numéro d'agrément et sa date de fin. */
export async function approveSupplier(input: { id: string; reference: string; expiresOn: string; expectedUpdatedAt: string }): Promise<SupplierRow> {
  const { data, error } = await getSupabase().rpc('approve_pharmacy_supplier', {
    p_id: input.id, p_authorization_reference: input.reference.trim(), p_authorization_expires_on: input.expiresOn,
    p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Second accord du directeur (confirm), ou renvoi du dossier avec un motif. */
export async function decideSupplier(input: { id: string; confirm: boolean; reason?: string; expectedUpdatedAt: string }): Promise<SupplierRow> {
  const { data, error } = await getSupabase().rpc('decide_pharmacy_supplier', {
    p_id: input.id, p_confirm: input.confirm, p_reason: input.confirm ? undefined : opt(input.reason ?? ''),
    p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Suspension par le médecin-chef ou le directeur. */
export async function suspendSupplier(input: { id: string; reason: string; expectedUpdatedAt: string }): Promise<SupplierRow> {
  const { data, error } = await getSupabase().rpc('suspend_pharmacy_supplier', {
    p_id: input.id, p_reason: input.reason.trim(), p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Fournisseurs tenus par les achats, que la pharmacie peut ajouter aux siens (suspendus exclus). */
export async function listPurchasingSuppliers(): Promise<Pick<SupplierRow, 'id' | 'name'>[]> {
  const { data, error } = await getSupabase().from('pharmacy_suppliers').select('id, name')
    .eq('supplies_health_products', false).neq('status', 'SUSPENDED').order('name')
  if (error) throw toServiceError(error)
  return data
}

/** Ajoute aux fournisseurs de la pharmacie un fournisseur déjà connu des achats ; il reste à agréer. */
export async function addHealthSupplier(supplierId: string): Promise<SupplierRow> {
  const { data, error } = await getSupabase().rpc('add_health_supplier', { p_supplier_id: supplierId })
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

/** Lots de l'établissement (tous produits), pour reconnaître un lot déjà en stock à la réception. */
export async function listFacilityBatches(facilityId: string): Promise<BatchRow[]> {
  const { data, error } = await getSupabase().from('pharmacy_batches').select('*').eq('facility_id', facilityId)
  if (error) throw toServiceError(error)
  return data as BatchRow[]
}

/** Nombre maximal de réceptions listées (les plus récentes). */
export const RECEIPTS_LIMIT = 200

const RECEIPT_SELECT = '*, supplier:pharmacy_suppliers!pharmacy_receipts_supplier_same_org(name), receiver:profiles!pharmacy_receipts_received_by_fkey(display_name), canceller:profiles!pharmacy_receipts_cancelled_by_fkey(display_name)'

type ReceiptJoin = ReceiptRow & {
  supplier: { name: string } | null
  receiver: { display_name: string } | null
  canceller: { display_name: string } | null
}

function toReceipt({ supplier, receiver, canceller, ...r }: ReceiptJoin): Receipt {
  return {
    ...r,
    supplier_name: supplier?.name ?? null,
    received_by_name: receiver?.display_name ?? null,
    cancelled_by_name: canceller?.display_name ?? null,
  }
}

/** Réceptions de l'établissement reçues depuis `since` (AAAA-MM-JJ), les plus récentes d'abord. */
export async function listReceipts(facilityId: string, since: string): Promise<Receipt[]> {
  const { data, error } = await getSupabase()
    .from('pharmacy_receipts')
    .select(RECEIPT_SELECT)
    .eq('facility_id', facilityId)
    .gte('received_on', since)
    .order('received_on', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(RECEIPTS_LIMIT)
  if (error) throw toServiceError(error)
  return (data as unknown as ReceiptJoin[]).map(toReceipt)
}

/** Une réception et ses lignes (lots reçus). */
export async function getReceipt(receiptId: string): Promise<ReceiptDetail> {
  const supabase = getSupabase()
  const [receipt, lines] = await Promise.all([
    supabase.from('pharmacy_receipts').select(RECEIPT_SELECT).eq('id', receiptId).maybeSingle(),
    supabase.from('pharmacy_stock_movements')
      .select('id, quantity, unit_cost, product_id, batch_id, created_at, batch:pharmacy_batches!pharmacy_stock_movements_batch(batch_number, expiry_date, manufactured_on, status, quantity_available, product:pharmacy_products(name, code, dispensing_unit))')
      .eq('receipt_id', receiptId)
      .eq('movement_type', 'RECEIPT')
      .order('created_at'),
  ])
  if (receipt.error) throw toServiceError(receipt.error)
  if (lines.error) throw toServiceError(lines.error)
  if (!receipt.data) throw new Error('Cette réception est introuvable.')
  type LineJoin = {
    id: string; quantity: number; unit_cost: number | null; product_id: string; batch_id: string; created_at: string
    batch: {
      batch_number: string; expiry_date: string; manufactured_on: string | null; status: string; quantity_available: number
      product: { name: string; code: string; dispensing_unit: string } | null
    } | null
  }
  const rows = lines.data as unknown as LineJoin[]
  // Même règle que la base : la réception ne s'annule plus si un autre mouvement a touché le lot depuis.
  const moved = new Set<string>()
  if (rows.length > 0) {
    const others = await supabase.from('pharmacy_stock_movements').select('id, batch_id, created_at')
      .in('batch_id', [...new Set(rows.map((l) => l.batch_id))])
      .gte('created_at', rows.reduce((min, l) => (l.created_at < min ? l.created_at : min), rows[0].created_at))
    if (others.error) throw toServiceError(others.error)
    for (const l of rows) {
      if (others.data.some((o) => o.batch_id === l.batch_id && o.id !== l.id && o.created_at >= l.created_at)) moved.add(l.id)
    }
  }
  return {
    receipt: toReceipt(receipt.data as unknown as ReceiptJoin),
    lines: rows.map((l) => ({
      id: l.id, quantity: l.quantity, unit_cost: l.unit_cost, product_id: l.product_id, batch_id: l.batch_id,
      product_name: l.batch?.product?.name ?? null, product_code: l.batch?.product?.code ?? null,
      dispensing_unit: l.batch?.product?.dispensing_unit ?? null,
      batch_number: l.batch?.batch_number ?? null, expiry_date: l.batch?.expiry_date ?? null,
      manufactured_on: l.batch?.manufactured_on ?? null, batch_status: l.batch?.status ?? null,
      batch_available: l.batch?.quantity_available ?? null, batch_moved: moved.has(l.id),
    })),
  }
}

function toReceiptLines(lines: ReceiptLineInput[]): Json {
  return lines.map((l) => ({
    product_id: l.productId,
    batch_number: l.batchNumber.trim(),
    expiry_date: l.expiryDate,
    manufactured_on: l.manufacturedOn,
    quarantine: l.quarantine,
    ...(l.inPacks ? { packs: l.quantity } : { quantity: l.quantity }),
    ...(l.cost == null ? {} : l.inPacks ? { pack_cost: l.cost } : { unit_cost: l.cost }),
  }))
}

export async function recordReceipt(input: ReceiptInput): Promise<ReceiptRow> {
  const { data, error } = await getSupabase().rpc('record_pharmacy_receipt', {
    p_facility_id: input.facilityId,
    p_supplier_id: input.supplierId,
    p_lines: toReceiptLines(input.lines),
    p_invoice_number: opt(input.invoiceNumber),
    p_delivery_note_number: opt(input.deliveryNoteNumber),
    p_order_reference: opt(input.orderReference),
    p_received_on: input.receivedOn,
    p_notes: opt(input.notes),
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Livraison d'un bon de commande : fournisseur et numéro viennent de la commande, et son prix si le coût est laissé vide. */
export async function receiveOrder(orderId: string, input: Omit<ReceiptInput, 'facilityId' | 'supplierId' | 'orderReference'>): Promise<ReceiptRow> {
  const { data, error } = await getSupabase().rpc('receive_pharmacy_order', {
    p_order_id: orderId,
    p_lines: toReceiptLines(input.lines),
    p_invoice_number: opt(input.invoiceNumber),
    p_delivery_note_number: opt(input.deliveryNoteNumber),
    p_received_on: input.receivedOn,
    p_notes: opt(input.notes),
    p_submission_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function cancelReceipt(input: { receiptId: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_pharmacy_receipt', { p_receipt_id: input.receiptId, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

// ---------------------------------------------------------------------------
// Demandes des services
// ---------------------------------------------------------------------------

/** Produits actifs et quantité disponible (utilisable moins réservée), sans coûts ni lots. */
export async function getAvailability(facilityId: string): Promise<AvailabilityRow[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_availability', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

/** Services de soins de l'établissement (ceux qui peuvent demander à la pharmacie). */
export async function listCareServices(facilityId: string): Promise<CareService[]> {
  const { data, error } = await getSupabase().from('services').select('id, name')
    .eq('facility_id', facilityId).eq('is_active', true).in('service_type', ['MEDICAL', 'SURGICAL', 'DIAGNOSTIC', 'OTHER'])
    .order('name')
  if (error) throw toServiceError(error)
  return data
}

const REQUEST_SELECT = '*, '
  + 'service:services!pharmacy_requests_service_id_fkey(name), '
  + 'requester:profiles!pharmacy_requests_requested_by_fkey(display_name), '
  + 'reviewer:profiles!pharmacy_requests_reviewed_by_fkey(display_name), '
  + 'closer:profiles!pharmacy_requests_closed_by_fkey(display_name), '
  + 'patient:patients!pharmacy_requests_patient_same_org(id, last_name, first_name, patient_number), '
  + 'items:pharmacy_request_items!pharmacy_request_items_request_id_fkey(id)'

type RequestJoin = RequestRow & {
  service: { name: string } | null
  requester: { display_name: string } | null
  reviewer: { display_name: string } | null
  closer: { display_name: string } | null
  patient: PharmacyRequest['patient']
  items: { id: string }[]
}

function toRequest({ service, requester, reviewer, closer, patient, items, ...r }: RequestJoin): PharmacyRequest {
  return {
    ...r,
    service_name: service?.name ?? null,
    requested_by_name: requester?.display_name ?? null,
    reviewed_by_name: reviewer?.display_name ?? null,
    closed_by_name: closer?.display_name ?? null,
    patient,
    item_count: items.length,
  }
}

export const REQUESTS_LIMIT = 200
export const OPEN_REQUEST_STATUSES = ['SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'PARTIALLY_SERVED']

/**
 * Demandes de l'établissement (un demandeur ne lit que les siennes) : en cours, ou terminées
 * (dernier changement) depuis `since`. Les urgentes d'abord, puis les plus anciennes (en cours) ou les plus récentes.
 */
export async function listRequests(input: { facilityId: string; open: boolean; since: string; mineOnly: string | null }): Promise<PharmacyRequest[]> {
  let query = getSupabase().from('pharmacy_requests').select(REQUEST_SELECT).eq('facility_id', input.facilityId)
  query = input.open
    ? query.in('status', OPEN_REQUEST_STATUSES)
    : query.not('status', 'in', `(${OPEN_REQUEST_STATUSES.join(',')})`).gte('updated_at', new Date(`${input.since}T00:00:00`).toISOString())
  if (input.mineOnly) query = query.eq('requested_by', input.mineOnly)
  // En cours : URGENT avant NORMAL (ordre alphabétique inverse), puis les plus anciennes ; terminées : les plus récemment changées.
  query = input.open
    ? query.order('priority', { ascending: false }).order('requested_at', { ascending: true })
    : query.order('updated_at', { ascending: false })
  const { data, error } = await query.limit(REQUESTS_LIMIT)
  if (error) throw toServiceError(error)
  return (data as unknown as RequestJoin[]).map(toRequest)
}

/** Demandes faites pour un patient (les plus récentes d'abord). */
export async function listPatientRequests(patientId: string): Promise<PharmacyRequest[]> {
  const { data, error } = await getSupabase().from('pharmacy_requests').select(REQUEST_SELECT)
    .eq('patient_id', patientId).order('requested_at', { ascending: false }).limit(50)
  if (error) throw toServiceError(error)
  return (data as unknown as RequestJoin[]).map(toRequest)
}

type HandoverJoin = Omit<Handover, 'handed_by_name' | 'received_by_name' | 'lines'> & {
  handed: { display_name: string } | null
  receiver: { display_name: string } | null
}

/** Une demande, ses lignes et ses remises. */
export async function getRequest(requestId: string): Promise<RequestDetail> {
  const supabase = getSupabase()
  const [request, items, handovers, returns] = await Promise.all([
    supabase.from('pharmacy_requests').select(REQUEST_SELECT).eq('id', requestId).maybeSingle(),
    supabase.from('pharmacy_request_items')
      .select('*, product:pharmacy_products!pharmacy_request_items_product_same_org(name, code, dispensing_unit)')
      .eq('request_id', requestId).order('line_no'),
    supabase.from('pharmacy_handovers')
      .select('*, handed:profiles!pharmacy_handovers_handed_by_fkey(display_name), receiver:profiles!pharmacy_handovers_received_by_fkey(display_name)')
      .eq('request_id', requestId).order('handed_at'),
    supabase.from('pharmacy_returns')
      .select('*, item:pharmacy_request_items!pharmacy_returns_item!inner(request_id), back:profiles!pharmacy_returns_returned_by_fkey(display_name), checker:profiles!pharmacy_returns_received_by_fkey(display_name), batch:pharmacy_batches!pharmacy_returns_batch(batch_number)')
      .eq('item.request_id', requestId).order('returned_at'),
  ])
  if (request.error) throw toServiceError(request.error)
  if (returns.error) throw toServiceError(returns.error)
  if (items.error) throw toServiceError(items.error)
  if (handovers.error) throw toServiceError(handovers.error)
  if (!request.data) throw new Error('Cette demande est introuvable.')
  const hs = handovers.data as unknown as HandoverJoin[]
  // Lots sortis : lisibles seulement par qui voit le stock (sinon la liste revient vide).
  let lines: (Handover['lines'][number] & { handover_id: string })[] = []
  if (hs.length > 0) {
    const moves = await supabase.from('pharmacy_stock_movements')
      .select('handover_id, request_item_id, quantity, batch:pharmacy_batches!pharmacy_stock_movements_batch(batch_number, expiry_date)')
      .in('handover_id', hs.map((h) => h.id))
    if (moves.error) throw toServiceError(moves.error)
    type MoveJoin = { handover_id: string; request_item_id: string | null; quantity: number; batch: { batch_number: string; expiry_date: string } | null }
    lines = (moves.data as unknown as MoveJoin[]).map((m) => ({
      handover_id: m.handover_id, request_item_id: m.request_item_id, quantity: -m.quantity,
      batch_number: m.batch?.batch_number ?? null, expiry_date: m.batch?.expiry_date ?? null,
    }))
  }
  type ItemJoin = RequestItem & { product: { name: string; code: string; dispensing_unit: string } | null }
  return {
    request: toRequest(request.data as unknown as RequestJoin),
    items: (items.data as unknown as ItemJoin[]).map(({ product, ...i }) => ({
      ...i, product_name: product?.name ?? null, product_code: product?.code ?? null, dispensing_unit: product?.dispensing_unit ?? null,
    })),
    handovers: hs.map(({ handed, receiver, ...h }) => ({
      ...h,
      handed_by_name: handed?.display_name ?? null,
      received_by_name: receiver?.display_name ?? null,
      lines: lines.filter((l) => l.handover_id === h.id).map(({ handover_id: _drop, ...l }) => l),
    })),
    returns: (returns.data as unknown as ReturnJoin[]).map(({ item: _item, back, checker, batch, ...r }) => ({
      ...r, returned_by_name: back?.display_name ?? null, received_by_name: checker?.display_name ?? null, batch_number: batch?.batch_number ?? null,
    })),
  }
}

type ReturnJoin = ReturnRow & {
  item: unknown
  back: { display_name: string } | null
  checker: { display_name: string } | null
  batch: { batch_number: string } | null
}

/** Le pharmacien enregistre le retour de produits non utilisés : remis en stock ou refusé. */
export async function recordReturn(input: RecordReturnInput): Promise<ReturnRow> {
  const { data, error } = await getSupabase().rpc('record_pharmacy_return', {
    p_request_item_id: input.requestItemId,
    p_batch_id: input.batchId,
    p_quantity: input.quantity,
    p_returned_by: input.returnedBy,
    p_accept: input.accept,
    p_storage_confirmed: input.storageConfirmed,
    p_reason: input.reason.trim() || undefined,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data
}

function requestLines(lines: SubmitRequestInput['lines']) {
  return lines.map((l) => ({ product_id: l.productId, quantity: l.quantity, ...(l.note.trim() ? { note: l.note.trim() } : {}) }))
}

export async function submitRequest(input: SubmitRequestInput): Promise<RequestRow> {
  const { data, error } = await getSupabase().rpc('submit_pharmacy_request', {
    p_facility_id: input.facilityId,
    p_service_id: input.serviceId,
    p_reason: input.reason,
    p_lines: requestLines(input.lines),
    p_priority: input.priority,
    p_patient_id: input.patientId ?? undefined,
    p_encounter_id: input.encounterId ?? undefined,
    p_surgery_id: input.surgeryId ?? undefined,
    p_delivery_id: input.deliveryId ?? undefined,
    p_request_id: input.requestId,
    p_care_id: input.careId ?? undefined,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function updateRequest(input: UpdateRequestInput): Promise<RequestRow> {
  const { data, error } = await getSupabase().rpc('update_pharmacy_request', {
    p_id: input.id,
    p_reason: input.reason,
    p_lines: requestLines(input.lines),
    p_expected_updated_at: input.expectedUpdatedAt,
    p_priority: input.priority,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function cancelRequest(input: { id: string; reason: string; expectedUpdatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_pharmacy_request', {
    p_id: input.id, p_reason: input.reason, p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}

/** Soignants de l'établissement qui peuvent recevoir une remise (pour le pharmacien). */
export async function listReceivers(facilityId: string): Promise<Receiver[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_receivers', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data ?? []
}

/** Examen par le pharmacien : validation (quantités par ligne), refus ou demande de modification. */
export async function reviewRequest(input: ReviewRequestInput): Promise<RequestRow> {
  const { data, error } = await getSupabase().rpc('review_pharmacy_request', {
    p_id: input.id,
    p_decision: input.decision,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_items: input.items
      ? input.items.map((l) => ({
        item_id: l.itemId,
        quantity: l.quantity,
        ...(l.decision ? { decision: l.decision } : {}),
        ...(l.note.trim() ? { note: l.note.trim() } : {}),
      }))
      : undefined,
    p_note: input.note.trim() || undefined,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Remise au service : sortie du stock selon la péremption, bon de sortie (BSP). */
export async function serveRequest(input: ServeRequestInput): Promise<HandoverRow> {
  const { data, error } = await getSupabase().rpc('serve_pharmacy_request', {
    p_id: input.id,
    p_items: input.items.map((l) => ({ item_id: l.itemId, quantity: l.quantity })),
    p_received_by: input.receivedBy,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Clôture du reste d'une demande validée, avec un motif. */
export async function closeRequest(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('close_pharmacy_request', { p_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

/** Produits remis pour ce patient, restant à administrer (toutes demandes confondues). */
export async function listPatientItems(patientId: string, facilityId: string): Promise<PatientItem[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_patient_items', { p_patient_id: patientId, p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data ?? []
}

/** Dotation d'un service : produits remis sans patient, restant à utiliser. */
export async function listServiceItems(serviceId: string): Promise<ServiceItem[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_service_items', { p_service_id: serviceId })
  if (error) throw toServiceError(error)
  return data ?? []
}

/** Lots remis pour une ligne et encore au service. */
export async function listItemBatches(requestItemId: string): Promise<ItemBatch[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_item_batches', { p_request_item_id: requestItemId })
  if (error) throw toServiceError(error)
  return data ?? []
}

/** Administrations notées au dossier du patient (200 dernières). */
export async function listPatientAdministrations(patientId: string, facilityId: string): Promise<PatientAdministration[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_patient_administrations', { p_patient_id: patientId, p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data ?? []
}

/** Le soignant confirme une administration (patient : celui de la demande, ou de la dotation). */
export async function recordAdministration(input: RecordAdministrationInput): Promise<void> {
  const { error } = await getSupabase().rpc('record_pharmacy_administration', {
    p_request_item_id: input.requestItemId,
    p_quantity: input.quantity,
    p_patient_id: input.patientId,
    p_administered_at: input.administeredAt ?? undefined,
    p_note: input.note.trim() || undefined,
    p_batch_id: input.batchId ?? undefined,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
}

/** L'auteur déclare son administration erronée. */
export async function markAdministrationError(input: { id: string; reason: string; expectedUpdatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('mark_pharmacy_administration_error', {
    p_id: input.id, p_reason: input.reason, p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}

// ---------------------------------------------------------------------------
// Inventaires
// ---------------------------------------------------------------------------

/** Nombre maximal d'inventaires listés (les plus récents). */
export const INVENTORIES_LIMIT = 100

const INVENTORY_SELECT = '*, starter:profiles!pharmacy_inventories_started_by_fkey(display_name), submitter:profiles!pharmacy_inventories_submitted_by_fkey(display_name), returner:profiles!pharmacy_inventories_returned_by_fkey(display_name), approver:profiles!pharmacy_inventories_approved_by_fkey(display_name), canceller:profiles!pharmacy_inventories_cancelled_by_fkey(display_name)'

type Name = { display_name: string } | null
type InventoryJoin = InventoryRow & { starter: Name; submitter: Name; returner: Name; approver: Name; canceller: Name }

function toInventory({ starter, submitter, returner, approver, canceller, ...i }: InventoryJoin): Inventory {
  return {
    ...i,
    started_by_name: starter?.display_name ?? null,
    submitted_by_name: submitter?.display_name ?? null,
    returned_by_name: returner?.display_name ?? null,
    approved_by_name: approver?.display_name ?? null,
    cancelled_by_name: canceller?.display_name ?? null,
  }
}

/** Inventaires de l'établissement, les plus récents d'abord. */
export async function listInventories(facilityId: string): Promise<Inventory[]> {
  const { data, error } = await getSupabase()
    .from('pharmacy_inventories')
    .select(INVENTORY_SELECT)
    .eq('facility_id', facilityId)
    .order('started_at', { ascending: false })
    .limit(INVENTORIES_LIMIT)
  if (error) throw toServiceError(error)
  return (data as unknown as InventoryJoin[]).map(toInventory)
}

/** Lignes d'un inventaire, par pages (un inventaire de tout le magasin dépasse la limite d'une réponse). */
async function fetchInventoryLines(inventoryId: string): Promise<unknown[]> {
  const page = 500
  const all: unknown[] = []
  for (let from = 0; ; from += page) {
    const { data, error } = await getSupabase().from('pharmacy_inventory_lines')
      .select('*, counter:profiles!pharmacy_inventory_lines_counted_by_fkey(display_name), batch:pharmacy_batches!pharmacy_inventory_lines_batch(batch_number, expiry_date, status, quantity_available, product:pharmacy_products(name, code, dispensing_unit))')
      .eq('inventory_id', inventoryId)
      .order('id')
      .range(from, from + page - 1)
    if (error) throw toServiceError(error)
    all.push(...data)
    if (data.length < page) return all
  }
}

/** Un inventaire et ses lignes, triées par produit puis péremption. */
export async function getInventory(inventoryId: string): Promise<InventoryDetail> {
  const supabase = getSupabase()
  const [inventory, lines] = await Promise.all([
    supabase.from('pharmacy_inventories').select(INVENTORY_SELECT).eq('id', inventoryId).maybeSingle(),
    fetchInventoryLines(inventoryId),
  ])
  if (inventory.error) throw toServiceError(inventory.error)
  if (!inventory.data) throw new Error('Cet inventaire est introuvable.')
  type LineJoin = InventoryLine & {
    counter: Name
    batch: {
      batch_number: string; expiry_date: string; status: string; quantity_available: number
      product: { name: string; code: string; dispensing_unit: string } | null
    } | null
  }
  const rows = (lines as unknown as LineJoin[]).map(({ counter, batch, ...l }): InventoryLine => ({
    ...l,
    product_name: batch?.product?.name ?? null,
    product_code: batch?.product?.code ?? null,
    dispensing_unit: batch?.product?.dispensing_unit ?? null,
    batch_number: batch?.batch_number ?? null,
    expiry_date: batch?.expiry_date ?? null,
    batch_status: (batch?.status ?? null) as InventoryLine['batch_status'],
    batch_available: batch?.quantity_available ?? null,
    counted_by_name: counter?.display_name ?? null,
  }))
  rows.sort((a, b) => (a.product_name ?? '').localeCompare(b.product_name ?? '', 'fr')
    || (a.expiry_date ?? '').localeCompare(b.expiry_date ?? '') || (a.batch_number ?? '').localeCompare(b.batch_number ?? ''))
  return { inventory: toInventory(inventory.data as unknown as InventoryJoin), lines: rows }
}

export async function startInventory(input: StartInventoryInput): Promise<InventoryRow> {
  const { data, error } = await getSupabase().rpc('start_pharmacy_inventory', {
    p_facility_id: input.facilityId,
    p_product_ids: input.productIds.length > 0 ? input.productIds : undefined,
    p_counted_on: input.countedOn,
    p_note: opt(input.note),
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function addInventoryBatch(input: { inventoryId: string; batchId: string }): Promise<void> {
  const { error } = await getSupabase().rpc('add_pharmacy_inventory_batch', { p_id: input.inventoryId, p_batch_id: input.batchId })
  if (error) throw toServiceError(error)
}

export async function recordInventoryCounts(input: { inventoryId: string; counts: InventoryCountInput[] }): Promise<void> {
  const { error } = await getSupabase().rpc('record_pharmacy_inventory_counts', {
    p_id: input.inventoryId,
    p_counts: input.counts.map((c) => ({
      line_id: c.lineId,
      quantity: c.quantity,
      counted_at: c.countedAt,
      ...(c.reason.trim() ? { reason: c.reason.trim() } : {}),
      ...(c.category ? { category: c.category } : {}),
    })),
  })
  if (error) throw toServiceError(error)
}

export async function submitInventory(input: { id: string; expectedUpdatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('submit_pharmacy_inventory', { p_id: input.id, p_expected_updated_at: input.expectedUpdatedAt })
  if (error) throw toServiceError(error)
}

export async function reviewInventory(input: { id: string; decision: 'APPROVE' | 'RETURN'; note: string; expectedUpdatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('review_pharmacy_inventory', {
    p_id: input.id, p_decision: input.decision, p_expected_updated_at: input.expectedUpdatedAt, p_note: opt(input.note),
  })
  if (error) throw toServiceError(error)
}

export async function cancelInventory(input: { id: string; reason: string; expectedUpdatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_pharmacy_inventory', {
    p_id: input.id, p_reason: input.reason, p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}

// ---------------------------------------------------------------------------
// États et tableau de bord (lecture seule)
// ---------------------------------------------------------------------------

/** Les listes des états s'arrêtent à cette limite (celle de l'API) ; total_count dit s'il y en a plus. */
export const REPORT_LIMIT = 1000

export async function getDashboard(facilityId: string, period: ReportPeriod): Promise<DashboardRow | null> {
  const { data, error } = await getSupabase().rpc('pharmacy_dashboard', { p_facility_id: facilityId, p_from: period.from, p_to: period.to })
  if (error) throw toServiceError(error)
  return data[0] ?? null
}

export async function getBatchReport(facilityId: string, filter: string): Promise<BatchReportRow[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_batch_report', { p_facility_id: facilityId, p_filter: filter, p_limit: REPORT_LIMIT })
  if (error) throw toServiceError(error)
  return data
}

export async function getReceiptReport(facilityId: string, period: ReportPeriod): Promise<ReceiptReportRow[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_receipt_report', {
    p_facility_id: facilityId, p_from: period.from, p_to: period.to, p_limit: REPORT_LIMIT,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function getMovementReport(facilityId: string, period: ReportPeriod, types: string[]): Promise<MovementReportRow[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_movement_report', {
    p_facility_id: facilityId, p_from: period.from, p_to: period.to, p_types: types.length > 0 ? types : undefined, p_limit: REPORT_LIMIT,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function getServiceIssueReport(facilityId: string, period: ReportPeriod): Promise<ServiceIssueRow[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_service_issue_report', { p_facility_id: facilityId, p_from: period.from, p_to: period.to })
  if (error) throw toServiceError(error)
  return data
}

export async function getActConsumptionReport(facilityId: string, period: ReportPeriod): Promise<ActConsumptionRow[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_act_consumption_report', { p_facility_id: facilityId, p_from: period.from, p_to: period.to })
  if (error) throw toServiceError(error)
  return data
}

export async function getPatientConsumptionReport(facilityId: string, period: ReportPeriod): Promise<PatientConsumptionRow[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_patient_consumption_report', {
    p_facility_id: facilityId, p_from: period.from, p_to: period.to, p_limit: REPORT_LIMIT,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function getInventoryReport(facilityId: string, period: ReportPeriod, differencesOnly: boolean): Promise<InventoryReportRow[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_inventory_report', {
    p_facility_id: facilityId, p_from: period.from, p_to: period.to, p_differences_only: differencesOnly, p_limit: REPORT_LIMIT,
  })
  if (error) throw toServiceError(error)
  return data
}
