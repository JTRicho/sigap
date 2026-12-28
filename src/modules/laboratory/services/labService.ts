import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import { PATIENT_ORDERS_LIMIT } from '../components/labDisplay'
import type { Database, Json } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']
import type {
  LabCatalogChange, LabCatalogTest, LabContactMethod, LabCriticalCall, LabHandover, LabParameterInput, LabRangeInput, LabResultsToSee, LabServiceChoice, LabTestInput,
  LabItemDetail, LabItemStatus, LabOrder, LabOrderBilling, LabOrderDetail, LabOrderResult, LabOrderRow, LabOrigin, LabParameter, LabPriority, LabRange,
  LabSampleRow, LabSection, LabTestChoice, LabValueInput, LabWorklistRow,
} from '../types'

const ORDER_SELECT =
  '*, prescriber:profiles!lab_orders_prescriber_id_fkey(display_name), '
  + 'lab_order_items(id, status, version, not_done_reason, lab_tests(name, code, display_order), '
  + 'lab_results(flag, version, value_numeric, value_text, unit, reference_low, reference_high, reference_text, lab_test_parameters(name, display_order)))'

interface OrderJoin extends LabOrderRow {
  prescriber: { display_name: string } | null
  lab_order_items: {
    id: string
    status: string
    version: number
    not_done_reason: string | null
    lab_tests: { name: string; code: string; display_order: number } | null
    lab_results: (Omit<LabOrderResult, 'name'> & { version: number; lab_test_parameters: { name: string; display_order: number } | null })[]
  }[]
}

const CRITICAL = new Set(['CRITICAL_LOW', 'CRITICAL_HIGH'])

/** Une valeur critique dans la version validée d'un examen (seules les versions validées sont lisibles). */
function hasCritical(items: OrderJoin['lab_order_items']): boolean {
  return items.some((i) => i.status === 'VALIDATED' && i.lab_results.some((r) => r.version === i.version && CRITICAL.has(r.flag ?? '')))
}

/** Nom du prescripteur : un médecin de la clinique, ou le médecin extérieur de l'ordonnance. */
export function prescriberLabel(row: { external_prescriber: string | null; external_origin?: string | null },
  prescriber: { display_name: string } | null): string | null {
  if (prescriber) return prescriber.display_name
  if (!row.external_prescriber) return null
  return `${row.external_prescriber} (extérieur${row.external_origin ? `, ${row.external_origin}` : ''})`
}

function toOrder({ prescriber, lab_order_items, ...row }: OrderJoin): LabOrder {
  return {
    ...row,
    prescriber_name: prescriberLabel(row, prescriber),
    critical: hasCritical(lab_order_items),
    items: [...lab_order_items]
      .sort((a, b) => (a.lab_tests?.display_order ?? 0) - (b.lab_tests?.display_order ?? 0)
        || (a.lab_tests?.name ?? '').localeCompare(b.lab_tests?.name ?? '', 'fr'))
      .map((i) => ({
        id: i.id,
        status: i.status as LabItemStatus,
        not_done_reason: i.not_done_reason,
        test_name: i.lab_tests?.name ?? '',
        test_code: i.lab_tests?.code ?? '',
        results: i.status !== 'VALIDATED' ? [] : i.lab_results
          .filter((r) => r.version === i.version)
          .sort((a, b) => (a.lab_test_parameters?.display_order ?? 0) - (b.lab_test_parameters?.display_order ?? 0))
          .map(({ lab_test_parameters: parameter, version: _version, ...r }) => ({ ...r, name: parameter?.name ?? '' })),
      })),
  }
}

interface TestJoin extends Omit<LabTestChoice, 'price'> {
  service_catalog?: { unit_price: number; tax_rate: number; is_active: boolean; price_to_set: boolean } | null
  lab_test_parameters: { is_active: boolean }[]
}

