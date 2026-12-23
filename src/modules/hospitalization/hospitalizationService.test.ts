import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('@/core/supabase/client', () => ({ getSupabase: () => ({ rpc }) }))

const service = await import('./services/hospitalizationService')
const A = { id: 'a1', updatedAt: '2026-12-23T09:00:00.123456+00:00' }
const FIELDS = { serviceId: 's1', type: 'URGENT', reason: 'x', doctorId: 'd1', expectedDischargeDate: '', notes: ' ' } as const
/** Ce qui part vraiment sur le réseau : une clé « undefined » disparaît, une clé null reste. */
const sent = () => [rpc.mock.calls[0][0], JSON.parse(JSON.stringify(rpc.mock.calls[0][1]))]

beforeEach(() => {
  rpc.mockReset()
  rpc.mockResolvedValue({ data: { id: 'a1' }, error: null })
})

describe('paramètres envoyés à la base', () => {
  it('demande : les champs facultatifs vides sont absents', async () => {
    await service.requestAdmission({ ...FIELDS, patientId: 'p1', facilityId: 'f1', surgeryId: 'i1' })
    expect(sent()).toEqual(['request_admission', {
      p_patient_id: 'p1', p_facility_id: 'f1', p_service_id: 's1', p_admission_type: 'URGENT', p_reason: 'x',
      p_attending_doctor_id: 'd1', p_surgery_id: 'i1',
    }])
  })
  it('modification : ils partent à null (la base n’a pas de valeur par défaut)', async () => {
    await service.updateAdmission(A, FIELDS)
    expect(sent()).toEqual(['update_admission', {
      p_admission_id: 'a1', p_expected_updated_at: A.updatedAt, p_service_id: 's1', p_admission_type: 'URGENT', p_reason: 'x',
      p_attending_doctor_id: 'd1', p_expected_discharge_date: null, p_notes: null,
    }])
  })
  it('libérer une réservation envoie un lit null', async () => {
    await service.reserveBed(A, null)
    expect(sent()).toEqual(['reserve_bed', { p_admission_id: 'a1', p_expected_updated_at: A.updatedAt, p_bed_id: null }])
  })
  it('installation sans heure : la base prend maintenant', async () => {
    await service.admitPatient(A, 'b1')
    expect(sent()).toEqual(['admit_patient', { p_admission_id: 'a1', p_expected_updated_at: A.updatedAt, p_bed_id: 'b1' }])
  })
  it('changement de lit et état d’un lit', async () => {
    await service.transferPatient(A, 'b2', 'calme', '2026-12-23T11:30:00+01:00')
    expect(sent()).toEqual(['transfer_patient', {
      p_admission_id: 'a1', p_expected_updated_at: A.updatedAt, p_bed_id: 'b2', p_reason: 'calme', p_at: '2026-12-23T11:30:00+01:00',
    }])
    rpc.mockClear()
    await service.setBedStatus({ id: 'b1', updatedAt: 'v' }, 'AVAILABLE', '')
    expect(sent()).toEqual(['set_bed_status', { p_bed_id: 'b1', p_expected_updated_at: 'v', p_status: 'AVAILABLE' }])
  })
})
