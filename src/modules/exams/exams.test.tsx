import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import * as imagingService from '@/modules/imaging/services/imagingService'
import type { ImagingOrderDetail, ImagingToRead } from '@/modules/imaging/types'
import * as labService from '@/modules/laboratory/services/labService'
import type { LabOrderDetail, LabResultsToSee } from '@/modules/laboratory/types'
import * as patientService from '@/modules/patients/services/patientService'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
})
vi.mock('@/modules/laboratory/services/labService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/laboratory/services/labService')>()
  return { ...original, listOwnResults: vi.fn(), getOrderDetail: vi.fn(), markResultsSeen: vi.fn() }
})
vi.mock('@/modules/imaging/services/imagingService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/imaging/services/imagingService')>()
  return { ...original, listOwnResults: vi.fn(), getOrder: vi.fn(), markSeen: vi.fn() }
})

const auth = vi.mocked(authService)
const lab = vi.mocked(labService)
const imaging = vi.mocked(imagingService)

const MEDECIN: UserContext = {
  userId: 'u-med', displayName: 'Dr Mensah', roleLabels: [], facilityId: 'f1', facilityName: 'Clinique',
  permissions: ['patient.view', 'consultation.view', 'lab.view', 'lab.request', 'imaging.view', 'imaging.request'],
}
const patient = { id: 'p1', last_name: 'DOSSOU', first_name: 'Aïcha', patient_number: 'PAT-2026-000002' }
const LAB_ROW: LabResultsToSee = {
  id: 'lo1', order_number: 'LAB-1', priority: 'ROUTINE', status: 'COMPLETED', requested_at: '2026-12-16T08:00:00Z', updated_at: '', prescriber_id: 'u-med', prescriber_name: 'Dr Mensah',
  patient, validated_tests: ['Numération formule sanguine'], not_done_tests: ['Glycémie'], pending_count: 1, critical: true,
}
const RAD_ROW: ImagingToRead = {
  id: 'io1', order_number: 'RAD-1', priority: 'ROUTINE', requested_at: '2026-12-16T08:00:00Z', prescriber_name: 'Dr Mensah', patient,
  validated: [{ label: 'Radiographie du thorax', critical: false, corrected: false }], not_done: [], retracted: [], pending_count: 0,
}
const LAB_DETAIL = {
  order: { id: 'lo1', order_number: 'LAB-1', patient_id: 'p1', consultation_id: 'c1', surgery_id: null, prescriber_id: 'u-med', status: 'COMPLETED', requested_at: '2026-12-16T08:00:00Z', results_seen_at: null, clinical_info: 'Fièvre' },
  prescriber_name: 'Dr Mensah', seen_by_name: null, samples: [], handovers: [],
  items: [{
    id: 'i1', status: 'VALIDATED', version: 1, updated_at: 'v', sample_id: null, entered_at: null, entered_by_name: null, validated_at: '2026-12-16T10:00:00Z', validated_by_name: 'Inès', correction_reason: null, not_done_reason: null,
    test: { id: 't', code: 'NFS', name: 'Numération formule sanguine', sample_type: 'BLOOD_EDTA', display_order: 1 }, notes: [], calls: [], method: null, interpretation: null,
    parameters: [{ id: 'pa', name: 'Hémoglobine', result_type: 'NUMERIC', unit: 'g/dL', decimals: 1, display_order: 1, is_active: true, ranges: [] }],
    results: [{ id: 'r', parameter_id: 'pa', version: 1, value_numeric: 6.5, value_text: null, unit: 'g/dL', reference_low: 13, reference_high: 17, reference_text: null, flag: 'CRITICAL_LOW' }],
  }],
} as unknown as LabOrderDetail
const RAD_DETAIL = {
  id: 'io1', order_number: 'RAD-1', facility_id: 'f1', patient_id: 'p1', consultation_id: 'c2', surgery_id: null, prescriber_id: 'u-med', prescriber_name: 'Dr Mensah', status: 'COMPLETED', priority: 'ROUTINE',
  requested_at: '2026-12-16T08:00:00Z', results_seen_at: null, results_seen_by: null, seen_by_name: null, clinical_info: 'Toux', external_contact: null,
  items: [{
    id: 'x1', status: 'VALIDATED', side: null, version: 1, not_done_reason: null, exam_name: 'Radiographie du thorax', preparation: null, uses_contrast: false, critical: false, files: [], updated_at: 'v', performance_id: 'pf', performances: [],
    reports: [{ id: 'r1', version: 1, performance_id: 'pf', technique: null, findings: 'Poumons clairs', conclusion: 'Thorax normal', is_critical: false, correction_reason: null, validated_at: '2026-12-16T10:00:00Z', validated_by_name: 'Dr Radio' }],
    exam: { modality: 'XRAY', uses_radiation: true, uses_contrast: false },
  }],
} as unknown as ImagingOrderDetail