/** Examens actifs. Le prix non assuré TTC de l'acte relié n'est lu que pour une ordonnance extérieure : le prescripteur ne le voit pas. */
export async function listLabTests(withPrices: boolean): Promise<LabTestChoice[]> {
  const { data, error } = await getSupabase()
    .from('lab_tests')
    .select(`id, code, name, section, sample_type, turnaround_minutes, display_order, ${withPrices ? 'service_catalog(unit_price, tax_rate, is_active, price_to_set), ' : ''}lab_test_parameters(is_active)`)
    .eq('is_active', true)
    .order('display_order')
    .order('name')
  if (error) throw toServiceError(error)
  return (data as unknown as TestJoin[])
    // Un examen sans paramètre actif est refusé par la base : on ne le propose pas.
    .filter((t) => t.lab_test_parameters.some((p) => p.is_active))
    .map((t) => {
      const c = t.service_catalog
      return {
        id: t.id,
        code: t.code,
        name: t.name,
        section: t.section,
        sample_type: t.sample_type,
        turnaround_minutes: t.turnaround_minutes,
        price: c && c.is_active && !c.price_to_set ? Math.round((c.unit_price * (100 + c.tax_rate)) / 100) : null,
      }
    })
}

export interface LabRequestInput {
  patientId: string
  facilityId: string
  testIds: string[]
  priority: LabPriority
  clinicalInfo: string
  origin: LabOrigin
  /** Identifiant de la demande : un double envoi rend la même demande. */
  requestId: string
}

