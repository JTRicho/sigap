import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { LabItemStatus, LabOrder, LabOrderBilling, LabOrderRow, LabOrigin, LabPriority, LabSection, LabTestChoice } from '../types'

const ORDER_SELECT =
  '*, prescriber:profiles!lab_orders_prescriber_id_fkey(display_name), '
  + 'lab_order_items(id, status, not_done_reason, lab_tests(name, code, display_order))'

interface OrderJoin extends LabOrderRow {
  prescriber: { display_name: string } | null
  lab_order_items: {
    id: string
    status: string
    not_done_reason: string | null
    lab_tests: { name: string; code: string; display_order: number } | null
  }[]
}

function toOrder({ prescriber, lab_order_items, ...row }: OrderJoin): LabOrder {
  return {
    ...row,
    prescriber_name: prescriber?.display_name ?? null,
    items: [...lab_order_items]
      .sort((a, b) => (a.lab_tests?.display_order ?? 0) - (b.lab_tests?.display_order ?? 0)
        || (a.lab_tests?.name ?? '').localeCompare(b.lab_tests?.name ?? '', 'fr'))
      .map((i) => ({
        id: i.id,
        status: i.status as LabItemStatus,
        not_done_reason: i.not_done_reason,
        test_name: i.lab_tests?.name ?? '',
        test_code: i.lab_tests?.code ?? '',
      })),
  }
}

/** Examens actifs, avec le prix non assuré TTC de l'acte relié (indicatif pour le prescripteur). */
export async function listLabTests(): Promise<LabTestChoice[]> {
  const { data, error } = await getSupabase()
    .from('lab_tests')
    .select('id, code, name, section, sample_type, turnaround_minutes, display_order, service_catalog(unit_price, tax_rate, is_active), lab_test_parameters(is_active)')
    .eq('is_active', true)
    .order('display_order')
    .order('name')
  if (error) throw toServiceError(error)
  return data
    // Un examen sans paramètre actif est refusé par la base : on ne le propose pas.
    .filter((t) => t.lab_test_parameters.some((p) => p.is_active))
    .map((t) => {
      const c = t.service_catalog
      return {
        id: t.id,
        code: t.code,
        name: t.name,
        section: t.section as LabSection,
        sample_type: t.sample_type,
        turnaround_minutes: t.turnaround_minutes,
        price: c && c.is_active ? Math.round((c.unit_price * (100 + c.tax_rate)) / 100) : null,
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
    .limit(50)
  if (error) throw toServiceError(error)
  return (data as unknown as OrderJoin[]).map(toOrder)
}

export async function getLabOrder(orderId: string): Promise<LabOrder | null> {
  const { data, error } = await getSupabase().from('lab_orders').select(ORDER_SELECT).eq('id', orderId).maybeSingle()
  if (error) throw toServiceError(error)
  return data ? toOrder(data as unknown as OrderJoin) : null
}

export async function getLabOrderBilling(orderId: string): Promise<LabOrderBilling> {
  const { data, error } = await getSupabase().rpc('lab_order_billing', { p_order_id: orderId })
  if (error) throw toServiceError(error)
  return data as unknown as LabOrderBilling
}
