import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
const order2 = vi.fn()
const priced = vi.fn(() => ({ order: () => ({ order: () => ({ order: () => ({ range: order2 }) }) }) }))
const from = vi.fn(() => ({ select: () => ({ eq: () => ({ eq: priced }) }) }))
vi.mock('@/core/supabase/client', () => ({ getSupabase: () => ({ rpc, from }) }))

const { createInvoiceAndPay, listCatalog, requestWaiver } = await import('./services/cashService')

beforeEach(() => {
  rpc.mockReset()
  rpc.mockResolvedValue({ data: { invoice_id: 'i1' }, error: null })
})

describe('forfait du bloc', () => {
  it('encaissement : passe par bill_surgery, sans lignes ni venue', async () => {
    await createInvoiceAndPay({ patientId: 'p1', facilityId: 'f1', lines: [{ serviceId: 'c9', quantity: 1 }],
                                paymentMethodId: 'm1', amountReceived: 200000, expectedTotal: 200000, expectedPatientAmount: 40000, requestId: 'r1',
                                surgeryId: 'sg1' })
    expect(rpc).toHaveBeenCalledWith('bill_surgery', {
      p_surgery_id: 'sg1', p_payment_method_id: 'm1', p_amount_received: 200000, p_reference: undefined,
      p_expected_total: 200000, p_expected_patient_amount: 40000, p_request_id: 'r1',
    })
  })
  it('dispense : passe par request_surgery_waiver', async () => {
    await requestWaiver({ patientId: 'p1', facilityId: 'f1', lines: [{ serviceId: 'c9', quantity: 1 }], reason: 'INDIGENT',
                          comment: 'Sans ressources', expectedTotal: 200000, expectedPatientAmount: 200000, requestId: 'r2', surgeryId: 'sg1' })
    expect(rpc).toHaveBeenCalledWith('request_surgery_waiver', {
      p_surgery_id: 'sg1', p_reason_type: 'INDIGENT', p_comment: 'Sans ressources', p_expected_total: 200000, p_expected_patient_amount: 200000, p_request_id: 'r2',
    })
  })
  it('sans intervention : facture ordinaire', async () => {
    await createInvoiceAndPay({ patientId: 'p1', facilityId: 'f1', lines: [{ serviceId: 'c1', quantity: 2 }],
                                paymentMethodId: 'm1', expectedTotal: 10000, expectedPatientAmount: 10000, requestId: 'r3' })
    expect(rpc.mock.calls[0][0]).toBe('create_invoice_and_pay')
  })
})

describe('forfait d’accouchement', () => {
  it('encaissement : passe par bill_delivery', async () => {
    await createInvoiceAndPay({ patientId: 'p1', facilityId: 'f1', lines: [{ serviceId: 'c10', quantity: 1 }],
                                paymentMethodId: 'm1', amountReceived: 35000, expectedTotal: 35000, expectedPatientAmount: 35000, requestId: 'r4',
                                deliveryId: 'ac1' })
    expect(rpc).toHaveBeenCalledWith('bill_delivery', {
      p_delivery_id: 'ac1', p_payment_method_id: 'm1', p_amount_received: 35000, p_reference: undefined,
      p_expected_total: 35000, p_expected_patient_amount: 35000, p_request_id: 'r4',
    })
  })
  it('dispense : passe par request_delivery_waiver', async () => {
    await requestWaiver({ patientId: 'p1', facilityId: 'f1', lines: [], reason: 'EMERGENCY', comment: 'Urgence',
                          expectedTotal: 35000, expectedPatientAmount: 35000, requestId: 'r5', deliveryId: 'ac1' })
    expect(rpc).toHaveBeenCalledWith('request_delivery_waiver', {
      p_delivery_id: 'ac1', p_reason_type: 'EMERGENCY', p_comment: 'Urgence', p_expected_total: 35000, p_expected_patient_amount: 35000, p_request_id: 'r5',
    })
  })
})

describe('catalogue de la caisse', () => {
  it('repère les forfaits (bloc, accouchement, acte relié à une intervention)', async () => {
    order2.mockResolvedValue({ error: null, data: [
      { id: 'c1', category: 'CONSULTATION', delivery_forfaits: null, surgical_procedures: [] },
      { id: 'c9', category: 'SURGERY', delivery_forfaits: null, surgical_procedures: [] },
      { id: 'c10', category: 'MATERNITY', delivery_forfaits: { delivery_mode: 'VAGINAL' }, surgical_procedures: [] },
      { id: 'c11', category: 'PROCEDURE', delivery_forfaits: null, surgical_procedures: [{ id: 'sp1' }] },
      { id: 'c12', category: 'MATERNITY', delivery_forfaits: [], surgical_procedures: [] },
    ] })
    const items = await listCatalog()
    expect(items.map((i) => [i.id, i.forfait])).toEqual([['c1', false], ['c9', true], ['c10', true], ['c11', true], ['c12', false]])
    expect(items[0]).not.toHaveProperty('delivery_forfaits')
    // Un acte dont le prix reste à fixer n'est jamais proposé à la caisse.
    expect(priced).toHaveBeenCalledWith('price_to_set', false)
  })
})