export async function requestLabOrder(input: LabRequestInput): Promise<LabOrderRow> {
  const { data, error } = await getSupabase().rpc('request_lab_order', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_test_ids: input.testIds,
    p_priority: input.priority,
    p_clinical_info: input.clinicalInfo.trim() || undefined,
    p_consultation_id: input.origin.consultationId,
    p_antenatal_visit_id: input.origin.antenatalVisitId,
    p_surgery_id: input.origin.surgeryId,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data
}

export interface ExternalLabRequestInput {
  patientId: string
  facilityId: string
  testIds: string[]
  priority: LabPriority
  clinicalInfo: string
  prescriber: string
  origin: string
  contact: string
  requestId: string
}

/** Ordonnance d'un médecin extérieur, saisie par l'accueil ou le laboratoire. */
export async function requestExternalLabOrder(input: ExternalLabRequestInput): Promise<LabOrderRow> {
  const { data, error } = await getSupabase().rpc('request_external_lab_order', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_test_ids: input.testIds,
    p_prescriber: input.prescriber.trim(),
    p_origin: input.origin.trim() || undefined,
    p_contact: input.contact.trim() || undefined,
    p_priority: input.priority,
    p_clinical_info: input.clinicalInfo.trim() || undefined,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function listPendingTests(patientId: string, facilityId: string, testIds: string[]): Promise<{ lab_test_id: string; order_number: string }[]> {
  const { data, error } = await getSupabase().rpc('lab_pending_tests', { p_patient_id: patientId, p_facility_id: facilityId, p_test_ids: testIds })
  if (error) throw toServiceError(error)
  return data ?? []
}

export async function cancelLabOrder(orderId: string, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_lab_order', { p_order_id: orderId, p_reason: reason.trim() })
  if (error) throw toServiceError(error)
}

/** Demandes d'un patient, les plus récentes d'abord. */
export async function listForPatient(patientId: string): Promise<LabOrder[]> {
  const { data, error } = await getSupabase()
    .from('lab_orders')
    .select(ORDER_SELECT)
    .eq('patient_id', patientId)
    .order('requested_at', { ascending: false })
    .limit(PATIENT_ORDERS_LIMIT)
  if (error) throw toServiceError(error)
  return (data as unknown as OrderJoin[]).map(toOrder)
}

export async function getLabOrderBilling(orderId: string): Promise<LabOrderBilling> {
  const { data, error } = await getSupabase().rpc('lab_order_billing', { p_order_id: orderId })
  if (error) throw toServiceError(error)
  return data as unknown as LabOrderBilling
}

// ---------------------------------------------------------------------------
// Laboratoire : liste de travail, prélèvements, résultats
// ---------------------------------------------------------------------------

export async function getWorklist(facilityId: string, since?: string): Promise<LabWorklistRow[]> {
  const { data, error } = await getSupabase().rpc('lab_worklist', { p_facility_id: facilityId, p_since: since })
  if (error) throw toServiceError(error)
  return data
}

const DETAIL_SELECT =
  '*, prescriber:profiles!lab_orders_prescriber_id_fkey(display_name), seen_by:profiles!lab_orders_results_seen_by_fkey(display_name), '
  + 'lab_samples(*, collector:profiles!lab_samples_collected_by_fkey(display_name)), '
  + 'lab_report_handovers(*, handler:profiles!lab_report_handovers_handed_by_fkey(display_name)), '
  + 'lab_order_items(id, status, version, updated_at, sample_id, entered_at, validated_at, correction_reason, not_done_reason, method, interpretation, '
  + 'lab_critical_calls(*, caller:profiles!lab_critical_calls_called_by_fkey(display_name)), '
  + 'enterer:profiles!lab_order_items_entered_by_fkey(display_name), validator:profiles!lab_order_items_validated_by_fkey(display_name), '
  + 'lab_tests(id, code, name, sample_type, display_order, lab_test_parameters(*, lab_reference_ranges(*))))'

interface DetailJoin extends LabOrderRow {
  lab_report_handovers: (Tables['lab_report_handovers']['Row'] & { handler: { display_name: string } | null })[]
  prescriber: { display_name: string } | null
  seen_by: { display_name: string } | null
  lab_samples: (LabSampleRow & { collector: { display_name: string } | null })[]
  lab_order_items: {
    id: string
    status: string
    version: number
    updated_at: string
    sample_id: string | null
    entered_at: string | null
    validated_at: string | null
    correction_reason: string | null
    not_done_reason: string | null
    method: string | null
    interpretation: string | null
    lab_critical_calls: (Tables['lab_critical_calls']['Row'] & { caller: { display_name: string } | null })[]
    enterer: { display_name: string } | null
    validator: { display_name: string } | null
    lab_tests: {
      id: string
      code: string
      name: string
      sample_type: string
      display_order: number
      lab_test_parameters: (LabParameter & { lab_reference_ranges: LabRange[] })[]
    }
  }[]
}

/** Demande complète : examens, paramètres et normes, prélèvements, résultats et commentaires lisibles. */
export async function getOrderDetail(orderId: string): Promise<LabOrderDetail | null> {
  const supabase = getSupabase()
  const { data, error } = await supabase.from('lab_orders').select(DETAIL_SELECT).eq('id', orderId).maybeSingle()
  if (error) throw toServiceError(error)
  if (!data) return null
  const row = data as unknown as DetailJoin
  const itemIds = row.lab_order_items.map((i) => i.id)
  const [results, notes] = await Promise.all([
    supabase.from('lab_results').select('*').in('lab_order_item_id', itemIds).order('version'),
    supabase.from('lab_result_notes').select('*').in('lab_order_item_id', itemIds).order('version'),
  ])
  if (results.error) throw toServiceError(results.error)
  if (notes.error) throw toServiceError(notes.error)
  const { prescriber, seen_by, lab_samples, lab_order_items, lab_report_handovers, ...order } = row
  const items: LabItemDetail[] = lab_order_items
    .map((i) => ({
      id: i.id,
      status: i.status as LabItemStatus,
      version: i.version,
      updated_at: i.updated_at,
      sample_id: i.sample_id,
      entered_at: i.entered_at,
      entered_by_name: i.enterer?.display_name ?? null,
      validated_at: i.validated_at,
      validated_by_name: i.validator?.display_name ?? null,
      correction_reason: i.correction_reason,
      not_done_reason: i.not_done_reason,
      test: {
        id: i.lab_tests.id,
        code: i.lab_tests.code,
        name: i.lab_tests.name,
        sample_type: i.lab_tests.sample_type,
        display_order: i.lab_tests.display_order,
      },
      method: i.method,
      interpretation: i.interpretation,
      calls: i.lab_critical_calls
        .map(({ caller, ...c }) => ({
          id: c.id, version: c.version, called_at: c.called_at, called_by_name: caller?.display_name ?? null,
          contacted_name: c.contacted_name, contact_method: c.contact_method as LabContactMethod, note: c.note,
          outcome: c.outcome as LabCriticalCall['outcome'], read_back: c.read_back,
          critical_values: c.critical_values as unknown as LabCriticalCall['critical_values'],
        }))
        .sort((a, b) => b.called_at.localeCompare(a.called_at)),
      parameters: [...i.lab_tests.lab_test_parameters]
        .sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name, 'fr'))
        .map(({ lab_reference_ranges, ...p }) => ({ ...p, ranges: lab_reference_ranges })),
      results: results.data.filter((r) => r.lab_order_item_id === i.id),
      notes: notes.data.filter((n) => n.lab_order_item_id === i.id),
    }))
    .sort((a, b) => a.test.display_order - b.test.display_order || a.test.name.localeCompare(b.test.name, 'fr'))
  return {
    order,
    prescriber_name: prescriberLabel(order, prescriber),
    seen_by_name: seen_by?.display_name ?? null,
    items,
    samples: lab_samples
      .map(({ collector, ...s }) => ({ ...s, collector_name: collector?.display_name ?? null }))
      .sort((a, b) => a.collected_at.localeCompare(b.collected_at)),
    handovers: lab_report_handovers
      .map(({ handler, ...h }) => ({
        id: h.id, handed_at: h.handed_at, handed_by_name: handler?.display_name ?? null,
        recipient_kind: h.recipient_kind as LabHandover['recipient_kind'], recipient_name: h.recipient_name,
        id_checked: h.id_checked, id_document: h.id_document, note: h.note,
        items: h.items as unknown as LabHandover['items'],
      }))
      .sort((a, b) => b.handed_at.localeCompare(a.handed_at)),
  }
}

// ---------------------------------------------------------------------------
// Retour au prescripteur
// ---------------------------------------------------------------------------

const TO_SEE_SELECT =
  'id, order_number, priority, status, requested_at, completed_at, updated_at, prescriber_id, '
  + 'prescriber:profiles!lab_orders_prescriber_id_fkey(display_name), '
  + 'patient:patients!lab_orders_patient_same_org(id, last_name, first_name, patient_number), '
  + 'lab_order_items(id, status, version, lab_tests(name, display_order), lab_results(flag, version))'

interface ToSeeJoin {
  id: string
  order_number: string
  priority: string
  status: string
  requested_at: string
  completed_at: string | null
  updated_at: string
  prescriber_id: string
  prescriber: { display_name: string } | null
  patient: { id: string; last_name: string; first_name: string; patient_number: string } | null
  lab_order_items: (OrderJoin['lab_order_items'][number] & { lab_tests: { name: string; display_order: number } | null })[]
}

const TO_SEE_LIMIT = 200
const SEEN_LIMIT = 50

/**
 * Demandes du prescripteur dont des résultats sont rendus. Pas encore vues : valeurs critiques d'abord, puis
 * les plus récentes. Déjà vues (`seen`) : les dernières lues.
 */
export async function listOwnResults(facilityId: string, prescriberId: string, seen: boolean): Promise<{ rows: LabResultsToSee[]; truncated: boolean }> {
  const query = getSupabase().from('lab_orders').select(TO_SEE_SELECT)
    .eq('facility_id', facilityId).eq('prescriber_id', prescriberId).in('status', ['PARTIAL', 'COMPLETED'])
  const limit = seen ? SEEN_LIMIT : TO_SEE_LIMIT
  const { data, error } = await (seen
    ? query.not('results_seen_at', 'is', null).order('results_seen_at', { ascending: false })
    : query.is('results_seen_at', null).order('updated_at', { ascending: false })).limit(limit + 1)
  if (error) throw toServiceError(error)
  const rows = data as unknown as ToSeeJoin[]
  const result: LabResultsToSee[] = rows.slice(0, limit)
    .map((o) => {
      const items = [...o.lab_order_items].sort((a, b) => (a.lab_tests?.display_order ?? 0) - (b.lab_tests?.display_order ?? 0))
      return {
        id: o.id,
        order_number: o.order_number,
        priority: o.priority as LabPriority,
        status: o.status,
        requested_at: o.requested_at,
        updated_at: o.updated_at,
        prescriber_id: o.prescriber_id as string,
        prescriber_name: o.prescriber?.display_name ?? null,
        patient: o.patient,
        validated_tests: items.filter((i) => i.status === 'VALIDATED').map((i) => i.lab_tests?.name ?? ''),
        not_done_tests: items.filter((i) => i.status === 'NOT_DONE').map((i) => i.lab_tests?.name ?? ''),
        pending_count: items.filter((i) => i.status !== 'VALIDATED' && i.status !== 'NOT_DONE').length,
        critical: hasCritical(items),
      }
    })
  // Tri stable : critiques, puis urgentes, puis les plus récentes (ordre de la base).
  if (!seen) {
    result.sort((a, b) => Number(b.critical) - Number(a.critical)
      || Number(b.priority === 'URGENT') - Number(a.priority === 'URGENT'))
  }
  return { rows: result, truncated: rows.length > limit }
}

/**
 * Le médecin a vu les résultats : il renvoie l'état des examens rendus qu'il a lus (refus 40001 si
 * le laboratoire a validé, corrigé ou noté « non réalisé » un examen entre-temps).
 */
export async function markResultsSeen(orderId: string, seen: { id: string; status: string; version: number }[]): Promise<void> {
  const { error } = await getSupabase().rpc('mark_lab_results_seen', { p_order_id: orderId, p_seen: seen })
  if (error) throw toServiceError(error)
}

export async function collectSamples(orderId: string, samples: { sample_type: string; collected_at: string }[]): Promise<void> {
  const { error } = await getSupabase().rpc('collect_lab_samples', { p_order_id: orderId, p_samples: samples })
  if (error) throw toServiceError(error)
}

export async function rejectSample(sampleId: string, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('reject_lab_sample', { p_sample_id: sampleId, p_reason: reason.trim() })
  if (error) throw toServiceError(error)
}

/** Rend l'examen mis à jour (son nouvel updated_at sert à valider juste après). */
export async function enterResults(itemId: string, values: LabValueInput[], comment: string, expectedUpdatedAt: string): Promise<{ updated_at: string }> {
  const { data, error } = await getSupabase().rpc('enter_lab_results', {
    p_item_id: itemId,
    p_values: values,
    // Pas de valeur par défaut côté base : null (jamais absent), sinon la fonction est introuvable.
    p_comment: comment.trim() || null,
    p_expected_updated_at: expectedUpdatedAt,
  } as never)
  if (error) throw toServiceError(error)
  return data as { updated_at: string }
}

export async function validateResults(itemId: string, expectedUpdatedAt: string): Promise<void> {
  const { error } = await getSupabase().rpc('validate_lab_results', { p_item_id: itemId, p_expected_updated_at: expectedUpdatedAt })
  if (error) throw toServiceError(error)
}

export async function correctResults(itemId: string, values: LabValueInput[], comment: string, reason: string,
  expectedUpdatedAt: string): Promise<void> {
  const { error } = await getSupabase().rpc('correct_lab_results', {
    p_item_id: itemId,
    p_values: values,
    // Pas de valeur par défaut côté base : null (jamais absent), sinon la fonction est introuvable.
    p_comment: comment.trim() || null,
    p_reason: reason.trim(),
    p_expected_updated_at: expectedUpdatedAt,
  } as never)
  if (error) throw toServiceError(error)
}

export async function markNotDone(itemId: string, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('mark_lab_item_not_done', { p_item_id: itemId, p_reason: reason.trim() })
  if (error) throw toServiceError(error)
}

// -----------------------------------------------------------------------------
// Catalogue du laboratoire
// -----------------------------------------------------------------------------
const CATALOG_SELECT = '*, service:service_catalog(id, code, name, unit_price, tax_rate, is_active, price_to_set), lab_test_parameters(*, lab_reference_ranges(*))'

/** Tous les examens (actifs ou non), avec paramètres et valeurs de référence, triés. */
export async function listLabCatalog(): Promise<LabCatalogTest[]> {
  const { data, error } = await getSupabase().from('lab_tests').select(CATALOG_SELECT).order('display_order').order('name')
  if (error) throw toServiceError(error)
  return data.map(({ lab_test_parameters, ...t }) => ({
    ...t,
    section: t.section as LabSection,
    parameters: [...lab_test_parameters]
      .sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name))
      .map(({ lab_reference_ranges, ...p }) => ({
        ...p,
        ranges: [...lab_reference_ranges].sort((a, b) => (a.sex ?? '').localeCompare(b.sex ?? '') || a.age_min_days - b.age_min_days),
      })),
  }))
}

