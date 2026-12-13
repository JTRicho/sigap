import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('@/core/supabase/client', () => ({ getSupabase: () => ({ rpc }) }))

const { saveAnesthesiaRecord, saveOperativeReport } = await import('./services/surgeryService')

beforeEach(() => {
  rpc.mockReset()
  rpc.mockResolvedValue({ data: { updated_at: 'v2' }, error: null })
})

describe('brouillons incomplets', () => {
  it('feuille d’anesthésie : les champs vides sans valeur par défaut partent à null (jamais absents)', async () => {
    await saveAnesthesiaRecord('s1', 'v1', { anesthesiaType: '', drugs: ' ', fluids: '', monitoringNotes: '', incidents: '',
                                             bloodLossMl: null })
    const payload = rpc.mock.calls[0][1]
    expect(payload).toHaveProperty('p_anesthesia_type', null)
    expect(payload).toHaveProperty('p_drugs', null)
    expect(JSON.parse(JSON.stringify(payload))).toHaveProperty('p_drugs', null)
  })
  it('compte rendu : idem pour l’intervention réalisée et la technique', async () => {
    await saveOperativeReport('s1', null, { procedurePerformed: '', technique: '', findings: '', complications: '',
                                            specimens: '', postoperativeOrders: '' })
    const payload = JSON.parse(JSON.stringify(rpc.mock.calls[0][1]))
    expect(payload).toMatchObject({ p_procedure_performed: null, p_technique: null, p_expected_updated_at: null })
  })
})
