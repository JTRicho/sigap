import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import { readAll } from '@/core/data/readAll'
import type {
  ActiveInput, AlertKey, AlertSetting, CategoryInput, CategoryRow, CategoryRule, CategoryRuleInput, CodeRule, ContentRow, DestinationInput, DestinationRow, HeldBatch, HistoryFilter, HistoryRow, ItemSheet, HoldType, ItemUnitsInput, LocationCount, LocationInput, LocationRow, LotHoldRow, LotStateRow, LotTracking, PlaceRow, PlannedPlace, ReasonInput, ReasonRow, RuleInput, UnitInput, UnitRow,
} from '../types'

/** Lignes d'historique lues à la fois. */
export const HISTORY_PAGE = 50
const PAGE = 1000

function toError(error: Parameters<typeof toServiceError>[0]): ServiceError {
  // 23505 : « … porte déjà ce code », rédigé par la base.
  return error.code === '23505' ? new ServiceError(error.message, error.code) : toServiceError(error)
}
const opt = (value: string): string | undefined => value.trim() || undefined

// ---------------------------------------------------------------- emplacements
export async function listLocations(facilityId: string): Promise<LocationRow[]> {
  const all: LocationRow[] = []
  // Un grand magasin dépasse la limite d'une lecture.
  for (;;) {
    const { data, error } = await getSupabase().from('store_locations').select('*').eq('facility_id', facilityId)
      .order('full_code').range(all.length, all.length + PAGE - 1)
    if (error) throw toServiceError(error)
    all.push(...data)
    if (data.length < PAGE) return all
  }
}