/** Actes « Laboratoire » du catalogue des prix, pour relier un examen à son prix. */
export async function listLabServices(): Promise<LabServiceChoice[]> {
  const sb = getSupabase()
  const [services, tests] = await Promise.all([
    sb.from('service_catalog').select('id, code, name, unit_price, tax_rate, is_active, price_to_set').eq('category', 'LABORATORY').order('name'),
    sb.from('lab_tests').select('id, service_catalog_id'),
  ])
  if (services.error) throw toServiceError(services.error)
  if (tests.error) throw toServiceError(tests.error)
  const usedBy = new Map(tests.data.map((t) => [t.service_catalog_id, t.id]))
  return services.data.map((s) => ({ ...s, used_by_test_id: usedBy.get(s.id) ?? null }))
}

export async function saveLabTest(input: LabTestInput): Promise<{ id: string }> {
  const { data, error } = await getSupabase().rpc('save_lab_test', {
    p_id: input.id ?? (null as unknown as string),
    p_service_catalog_id: input.serviceCatalogId,
    p_code: input.code,
    p_name: input.name,
    p_section: input.section,
    p_sample_type: input.sampleType,
    p_turnaround_minutes: input.turnaroundMinutes ?? (null as unknown as number),
    p_display_order: input.displayOrder,
    p_is_active: input.isActive,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_method: input.method ?? (null as unknown as string),
    p_interpretation: input.interpretation ?? (null as unknown as string),
  })
  if (error) throw toServiceError(error)
  return { id: data.id }
}

