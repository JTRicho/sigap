import { render, screen, waitFor, within } from '@testing-library/react'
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
  birth_place: null, nationality: null, marital_status: null, occupation: null, phone: null, email: null,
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
  request_id: null, created_at: '', created_by: null, updated_at: '', updated_by: null,
  prescriber_name: 'Dr Mensah',
  items: [
    { id: 'i1', status: 'PENDING', test_name: 'Goutte épaisse', test_code: 'GE', not_done_reason: null },
    { id: 'i2', status: 'PENDING', test_name: 'Numération formule sanguine', test_code: 'NFS', not_done_reason: null },
  ],
}

const GE_TEST = { id: 't-ge', code: 'GE', name: 'Goutte épaisse', sample_type: 'CAPILLARY', display_order: 1 }
const NFS_TEST = { id: 't-nfs', code: 'NFS', name: 'Numération formule sanguine', sample_type: 'BLOOD_EDTA', display_order: 2 }
const PARAM_BASE = {
  organization_id: 'o1', unit: null, decimals: 0, choices: null, normal_choices: null, is_required: true, is_active: true,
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
    not_done_reason: null, test: GE_TEST, parameters: GE_PARAMS, results: [], notes: [], ...over,
  } as LabItemDetail
}

function detail(over: Partial<LabOrder> = {}, items?: LabItemDetail[]): LabOrderDetail {
  const { prescriber_name, items: _ignored, ...order } = { ...ORDER, ...over }
  return {
    order, prescriber_name, samples: [],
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
  it('le médecin coche des examens, voit le total indicatif et envoie la demande', async () => {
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
    expect(screen.getByText('5 500 FCFA')).toBeInTheDocument()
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

  it('le prescripteur garde l’accueil (pas la liste de travail)', async () => {
    loginAs(MEDECIN)
    renderAt('/laboratoire')
    expect(await screen.findByText(/Pour demander des examens/)).toBeInTheDocument()
    expect(service.getWorklist).not.toHaveBeenCalled()
  })

  it('enregistre le prélèvement d’une demande payée, un tube par type', async () => {
    loginAs(LABORANTIN)
    service.getLabOrderBilling.mockResolvedValue({ status: 'PAID', invoice_number: 'FAC-1' })
    service.collectSamples.mockResolvedValue()
    renderAt('/laboratoire/demandes/lo1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: /tube violet/ }))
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
