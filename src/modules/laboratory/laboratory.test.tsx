import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as patientService from '@/modules/patients/services/patientService'
import type { Patient } from '@/modules/patients/types'
import { formatTurnaround } from './components/labDisplay'
import { labRequestPath, safeReturn } from './components/labPaths'
import * as labService from './services/labService'
import type { LabItemDetail, LabOrder, LabOrderDetail, LabTestChoice } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
})
vi.mock('./services/labService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/labService')>()
  return {
    ...original,
    listLabTests: vi.fn(), requestLabOrder: vi.fn(), cancelLabOrder: vi.fn(), listForPatient: vi.fn(),
    getOrderDetail: vi.fn(), getLabOrderBilling: vi.fn(), getWorklist: vi.fn(), collectSamples: vi.fn(), rejectSample: vi.fn(),
    enterResults: vi.fn(), validateResults: vi.fn(), correctResults: vi.fn(), markNotDone: vi.fn(),
    listLabCatalog: vi.fn(), listLabServices: vi.fn(), saveLabTest: vi.fn(), saveLabParameter: vi.fn(), setLabReferenceRanges: vi.fn(),
    listOwnResults: vi.fn(), markResultsSeen: vi.fn(), requestExternalLabOrder: vi.fn(), listPendingTests: vi.fn(),
    countLabTestOpenOrders: vi.fn(), labCatalogHistory: vi.fn(), recordCriticalCall: vi.fn(), recordHandover: vi.fn(),
  }
})

const auth = vi.mocked(authService)
const patients = vi.mocked(patientService)
const service = vi.mocked(labService)

const BASE_USER = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const MEDECIN: UserContext = {
  ...BASE_USER, userId: 'u-med', displayName: 'Dr Mensah', permissions: ['patient.view', 'lab.view', 'lab.request'],
}
const CAISSIER: UserContext = {
  ...BASE_USER, userId: 'u-cai', displayName: 'Caissier', permissions: ['patient.view', 'billing.create', 'payment.create'],
}

const PATIENT = {
  id: 'p1', organization_id: 'o1', facility_id: 'f1', patient_number: 'PAT-2026-000002', last_name: 'DOSSOU',
  first_name: 'Jean-Marc', middle_name: null, gender: 'M', birth_date: '1985-01-01', birth_date_is_estimated: true,
  birth_place: null, national_id: null, nationality: null, marital_status: null, occupation: null, phone: null, email: null,
  address: null, blood_group: null, photo_path: null, status: 'ACTIVE', search_text: '', created_at: '', created_by: null,
  updated_at: '', updated_by: null,
} as Patient

const TESTS: LabTestChoice[] = [
  { id: 't-nfs', code: 'NFS', name: 'Numération formule sanguine', section: 'HEMATOLOGY', sample_type: 'BLOOD_EDTA', turnaround_minutes: 60, price: 3500 },
  { id: 't-ge', code: 'GE', name: 'Goutte épaisse', section: 'PARASITOLOGY', sample_type: 'CAPILLARY', turnaround_minutes: 30, price: 2000 },
  { id: 't-gly', code: 'GLY', name: 'Glycémie', section: 'BIOCHEMISTRY', sample_type: 'BLOOD_FLUORIDE', turnaround_minutes: null, price: 1500 },
]

const ORDER: LabOrder = {
  id: 'lo1', organization_id: 'o1', facility_id: 'f1', patient_id: 'p1', order_number: 'LAB-2026-000001',
  encounter_id: null, consultation_id: 'c1', antenatal_visit_id: null, surgery_id: null, prescriber_id: 'u-med',
  priority: 'ROUTINE', clinical_info: 'Fièvre depuis 3 jours', status: 'REQUESTED', requested_at: '2026-12-16T08:00:00Z',
  completed_at: null, cancelled_at: null, cancelled_by: null, cancel_reason: null, results_seen_at: null, results_seen_by: null,
  external_prescriber: null, external_origin: null, external_contact: null, request_id: null, created_at: '', created_by: null, updated_at: '', updated_by: null,
  prescriber_name: 'Dr Mensah',
  critical: false,
  items: [
    { id: 'i1', status: 'PENDING', test_name: 'Goutte épaisse', test_code: 'GE', not_done_reason: null, results: [] },
    { id: 'i2', status: 'PENDING', test_name: 'Numération formule sanguine', test_code: 'NFS', not_done_reason: null, results: [] },
  ],
}

const GE_TEST = { id: 't-ge', code: 'GE', name: 'Goutte épaisse', sample_type: 'CAPILLARY', display_order: 1 }
const NFS_TEST = { id: 't-nfs', code: 'NFS', name: 'Numération formule sanguine', sample_type: 'BLOOD_EDTA', display_order: 2 }
const PARAM_BASE = {
  organization_id: 'o1', unit: null, decimals: 0, choices: null, normal_choices: null, default_choice: null, plausible_min: null, plausible_max: null, is_required: true, is_active: true,
  created_at: '', created_by: null, updated_at: '', updated_by: null,
}
const GE_PARAMS = [
  { ...PARAM_BASE, id: 'pa-res', lab_test_id: 't-ge', code: 'RES', name: 'Résultat', result_type: 'CHOICE', choices: ['Négatif', 'Positif'],
    normal_choices: ['Négatif'], display_order: 1, ranges: [] },
  { ...PARAM_BASE, id: 'pa-dens', lab_test_id: 't-ge', code: 'DENS', name: 'Densité parasitaire', result_type: 'NUMERIC',
    unit: 'tr/µL', is_required: false, display_order: 2, ranges: [] },
]
const HB_PARAM = { ...PARAM_BASE, id: 'pa-hb', lab_test_id: 't-nfs', code: 'HB', name: 'Hémoglobine', result_type: 'NUMERIC',
  unit: 'g/dL', decimals: 1, display_order: 1,
  ranges: [{ id: 'r1', organization_id: 'o1', parameter_id: 'pa-hb', sex: 'M', age_min_days: 5475, age_max_days: null, low: 13, high: 17,
             critical_low: 7, critical_high: 20, created_at: '', created_by: null }] }

function itemOf(over: Partial<LabItemDetail> = {}): LabItemDetail {
  return {
    id: 'i1', status: 'PENDING', version: 1, updated_at: '2026-12-16T09:00:00.123456+00:00', sample_id: null,
    entered_at: null, entered_by_name: null, validated_at: null, validated_by_name: null, correction_reason: null,
    not_done_reason: null, method: null, interpretation: null, calls: [], test: GE_TEST, parameters: GE_PARAMS, results: [], notes: [], ...over,
  } as LabItemDetail
}

function detail(over: Partial<LabOrder> = {}, items?: LabItemDetail[]): LabOrderDetail {
  const { prescriber_name, items: _ignored, critical: _c, ...order } = { ...ORDER, ...over }
  return {
    order, prescriber_name, seen_by_name: null, samples: [], handovers: [],
    items: items ?? [itemOf(), itemOf({ id: 'i2', test: NFS_TEST, parameters: [HB_PARAM] as never })],
  }
}

function loginAs(user: UserContext) {
  auth.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: user.userId } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue(user)
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  vi.clearAllMocks()
  patients.getPatient.mockResolvedValue({ patient: PATIENT, contact: null })
  service.listLabTests.mockResolvedValue(TESTS)
  service.listForPatient.mockResolvedValue([])
  service.getOrderDetail.mockResolvedValue(detail())
  service.getLabOrderBilling.mockResolvedValue({ status: 'NOT_BILLED', invoice_number: null })
  service.listOwnResults.mockResolvedValue({ rows: [], truncated: false })
  service.listPendingTests.mockResolvedValue([])
})