export async function saveLabParameter(input: LabParameterInput): Promise<{ id: string }> {
  const { data, error } = await getSupabase().rpc('save_lab_parameter', {
    p_id: input.id ?? (null as unknown as string),
    p_lab_test_id: input.labTestId,
    p_code: input.code,
    p_name: input.name,
    p_result_type: input.resultType,
    p_unit: input.unit ?? (null as unknown as string),
    p_decimals: input.decimals,
    p_choices: input.choices ?? (null as unknown as string[]),
    p_normal_choices: input.normalChoices ?? (null as unknown as string[]),
    p_is_required: input.isRequired,
    p_display_order: input.displayOrder,
    p_is_active: input.isActive,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_default_choice: input.defaultChoice ?? (null as unknown as string),
    p_plausible_min: input.plausibleMin ?? (null as unknown as number),
    p_plausible_max: input.plausibleMax ?? (null as unknown as number),
  })
  if (error) throw toServiceError(error)
  return { id: data.id }
}

/** Note l'appel au prescripteur (ou au patient) pour une valeur critique. */
export async function recordCriticalCall(input: { itemId: string; contactedName: string; method: LabContactMethod; calledAt: string | null; note: string;
  outcome: LabCriticalCall['outcome']; readBack: boolean }): Promise<void> {
  const { error } = await getSupabase().rpc('record_lab_critical_call', {
    p_item_id: input.itemId,
    p_contacted_name: input.contactedName.trim(),
    p_contact_method: input.method,
    p_called_at: input.calledAt ?? (null as unknown as string),
    p_note: input.note.trim() || (null as unknown as string),
    p_outcome: input.outcome,
    p_read_back: input.readBack,
  })
  if (error) throw toServiceError(error)
}

