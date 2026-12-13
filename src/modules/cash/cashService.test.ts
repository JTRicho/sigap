import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('@/core/supabase/client', () => ({ getSupabase: () => ({ rpc }) }))

const { createInvoiceAndPay, requestWaiver } = await import('./services/cashService')

beforeEach(() => {
  rpc.mockReset()
  rpc.mockResolvedValue({ data: { invoice_id: 'i1' }, error: null })
})

describe('forfait du bloc', () => {
  it('encaissement : passe par bill_surgery, sans lignes ni venue', async () => {
    await createInvoiceAndPay({ patientId: 'p1', facilityId: 'f1', lines: [{ serviceId: 'c9', quantity: 1 }],
                                paymentMethodId: 'm1', amountReceived: 200000, expectedTotal: 200000, requestId: 'r1',
                                surgeryId: 'sg1' })
    expect(rpc).toHaveBeenCalledWith('bill_surgery', {
      p_surgery_id: 'sg1', p_payment_method_id: 'm1', p_amount_received: 200000, p_reference: undefined,
      p_expected_total: 200000, p_request_id: 'r1',
    })
  })
  it('dispense : passe par request_surgery_waiver', async () => {
    await requestWaiver({ patientId: 'p1', facilityId: 'f1', lines: [{ serviceId: 'c9', quantity: 1 }], reason: 'INDIGENT',
                          comment: 'Sans ressources', expectedTotal: 200000, requestId: 'r2', surgeryId: 'sg1' })
    expect(rpc).toHaveBeenCalledWith('request_surgery_waiver', {
      p_surgery_id: 'sg1', p_reason_type: 'INDIGENT', p_comment: 'Sans ressources', p_expected_total: 200000, p_request_id: 'r2',
    })
  })
  it('sans intervention : facture ordinaire', async () => {
    await createInvoiceAndPay({ patientId: 'p1', facilityId: 'f1', lines: [{ serviceId: 'c1', quantity: 2 }],
                                paymentMethodId: 'm1', expectedTotal: 10000, requestId: 'r3' })
    expect(rpc.mock.calls[0][0]).toBe('create_invoice_and_pay')
  })
})
