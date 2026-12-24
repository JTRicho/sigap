import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { Json } from '@/core/supabase/database.types'
import type {
  Account, Alert, Allowance, AllowanceType, Contract, DirectoryRow, Employee, HistoryRow, Position, PositionCategory, Proposal, Qualification, StaffRow, Term,
} from '../types'

const UUID = /^[0-9a-f-]{36}$/i
const NOT_FOUND = 'Ce dossier est introuvable, ou vous n’y avez pas accès.'

function check(error: Parameters<typeof toServiceError>[0] | null): void {
  if (error) throw toServiceError(error)
}

// ------------------------------------------------------------------ listes

export async function listDirectory(facilityId: string): Promise<DirectoryRow[]> {
  const { data, error } = await getSupabase().rpc('staff_directory', { p_facility_id: facilityId })
  check(error)
  return data as DirectoryRow[]
}

export async function listStaff(facilityId: string): Promise<StaffRow[]> {
  const { data, error } = await getSupabase().rpc('list_employees', { p_facility_id: facilityId })
  check(error)
  return data as unknown as StaffRow[]
}

export async function getStaffRow(input: { facilityId: string; employeeId: string }): Promise<StaffRow> {
  if (!UUID.test(input.employeeId)) throw new ServiceError(NOT_FOUND, 'P0002')
  const { data, error } = await getSupabase().rpc('list_employees', { p_facility_id: input.facilityId, p_employee_id: input.employeeId })
  check(error)
  if (!data?.length) throw new ServiceError(NOT_FOUND, 'P0002')
  return data[0] as unknown as StaffRow
}

export async function listProposals(facilityId: string): Promise<Proposal[]> {
  const { data, error } = await getSupabase().rpc('contract_proposals', { p_facility_id: facilityId })
  check(error)
  return data as unknown as Proposal[]
}

export async function listAlerts(facilityId: string): Promise<Alert[]> {
  const { data, error } = await getSupabase().rpc('hr_alerts', { p_facility_id: facilityId })
  check(error)
  return data as unknown as Alert[]
}

export async function listAccounts(facilityId: string): Promise<Account[]> {
  const { data, error } = await getSupabase().rpc('linkable_accounts', { p_facility_id: facilityId })
  check(error)
  return data as Account[]
}

export async function listServices(facilityId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await getSupabase().from('services').select('id, name').eq('facility_id', facilityId).eq('is_active', true).order('name')
  check(error)
  return data ?? []
}

// ------------------------------------------------------------------ postes et primes

export async function listPositions(): Promise<Position[]> {
  const { data, error } = await getSupabase().from('positions').select('*').order('name')
  check(error)
  return data as Position[]
}

