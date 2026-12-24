import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type {
  AccountRow, AgingRow, BalanceRow, Entry, EntryInput, EntryLine, EntryRow, EntryView, IncomeRow, Journal, JournalLine, JournalTotal, LedgerRow, OpeningDocument, Party, PartyBalance, PeriodCheck,
  PeriodRow, Reopening, SettingsRow, SheetRow, Template, ThirdPartyRow, ToPost, Usage, YearRow,
} from '../types'

/** Nombre d'écritures lues au plus dans une liste. */
export const ENTRIES_LIMIT = 200
/** Nombre de documents en attente lus au plus (limite de la base). */
export const TO_POST_LIMIT = 500

const UUID = /^[0-9a-f-]{36}$/i
const NOT_FOUND = 'Cette écriture est introuvable, ou vous n’y avez pas accès.'

function toError(error: Parameters<typeof toServiceError>[0]): ServiceError {
  // 23505 : doublon (« La pièce … est déjà saisie »), rédigé par la base.
  return error.code === '23505' ? new ServiceError(error.message, error.code) : toServiceError(error)
}

function opt(value: string): string | undefined {
  const t = value.trim()
  return t === '' ? undefined : t
}

/** Lit toutes les pages d'une fonction : la passerelle coupe une réponse à 1 000 lignes, et un total tronqué serait faux. */
async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: Parameters<typeof toServiceError>[0] | null }>): Promise<T[]> {
  const size = 1000
  const rows: T[] = []
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + size - 1)
    if (error) throw toServiceError(error)
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < size) return rows
  }
}

// ------------------------------------------------------------------ réglages, mois, comptes

export async function getSettings(): Promise<SettingsRow | null> {
  const { data, error } = await getSupabase().from('accounting_settings').select('*').maybeSingle()
  if (error) throw toServiceError(error)
  return data
}

export async function listPeriods(): Promise<PeriodRow[]> {
  const { data, error } = await getSupabase().from('accounting_periods').select('*').order('start_date')
  if (error) throw toServiceError(error)
  return data
}

export async function listAccounts(): Promise<AccountRow[]> {
  return readAll((from, to) => getSupabase().from('accounting_accounts').select('*').order('account_number').range(from, to))
}

export async function listJournals(): Promise<Journal[]> {
  const { data, error } = await getSupabase().from('accounting_journals').select('id, code, name, accepts_manual').order('code')
  if (error) throw toServiceError(error)
  return data
}

export async function listUsages(): Promise<Usage[]> {
  const { data, error } = await getSupabase().rpc('accounting_usages')
  if (error) throw toServiceError(error)
  return data as Usage[]
}

export async function listThirdParties(): Promise<ThirdPartyRow[]> {
  return readAll((from, to) => getSupabase().from('accounting_third_parties').select('*').order('name').range(from, to))
}

export async function searchParties(type: string, search: string): Promise<Party[]> {
  const { data, error } = await getSupabase().rpc('search_accounting_parties', { p_auxiliary_type: type, p_search: search })
  if (error) throw toServiceError(error)
  return data
}

export async function startAccounting(startDate: string): Promise<void> {
  const { error } = await getSupabase().rpc('start_accounting', { p_start_date: startDate })
  if (error) throw toServiceError(error)
}

export async function openFiscalYear(): Promise<void> {
  const { error } = await getSupabase().rpc('open_fiscal_year')
  if (error) throw toServiceError(error)
}

export async function checkPeriod(periodId: string): Promise<PeriodCheck[]> {
  const { data, error } = await getSupabase().rpc('accounting_period_checks', { p_period_id: periodId })
  if (error) throw toServiceError(error)
  return data
}

export async function closePeriod(periodId: string): Promise<void> {
  const { error } = await getSupabase().rpc('close_accounting_period', { p_period_id: periodId })
  if (error) throw toServiceError(error)
}