export async function saveLocation(input: LocationInput): Promise<LocationRow> {
  const { data, error } = await getSupabase().rpc('save_store_location', {
    p_facility_id: input.facilityId, p_id: input.id as string, p_parent_id: input.parentId as string, p_level: input.level,
    p_code: input.code, p_name: input.name, p_description: opt(input.description), p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toError(error)
  return data
}

export async function setLocationActive(input: ActiveInput): Promise<void> {
  const { error } = await getSupabase().rpc('set_store_location_active', {
    p_id: input.id, p_active: input.active, p_reason: input.reason, p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}

export async function nextLocationCode(facilityId: string, parentId: string | null, level: number): Promise<string> {
  const { data, error } = await getSupabase().rpc('next_store_location_code', { p_facility_id: facilityId, p_parent_id: parentId as string, p_level: level })
  if (error) throw toServiceError(error)
  return data
}

export async function listCodeRules(facilityId: string): Promise<CodeRule[]> {
  const { data, error } = await getSupabase().rpc('store_code_rules_in_use', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export async function saveCodeRules(input: { facilityId: string; rules: CodeRule[]; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('save_store_code_rules', {
    p_facility_id: input.facilityId, p_reason: input.reason,
    p_rules: input.rules.map(({ level, prefix, digits, separator }) => ({ level, prefix, digits, separator })),
  })
  if (error) throw toServiceError(error)
}

export async function listLocationCounts(facilityId: string): Promise<LocationCount[]> {
  const { data, error } = await getSupabase().rpc('store_location_counts', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

/** `locationId` null : ce qui n'est pas encore rangé. */
export async function getLocationContents(facilityId: string, locationId: string | null): Promise<ContentRow[]> {
  const { data, error } = await getSupabase().rpc('store_location_contents', { p_facility_id: facilityId, p_location_id: locationId as string })
  if (error) throw toServiceError(error)
  return data
}

// ---------------------------------------------------------------- rangement
/** Emplacements prévus d'un article, ou articles prévus à un emplacement. */
export async function listPlannedPlaces(facilityId: string, by: { itemId: string } | { locationId: string }): Promise<PlannedPlace[]> {
  const query = getSupabase().from('store_item_locations')
    .select('item_id, location_id, is_primary, item:store_items!store_item_locations_item(name)').eq('facility_id', facilityId)
  const { data, error } = await ('itemId' in by ? query.eq('item_id', by.itemId) : query.eq('location_id', by.locationId))
    .order('is_primary', { ascending: false }).order('created_at')
  if (error) throw toServiceError(error)
  return (data as unknown as (Omit<PlannedPlace, 'item_name'> & { item: { name: string } })[]).map(({ item, ...p }) => ({ ...p, item_name: item.name }))
}

export async function savePlannedPlaces(input: { facilityId: string; itemId: string; locationIds: string[] }): Promise<void> {
  const { error } = await getSupabase().rpc('save_store_item_locations', { p_facility_id: input.facilityId, p_item_id: input.itemId, p_location_ids: input.locationIds })
  if (error) throw toServiceError(error)
}

export async function listItemPlaces(facilityId: string, itemIds: string[]): Promise<PlaceRow[]> {
  const { data, error } = await getSupabase().rpc('store_item_places', { p_facility_id: facilityId, p_item_ids: itemIds })
  if (error) throw toServiceError(error)
  return data
}

export async function moveLot(input: { lotId: string; fromId: string | null; toId: string; quantity: number; reasonId: string | null; reason: string; requestId: string }): Promise<void> {
  const { error } = await getSupabase().rpc('move_store_lot', {
    p_lot_id: input.lotId, p_from_location_id: input.fromId as string, p_to_location_id: input.toId, p_quantity: input.quantity,
    p_reason: opt(input.reason), p_request_id: input.requestId, p_reason_id: input.reasonId ?? undefined,
  })
  if (error) throw toServiceError(error)
}

/** Range à l'emplacement principal tout ce qui ne l'est pas ; renvoie le nombre de lots rangés. */
export async function putAwayStock(facilityId: string): Promise<number> {
  const { data, error } = await getSupabase().rpc('put_away_store_stock', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

// ---------------------------------------------------------------- destinations
export async function listDestinations(facilityId: string): Promise<DestinationRow[]> {
  const { data, error } = await getSupabase().from('services')
    .select('id, code, name, service_type, description, manager_id, store_destination, store_managed, updated_at, manager:profiles!services_manager_id_fkey(display_name)')
    .eq('facility_id', facilityId).eq('is_active', true).order('name')
  if (error) throw toServiceError(error)
  return (data as unknown as (Omit<DestinationRow, 'manager_name'> & { manager: { display_name: string } | null })[])
    .map(({ manager, ...d }) => ({ ...d, manager_name: manager?.display_name ?? null }))
}

/** Personnes qui peuvent être responsables d'une destination. */
export async function listPeople(): Promise<{ id: string; display_name: string }[]> {
  const { data, error } = await getSupabase().from('profiles').select('id, display_name').eq('status', 'ACTIVE').order('display_name')
  if (error) throw toServiceError(error)
  return data
}

export async function saveDestination(input: DestinationInput): Promise<void> {
  const { error } = await getSupabase().rpc('save_store_destination', {
    p_facility_id: input.facilityId, p_id: input.id as string, p_code: input.code, p_name: input.name, p_service_type: input.serviceType,
    p_description: opt(input.description), p_manager_id: input.managerId || undefined, p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toError(error)
}

export async function setDestinationActive(input: ActiveInput): Promise<void> {
  const { error } = await getSupabase().rpc('set_store_destination_active', {
    p_id: input.id, p_active: input.active, p_reason: input.reason, p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}

// ---------------------------------------------------------------- unités
export async function listUnits(): Promise<UnitRow[]> {
  const { data, error } = await getSupabase().from('store_units').select('*').order('name')
  if (error) throw toServiceError(error)
  return data
}

export async function saveUnit(input: UnitInput): Promise<void> {
  const { error } = await getSupabase().rpc('save_store_unit', {
    p_id: input.id as string, p_name: input.name, p_description: opt(input.description), p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toError(error)
}

export async function setUnitActive(input: ActiveInput): Promise<void> {
  const { error } = await getSupabase().rpc('set_store_unit_active', {
    p_id: input.id, p_active: input.active, p_reason: input.reason, p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}

/** Un article se désigne par lui-même, ou par son produit de la pharmacie. */
export async function getItemSheet(by: { itemId: string } | { productId: string }): Promise<ItemSheet> {
  const id = 'itemId' in by ? by.itemId : by.productId
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ServiceError('Cet article est introuvable.', 'P0002')
  const { data, error } = await getSupabase().rpc('store_item_sheet', 'itemId' in by ? { p_item_id: id } : { p_product_id: id })
  if (error) throw toServiceError(error)
  return data as unknown as ItemSheet
}

export async function saveItemUnits(input: ItemUnitsInput): Promise<void> {
  const { error } = await getSupabase().rpc('save_store_item_units', {
    p_item_id: input.itemId, p_unit_label: input.unitLabel, p_purchase_unit: input.purchaseUnit, p_issue_unit: input.issueUnit,
    p_consumption_unit: input.consumptionUnit, p_equivalences: input.units.map(({ unit, units, smaller }) => ({ unit, units, smaller })),
    p_reason: input.reason, p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}

// ---------------------------------------------------------------- catégories
export async function listCategories(): Promise<CategoryRow[]> {
  const { data, error } = await getSupabase().from('store_categories').select('*').order('name')
  if (error) throw toServiceError(error)
  return data
}

export async function saveCategory(input: CategoryInput): Promise<void> {
  const { error } = await getSupabase().rpc('save_store_category', {
    p_id: input.id as string, p_kind: input.kind, p_parent_id: (input.parentId || null) as string, p_code: input.code, p_name: input.name,
    p_description: opt(input.description), p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toError(error)
}

export async function setCategoryActive(input: ActiveInput): Promise<void> {
  const { error } = await getSupabase().rpc('set_store_category_active', {
    p_id: input.id, p_active: input.active, p_reason: input.reason, p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}

export async function setItemCategory(input: { itemId: string; categoryId: string; expectedUpdatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('set_store_item_category', { p_item_id: input.itemId, p_category_id: input.categoryId, p_expected_updated_at: input.expectedUpdatedAt })
  if (error) throw toServiceError(error)
}

// ---------------------------------------------------------------- règles de stock
/** La base accepte un vide là où le type généré n'en prévoit pas. */
const blank = <T>(value: T | null) => value as T

export async function saveRule(input: RuleInput): Promise<void> {
  const { error } = await getSupabase().rpc('save_store_item_rule', {
    p_facility_id: input.facilityId, p_item_id: input.itemId, p_is_watched: input.watched, p_critical_level: input.critical,
    p_safety_level: blank(input.safety), p_minimum_level: blank(input.minimum), p_maximum_level: blank(input.maximum),
    p_lead_days: blank(input.leadDays), p_reorder_quantity: blank(input.reorder), p_reason: opt(input.reason), p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toServiceError(error)
}

export async function listCategoryRules(facilityId: string): Promise<CategoryRule[]> {
  const { data, error } = await getSupabase().from('store_category_rules').select('*').eq('facility_id', facilityId)
  if (error) throw toServiceError(error)
  return data
}

export async function saveCategoryRule(input: CategoryRuleInput): Promise<void> {
  const { error } = await getSupabase().rpc('save_store_category_rule', {
    p_facility_id: input.facilityId, p_category_id: input.categoryId, p_location_id: blank(input.locationId), p_instructions: input.instructions,
    p_lot_tracking: blank(input.lotTracking), p_reason: opt(input.reason), p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toServiceError(error)
}

// ---------------------------------------------------------------- lots
export async function setLotTracking(input: { facilityId: string; itemId: string; tracking: LotTracking | null; reason: string; expectedUpdatedAt: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('set_store_lot_tracking', {
    p_facility_id: input.facilityId, p_item_id: input.itemId, p_tracking: blank(input.tracking), p_reason: opt(input.reason), p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toServiceError(error)
}

export async function listLotStates(facilityId: string): Promise<LotStateRow[]> {
  return await readAll((from, to) => getSupabase().rpc('store_lot_states', { p_facility_id: facilityId }).range(from, to)) as unknown as LotStateRow[]
}

/** `currentHoldId` : la quarantaine que ce blocage remplace, telle qu'affichée. */
export async function holdLot(input: { lotId: string; type: HoldType; reasonId: string | null; reason: string; currentHoldId: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('hold_store_lot', { p_lot_id: input.lotId, p_hold_type: input.type, p_reason: input.reason, p_current_hold_id: input.currentHoldId ?? undefined, p_reason_id: input.reasonId ?? undefined })
  if (error) throw toServiceError(error)
}

export async function releaseLot(input: { holdId: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('release_store_lot', { p_hold_id: input.holdId, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

export async function listLotHolds(facilityId: string, search: string, offset: number): Promise<LotHoldRow[]> {
  const { data, error } = await getSupabase().rpc('store_lot_hold_history', { p_facility_id: facilityId, p_search: opt(search), p_offset: offset, p_limit: HISTORY_PAGE })
  if (error) throw toServiceError(error)
  return data as unknown as LotHoldRow[]
}

/** Numéros de lot bloqués ou en quarantaine, même épuisés : l'entrée prévient. */
export async function listHeldBatches(facilityId: string): Promise<HeldBatch[]> {
  return await readAll((from, to) => getSupabase().rpc('store_held_batches', { p_facility_id: facilityId }).range(from, to)) as unknown as HeldBatch[]
}

// ---------------------------------------------------------------- motifs
export async function listReasons(): Promise<ReasonRow[]> {
  const { data, error } = await getSupabase().from('store_movement_reasons').select('*').order('is_default', { ascending: false }).order('name')
  if (error) throw toServiceError(error)
  return data as unknown as ReasonRow[]
}

export async function saveReason(input: ReasonInput): Promise<void> {
  const { error } = await getSupabase().rpc('save_store_reason', {
    p_id: input.id as string, p_movement_type: input.type, p_name: input.name, p_description: opt(input.description), p_requires_note: input.requiresNote,
    p_is_default: input.isDefault, p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toError(error)
}

export async function setReasonActive(input: ActiveInput): Promise<void> {
  const { error } = await getSupabase().rpc('set_store_reason_active', {
    p_id: input.id, p_active: input.active, p_reason: input.reason, p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}

// ---------------------------------------------------------------- alertes
export async function listAlerts(facilityId: string): Promise<AlertSetting[]> {
  const { data, error } = await getSupabase().rpc('store_alerts', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as AlertSetting[]
}

export async function saveAlert(input: { facilityId: string; key: AlertKey; active: boolean; delays: number[]; reason: string; expectedUpdatedAt: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('save_store_alert', {
    p_facility_id: input.facilityId, p_alert_key: input.key, p_is_active: input.active, p_delays: input.delays, p_reason: opt(input.reason), p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toServiceError(error)
}

// ---------------------------------------------------------------- historique
export async function listHistory(filter: HistoryFilter, beforeId: number | null): Promise<HistoryRow[]> {
  const { data, error } = await getSupabase().rpc('store_settings_history', {
    p_facility_id: filter.facilityId, p_section: opt(filter.section), p_search: opt(filter.search), p_from: opt(filter.from), p_to: opt(filter.to),
    p_before_id: beforeId ?? undefined, p_limit: HISTORY_PAGE,
  })
  if (error) throw toServiceError(error)
  return data as unknown as HistoryRow[]
}