function open(who = MEDECIN) {
  auth.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: who.userId } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue(who)
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/examens'] })} />)
}
const region = (name: RegExp) => screen.findByRole('region', { name })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(patientService).getPatient.mockResolvedValue({ patient: { ...patient, gender: 'F', birth_date: '1995-01-01', status: 'ACTIVE' }, contact: null } as never)
  lab.listOwnResults.mockResolvedValue({ rows: [LAB_ROW], truncated: false })
  imaging.listOwnResults.mockResolvedValue({ rows: [RAD_ROW], truncated: false })
  lab.getOrderDetail.mockResolvedValue(LAB_DETAIL)
  imaging.getOrder.mockResolvedValue(RAD_DETAIL)
})

describe('résultats des examens demandés', () => {
  it('sépare biologie et radiologie, seulement ses propres demandes', async () => {
    open()
    const biology = within(await region(/Biologie/))
    expect(await biology.findByText('Valeur critique')).toBeInTheDocument()
    expect(biology.getByText('Non réalisé : Glycémie')).toBeInTheDocument()
    expect(biology.getByText('1 examen encore en cours')).toBeInTheDocument()
    expect(within(await region(/Radiologie/)).getByText('Radiographie du thorax')).toBeInTheDocument()
    expect(lab.listOwnResults.mock.calls).toEqual([['f1', 'u-med', false]])
    expect(imaging.listOwnResults.mock.calls).toEqual([['f1', 'u-med', false]])
  })

  it('un clic montre le résultat, la consultation est à un lien, « J’ai vu » est noté', async () => {
    open()
    const biology = within(await region(/Biologie/))
    await userEvent.click(await biology.findByRole('button', { name: /DOSSOU Aïcha/ }))
    expect(await biology.findByText('Critique bas')).toBeInTheDocument()
    expect(biology.getByRole('link', { name: 'Ouvrir la consultation du patient' })).toHaveAttribute('href', '/consultations/c1')
    lab.listOwnResults.mockResolvedValue({ rows: [], truncated: false })
    await userEvent.click(biology.getByRole('button', { name: 'J’ai vu les résultats' }))
    await waitFor(() => expect(lab.markResultsSeen).toHaveBeenCalledWith('lo1', [{ id: 'i1', status: 'VALIDATED', version: 1 }]))
    // Sorti de la liste à lire, le résultat ouvert reste à l'écran.
    expect(await biology.findByText('Rien à lire pour l’instant.')).toBeInTheDocument()
    expect(await biology.findByText('Critique bas')).toBeInTheDocument()
    await userEvent.click(biology.getByRole('button', { name: 'Refermer' }))
    expect(biology.queryByText('Critique bas')).not.toBeInTheDocument()
  })

  it('montre le compte rendu de radiologie', async () => {
    open()
    const radiology = within(await region(/Radiologie/))
    await userEvent.click(await radiology.findByRole('button', { name: /DOSSOU Aïcha/ }))
    expect(await radiology.findByText('Thorax normal')).toBeInTheDocument()
    expect(radiology.getByRole('link', { name: 'Ouvrir la consultation du patient' })).toHaveAttribute('href', '/consultations/c2')
  })

  it('signale un compte rendu annulé ou un résultat grave dès la liste', async () => {
    imaging.listOwnResults.mockResolvedValue({ rows: [{ ...RAD_ROW, validated: [{ label: 'Radiographie du thorax', critical: true, corrected: false }], retracted: ['Échographie abdominale'] }], truncated: false })
    open()
    const radiology = within(await region(/Radiologie/))
    expect(await radiology.findByText('Résultat grave')).toBeInTheDocument()
    expect(radiology.getByText(/ANNULÉ/)).toHaveTextContent('Échographie abdominale')
  })

  it('dit qu’une demande a été faite hors consultation', async () => {
    lab.getOrderDetail.mockResolvedValue({ ...LAB_DETAIL, order: { ...LAB_DETAIL.order, consultation_id: null } })
    open()
    const biology = within(await region(/Biologie/))
    await userEvent.click(await biology.findByRole('button', { name: /DOSSOU Aïcha/ }))
    expect(await biology.findByText('Demandé hors consultation')).toBeInTheDocument()
    expect(biology.getByRole('link', { name: 'Dossier du patient' })).toHaveAttribute('href', '/patients/p1')
  })

  it('retrouve les résultats déjà lus, à la demande', async () => {
    open()
    const biology = within(await region(/Biologie/))
    await userEvent.click(biology.getByRole('button', { name: 'Voir les résultats déjà lus' }))
    await waitFor(() => expect(lab.listOwnResults).toHaveBeenCalledWith('f1', 'u-med', true))
  })

  it('refuse qui ne demande pas d’examens', async () => {
    open({ ...MEDECIN, permissions: ['patient.view'] })
    expect(await screen.findByRole('heading', { name: 'Accès non autorisé' })).toBeInTheDocument()
    expect(lab.listOwnResults).not.toHaveBeenCalled()
  })
})
