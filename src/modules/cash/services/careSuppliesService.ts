import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { PaymentResult } from '../types'

/** Demande à la pharmacie faite pour un patient, dont des articles chiffrés restent à encaisser. */
export interface CareSuppliesToBill {
  request_id: string
  request_number: string
  requested_at: string
  priority: string
  reason: string
  patient_id: string
  patient_number: string
  patient_name: string
  item_count: number
  priced_total: number
  unpriced_count: number
  status: string
}

/** Article d'une demande encore à encaisser ; sans service_id : pas de prix, non facturé. */
export interface CareSupplyLine {
  request_item_id: string
  product_id: string
  product_name: string
  dispensing_unit: string | null
  quantity: number
  service_id: string | null
  unit_price: number | null
  insured_price: number | null
}

export interface BillCareSuppliesInput {
  pharmacyRequestId: string
  paymentMethodId: string
  amountReceived?: number
  reference?: string
  expectedTotal: number
  expectedPatientAmount: number
  requestId: string
}

export async function listCareSuppliesToBill(facilityId: string): Promise<CareSuppliesToBill[]> {
  const { data, error } = await getSupabase().rpc('care_supplies_to_bill', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return (data ?? []) as CareSuppliesToBill[]
}

export async function listCareSupplyLines(pharmacyRequestId: string): Promise<CareSupplyLine[]> {
  const { data, error } = await getSupabase().rpc('care_supplies_bill_lines', { p_request_id: pharmacyRequestId })
  if (error) throw toServiceError(error)
  return (data ?? []) as CareSupplyLine[]
}

export async function billCareSupplies(input: BillCareSuppliesInput): Promise<PaymentResult> {
  const { data, error } = await getSupabase().rpc('bill_care_supplies', {
    p_pharmacy_request_id: input.pharmacyRequestId,
    p_payment_method_id: input.paymentMethodId,
    p_amount_received: input.amountReceived,
    p_reference: input.reference?.trim() || undefined,
    p_expected_total: input.expectedTotal,
    p_expected_patient_amount: input.expectedPatientAmount,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data as unknown as PaymentResult
}
