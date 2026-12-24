import { ServiceError, toServiceError } from '@/core/data/serviceError'
import type { Json } from '@/core/supabase/database.types'
import { getSupabase } from '@/core/supabase/client'
import type {
  AccountCheck, Asset, AssetMovement, AssetPlan, AssetSource, AssetValues, Category, CategoryInput, PurchaseLine, RegisterRow, Revision, ScheduleRow,
} from '../types'

/** Nombre de lignes lues au plus dans une liste (limite de la base). */
export const LIST_LIMIT = 1000
/** Nombre de fiches à valider lues à la fois : la base en décide 200 au plus d'un coup. */
export const DECISION_LIMIT = 200

const UUID = /^[0-9a-f-]{36}$/i
const NOT_FOUND = 'Cette fiche est introuvable, ou vous n’y avez pas accès.'

function toError(error: Parameters<typeof toServiceError>[0]): ServiceError {
  // 23505 : doublon (« Le code … est déjà sur un autre bien »), rédigé par la base.
  return error.code === '23505' ? new ServiceError(error.message, error.code) : toServiceError(error)
}

function opt(value: string): string | undefined {
  const t = value.trim()
  return t === '' ? undefined : t
}

// ------------------------------------------------------------------ achats à inscrire

export async function listPurchases(input: { facilityId: string; includeIgnored: boolean }): Promise<PurchaseLine[]> {
  const { data, error } = await getSupabase().rpc('assets_to_register', { p_facility_id: input.facilityId, p_include_ignored: input.includeIgnored })
  if (error) throw toError(error)
  return data as unknown as PurchaseLine[]
}