export async function savePosition(input: { id: string | null; name: string; category: PositionCategory; requiresLicense: boolean; isActive: boolean; updatedAt: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('save_position', {
    p_id: input.id as string, p_name: input.name, p_category: input.category, p_requires_license: input.requiresLicense, p_is_active: input.isActive,
    p_expected_updated_at: input.updatedAt ?? undefined,
  })
  check(error)
}

export async function listAllowanceTypes(): Promise<AllowanceType[]> {
  const { data, error } = await getSupabase().from('allowance_types').select('*').order('name')
  check(error)
  return data ?? []
}

export async function saveAllowanceType(input: { id: string | null; name: string; isActive: boolean; updatedAt: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('save_allowance_type', {
    p_id: input.id as string, p_name: input.name, p_is_active: input.isActive, p_expected_updated_at: input.updatedAt ?? undefined,
  })
  check(error)
}

// ------------------------------------------------------------------ dossiers

interface Named { name: string }
interface Person { display_name: string }

function toEmployee(raw: unknown): Employee {
  const { account, ...row } = raw as Employee & { account: Person | null }
  return { ...row, account_name: account?.display_name ?? null }
}

const EMPLOYEE_SELECT = '*, account:profiles!employees_profile_id_fkey(display_name)'

export async function getEmployee(id: string): Promise<Employee> {
  if (!UUID.test(id)) throw new ServiceError(NOT_FOUND, 'P0002')
  const { data, error } = await getSupabase().from('employees').select(EMPLOYEE_SELECT).eq('id', id).maybeSingle()
  check(error)
  if (!data) throw new ServiceError(NOT_FOUND, 'P0002')
  return toEmployee(data)
}

/** Dossier relié au compte connecté ; null s'il n'est pas encore relié. */
export async function getOwnEmployee(userId: string): Promise<Employee | null> {
  const { data, error } = await getSupabase().from('employees').select(EMPLOYEE_SELECT).eq('profile_id', userId).maybeSingle()
  check(error)
  return data ? toEmployee(data) : null
}

export async function listHistory(employeeId: string): Promise<HistoryRow[]> {
  const { data, error } = await getSupabase().from('employee_history')
    .select('*, position:positions(name), service:services(name), manager:employees!employee_history_manager_id_fkey(first_name, last_name), account:profiles!employee_history_profile_id_fkey(display_name)')
    .eq('employee_id', employeeId).order('created_at', { ascending: false })
  check(error)
  const rows = data as unknown as (HistoryRow & { account: Person | null; position: Named | null; service: Named | null; manager: { first_name: string; last_name: string } | null })[]
  const authors = [...new Set(rows.map((r) => r.created_by).filter((id): id is string => id !== null))]
  const people = authors.length > 0 ? await getSupabase().from('profiles').select('id, display_name').in('id', authors) : { data: [], error: null }
  check(people.error)
  const names = new Map(people.data?.map((p) => [p.id, p.display_name]))
  return rows.map(({ position, service, manager, account, ...r }) => ({
    ...r, position_name: position?.name ?? null, service_name: service?.name ?? null, manager_name: manager ? `${manager.first_name} ${manager.last_name}` : null,
    account_name: account?.display_name ?? null, created_by_name: names.get(r.created_by ?? '') ?? null,
  }))
}

export async function listQualifications(employeeId: string): Promise<Qualification[]> {
  const { data, error } = await getSupabase().from('employee_qualifications').select('*').eq('employee_id', employeeId).order('created_at')
  check(error)
  return data as Qualification[]
}

type RawTerm = Term & { recorder: Person | null; decider: Person | null; canceller: Person | null; contract_allowances: { allowance_type_id: string; amount: number; type: Named }[] }

export async function listContracts(employeeId: string): Promise<Contract[]> {
  const { data, error } = await getSupabase().from('employment_contracts')
    .select('*, contract_terms(*, recorder:profiles!contract_terms_recorded_by_fkey(display_name), decider:profiles!contract_terms_decided_by_fkey(display_name), canceller:profiles!contract_terms_cancelled_by_fkey(display_name), '
      + 'contract_allowances(allowance_type_id, amount, type:allowance_types!contract_allowances_type(name)))')
    .eq('employee_id', employeeId).order('start_date', { ascending: false }).order('created_at', { ascending: false })
  check(error)
  return (data as unknown as (Contract & { contract_terms: RawTerm[] })[]).map(({ contract_terms, ...c }) => ({
    ...c,
    terms: contract_terms.sort((a, b) => a.term_number - b.term_number).map(({ recorder, decider, canceller, contract_allowances, ...t }) => ({
      ...t, recorded_by_name: recorder?.display_name ?? null, decided_by_name: decider?.display_name ?? null, cancelled_by_name: canceller?.display_name ?? null,
      allowances: contract_allowances.map((a): Allowance => ({ allowance_type_id: a.allowance_type_id, name: a.type.name, amount: a.amount })).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    })),
  }))
}

export async function registerEmployee(input: { facilityId: string; values: object; submissionId: string; confirmDuplicate: boolean }): Promise<string> {
  const { data, error } = await getSupabase().rpc('register_employee', {
    p_facility_id: input.facilityId, p_values: input.values as Json, p_submission_id: input.submissionId, p_confirm_duplicate: input.confirmDuplicate,
  })
  check(error)
  return (data as { id: string }).id
}

export async function updateEmployee(input: { id: string; values: object; updatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('update_employee', { p_id: input.id, p_values: input.values as Json, p_expected_updated_at: input.updatedAt })
  check(error)
}

export async function correctHireDate(input: { id: string; date: string; reason: string; updatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('correct_hire_date', { p_id: input.id, p_date: input.date, p_reason: input.reason, p_expected_updated_at: input.updatedAt })
  check(error)
}

export async function changeAssignment(input: { id: string; values: object; date: string; note: string; updatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('change_employee_assignment', {
    p_id: input.id, p_values: input.values as Json, p_date: input.date, p_note: input.note, p_expected_updated_at: input.updatedAt,
  })
  check(error)
}

/** Sans compte, le dossier est détaché. */
export async function linkAccount(input: { id: string; profileId: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('link_employee_account', { p_id: input.id, p_profile_id: input.profileId as string })
  check(error)
}

export async function saveQualification(input: { employeeId: string; id: string | null; values: object; updatedAt: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('save_employee_qualification', {
    p_employee_id: input.employeeId, p_id: input.id as string, p_values: input.values as Json, p_expected_updated_at: input.updatedAt ?? undefined,
  })
  check(error)
}

export async function recordDeparture(input: { id: string; date: string; reason: string; note: string; updatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('record_departure', {
    p_id: input.id, p_date: input.date, p_reason: input.reason, p_note: input.note, p_expected_updated_at: input.updatedAt,
  })
  check(error)
}

export async function cancelDeparture(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_departure', { p_id: input.id, p_reason: input.reason })
  check(error)
}

export async function rehireEmployee(input: { id: string; values: object; date: string }): Promise<void> {
  const { error } = await getSupabase().rpc('rehire_employee', { p_id: input.id, p_values: input.values as Json, p_date: input.date })
  check(error)
}

// ------------------------------------------------------------------ contrats

export async function proposeContract(input: { employeeId: string; values: object; submissionId: string }): Promise<void> {
  const { error } = await getSupabase().rpc('propose_contract', { p_employee_id: input.employeeId, p_values: input.values as Json, p_submission_id: input.submissionId })
  check(error)
}

export async function proposeChange(input: { contractId: string; values: object; date: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('propose_contract_change', {
    p_contract_id: input.contractId, p_values: input.values as Json, p_effective_date: input.date, p_reason: input.reason,
  })
  check(error)
}

export async function decideTerm(input: { termId: string; accept: boolean; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('decide_contract_term', { p_term_id: input.termId, p_decision: input.accept ? 'ACTIVE' : 'REFUSED', p_reason: input.reason })
  check(error)
}

/** Contrat ou salaire accepté par erreur. */
export async function cancelTerm(input: { termId: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_contract_term', { p_term_id: input.termId, p_reason: input.reason })
  check(error)
}

export async function withdrawTerm(termId: string): Promise<void> {
  const { error } = await getSupabase().rpc('withdraw_contract_term', { p_term_id: termId })
  check(error)
}
