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
import type { LabOrder, LabTestChoice } from './types'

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
    getLabOrder: vi.fn(), getLabOrderBilling: vi.fn(),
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
  service.getLabOrder.mockResolvedValue(ORDER)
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
    service.getLabOrder.mockResolvedValue({ ...ORDER, status: 'IN_PROGRESS',
      items: ORDER.items.map((i) => ({ ...i, status: 'COLLECTED' as const })) })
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
