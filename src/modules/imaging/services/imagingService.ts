import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { Json } from '@/core/supabase/database.types'
import { prescriberLabel } from '@/modules/laboratory/services/labService'
import type {
  ImagingExamChoice, ImagingItemInput, ImagingItemStatus, ImagingModality, ImagingOrder, ImagingOrderBilling, ImagingOrderRow,
  ImagingOrigin, ImagingPriority, ImagingSide, ImagingWorklistRow, PregnancyCheck,
} from '../types'

const ORDER_SELECT =
  '*, prescriber:profiles!imaging_orders_prescriber_id_fkey(display_name), '
  + 'imaging_order_items(id, status, side, version, not_done_reason, imaging_exams(id, name, uses_contrast, preparation, display_order))'

interface OrderJoin extends ImagingOrderRow {
  prescriber: { display_name: string } | null
  imaging_order_items: {
    id: string
    status: string
    side: string | null
    version: number
    not_done_reason: string | null
    imaging_exams: { id: string; name: string; uses_contrast: boolean; preparation: string | null; display_order: number }
  }[]
}

function toOrder({ prescriber, imaging_order_items, ...row }: OrderJoin): ImagingOrder {
  return {
    ...row,
    prescriber_name: prescriberLabel(row, prescriber),
    items: [...imaging_order_items]
      .sort((a, b) => a.imaging_exams.display_order - b.imaging_exams.display_order
        || a.imaging_exams.name.localeCompare(b.imaging_exams.name, 'fr'))
      .map((i) => ({
        id: i.id,
        status: i.status as ImagingItemStatus,
        side: i.side as ImagingSide | null,
        version: i.version,
        not_done_reason: i.not_done_reason,
        exam_id: i.imaging_exams.id,
        exam_name: i.imaging_exams.name,
        uses_contrast: i.imaging_exams.uses_contrast,
        preparation: i.imaging_exams.preparation,
      })),
  }
}

/** Examens actifs, avec le prix non assuré TTC de l'acte relié (indicatif pour le prescripteur). */
export async function listExams(): Promise<ImagingExamChoice[]> {
  const { data, error } = await getSupabase()
    .from('imaging_exams')
    .select('id, code, name, modality, uses_radiation, requires_side, uses_contrast, preparation, service_catalog(unit_price, tax_rate, is_active)')
    .eq('is_active', true)
    .order('display_order')
    .order('name')
  if (error) throw toServiceError(error)
  return data.map(({ service_catalog: c, ...e }) => ({
    ...e,
    modality: e.modality as ImagingModality,
    uses_radiation: e.uses_radiation ?? true,
    price: c && c.is_active ? Math.round((c.unit_price * (100 + c.tax_rate)) / 100) : null,
  }))
}

interface CommonRequestInput {
  patientId: string
  facilityId: string
  items: ImagingItemInput[]
  priority: ImagingPriority
  clinicalInfo: string
  /** Identifiant de la demande : un double envoi rend la même demande. */
  requestId: string
}

export interface ImagingRequestInput extends CommonRequestInput {
  origin: ImagingOrigin
}

export async function requestOrder(input: ImagingRequestInput): Promise<ImagingOrderRow> {
  const { data, error } = await getSupabase().rpc('request_imaging_order', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_items: input.items as unknown as Json,
    p_clinical_info: input.clinicalInfo.trim(),
    p_priority: input.priority,
    p_consultation_id: input.origin.consultationId,
    p_antenatal_visit_id: input.origin.antenatalVisitId,
    p_surgery_id: input.origin.surgeryId,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data
}

export interface ExternalImagingRequestInput extends CommonRequestInput {
  prescriber: string
  origin: string
  contact: string
}

/** Ordonnance d'un médecin extérieur, saisie par l'accueil ou la radiologie. */
export async function requestExternalOrder(input: ExternalImagingRequestInput): Promise<ImagingOrderRow> {
  const { data, error } = await getSupabase().rpc('request_external_imaging_order', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_items: input.items as unknown as Json,
    p_clinical_info: input.clinicalInfo.trim(),
    p_prescriber: input.prescriber.trim(),
    p_origin: input.origin.trim() || undefined,
    p_contact: input.contact.trim() || undefined,
    p_priority: input.priority,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Parmi ces examens, ceux déjà demandés et pas encore rendus pour ce patient (numéro de demande). */
export async function listPendingExams(patientId: string, facilityId: string, examIds: string[]): Promise<{ imaging_exam_id: string; order_number: string }[]> {
  const { data, error } = await getSupabase().rpc('imaging_pending_exams', {
    p_patient_id: patientId, p_facility_id: facilityId, p_exam_ids: examIds,
  })
  if (error) throw toServiceError(error)
  return data ?? []
}

export async function getPregnancyCheck(patientId: string, facilityId: string): Promise<PregnancyCheck> {
  const { data, error } = await getSupabase().rpc('imaging_pregnancy_check', { p_patient_id: patientId, p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as PregnancyCheck
}

export async function cancelOrder(orderId: string, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_imaging_order', { p_order_id: orderId, p_reason: reason.trim() })
  if (error) throw toServiceError(error)
}

/** Demandes d'un patient, les plus récentes d'abord. */
export async function listForPatient(patientId: string): Promise<ImagingOrder[]> {
  const { data, error } = await getSupabase()
    .from('imaging_orders')
    .select(ORDER_SELECT)
    .eq('patient_id', patientId)
    .order('requested_at', { ascending: false })
    .limit(50)
  if (error) throw toServiceError(error)
  return (data as unknown as OrderJoin[]).map(toOrder)
}

export async function getOrder(orderId: string): Promise<ImagingOrder | null> {
  const { data, error } = await getSupabase().from('imaging_orders').select(ORDER_SELECT).eq('id', orderId).maybeSingle()
  if (error) throw toServiceError(error)
  return data ? toOrder(data as unknown as OrderJoin) : null
}

export async function getOrderBilling(orderId: string): Promise<ImagingOrderBilling> {
  const { data, error } = await getSupabase().rpc('imaging_order_billing', { p_order_id: orderId })
  if (error) throw toServiceError(error)
  return data as unknown as ImagingOrderBilling
}

export async function getWorklist(facilityId: string, since?: string): Promise<ImagingWorklistRow[]> {
  const { data, error } = await getSupabase().rpc('imaging_worklist', { p_facility_id: facilityId, p_since: since })
  if (error) throw toServiceError(error)
  return data as unknown as ImagingWorklistRow[]
}