describe('aides', () => {
  it('écrit les délais simplement', () => {
    expect(formatTurnaround(30)).toBe('30 min')
    expect(formatTurnaround(120)).toBe('2 h')
    expect(formatTurnaround(2880)).toBe('2 j')
    expect(formatTurnaround(null)).toBe('')
  })
  it('ne revient jamais vers un autre site', () => {
    expect(safeReturn('/consultations/c1', '/x')).toBe('/consultations/c1')
    expect(safeReturn('//evil.example', '/x')).toBe('/x')
    expect(safeReturn('https://evil.example', '/x')).toBe('/x')
    expect(safeReturn(null, '/x')).toBe('/x')
  })
  it('rattache la demande à une seule origine', () => {
    expect(labRequestPath('p1', { consultationId: 'c1' }, '/consultations/c1'))
      .toBe('/laboratoire/demande?patient=p1&consultation=c1&retour=%2Fconsultations%2Fc1')
    expect(labRequestPath('p1', { surgeryId: 's1' }, '/bloc/s1')).toContain('intervention=s1')
  })
})

describe('demande d’examens', () => {
  it('le médecin coche des examens, sans voir de prix, et envoie la demande', async () => {
    loginAs(MEDECIN)
    service.requestLabOrder.mockResolvedValue({ ...ORDER, id: 'lo9' })
    const router = renderAt('/laboratoire/demande?patient=p1&consultation=c1&retour=%2Fconsultations%2Fc1')
    const user = userEvent.setup()
    expect(await screen.findByText('Numération formule sanguine')).toBeInTheDocument()
    expect(screen.getByText('Hématologie')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Envoyer la demande au laboratoire' })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: /Goutte épaisse/ }))
    await user.click(screen.getByRole('checkbox', { name: /Numération formule sanguine/ }))
    expect(screen.getByText('2 examens cochés')).toBeInTheDocument()
    expect(screen.queryByText(/FCFA|Total indicatif/)).not.toBeInTheDocument()
    expect(service.listLabTests).toHaveBeenCalledWith(false)
    await user.click(screen.getByLabelText('Urgente'))
    expect(screen.getByText(/peut prélever tout de suite/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Renseignements cliniques (facultatif)'), 'Fièvre')
    await user.click(screen.getByRole('button', { name: 'Envoyer la demande au laboratoire' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/laboratoire/demandes/lo9'))
    expect(router.state.location.search).toBe(`?retour=${encodeURIComponent('/consultations/c1')}`)
    expect(service.requestLabOrder.mock.calls[0][0]).toMatchObject({
      patientId: 'p1', facilityId: 'f1', testIds: ['t-ge', 't-nfs'], priority: 'URGENT', clinicalInfo: 'Fièvre',
      origin: { consultationId: 'c1' },
    })
    expect(service.requestLabOrder.mock.calls[0][0].requestId).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('la recherche filtre la liste sans tenir compte des accents', async () => {
    loginAs(MEDECIN)
    renderAt('/laboratoire/demande?patient=p1')
    const user = userEvent.setup()
    await screen.findByText('Glycémie')
    await user.type(screen.getByLabelText('Rechercher un examen'), 'glycemie')
    expect(screen.getByText('Glycémie')).toBeInTheDocument()
    expect(screen.queryByText('Goutte épaisse')).not.toBeInTheDocument()
    await user.clear(screen.getByLabelText('Rechercher un examen'))
    await user.type(screen.getByLabelText('Rechercher un examen'), 'zzz')
    expect(screen.getByText('Aucun examen ne correspond à la recherche.')).toBeInTheDocument()
  })

  it('montre le refus de la base sans perdre la saisie', async () => {
    loginAs(MEDECIN)
    service.requestLabOrder.mockRejectedValue(new ServiceError('L’examen « Glycémie » n’est plus proposé.', '22023'))
    renderAt('/laboratoire/demande?patient=p1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: /Glycémie/ }))
    await user.click(screen.getByRole('button', { name: 'Envoyer la demande au laboratoire' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('n’est plus proposé')
    expect(screen.getByRole('checkbox', { name: /Glycémie/ })).toBeChecked()
  })

  it('patient décédé : pas de demande', async () => {
    loginAs(MEDECIN)
    patients.getPatient.mockResolvedValue({ patient: { ...PATIENT, status: 'DECEASED' }, contact: null })
    renderAt('/laboratoire/demande?patient=p1')
    expect(await screen.findByText(/enregistré comme décédé/)).toBeInTheDocument()
  })

  it('le caissier n’a pas accès au laboratoire', async () => {
    loginAs(CAISSIER)
    renderAt('/laboratoire/demande?patient=p1')
    expect(await screen.findByText(/ne donne pas accès à l’espace du laboratoire/)).toBeInTheDocument()
    expect(service.listLabTests).not.toHaveBeenCalled()
  })
})

describe('suivi de la demande', () => {
  it('la fiche patient liste les demandes et propose d’en faire une', async () => {
    loginAs(MEDECIN)
    service.listForPatient.mockResolvedValue([ORDER])
    renderAt('/patients/p1')
    const card = (await screen.findByRole('heading', { name: 'Laboratoire' })).closest('section')!
    expect(await within(card).findByRole('link', { name: 'LAB-2026-000001' })).toHaveAttribute('href',
      `/laboratoire/demandes/lo1?retour=${encodeURIComponent('/patients/p1')}`)
    expect(within(card).getByText('Goutte épaisse, Numération formule sanguine')).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Demander des examens' })).toHaveAttribute('href',
      `/laboratoire/demande?patient=p1&retour=${encodeURIComponent('/patients/p1')}`)
  })

  it('le détail montre les examens, le paiement et permet d’annuler avant prélèvement', async () => {
    loginAs(MEDECIN)
    service.cancelLabOrder.mockResolvedValue()
    renderAt('/laboratoire/demandes/lo1')
    const user = userEvent.setup()
    expect(await screen.findByText('À payer à la caisse')).toBeInTheDocument()
    expect(screen.getByText('Fièvre depuis 3 jours')).toBeInTheDocument()
    expect(screen.getAllByText('À prélever')).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Annuler la demande' }))
    await user.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez pourquoi')
    await user.type(screen.getByLabelText('Motif de l’annulation'), 'Erreur de patient')
    await user.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
    await waitFor(() => expect(service.cancelLabOrder).toHaveBeenCalledWith('lo1', 'Erreur de patient'))
  })

  it('demande payée : l’annulation passe d’abord par la facture', async () => {
    loginAs(MEDECIN)
    service.getLabOrderBilling.mockResolvedValue({ status: 'PAID', invoice_number: 'FAC-2026-000007' })
    renderAt('/laboratoire/demandes/lo1')
    expect(await screen.findByText(/Payée \(facture FAC-2026-000007\)/)).toBeInTheDocument()
    expect(screen.getByText(/la facture doit d’abord être annulée/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Annuler la demande' })).not.toBeInTheDocument()
  })

  it('demande déjà prélevée : plus d’annulation', async () => {
    loginAs(MEDECIN)
    service.getOrderDetail.mockResolvedValue(detail({ status: 'IN_PROGRESS' }, [
      itemOf({ status: 'COLLECTED', sample_id: 's1' }), itemOf({ id: 'i2', status: 'COLLECTED', sample_id: 's1', test: NFS_TEST })]))
    renderAt('/laboratoire/demandes/lo1')
    expect(await screen.findAllByText('Prélevé')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Annuler la demande' })).not.toBeInTheDocument()
  })
})

describe('après les relectures', () => {
  it('signale un examen déjà demandé et pas encore rendu', async () => {
    loginAs(MEDECIN)
    service.listForPatient.mockResolvedValue([ORDER])
    renderAt('/laboratoire/demande?patient=p1')
    const user = userEvent.setup()
    expect(await screen.findAllByText('Déjà demandé, en attente (LAB-2026-000001)')).toHaveLength(2)
    await user.click(screen.getByRole('checkbox', { name: /Goutte épaisse/ }))
    expect(screen.getByRole('status')).toHaveTextContent('Le patient paierait deux fois')
  })

  it('après un refus, une sélection modifiée repart avec un nouvel identifiant', async () => {
    loginAs(MEDECIN)
    service.requestLabOrder.mockRejectedValueOnce(new ServiceError('Refus', '22023')).mockResolvedValue({ ...ORDER, id: 'lo9' })
    renderAt('/laboratoire/demande?patient=p1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: /Glycémie/ }))
    await user.click(screen.getByRole('button', { name: 'Envoyer la demande au laboratoire' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Refus')
    await user.click(screen.getByRole('checkbox', { name: /Goutte épaisse/ }))
    await user.click(screen.getByRole('button', { name: 'Envoyer la demande au laboratoire' }))
    await waitFor(() => expect(service.requestLabOrder).toHaveBeenCalledTimes(2))
    expect(service.requestLabOrder.mock.calls[1][0].requestId).not.toBe(service.requestLabOrder.mock.calls[0][0].requestId)
  })

  it('n’affiche pas « Annuler » tant que l’état du paiement n’est pas connu', async () => {
    loginAs(MEDECIN)
    service.getLabOrderBilling.mockReturnValue(new Promise(() => {}))
    renderAt('/laboratoire/demandes/lo1')
    expect(await screen.findByText('Fièvre depuis 3 jours')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Annuler la demande' })).not.toBeInTheDocument()
  })
})

const LABORANTIN: UserContext = {
  ...BASE_USER, userId: 'u-lab', displayName: 'Inès Laboratoire',
  permissions: ['patient.view', 'lab.view', 'lab.collect', 'lab.enter_result', 'lab.validate', 'lab.manage_catalog'],
}

describe('laboratoire', () => {
  const ROW = {
    lab_order_id: 'lo1', order_number: 'LAB-2026-000001', priority: 'ROUTINE', status: 'REQUESTED',
    requested_at: '2026-12-16T08:00:00Z', completed_at: null, patient_id: 'p1', patient_number: 'PAT-2026-000002',
    patient_name: 'DOSSOU Jean-Marc', patient_gender: 'M', patient_birth_date: '1985-01-01', prescriber_name: 'Dr Mensah',
    payment: 'PAID', can_collect: true, pending_count: 2, collected_count: 0, entered_count: 0, validated_count: 0, not_done_count: 0,
  }

  it('aucun examen réalisable : rien à payer', async () => {
    loginAs(LABORANTIN)
    service.getOrderDetail.mockResolvedValue(detail({ status: 'COMPLETED' }, [itemOf({ status: 'NOT_DONE', not_done_reason: 'Automate en panne' })]))
    renderAt('/laboratoire/demandes/lo1')
    expect(await screen.findByText('Rien à payer')).toBeInTheDocument()
    expect(screen.queryByText('À payer à la caisse')).not.toBeInTheDocument()
  })

  it('le laborantin arrive sur sa liste de travail, filtrable', async () => {
    loginAs(LABORANTIN)
    service.getWorklist.mockResolvedValue([
      { ...ROW, lab_order_id: 'lo2', order_number: 'LAB-2026-000002', priority: 'URGENT', payment: 'NOT_BILLED', pending_count: 1 },
      ROW,
      { ...ROW, lab_order_id: 'lo3', order_number: 'LAB-2026-000003', payment: 'NOT_BILLED', can_collect: false },
      { ...ROW, lab_order_id: 'lo4', order_number: 'LAB-2026-000004', status: 'PARTIAL', pending_count: 0, collected_count: 1, entered_count: 1, validated_count: 1 },
    ])
    renderAt('/laboratoire')
    const user = userEvent.setup()
    expect(await screen.findByText('LAB-2026-000002')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /À prélever \(2\)/ })).toBeInTheDocument()
    expect(screen.getByText('Urgent : prélever sans attendre')).toBeInTheDocument()
    expect(screen.getByText('1 à saisir · 1 à valider')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /Attendent le paiement/ }))
    expect(screen.getByText('LAB-2026-000003')).toBeInTheDocument()
    expect(screen.queryByText('LAB-2026-000001')).not.toBeInTheDocument()
    expect(service.getWorklist).toHaveBeenCalledWith('f1', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/))
    // « À faire » ne mélange pas ce qui attend le paiement (LAB-…003) ; recherche par nom ou numéro.
    await user.click(screen.getByRole('tab', { name: /À faire/ }))
    expect(screen.queryByText('LAB-2026-000003')).not.toBeInTheDocument()
    expect(screen.getAllByText(/H, \d+ ans/).length).toBeGreaterThan(0)
    await user.type(screen.getByRole('searchbox'), '000004')
    expect(screen.getByText('LAB-2026-000004')).toBeInTheDocument()
    expect(screen.queryByText('LAB-2026-000001')).not.toBeInTheDocument()
  })

  it('le prescripteur va sur ses résultats (pas la liste de travail)', async () => {
    loginAs(MEDECIN)
    const router = renderAt('/laboratoire')
    expect(await screen.findByRole('heading', { name: 'Examens : Résultats de mes demandes' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/examens')
    expect(service.getWorklist).not.toHaveBeenCalled()
  })

  it('enregistre le prélèvement d’une demande payée, un tube par type', async () => {
    loginAs(LABORANTIN)
    service.getLabOrderBilling.mockResolvedValue({ status: 'PAID', invoice_number: 'FAC-1' })
    service.collectSamples.mockResolvedValue()
    renderAt('/laboratoire/demandes/lo1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: /Tube violet/ }))
    expect(screen.getByText(/Vérifiez l’identité du patient/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enregistrer 1 tube prélevé' }))
    await waitFor(() => expect(service.collectSamples).toHaveBeenCalled())
    const [orderId, samples] = service.collectSamples.mock.calls[0]
    expect(orderId).toBe('lo1')
    expect(samples).toHaveLength(1)
    expect(samples[0].sample_type).toBe('CAPILLARY')
    // Heure laissée vide : l'heure de l'enregistrement.
    expect(Math.abs(Date.parse(samples[0].collected_at) - Date.now())).toBeLessThan(60_000)
  })

  it('demande non payée (normale) : pas de prélèvement', async () => {
    loginAs(LABORANTIN)
    renderAt('/laboratoire/demandes/lo1')
    expect(await screen.findByText(/le patient passe d’abord à la caisse/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Enregistrer .* prélevé/ })).not.toBeInTheDocument()
  })

  it('une valeur « proposée d’avance » est préremplie à la première saisie, à vérifier', async () => {
    loginAs(LABORANTIN)
    service.getOrderDetail.mockResolvedValue(detail({ status: 'IN_PROGRESS' }, [
      itemOf({ status: 'COLLECTED', sample_id: 's1', parameters: [{ ...GE_PARAMS[0], default_choice: 'Négatif' }, GE_PARAMS[1]] as never }),
    ]))
    service.enterResults.mockResolvedValue({ updated_at: 'v2' })
    renderAt('/laboratoire/demandes/lo1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Saisir les résultats/ }))
    expect(screen.getByLabelText('Résultat')).toHaveValue('Négatif')
    expect(screen.getByText('Proposé d’avance : vérifiez')).toBeInTheDocument()
    // Modifiée, la valeur n'est plus « proposée » ; revenue à Négatif, elle l'est de nouveau.
    await user.selectOptions(screen.getByLabelText('Résultat'), 'Positif')
    expect(screen.queryByText('Proposé d’avance : vérifiez')).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Résultat'), 'Négatif')
    await user.click(screen.getByRole('button', { name: 'Enregistrer sans valider' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Cochez la case : vous avez vérifié les valeurs proposées d’avance.')
    expect(service.enterResults).not.toHaveBeenCalled()
    await user.click(screen.getByLabelText(/J’ai lu le résultat et vérifié les valeurs proposées d’avance \(Résultat\)/))
    await user.click(screen.getByRole('button', { name: 'Enregistrer sans valider' }))
    await waitFor(() => expect(service.enterResults).toHaveBeenCalledWith('i1', [{ parameter_id: 'pa-res', value: 'Négatif' },
      { parameter_id: 'pa-dens', value: '' }], '', expect.anything()))
  })

  it('saisit et valide dans la foulée, avec la norme du patient affichée', async () => {
    loginAs(LABORANTIN)
    service.getOrderDetail.mockResolvedValue(detail({ status: 'IN_PROGRESS' }, [
      itemOf({ id: 'i2', status: 'COLLECTED', sample_id: 's1', test: NFS_TEST, parameters: [HB_PARAM] as never }),
    ]))
    service.enterResults.mockResolvedValue({ updated_at: 'v2' })
    service.validateResults.mockResolvedValue()
    renderAt('/laboratoire/demandes/lo1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Saisir les résultats/ }))
    expect(screen.getByText('Valeurs de référence : 13 – 17 g/dL')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enregistrer et valider' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Résultats incomplets : Hémoglobine.')
    await user.type(screen.getByLabelText('Hémoglobine (g/dL)'), '6,5')
    // Signalement dès la frappe.
    expect(screen.getByText('Critique bas')).toBeInTheDocument()
    await user.type(screen.getByLabelText(/Commentaire/), 'Contrôlé deux fois')
    await user.click(screen.getByRole('button', { name: 'Enregistrer et valider' }))
    // Confirmation : patient, valeurs hors normes, appel du prescripteur.
    const confirm = screen.getByRole('group', { name: 'Confirmer la validation' })
    expect(confirm).toHaveTextContent('DOSSOU')
    expect(confirm).toHaveTextContent('Valeur critique : prévenez tout de suite Dr Mensah par téléphone.')
    expect(service.enterResults).not.toHaveBeenCalled()
    await user.click(within(confirm).getByRole('button', { name: 'Valider' }))
    await waitFor(() => expect(service.validateResults).toHaveBeenCalledWith('i2', 'v2'))
    expect(service.enterResults).toHaveBeenCalledWith('i2', [{ parameter_id: 'pa-hb', value: '6,5' }], 'Contrôlé deux fois',
      '2026-12-16T09:00:00.123456+00:00')
  })

  it('montre les résultats validés avec leur signalement, et la correction', async () => {
    loginAs(LABORANTIN)
    const result = { id: 'res1', organization_id: 'o1', facility_id: 'f1', lab_order_item_id: 'i2', parameter_id: 'pa-hb', version: 1,
      value_numeric: 6.5, value_text: null, unit: 'g/dL', reference_low: 13, reference_high: 17, critical_low: 7, critical_high: 20,
      reference_text: null, flag: 'CRITICAL_LOW', is_abnormal: true, entered_at: '', entered_by: 'u-lab', created_at: '', created_by: null }
    service.getOrderDetail.mockResolvedValue(detail({ status: 'COMPLETED' }, [
      itemOf({ id: 'i2', status: 'VALIDATED', sample_id: 's1', test: NFS_TEST, parameters: [HB_PARAM] as never, results: [result],
               validated_at: '2026-12-16T10:00:00Z', validated_by_name: 'Inès Laboratoire', entered_at: '2026-12-16T09:50:00Z',
               entered_by_name: 'Inès Laboratoire' }),
    ]))
    service.correctResults.mockResolvedValue()
    renderAt('/laboratoire/demandes/lo1')
    const user = userEvent.setup()
    expect(await screen.findByText('Critique bas')).toBeInTheDocument()
    expect(screen.getByText('Valeur critique : Numération formule sanguine.')).toBeInTheDocument()
    expect(screen.getByText('6,5 g/dL')).toBeInTheDocument()
    expect(screen.getByText('13 – 17')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Corriger/ }))
    expect(screen.getByLabelText('Hémoglobine (g/dL)')).toHaveValue('6,5')
    await user.clear(screen.getByLabelText('Hémoglobine (g/dL)'))
    await user.type(screen.getByLabelText('Hémoglobine (g/dL)'), '9,5')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la correction' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez le motif de la correction.')
    await user.type(screen.getByLabelText('Motif de la correction'), 'Erreur de saisie')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la correction' }))
    expect(service.correctResults).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Valider la correction' }))
    await waitFor(() => expect(service.correctResults).toHaveBeenCalledWith('i2', [{ parameter_id: 'pa-hb', value: '9,5' }], '',
      'Erreur de saisie', '2026-12-16T09:00:00.123456+00:00'))
  })

  it('note un examen non réalisé avec un motif', async () => {
    loginAs(LABORANTIN)
    service.getOrderDetail.mockResolvedValue(detail({ status: 'IN_PROGRESS' }, [itemOf({ status: 'COLLECTED', sample_id: 's1' })]))
    service.markNotDone.mockResolvedValue()
    renderAt('/laboratoire/demandes/lo1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Non réalisé/ }))
    await user.type(screen.getByLabelText('Pourquoi l’examen n’est-il pas réalisé ?'), 'Réactif en rupture')
    await user.click(screen.getByRole('button', { name: 'Confirmer : non réalisé' }))
    await waitFor(() => expect(service.markNotDone).toHaveBeenCalledWith('i1', 'Réactif en rupture'))
  })

  it('refuse un tube avec motif', async () => {
    loginAs(LABORANTIN)
    const d = detail({ status: 'IN_PROGRESS' }, [itemOf({ status: 'COLLECTED', sample_id: 's1' })])
    d.samples = [{ id: 's1', organization_id: 'o1', facility_id: 'f1', lab_order_id: 'lo1', sample_number: 'PRL-2026-000001',
      sample_type: 'CAPILLARY', collected_at: '2026-12-16T09:00:00Z', collected_by: 'u-lab', status: 'COLLECTED', rejected_at: null,
      rejected_by: null, reject_reason: null, created_at: '', created_by: null, updated_at: '', updated_by: null,
      collector_name: 'Inès Laboratoire' }]
    service.getOrderDetail.mockResolvedValue(d)
    service.rejectSample.mockResolvedValue()
    renderAt('/laboratoire/demandes/lo1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Non conforme/ }))
    await user.click(screen.getByRole('button', { name: 'Confirmer : non conforme' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez pourquoi le prélèvement n’est pas conforme.')
    await user.type(screen.getByLabelText(/n’est-il pas conforme/), 'Hémolysé')
    await user.click(screen.getByRole('button', { name: 'Confirmer : non conforme' }))
    await waitFor(() => expect(service.rejectSample).toHaveBeenCalledWith('s1', 'Hémolysé'))
  })

  it('le prescripteur ne voit aucun geste du laboratoire', async () => {
    loginAs(MEDECIN)
    service.getLabOrderBilling.mockResolvedValue({ status: 'PAID', invoice_number: 'FAC-1' })
    service.getOrderDetail.mockResolvedValue(detail({ status: 'IN_PROGRESS' }, [itemOf({ status: 'ENTERED', sample_id: 's1' })]))
    renderAt('/laboratoire/demandes/lo1')
    expect(await screen.findByText('Résultat en attente de validation')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Saisir|Valider|Corriger|Non réalisé|prélèvement/ })).not.toBeInTheDocument()
  })
})

describe('catalogue du laboratoire', () => {
  const CATALOG_TEST = {
    id: 't-nfs', organization_id: 'o1', code: 'NFS', name: 'Numération formule sanguine', section: 'HEMATOLOGY',
    sample_type: 'BLOOD_EDTA', service_catalog_id: 'sc-nfs', turnaround_minutes: 60, display_order: 10, is_active: true,
    method: null, interpretation: null, created_at: '', created_by: null, updated_at: 'u-test', updated_by: null,
    service: { id: 'sc-nfs', code: 'LAB-NFS', name: 'NFS', unit_price: 4000, tax_rate: 0, is_active: true },
    parameters: [{ ...HB_PARAM, updated_at: 'u-hb', ranges: [
      { ...HB_PARAM.ranges[0], id: 'r0', sex: null, age_min_days: 0, age_max_days: 29, low: 14, high: 22, critical_low: 7, critical_high: null },
      { ...HB_PARAM.ranges[0], age_min_days: 5479 },
    ] }],
  }

  function setup() {
    loginAs(LABORANTIN)
    service.listLabCatalog.mockResolvedValue([CATALOG_TEST] as never)
    service.listLabServices.mockResolvedValue([
      { id: 'sc-nfs', code: 'LAB-NFS', name: 'NFS', unit_price: 4000, tax_rate: 0, is_active: true, used_by_test_id: 't-nfs' },
      { id: 'sc-new', code: 'LAB-FER', name: 'Ferritine', unit_price: 6000, tax_rate: 0, is_active: true, used_by_test_id: null },
    ])
  }

  it('le prescripteur n’a pas accès au catalogue', async () => {
    loginAs(MEDECIN)
    renderAt('/laboratoire/catalogue')
    expect(await screen.findByText(/accès au catalogue du laboratoire/)).toBeInTheDocument()
    expect(service.listLabCatalog).not.toHaveBeenCalled()
  })

  it('liste les examens et crée un examen relié à un acte libre', async () => {
    setup()
    service.saveLabTest.mockResolvedValue({ id: 't-fer' })
    renderAt('/laboratoire/catalogue')
    const user = userEvent.setup()
    expect(await screen.findByRole('link', { name: 'Numération formule sanguine' })).toBeInTheDocument()
    expect(screen.getByText('4 000 FCFA')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Nouvel examen' }))
    await user.type(screen.getByLabelText('Code'), 'fer')
    await user.type(screen.getByLabelText('Nom de l’examen'), 'Ferritine')
    await user.selectOptions(screen.getByLabelText('Rubrique'), 'BIOCHEMISTRY')
    await user.selectOptions(screen.getByLabelText('Prélèvement'), 'BLOOD_DRY')
    const act = screen.getByLabelText(/Acte du catalogue des prix/)
    // L'acte déjà relié à la NFS n'est pas proposé.
    expect(within(act).queryByText(/LAB-NFS/)).not.toBeInTheDocument()
    await user.selectOptions(act, 'sc-new')
    await user.type(screen.getByLabelText('Délai de rendu (facultatif)'), '2')
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’examen' }))
    await waitFor(() => expect(service.saveLabTest).toHaveBeenCalledWith(expect.objectContaining({
      code: 'FER', name: 'Ferritine', section: 'BIOCHEMISTRY', sampleType: 'BLOOD_DRY', serviceCatalogId: 'sc-new', turnaroundMinutes: 120,
    }), expect.anything()))
  })

  it('retirer un examen montre le nombre de demandes en cours', async () => {
    setup()
    service.countLabTestOpenOrders.mockResolvedValue(3)
    renderAt('/laboratoire/catalogue/t-nfs')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Modifier l’examen' }))
    await user.click(screen.getByLabelText(/Proposé aux prescripteurs/))
    expect(await screen.findByText('3 demandes en cours comprennent cet examen, pas encore rendu.')).toBeInTheDocument()
    expect(service.countLabTestOpenOrders).toHaveBeenCalledWith('t-nfs')
  })

  it('enregistre méthode et commentaire d’interprétation, et montre l’historique', async () => {
    setup()
    service.saveLabTest.mockResolvedValue({ id: 't-nfs' })
    service.labCatalogHistory.mockResolvedValue([
      { occurred_at: '2026-12-27T10:00:00Z', table_name: 'lab_tests', action: 'UPDATE', user_name: 'Laborantin', parameter_name: null,
        changed_fields: ['method', 'updated_at'], old_values: { method: null }, new_values: { method: 'Automate Mindray' } },
      { occurred_at: '2026-12-27T09:00:00Z', table_name: 'lab_reference_ranges', action: 'REPLACE', user_name: 'Laborantin',
        parameter_name: 'Hémoglobine', changed_fields: null, old_values: null,
        new_values: [{ sex: null, age_min_days: 0, age_max_days: null, low: 12, high: 17, critical_low: null, critical_high: null }] },
      { occurred_at: '2026-12-27T08:00:00Z', table_name: 'lab_test_parameters', action: 'UPDATE', user_name: 'Laborantin',
        parameter_name: 'Résultat', changed_fields: ['default_choice'], old_values: { default_choice: null }, new_values: { default_choice: 'Négatif' } },
    ])
    renderAt('/laboratoire/catalogue/t-nfs')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Modifier l’examen' }))
    await user.type(screen.getByLabelText('Méthode ou automate (facultatif)'), 'Automate Mindray')
    await user.type(screen.getByLabelText(/Commentaire d’interprétation/), 'À interpréter selon la clinique.')
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’examen' }))
    await waitFor(() => expect(service.saveLabTest).toHaveBeenCalledWith(expect.objectContaining({
      method: 'Automate Mindray', interpretation: 'À interpréter selon la clinique.',
    }), expect.anything()))
    await user.click(screen.getByRole('button', { name: 'Historique des changements' }))
    expect(await screen.findByText('Méthode ou automate : (vide) → Automate Mindray')).toBeInTheDocument()
    expect(screen.getByText('Valeurs de référence de Hémoglobine : Tous, tout âge : 12 – 17')).toBeInTheDocument()
    expect(screen.getByText('Paramètre Résultat — Proposé d’avance : (vide) → Négatif')).toBeInTheDocument()
  })

  it('l’acte (le prix) d’un examen existant est verrouillé sans droit sur les prix', async () => {
    setup()
    renderAt('/laboratoire/catalogue/t-nfs')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Modifier l’examen' }))
    expect(screen.getByLabelText(/Acte du catalogue des prix/)).toBeDisabled()
    expect(screen.getByText(/Seule la direction financière/)).toBeInTheDocument()
  })

  it('affiche les valeurs de référence en clair et les remplace', async () => {
    setup()
    service.setLabReferenceRanges.mockResolvedValue()
    renderAt('/laboratoire/catalogue/t-nfs')
    const user = userEvent.setup()
    expect(await screen.findByText('Tous, moins de 29 jours : 14 – 22 (critique < 7)')).toBeInTheDocument()
    expect(screen.getByText('Hommes, 15 ans et plus : 13 – 17 (critique < 7 ou > 20)')).toBeInTheDocument()
    expect(screen.getByText('1 heure')).toBeInTheDocument()
    // Garçons de 29 jours à 15 ans et patients sans sexe adultes : pas de ligne.
    expect(screen.getByText(/Non couvert \(résultat jamais signalé\) : hommes : de 29 jours à moins de 15 ans/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Valeurs de référence.*Hémoglobine/ }))
    // Femmes adultes : 12 – 16.
    await user.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
    await user.selectOptions(within(screen.getByRole('group', { name: 'Ligne 3' })).getByLabelText('Sexe'), 'F')
    const from = screen.getByLabelText('À partir de')
    await user.clear(from)
    await user.type(from, '15')
    await user.type(screen.getByLabelText('Normale min'), '12')
    await user.type(screen.getByLabelText('Normale max'), '11')
    await user.click(screen.getByRole('button', { name: 'Enregistrer les valeurs de référence' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Ligne 3 : la normale min dépasse la normale max.')
    await user.clear(screen.getByLabelText('Normale max'))
    await user.type(screen.getByLabelText('Normale max'), '16')
    await user.click(screen.getByRole('button', { name: 'Ajouter aux valeurs' }))
    expect(screen.getByRole('group', { name: 'Lignes de référence' })).toHaveTextContent('3. Femmes : à partir de 15 ans, normale de 12 à 16')
    // Essai : une femme de 30 ans à 11,5 → ligne 3, Bas.
    await user.selectOptions(screen.getByLabelText('Essai : sexe'), 'F')
    await user.type(screen.getByLabelText('Essai : âge'), '30')
    await user.type(screen.getByLabelText('Essai : valeur'), '11,5')
    expect(screen.getByText('Ligne 3 : Bas')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enregistrer les valeurs de référence' }))
    await waitFor(() => expect(service.setLabReferenceRanges).toHaveBeenCalledWith('pa-hb', [
      { sex: null, age_min_days: 0, age_max_days: 29, low: 14, high: 22, critical_low: 7, critical_high: null },
      { sex: 'M', age_min_days: 5479, age_max_days: null, low: 13, high: 17, critical_low: 7, critical_high: 20 },
      { sex: 'F', age_min_days: 5479, age_max_days: null, low: 12, high: 16, critical_low: null, critical_high: null },
    ], 'u-hb'))
  })

  it('refuse deux lignes du même sexe qui se chevauchent, en les nommant', async () => {
    setup()
    renderAt('/laboratoire/catalogue/t-nfs')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Valeurs de référence.*Hémoglobine/ }))
    await user.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
    await user.selectOptions(within(screen.getByRole('group', { name: 'Ligne 3' })).getByLabelText('Sexe'), 'M')
    await user.type(screen.getByLabelText('Normale min'), '12')
    await user.click(screen.getByRole('button', { name: 'Enregistrer les valeurs de référence' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Lignes 2 et 3 : même sexe et âges qui se chevauchent.')
    // Dit aussi sur la ligne repliée.
    expect(screen.getByText('Même sexe et âges qui se chevauchent avec la ligne 3.')).toBeInTheDocument()
    expect(service.setLabReferenceRanges).not.toHaveBeenCalled()
  })

  it('changer l’unité d’un paramètre qui a des valeurs de référence demande une confirmation', async () => {
    setup()
    service.saveLabParameter.mockResolvedValue({ id: 'pa-hb' })
    renderAt('/laboratoire/catalogue/t-nfs')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Modifier.*Hémoglobine/ }))
    await user.clear(screen.getByLabelText('Unité (facultatif)'))
    await user.type(screen.getByLabelText('Unité (facultatif)'), 'g/L')
    expect(screen.getByText(/efface les 2 ligne\(s\) de valeurs de référence/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enregistrer le paramètre' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Cochez la case de confirmation')
    await user.click(screen.getByRole('checkbox', { name: /J’ai compris/ }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer le paramètre' }))
    await waitFor(() => expect(service.saveLabParameter).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'pa-hb', unit: 'g/L', expectedUpdatedAt: 'u-hb' }), expect.anything()))
  })

  it('ajoute un paramètre « liste de choix » avec ses valeurs normales', async () => {
    setup()
    service.saveLabParameter.mockResolvedValue({ id: 'pa-new' })
    renderAt('/laboratoire/catalogue/t-nfs')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Ajouter un paramètre' }))
    await user.type(screen.getByLabelText('Code'), 'aspect')
    await user.type(screen.getByLabelText('Nom du paramètre'), 'Aspect')
    await user.selectOptions(screen.getByLabelText('Type de résultat'), 'CHOICE')
    await user.type(screen.getByLabelText('Choix possibles (un par ligne)'), 'Clair{enter}Trouble')
    expect(screen.getByText('Aucune valeur normale cochée : aucun résultat ne sera signalé.')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Clair' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer le paramètre' }))
    await waitFor(() => expect(service.saveLabParameter).toHaveBeenCalledWith(expect.objectContaining({
      labTestId: 't-nfs', code: 'ASPECT', resultType: 'CHOICE', choices: ['Clair', 'Trouble'], normalChoices: ['Clair'], unit: null, displayOrder: 2,
    }), expect.anything()))
  })
})

describe('retour des résultats au médecin', () => {
  const HB_RESULT = { id: 'res1', organization_id: 'o1', facility_id: 'f1', lab_order_item_id: 'i2', parameter_id: 'pa-hb', version: 1,
    value_numeric: 6.5, value_text: null, unit: 'g/dL', reference_low: 13, reference_high: 17, critical_low: 7, critical_high: 20,
    reference_text: null, flag: 'CRITICAL_LOW', is_abnormal: true, entered_at: '', entered_by: 'u-lab', created_at: '', created_by: null }
  const validatedDetail = (over: Partial<LabOrder> = {}) => detail({ status: 'COMPLETED', ...over }, [
    itemOf({ id: 'i2', status: 'VALIDATED', sample_id: 's1', test: NFS_TEST, parameters: [HB_PARAM] as never, results: [HB_RESULT] as never,
             validated_at: '2026-12-16T10:00:00Z', validated_by_name: 'Inès Laboratoire' }),
    itemOf({ id: 'i1', status: 'NOT_DONE', not_done_reason: 'Réactif en rupture' }),
  ])

  it('le médecin indique qu’il a vu les résultats', async () => {
    loginAs(MEDECIN)
    service.getOrderDetail.mockResolvedValue(validatedDetail())
    service.markResultsSeen.mockResolvedValue()
    renderAt('/laboratoire/demandes/lo1')
    const user = userEvent.setup()
    expect(await screen.findByText('Résultats disponibles.')).toBeInTheDocument()
    expect(screen.getByText('Critique bas')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'J’ai vu les résultats' }))
    await waitFor(() => expect(service.markResultsSeen).toHaveBeenCalledWith('lo1', [
      { id: 'i2', status: 'VALIDATED', version: 1 }, { id: 'i1', status: 'NOT_DONE', version: 1 },
    ]))
  })

  it('un autre médecin que le prescripteur confirme d’abord', async () => {
    loginAs({ ...MEDECIN, userId: 'u-garde', displayName: 'Dr Garde' })
    service.getOrderDetail.mockResolvedValue(validatedDetail())
    service.markResultsSeen.mockRejectedValue(new ServiceError('Le laboratoire a rendu ou corrigé des résultats entre-temps : relisez la demande.', '40001'))
    renderAt('/laboratoire/demandes/lo1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'J’ai vu les résultats' }))
    expect(service.markResultsSeen).not.toHaveBeenCalled()
    expect(screen.getByText(/Vous n’êtes pas le prescripteur \(Dr Mensah\)/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirmer : j’ai vu les résultats' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('relisez la demande')
  })

  it('compte rendu partiel et rectifié : signalés en tête', async () => {
    loginAs(MEDECIN)
    service.getOrderDetail.mockResolvedValue(detail({ status: 'PARTIAL' }, [
      itemOf({ id: 'i2', status: 'VALIDATED', version: 2, sample_id: 's1', test: NFS_TEST, parameters: [HB_PARAM] as never,
               results: [{ ...HB_RESULT, version: 2 }] as never, correction_reason: 'Erreur de saisie',
               validated_at: '2026-12-16T10:00:00Z', validated_by_name: 'Inès Laboratoire' }),
      itemOf({ id: 'i1', status: 'COLLECTED', sample_id: 's1' }),
    ]))
    renderAt('/laboratoire/demandes/lo1/compte-rendu')
    expect(await screen.findByText('COMPTE RENDU PARTIEL : 1 examen en attente de résultat.')).toBeInTheDocument()
    expect(screen.getByText(/Compte rendu rectifié/)).toBeInTheDocument()
  })

  it('aucun examen réalisé : message adapté, compte rendu possible', async () => {
    loginAs(MEDECIN)
    service.getOrderDetail.mockResolvedValue(detail({ status: 'COMPLETED' }, [
      itemOf({ id: 'i1', status: 'NOT_DONE', not_done_reason: 'Réactif en rupture' }),
    ]))
    renderAt('/laboratoire/demandes/lo1')
    expect(await screen.findByText('Aucun examen n’a pu être réalisé (motifs ci-dessous).')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Compte rendu à imprimer' })).toBeInTheDocument()
  })

  it('résultats déjà vus : date et nom, plus de bouton', async () => {
    loginAs(MEDECIN)
    const d = validatedDetail({ results_seen_at: '2026-12-16T11:00:00Z', results_seen_by: 'u-med' })
    d.seen_by_name = 'Dr Mensah'
    service.getOrderDetail.mockResolvedValue(d)
    renderAt('/laboratoire/demandes/lo1')
    expect(await screen.findByText(/Résultats vus le .* par Dr Mensah\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'J’ai vu les résultats' })).not.toBeInTheDocument()
  })

  it('le compte rendu imprimable reprend les résultats validés et les examens non réalisés', async () => {
    loginAs(MEDECIN)
    service.getOrderDetail.mockResolvedValue(validatedDetail())
    renderAt('/laboratoire/demandes/lo1')
    expect(await screen.findByRole('link', { name: 'Compte rendu à imprimer' })).toHaveAttribute('href',
      `/laboratoire/demandes/lo1/compte-rendu?retour=${encodeURIComponent('/laboratoire/demandes/lo1')}`)
    cleanupAndRender('/laboratoire/demandes/lo1/compte-rendu')
    expect(await screen.findByRole('button', { name: 'Imprimer' })).toBeInTheDocument()
    const report = document.querySelector('article.sigap-print') as HTMLElement
    expect(await within(report).findByText(/DOSSOU.*\(PAT-2026-000002\)/)).toBeInTheDocument()
    expect(within(report).getByText('6,5 g/dL')).toBeInTheDocument()
    expect(within(report).getByText(/Critique bas/)).toBeInTheDocument()
    expect(within(report).getByText('Non réalisé : Réactif en rupture.')).toBeInTheDocument()
    expect(within(report).getByText(/Imprimé le .* par Dr Mensah/)).toBeInTheDocument()
  })

  it('la fiche patient signale les résultats à voir et les valeurs critiques', async () => {
    loginAs(MEDECIN)
    service.listForPatient.mockResolvedValue([{ ...ORDER, status: 'COMPLETED', critical: true }])
    renderAt('/patients/p1')
    const card = (await screen.findByRole('heading', { name: 'Laboratoire' })).closest('section')!
    expect(await within(card).findByText('Valeur critique')).toBeInTheDocument()
    expect(within(card).getByText('Résultats à voir')).toBeInTheDocument()
  })
})

function cleanupAndRender(path: string) {
  cleanup()
  renderAt(path)
}

describe('patient venu seulement pour des examens', () => {
  const ACCUEIL: UserContext = {
    ...BASE_USER, userId: 'u-acc', displayName: 'Awa Accueil', permissions: ['patient.view', 'lab.request_external'],
  }

  it('l’accueil saisit l’ordonnance extérieure puis envoie le patient à la caisse', async () => {
    loginAs(ACCUEIL)
    service.requestExternalLabOrder.mockResolvedValue({ ...ORDER, id: 'lo9', order_number: 'LAB-2026-000009', prescriber_id: null,
      external_prescriber: 'Dr Agbo', consultation_id: null } as never)
    service.listPendingTests.mockResolvedValue([{ lab_test_id: 't-ge', order_number: 'LAB-2026-000004' }])
    renderAt('/patients/p1')
    const card = (await screen.findByRole('heading', { name: 'Laboratoire' })).closest('section')!
    const link = within(card).getByRole('link', { name: 'Examens sur ordonnance extérieure' })
    expect(link).toHaveAttribute('href', `/laboratoire/ordonnance-exterieure?patient=p1&retour=${encodeURIComponent('/patients/p1')}`)
    expect(service.listForPatient).not.toHaveBeenCalled()
    const user = userEvent.setup()
    await user.click(link)
    await user.click(await screen.findByRole('checkbox', { name: /Goutte épaisse/ }))
    expect(await screen.findByText(/Déjà demandé et pas encore rendu : Goutte épaisse \(LAB-2026-000004\)/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enregistrer la demande' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez le nom du médecin qui a rédigé l’ordonnance.')
    await user.type(screen.getByLabelText('Médecin prescripteur (nom sur l’ordonnance)'), 'Dr Agbo')
    await user.type(screen.getByLabelText('Établissement ou cabinet (facultatif)'), 'Cabinet Les Palmiers')
    expect(screen.queryByRole('radio', { name: 'Urgente' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enregistrer la demande' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Vérifiez que le nom et l’âge')
    await user.click(screen.getByRole('checkbox', { name: /sont bien ceux de ce patient/ }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer la demande' }))
    expect(await screen.findByText('Demande LAB-2026-000009 enregistrée.')).toBeInTheDocument()
    expect(screen.getByText(/Envoyez le patient à la caisse/)).toBeInTheDocument()
    expect(service.listPendingTests).toHaveBeenCalledWith('p1', 'f1', ['t-ge'])
    expect(service.requestExternalLabOrder).toHaveBeenCalledWith(expect.objectContaining({
      patientId: 'p1', facilityId: 'f1', testIds: ['t-ge'], prescriber: 'Dr Agbo', origin: 'Cabinet Les Palmiers', contact: '', priority: 'ROUTINE',
    }), expect.anything())
  })

  it('l’accueil n’ouvre pas les demandes du laboratoire', async () => {
    loginAs(ACCUEIL)
    renderAt('/laboratoire/demandes/lo1')
    expect(await screen.findByText(/Votre rôle ne donne pas accès à ces demandes d’examens/)).toBeInTheDocument()
    expect(service.getOrderDetail).not.toHaveBeenCalled()
  })

  it('le médecin n’a pas la saisie d’ordonnance extérieure', async () => {
    loginAs(MEDECIN)
    service.listForPatient.mockResolvedValue([])
    renderAt('/patients/p1')
    const card = (await screen.findByRole('heading', { name: 'Laboratoire' })).closest('section')!
    expect(within(card).queryByRole('link', { name: /extérieure/ })).not.toBeInTheDocument()
  })

  it('ordonnance extérieure : pas de « vu », compte rendu à remettre au patient', async () => {
    loginAs(MEDECIN)
    const d = detail({ status: 'COMPLETED', prescriber_id: null, external_prescriber: 'Dr Agbo' } as never, [
      itemOf({ id: 'i1', status: 'NOT_DONE', not_done_reason: 'Réactif en rupture' }),
    ])
    d.prescriber_name = 'Dr Agbo (extérieur)'
    service.getOrderDetail.mockResolvedValue(d)
    renderAt('/laboratoire/demandes/lo1')
    expect(await screen.findByText(/Ordonnance extérieure : imprimez le compte rendu/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'J’ai vu les résultats' })).not.toBeInTheDocument()
    expect(screen.getByText(/Dr Agbo \(extérieur\)/)).toBeInTheDocument()
  })
})

describe('valeurs impossibles, appel pour une valeur critique, remise du compte rendu', () => {
  const HB_CRIT = { id: 'res1', organization_id: 'o1', facility_id: 'f1', lab_order_item_id: 'i2', parameter_id: 'pa-hb', version: 1,
    value_numeric: 6.5, value_text: null, unit: 'g/dL', reference_low: 13, reference_high: 17, critical_low: 7, critical_high: 20,
    reference_text: null, flag: 'CRITICAL_LOW', is_abnormal: true, entered_at: '', entered_by: 'u-lab', created_at: '', created_by: null }
  const validated = (over: Partial<LabItemDetail> = {}) => detail({ status: 'COMPLETED' }, [
    itemOf({ id: 'i2', status: 'VALIDATED', sample_id: 's1', test: NFS_TEST, parameters: [HB_PARAM] as never, results: [HB_CRIT] as never,
             validated_at: '2026-12-16T10:00:00Z', validated_by_name: 'Inès Laboratoire', ...over }),
  ])

  it('refuse une valeur impossible dès la frappe', async () => {
    loginAs(LABORANTIN)
    service.getOrderDetail.mockResolvedValue(detail({ status: 'IN_PROGRESS' }, [
      itemOf({ id: 'i2', status: 'COLLECTED', sample_id: 's1', test: NFS_TEST, parameters: [{ ...HB_PARAM, plausible_min: 1, plausible_max: 25 }] as never }),
    ]))
    renderAt('/laboratoire/demandes/lo1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Saisir les résultats/ }))
    await user.type(screen.getByLabelText('Hémoglobine (g/dL)'), '90')
    expect(screen.getByText('Valeur impossible (attendu entre 1 et 25 g/dL) : vérifiez la virgule et l’unité.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enregistrer sans valider' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Valeur impossible : Hémoglobine. Corrigez la saisie.')
    expect(service.enterResults).not.toHaveBeenCalled()
  })

  it('valeur critique : signale l’appel manquant et le note', async () => {
    loginAs(LABORANTIN)
    service.getOrderDetail.mockResolvedValue(validated())
    service.recordCriticalCall.mockResolvedValue()
    renderAt('/laboratoire/demandes/lo1')
    const user = userEvent.setup()
    expect(await screen.findByText('Valeur critique : appel au médecin pas encore noté.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Noter l’appel/ }))
    expect(screen.getByLabelText('Personne prévenue')).toHaveValue('Dr Mensah')
    await user.type(screen.getByLabelText('Remarque (facultatif)'), 'Rappelle le patient')
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’appel' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Faites répéter la valeur à la personne, puis cochez la case.')
    await user.click(screen.getByLabelText('La personne a répété la valeur'))
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’appel' }))
    await waitFor(() => expect(service.recordCriticalCall).toHaveBeenCalledWith(
      { itemId: 'i2', contactedName: 'Dr Mensah', method: 'PHONE', calledAt: null, note: 'Rappelle le patient', outcome: 'REACHED', readBack: true },
      expect.anything()))
  })

  it('valeur critique : l’appel noté s’affiche', async () => {
    loginAs(LABORANTIN)
    service.getOrderDetail.mockResolvedValue(validated({ calls: [{ id: 'c1', version: 1, called_at: '2026-12-16T10:05:00Z',
      called_by_name: 'Inès Laboratoire', contacted_name: 'Dr Mensah', contact_method: 'PHONE', note: null, outcome: 'REACHED', read_back: true,
      critical_values: [{ parameter_id: 'pa-hb', name: 'Hémoglobine', value: '6.5', unit: 'g/dL' }] }] }))
    renderAt('/laboratoire/demandes/lo1')
    expect(await screen.findByText('Valeur critique : appel noté.')).toBeInTheDocument()
    expect(screen.getByText(/Dr Mensah prévenu\(e\) par téléphone, valeur répétée le .* par Inès Laboratoire — Hémoglobine 6,5 g\/dL/)).toBeInTheDocument()
  })

  it('valeur critique : un appel pour une autre valeur ne compte pas', async () => {
    loginAs(LABORANTIN)
    service.getOrderDetail.mockResolvedValue(validated({ calls: [{ id: 'c1', version: 1, called_at: '2026-12-16T10:05:00Z',
      called_by_name: 'Inès Laboratoire', contacted_name: 'Dr Mensah', contact_method: 'PHONE', note: null, outcome: 'REACHED', read_back: true,
      critical_values: [{ parameter_id: 'pa-hb', name: 'Hémoglobine', value: '5.5', unit: 'g/dL' }] }] }))
    renderAt('/laboratoire/demandes/lo1')
    expect(await screen.findByText('Valeur critique : appel au médecin pas encore noté.')).toBeInTheDocument()
    expect(screen.getByText(/\(ancienne valeur\)/)).toBeInTheDocument()
  })

  it('trace la remise du compte rendu à un accompagnant', async () => {
    loginAs(LABORANTIN)
    service.getOrderDetail.mockResolvedValue(validated())
    service.recordHandover.mockResolvedValue()
    renderAt('/laboratoire/demandes/lo1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Noter la remise du compte rendu' }))
    await user.click(screen.getByLabelText('Accompagnant'))
    await user.click(screen.getByRole('button', { name: 'Enregistrer la remise' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez le nom de l’accompagnant.')
    await user.type(screen.getByLabelText(/Nom de l’accompagnant/), 'Mme Dossou (épouse)')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la remise' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Pièce non vérifiée : expliquez pourquoi dans la remarque.')
    await user.click(screen.getByLabelText('Pièce d’identité vérifiée'))
    await user.type(screen.getByLabelText(/Pièce \(type et numéro/), 'CNI 123456')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la remise' }))
    await waitFor(() => expect(service.recordHandover).toHaveBeenCalledWith({ orderId: 'lo1', recipientKind: 'COMPANION',
      recipientName: 'Mme Dossou (épouse)', idChecked: true, idDocument: 'CNI 123456', note: '' }, expect.anything()))
  })
})