/** Trace la remise du compte rendu (patient ou accompagnant, pièce vérifiée). */
export async function recordHandover(input: { orderId: string; recipientKind: LabHandover['recipient_kind']; recipientName: string;
  idChecked: boolean; idDocument: string; note: string }): Promise<void> {
  const { error } = await getSupabase().rpc('record_lab_report_handover', {
    p_order_id: input.orderId,
    p_recipient_kind: input.recipientKind,
    p_recipient_name: input.recipientName.trim() || (null as unknown as string),
    p_id_checked: input.idChecked,
    p_id_document: input.idDocument.trim() || (null as unknown as string),
    p_note: input.note.trim() || (null as unknown as string),
  })
  if (error) throw toServiceError(error)
}

/** Nombre de demandes en cours qui comprennent cet examen encore à rendre (avant de le retirer). */
export async function countLabTestOpenOrders(testId: string): Promise<number> {
  const { data, error } = await getSupabase().rpc('lab_test_open_orders', { p_test_id: testId })
  if (error) throw toServiceError(error)
  return data
}

/** Historique d'un examen, de ses paramètres et de leurs valeurs de référence (le plus récent d'abord). */
export async function labCatalogHistory(testId: string): Promise<LabCatalogChange[]> {
  const { data, error } = await getSupabase().rpc('lab_catalog_history', { p_test_id: testId })
  if (error) throw toServiceError(error)
  return data as LabCatalogChange[]
}

export async function setLabReferenceRanges(parameterId: string, ranges: LabRangeInput[], expectedUpdatedAt: string): Promise<void> {
  const { error } = await getSupabase().rpc('set_lab_reference_ranges', {
    p_parameter_id: parameterId,
    p_ranges: ranges as unknown as Json,
    p_expected_updated_at: expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}