export async function reopenPeriod(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('reopen_accounting_period', { p_period_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

export async function setTaxRegime(input: { regime: string; recoverVat: boolean }): Promise<void> {
  const { error } = await getSupabase().rpc('set_accounting_tax_regime', { p_tax_regime: input.regime, p_recover_vat: input.recoverVat })
  if (error) throw toServiceError(error)
}

export async function setEntryRules(input: { accountLength: number | null; referenceMin: number; descriptionMin: number }): Promise<void> {
  const { error } = await getSupabase().rpc('set_accounting_entry_rules', {
    p_account_number_length: input.accountLength as number, p_reference_min_length: input.referenceMin, p_description_min_length: input.descriptionMin,
  })
  if (error) throw toServiceError(error)
}

export async function saveAccount(input: {
  id: string | null; number: string; name: string; allowsPosting: boolean; auxiliaryType: string; isActive: boolean; expectedUpdatedAt: string | null
}): Promise<void> {
  const { error } = await getSupabase().rpc('save_accounting_account', {
    p_id: input.id as string, p_account_number: input.number, p_account_name: input.name, p_allows_posting: input.allowsPosting,
    p_auxiliary_type: input.auxiliaryType || undefined, p_is_active: input.isActive, p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toError(error)
}

export async function setUsage(input: { code: string; accountId: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('set_accounting_mapping', { p_code: input.code, p_account_id: input.accountId as string })
  if (error) throw toServiceError(error)
}

export async function saveThirdParty(input: { id: string | null; name: string; isActive: boolean; expectedUpdatedAt: string | null }): Promise<ThirdPartyRow> {
  const { data, error } = await getSupabase().rpc('save_accounting_third_party', {
    p_id: input.id as string, p_name: input.name, p_is_active: input.isActive, p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toError(error)
  return data
}

// ------------------------------------------------------------------ documents à comptabiliser

export async function listToPost(facilityId: string): Promise<ToPost[]> {
  const { data, error } = await getSupabase().rpc('accounting_to_post', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as ToPost[]
}

/** La date de départ ne change plus dès qu'une écriture ou un document des soldes de départ existe. */
export async function isStartFixed(): Promise<boolean> {
  const db = getSupabase()
  const [entries, documents] = await Promise.all([
    db.from('accounting_entries').select('id').limit(1), db.from('accounting_opening_documents').select('id').limit(1),
  ])
  const failed = entries.error ?? documents.error
  if (failed) throw toServiceError(failed)
  return (entries.data?.length ?? 0) + (documents.data?.length ?? 0) > 0
}

/** Une écriture automatique existe-t-elle déjà ? Sinon, c'est le premier passage. */
export async function hasAutomaticEntries(): Promise<boolean> {
  const { data, error } = await getSupabase().from('accounting_entries').select('id').eq('origin', 'AUTO').limit(1)
  if (error) throw toServiceError(error)
  return data.length > 0
}

export async function postPending(facilityId: string): Promise<{ posted: number; errors: number }> {
  const { data, error } = await getSupabase().rpc('post_pending_entries', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as { posted: number; errors: number }
}

export async function postSupplierInvoice(input: { invoiceId: string; lines: { accountId: string; amount: number; description: string }[] }): Promise<void> {
  const { error } = await getSupabase().rpc('post_supplier_invoice', {
    p_invoice_id: input.invoiceId,
    p_lines: input.lines.map((l) => ({ account_id: l.accountId, amount: l.amount, description: opt(l.description) ?? null })),
  })
  if (error) throw toServiceError(error)
}

export async function decideShortage(input: { sessionId: string; chargedToCashier: boolean; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('decide_cash_shortage', {
    p_cash_session_id: input.sessionId, p_charged_to_cashier: input.chargedToCashier, p_reason: input.reason,
  })
  if (error) throw toServiceError(error)
}

export async function settleOpening(input: { type: string; id: string; event: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('settle_opening_document', {
    p_source_type: input.type, p_source_id: input.id, p_source_event: input.event, p_reason: input.reason,
  })
  if (error) throw toServiceError(error)
}

export async function listOpeningDocuments(facilityId: string): Promise<(OpeningDocument & { reference: string | null })[]> {
  const db = getSupabase()
  const { data, error } = await db.from('accounting_opening_documents').select('*').eq('facility_id', facilityId)
    .order('created_at', { ascending: false }).limit(ENTRIES_LIMIT)
  if (error) throw toServiceError(error)
  if (data.length === 0) return []
  const [people, supplier, patient] = await Promise.all([
    db.from('profiles').select('id, display_name').in('id', [...new Set(data.map((d) => d.created_by).filter((id) => id !== null))]),
    db.from('supplier_invoices').select('id, invoice_number').in('id', data.map((d) => d.source_id)),
    db.from('invoices').select('id, invoice_number').in('id', data.map((d) => d.source_id)),
  ])
  const failed = people.error ?? supplier.error ?? patient.error
  if (failed) throw toServiceError(failed)
  const names = new Map(people.data?.map((p) => [p.id, p.display_name]))
  const numbers = new Map([...(supplier.data ?? []), ...(patient.data ?? [])].map((i) => [i.id, i.invoice_number]))
  return data.map((d) => ({ ...d, settled_by_name: names.get(d.created_by ?? '') ?? null, reference: numbers.get(d.source_id) ?? null }))
}

export async function unsettleOpening(id: string): Promise<void> {
  const { error } = await getSupabase().rpc('unsettle_opening_document', { p_id: id })
  if (error) throw toServiceError(error)
}

// ------------------------------------------------------------------ écritures

const ENTRY_SELECT = '*, '
  + 'journal:accounting_journals!accounting_entries_journal(code, name), '
  + 'recorder:profiles!accounting_entries_recorded_by_fkey(display_name), '
  + 'poster:profiles!accounting_entries_posted_by_fkey(display_name), '
  + 'decider:profiles!accounting_entries_decided_by_fkey(display_name)'

type Named = { display_name: string } | null
type EntryJoin = EntryRow & { journal: { code: string; name: string }; recorder: Named; poster: Named; decider: Named }

async function toEntries(rows: EntryJoin[]): Promise<Entry[]> {
  if (rows.length === 0) return []
  const db = getSupabase()
  const linked = [...new Set(rows.flatMap((e) => [e.reversal_of_entry_id, e.reversed_by_entry_id]).filter((id) => id !== null))]
  const [details, numbers] = await Promise.all([
    readAll((from, to) => db.rpc('accounting_entry_details', { p_entry_ids: rows.map((e) => e.id) }).range(from, to)),
    linked.length === 0 ? { data: [], error: null } : db.from('accounting_entries').select('id, entry_number').in('id', linked),
  ])
  if (numbers.error) throw toServiceError(numbers.error)
  const lines = new Map<string, EntryLine[]>()
  for (const { entry_id, ...line } of details) lines.set(entry_id, [...(lines.get(entry_id) ?? []), line])
  const number = new Map(numbers.data?.map((n) => [n.id, n.entry_number]))
  return rows.map(({ journal, recorder, poster, decider, ...e }) => ({
    ...e,
    journal_code: journal.code,
    journal_name: journal.name,
    recorded_by_name: recorder?.display_name ?? null,
    posted_by_name: poster?.display_name ?? null,
    decided_by_name: decider?.display_name ?? null,
    reversal_of_number: number.get(e.reversal_of_entry_id ?? '') ?? null,
    reversed_by_number: number.get(e.reversed_by_entry_id ?? '') ?? null,
    lines: lines.get(e.id) ?? [],
  }))
}

/** Écritures d'une liste ; journal et mois vides : tous. */
export async function listEntries(input: { view: EntryView; journalId: string; periodId: string; search: string }): Promise<Entry[]> {
  let query = getSupabase().from('accounting_entries').select(ENTRY_SELECT)
  query = input.view === 'ENDED' ? query.in('status', ['REFUSED', 'CANCELLED']) : query.eq('status', input.view)
  if (input.journalId) query = query.eq('journal_id', input.journalId)
  if (input.periodId) query = query.eq('accounting_period_id', input.periodId)
  // Ces signes couperaient le filtre ou y sont des jokers : chacun devient « un caractère quelconque ».
  const q = input.search.trim().replace(/[,()"\\%*]/g, '_')
  if (q) query = query.or(['entry_number', 'document_reference', 'description'].map((c) => `${c}.ilike."%${q}%"`).join(','))
  const { data, error } = await (input.view === 'TO_VALIDATE' ? query.order('created_at')
    : input.view === 'POSTED' ? query.order('entry_date', { ascending: false }).order('entry_number', { ascending: false })
      : query.order('decided_at', { ascending: false })).limit(ENTRIES_LIMIT)
  if (error) throw toServiceError(error)
  return toEntries(data as unknown as EntryJoin[])
}

/** Nombre d'écritures qui attendent la décision du directeur financier. */
export async function countToValidate(): Promise<number> {
  const { count, error } = await getSupabase().from('accounting_entries').select('id', { count: 'exact', head: true }).eq('status', 'TO_VALIDATE')
  if (error) throw toServiceError(error)
  return count ?? 0
}

export async function getEntry(id: string): Promise<Entry> {
  if (!UUID.test(id)) throw new ServiceError(NOT_FOUND, 'P0002')
  const { data, error } = await getSupabase().from('accounting_entries').select(ENTRY_SELECT).eq('id', id).maybeSingle()
  if (error) throw toServiceError(error)
  if (!data) throw new ServiceError(NOT_FOUND, 'P0002')
  const [entry] = await toEntries([data as unknown as EntryJoin])
  return entry
}

export async function recordEntry(input: EntryInput): Promise<EntryRow> {
  const { data, error } = await getSupabase().rpc('record_manual_entry', {
    p_facility_id: input.facilityId, p_journal_code: input.journalCode, p_document_date: input.documentDate, p_reference: input.reference,
    p_description: input.description, p_submission_id: input.submissionId,
    p_lines: input.lines.map((l) => ({
      account_id: l.accountId, auxiliary_id: l.auxiliaryId, debit: l.debit, credit: l.credit, description: opt(l.description) ?? null,
    })),
  })
  if (error) throw toError(error)
  return data
}

export async function decideEntry(input: { id: string; decision: 'POSTED' | 'REFUSED'; reason: string }): Promise<EntryRow> {
  const { data, error } = await getSupabase().rpc('decide_manual_entry', { p_id: input.id, p_decision: input.decision, p_reason: opt(input.reason) })
  if (error) throw toServiceError(error)
  return data
}

export async function cancelEntry(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_manual_entry', { p_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

export async function reverseEntry(input: { id: string; date: string; reason: string }): Promise<EntryRow> {
  const { data, error } = await getSupabase().rpc('request_entry_reversal', { p_id: input.id, p_entry_date: input.date, p_reason: input.reason })
  if (error) throw toServiceError(error)
  return data
}

// ------------------------------------------------------------------ modèles

export async function listTemplates(): Promise<Template[]> {
  const { data, error } = await getSupabase().from('accounting_entry_templates')
    .select('*, journal:accounting_journals!accounting_entry_templates_journal(code), lines:accounting_entry_template_lines(line_number, account_id, side, amount, description)')
    .order('name')
  if (error) throw toServiceError(error)
  type Join = Omit<Template, 'journal_code'> & { journal: { code: string } }
  return (data as unknown as Join[]).map(({ journal, lines, ...t }) => ({
    ...t, journal_code: journal.code, lines: [...lines].sort((a, b) => a.line_number - b.line_number),
  }))
}

export async function saveTemplate(input: {
  id: string | null; name: string; journalCode: string; description: string; isActive: boolean; expectedUpdatedAt: string | null
  lines: { accountId: string; side: 'DEBIT' | 'CREDIT'; amount: number | null; description: string }[]
}): Promise<void> {
  const { error } = await getSupabase().rpc('save_accounting_template', {
    p_id: input.id as string, p_name: input.name, p_journal_code: input.journalCode, p_description: input.description, p_is_active: input.isActive,
    p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
    p_lines: input.lines.map((l) => ({ account_id: l.accountId, side: l.side, amount: l.amount, description: opt(l.description) ?? null })),
  })
  if (error) throw toServiceError(error)
}

// ------------------------------------------------------------------ balance, grand livre, tiers

export async function getBalance(input: { from: string; to: string }): Promise<BalanceRow[]> {
  return readAll((from, to) => getSupabase().rpc('trial_balance', { p_from: input.from, p_to: input.to }).range(from, to))
}

export async function getLedger(input: { accountId: string; from: string; to: string; partyId: string }): Promise<LedgerRow[]> {
  return readAll((from, to) => getSupabase().rpc('general_ledger', {
    p_account_id: input.accountId, p_from: input.from, p_to: input.to, p_auxiliary_id: input.partyId || undefined,
  }).range(from, to))
}

export async function getPartyBalances(input: { type: string; date: string }): Promise<PartyBalance[]> {
  return readAll((from, to) => getSupabase().rpc('auxiliary_balance', { p_auxiliary_type: input.type, p_date: input.date }).range(from, to))
}

// ------------------------------------------------------------------ états et clôture

export async function getBalanceSheet(date: string): Promise<SheetRow[]> {
  const { data, error } = await getSupabase().rpc('balance_sheet', { p_date: date })
  if (error) throw toServiceError(error)
  return data as SheetRow[]
}

export async function getIncomeStatement(input: { from: string; to: string }): Promise<IncomeRow[]> {
  const { data, error } = await getSupabase().rpc('income_statement', { p_from: input.from, p_to: input.to })
  if (error) throw toServiceError(error)
  return data
}

export async function getAging(input: { type: string; date: string }): Promise<AgingRow[]> {
  return readAll((from, to) => getSupabase().rpc('auxiliary_aging', { p_auxiliary_type: input.type, p_date: input.date }).range(from, to))
}

/** Toutes les lignes du livre-journal ; la fonction les donne elle-même par pages de 1 000. */
export async function getJournalLines(input: { from: string; to: string; journalId: string }): Promise<JournalLine[]> {
  return readAll((from, to) => getSupabase().rpc('journal_lines', {
    p_from: input.from, p_to: input.to, p_journal_id: input.journalId || undefined, p_offset: from, p_limit: to - from + 1,
  }))
}

export async function getJournalTotals(input: { from: string; to: string }): Promise<JournalTotal[]> {
  const { data, error } = await getSupabase().rpc('journal_totals', { p_from: input.from, p_to: input.to })
  if (error) throw toServiceError(error)
  return data
}

export async function listYears(): Promise<YearRow[]> {
  const { data, error } = await getSupabase().from('fiscal_years').select('*').order('start_date')
  if (error) throw toServiceError(error)
  return data
}

export async function listReopenings(): Promise<Reopening[]> {
  const db = getSupabase()
  const { data, error } = await db.from('accounting_period_reopenings').select('*').order('reopened_at')
  if (error) throw toServiceError(error)
  if (data.length === 0) return []
  const people = await db.from('profiles').select('id, display_name').in('id', [...new Set(data.map((r) => r.reopened_by))])
  if (people.error) throw toServiceError(people.error)
  const names = new Map(people.data.map((p) => [p.id, p.display_name]))
  return data.map((r) => ({ ...r, reopened_by_name: names.get(r.reopened_by) ?? null }))
}

export async function checkYear(yearId: string): Promise<PeriodCheck[]> {
  const { data, error } = await getSupabase().rpc('fiscal_year_checks', { p_fiscal_year_id: yearId })
  if (error) throw toServiceError(error)
  return data
}

export async function lockQuarter(input: { yearId: string; quarter: number }): Promise<void> {
  const { error } = await getSupabase().rpc('lock_accounting_quarter', { p_fiscal_year_id: input.yearId, p_quarter: input.quarter })
  if (error) throw toServiceError(error)
}

export async function closeYear(input: { yearId: string; expectedResult: number }): Promise<void> {
  const { error } = await getSupabase().rpc('close_fiscal_year', { p_fiscal_year_id: input.yearId, p_expected_result: input.expectedResult })
  if (error) throw toServiceError(error)
}
