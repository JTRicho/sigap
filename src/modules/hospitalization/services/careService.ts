import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { CareOrder, CarePlanRow, CareType, ProductSource, ScheduleType, UnlinkedAdministration } from '../types'
import type { Versioned } from './hospitalizationService'

type Name = { display_name: string } | null

const opt = (v: string | undefined) => (v === undefined || v.trim() === '' ? undefined : v)

export interface PlanQuery {
  facilityId: string
  from: string
  to: string
  admissionId?: string
  serviceId?: string
}

export async function getCarePlan(q: PlanQuery): Promise<CarePlanRow[]> {
  const { data, error } = await getSupabase().rpc('care_plan', {
    p_facility_id: q.facilityId, p_from: q.from, p_to: q.to, p_admission_id: q.admissionId, p_service_id: q.serviceId,
  })
  if (error) throw toServiceError(error)
  return data as unknown as CarePlanRow[]
}

export async function listOrders(admissionId: string): Promise<CareOrder[]> {
  const { data, error } = await getSupabase().from('care_orders')
    .select('*, prescriber:profiles!care_orders_prescribed_by_fkey(display_name), stopper:profiles!care_orders_stopped_by_fkey(display_name)')
    .eq('admission_id', admissionId).order('start_at', { ascending: false }).order('created_at', { ascending: false })
  if (error) throw toServiceError(error)
  return (data as unknown as (CareOrder & { prescriber: Name; stopper: Name })[]).map(({ prescriber, stopper, ...o }) => ({
    ...o, prescriberName: prescriber?.display_name ?? null, stoppedByName: stopper?.display_name ?? null,
  }))
}

/** Produits donnés pendant le séjour et notés seulement dans la pharmacie. */
export async function listUnlinked(admissionId: string): Promise<UnlinkedAdministration[]> {
  const { data, error } = await getSupabase().rpc('unlinked_administrations', { p_admission_id: admissionId })
  if (error) throw toServiceError(error)
  return data
}

export interface PrescribeInput {
  admissionId: string
  type: CareType
  label: string
  schedule: ScheduleType
  startAt?: string
  endAt?: string
  /** « 08:00 » */
  dailyTimes?: string[]
  intervalMinutes?: number
  asNeededReason?: string
  minIntervalMinutes?: number
  maxPer24h?: number
  productId?: string
  dose?: string
  route?: string
  instructions?: string
  requestId: string
  /** Le médecin a vu que le médicament est déjà prescrit ou donné, et confirme. */
  confirmDuplicate: boolean
}

export async function prescribeCare(input: PrescribeInput): Promise<void> {
  const { error } = await getSupabase().rpc('prescribe_care', {
    p_admission_id: input.admissionId, p_care_type: input.type, p_label: input.label, p_schedule_type: input.schedule,
    p_start_at: input.startAt, p_end_at: input.endAt, p_daily_times: input.dailyTimes, p_interval_minutes: input.intervalMinutes,
    p_as_needed_reason: opt(input.asNeededReason), p_min_interval_minutes: input.minIntervalMinutes, p_max_per_24h: input.maxPer24h,
    p_product_id: input.productId, p_dose: opt(input.dose), p_route: opt(input.route), p_instructions: opt(input.instructions),
    p_request_id: input.requestId, p_confirm_duplicate: input.confirmDuplicate,
  })
  if (error) throw toServiceError(error)
}

export async function stopOrder(order: Versioned, reason: string, enteredInError: boolean): Promise<void> {
  const { error } = await getSupabase().rpc('stop_care_order', {
    p_order_id: order.id, p_expected_updated_at: order.updatedAt, p_reason: reason, p_entered_in_error: enteredInError,
  })
  if (error) throw toServiceError(error)
}

/** Produit remis à déduire, ou administration déjà notée dans la pharmacie à rattacher. */
export type UsedProduct = { item_id: string; quantity: number; batch_id?: string } | { administration_id: string }

export interface PerformInput {
  orderId: string
  outcome: 'DONE' | 'NOT_DONE'
  /** Heure prévue, renvoyée telle quelle ; absente pour un soin « si besoin ». */
  plannedAt?: string
  performedAt?: string
  notDoneReason?: string
  doseGiven?: string
  result?: string
  source?: ProductSource
  note?: string
  overrideReason?: string
  products?: UsedProduct[]
  requestId: string
}

export async function performCare(input: PerformInput): Promise<void> {
  const { error } = await getSupabase().rpc('perform_care', {
    p_order_id: input.orderId, p_outcome: input.outcome, p_planned_at: input.plannedAt, p_performed_at: input.performedAt,
    p_not_done_reason: opt(input.notDoneReason), p_dose_given: opt(input.doseGiven), p_result: opt(input.result),
    p_product_source: input.source, p_note: opt(input.note), p_override_reason: opt(input.overrideReason),
    p_products: input.products?.length ? input.products : undefined, p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
}