/** Sans motif, l'achat revient dans la liste. */
export async function ignorePurchase(input: { lineId: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('ignore_asset_line', { p_entry_line_id: input.lineId, p_reason: input.reason })
  if (error) throw toError(error)
}

// ------------------------------------------------------------------ familles

const CATEGORY_SELECT = '*, account:accounting_accounts!asset_categories_account(account_number, account_name), '
  + 'depreciation:accounting_accounts!asset_categories_depreciation_account(account_number, account_name)'

interface AccountName { account_number: string; account_name: string }

export async function listCategories(): Promise<Category[]> {
  const { data, error } = await getSupabase().from('asset_categories').select(CATEGORY_SELECT).order('name')
  if (error) throw toError(error)
  return (data as unknown as (Category & { account: AccountName; depreciation: AccountName | null })[]).map(({ account, depreciation, ...c }) => ({
    ...c, asset_account_number: account.account_number, asset_account_name: account.account_name,
    depreciation_account_number: depreciation?.account_number ?? null, depreciation_account_name: depreciation?.account_name ?? null,
  }))
}

export async function saveCategory(input: CategoryInput): Promise<void> {
  const { error } = await getSupabase().rpc('save_asset_category', {
    // Les types générés ne disent pas que la base accepte null.
    p_id: input.id as string, p_code: input.code, p_name: input.name, p_asset_account_id: input.assetAccountId,
    p_depreciation_account_id: input.depreciationAccountId as string, p_default_method: input.method, p_default_life_months: input.lifeMonths as number,
    p_is_active: input.isActive, p_expected_updated_at: input.updatedAt ?? undefined,
  })
  if (error) throw toError(error)
}

export async function listServices(facilityId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await getSupabase().from('services').select('id, name').eq('facility_id', facilityId).eq('is_active', true).order('name')
  if (error) throw toError(error)
  return data
}

export async function listSuppliers(): Promise<{ id: string; name: string }[]> {
  const { data, error } = await getSupabase().from('pharmacy_suppliers').select('id, name').order('name')
  if (error) throw toError(error)
  return data
}

// ------------------------------------------------------------------ fiches

export async function listRegister(facilityId: string): Promise<RegisterRow[]> {
  const { data, error } = await getSupabase().rpc('list_assets', { p_facility_id: facilityId })
  if (error) throw toError(error)
  return data as unknown as RegisterRow[]
}

/** Valeur nette d'un bien aujourd'hui, même annulé. */
export async function getRegisterRow(input: { facilityId: string; assetId: string }): Promise<RegisterRow> {
  if (!UUID.test(input.assetId)) throw new ServiceError(NOT_FOUND, 'P0002')
  const { data, error } = await getSupabase().rpc('list_assets', { p_facility_id: input.facilityId, p_asset_id: input.assetId })
  if (error) throw toError(error)
  if (data.length === 0) throw new ServiceError(NOT_FOUND, 'P0002')
  return data[0] as unknown as RegisterRow
}

const ASSET_SELECT = '*, category:asset_categories!assets_category(name), account:accounting_accounts!assets_account(account_number, account_name), '
  + 'supplier:pharmacy_suppliers(name), service:services(name), '
  + 'recorder:profiles!assets_recorded_by_fkey(display_name), decider:profiles!assets_decided_by_fkey(display_name), '
  + 'canceller:profiles!assets_cancelled_by_fkey(display_name), '
  + 'asset_sources(entry_line_id, amount, line:accounting_entry_lines(debit, account_id, description, '
  + 'entry:accounting_entries(id, entry_number, document_reference, document_date, description, journal:accounting_journals(code))))'

interface Named { name: string }
interface Person { display_name: string }
interface RawSource {
  entry_line_id: string
  amount: number
  line: {
    debit: number
    account_id: string
    description: string | null
    entry: { id: string; entry_number: string | null; document_reference: string; document_date: string; description: string; journal: { code: string } }
  }
}
interface RawAsset {
  category: Named
  account: AccountName
  supplier: Named | null
  service: Named | null
  recorder: Person | null
  decider: Person | null
  canceller: Person | null
  asset_sources: RawSource[]
}

function toSource({ entry_line_id, amount, line }: RawSource): AssetSource {
  const { entry } = line
  return {
    entry_line_id, amount, line_amount: line.debit, account_id: line.account_id, entry_id: entry.id, entry_number: entry.entry_number,
    document_reference: entry.document_reference, document_date: entry.document_date, description: line.description ?? entry.description,
    is_opening: entry.journal.code === 'AN',
  }
}

function toAsset(raw: unknown): Asset {
  const { category, account, supplier, service, recorder, decider, canceller, asset_sources, ...a } = raw as RawAsset & Asset
  // L'achat principal d'abord.
  const sources = asset_sources.map(toSource).sort((x, y) => Number(y.entry_line_id === a.source_line_id) - Number(x.entry_line_id === a.source_line_id))
  return {
    ...a, category_name: category.name, account_number: account.account_number, account_name: account.account_name, supplier_name: supplier?.name ?? null,
    service_name: service?.name ?? null,
    recorded_by_name: recorder?.display_name ?? null, decided_by_name: decider?.display_name ?? null, cancelled_by_name: canceller?.display_name ?? null, sources,
  }
}

export async function getAsset(id: string): Promise<Asset> {
  if (!UUID.test(id)) throw new ServiceError(NOT_FOUND, 'P0002')
  const { data, error } = await getSupabase().from('assets').select(ASSET_SELECT).eq('id', id).maybeSingle()
  if (error) throw toError(error)
  if (!data) throw new ServiceError(NOT_FOUND, 'P0002')
  return toAsset(data)
}

/** Fiches qui attendent le directeur financier (TO_VALIDATE) ou une correction du comptable (REFUSED). */
export async function listAssetsByStatus(input: { facilityId: string; status: 'TO_VALIDATE' | 'REFUSED' }): Promise<Asset[]> {
  const { data, error } = await getSupabase().from('assets').select(ASSET_SELECT).eq('facility_id', input.facilityId).eq('status', input.status)
    .order('asset_number').limit(DECISION_LIMIT)
  if (error) throw toError(error)
  return (data as unknown[]).map(toAsset)
}

export async function registerAssets(input: { lineId: string; assets: AssetValues[]; submissionId: string }): Promise<string[]> {
  const { data, error } = await getSupabase().rpc('register_assets', { p_entry_line_id: input.lineId, p_assets: input.assets as Json, p_submission_id: input.submissionId })
  if (error) throw toError(error)
  return data.map((a) => a.id)
}

export async function updateAsset(input: { id: string; values: AssetValues; updatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('update_asset', { p_id: input.id, p_values: input.values as Json, p_expected_updated_at: input.updatedAt })
  if (error) throw toError(error)
}

export async function decideAssets(input: { assets: { id: string; updated_at: string }[]; decision: 'ACTIVE' | 'REFUSED'; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('decide_assets', {
    p_assets: input.assets.map((a) => ({ id: a.id, updated_at: a.updated_at })), p_decision: input.decision, p_reason: opt(input.reason),
  })
  if (error) throw toError(error)
}

export async function cancelAsset(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_asset', { p_id: input.id, p_reason: input.reason })
  if (error) throw toError(error)
}

// ------------------------------------------------------------------ amortissement

export async function getSchedule(input: { id: string; year?: number }): Promise<ScheduleRow[]> {
  const { data, error } = await getSupabase().rpc('asset_schedule', { p_id: input.id, p_year: input.year })
  if (error) throw toError(error)
  return data
}

const PLAN_SELECT = '*, asset:assets!asset_plans_asset(asset_number, name, in_service_date, opening_date, opening_accumulated), recorder:profiles!asset_plans_recorded_by_fkey(display_name), '
  + 'decider:profiles!asset_plans_decided_by_fkey(display_name)'

function toPlan(raw: unknown): AssetPlan {
  const { asset, recorder, decider, ...p } = raw as AssetPlan & {
    asset: { asset_number: string; name: string; in_service_date: string | null; opening_date: string | null; opening_accumulated: number }; recorder: Person | null; decider: Person | null
  }
  return {
    ...p, asset_number: asset.asset_number, asset_name: asset.name, asset_in_service_date: asset.in_service_date, asset_opening_date: asset.opening_date, asset_opening_accumulated: asset.opening_accumulated,
    recorded_by_name: recorder?.display_name ?? null, decided_by_name: decider?.display_name ?? null,
  }
}

/** Demandes de mise en service ou de révision qui attendent le directeur financier. */
export async function listPlansToValidate(facilityId: string): Promise<AssetPlan[]> {
  const { data, error } = await getSupabase().from('asset_plans').select(PLAN_SELECT).eq('facility_id', facilityId).eq('status', 'TO_VALIDATE').order('created_at')
  if (error) throw toError(error)
  return (data as unknown[]).map(toPlan)
}

/** Durée et mode en vigueur des biens révisés : la fiche garde ceux du départ. */
export async function listRevisions(facilityId: string): Promise<Revision[]> {
  const { data, error } = await getSupabase().from('asset_plans').select('asset_id, method, life_months, from_date').eq('facility_id', facilityId).eq('status', 'ACTIVE')
    .gt('plan_number', 1).neq('reason', 'Mise en service').order('plan_number')
  if (error) throw toError(error)
  return data as Revision[]
}

export async function listPlans(assetId: string): Promise<AssetPlan[]> {
  const { data, error } = await getSupabase().from('asset_plans').select(PLAN_SELECT).eq('asset_id', assetId).order('plan_number')
  if (error) throw toError(error)
  return (data as unknown[]).map(toPlan)
}

export async function requestInService(input: { id: string; date: string }): Promise<void> {
  const { error } = await getSupabase().rpc('request_asset_in_service', { p_id: input.id, p_date: input.date })
  if (error) throw toError(error)
}

export async function requestRevision(input: { id: string; method: string; remainingMonths: number; residualValue: number; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('request_asset_revision', {
    p_id: input.id, p_method: input.method, p_remaining_months: input.remainingMonths, p_residual_value: input.residualValue, p_reason: input.reason,
  })
  if (error) throw toError(error)
}

/** CANCELLED : celui qui a fait la demande la retire. */
export async function decidePlan(input: { id: string; decision: 'ACTIVE' | 'REFUSED' | 'CANCELLED'; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('decide_asset_plan', { p_plan_id: input.id, p_decision: input.decision, p_reason: opt(input.reason) })
  if (error) throw toError(error)
}

// ------------------------------------------------------------------ historique et contrôle

export async function listMovements(assetId: string): Promise<AssetMovement[]> {
  const { data, error } = await getSupabase().from('asset_movements').select('id, moved_on, location, custodian, condition, note, created_by, service:services(name)')
    .eq('asset_id', assetId).order('created_at', { ascending: false })
  if (error) throw toError(error)
  const rows = data as unknown as (AssetMovement & { created_by: string | null; service: Named | null })[]
  const ids = [...new Set(rows.flatMap((m) => m.created_by ?? []))]
  const people = await getSupabase().from('profiles').select('id, display_name').in('id', ids)
  if (people.error) throw toError(people.error)
  return rows.map(({ created_by, service, ...m }) => ({
    ...m, service_name: service?.name ?? null, created_by_name: people.data.find((p) => p.id === created_by)?.display_name ?? null,
  }))
}

export async function checkAccounts(facilityId: string): Promise<AccountCheck[]> {
  const { data, error } = await getSupabase().rpc('asset_account_check', { p_facility_id: facilityId })
  if (error) throw toError(error)
  return data
}
