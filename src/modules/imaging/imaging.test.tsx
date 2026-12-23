import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as patientService from '@/modules/patients/services/patientService'
import type { Patient } from '@/modules/patients/types'
import { imagingRequestPath } from './components/imagingPaths'
import * as imagingService from './services/imagingService'
import type { ImagingExamChoice, ImagingOrder } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
})
vi.mock('./services/imagingService', () => ({
  listExams: vi.fn(), requestOrder: vi.fn(), requestExternalOrder: vi.fn(), listPendingExams: vi.fn(), getPregnancyCheck: vi.fn(),
  cancelOrder: vi.fn(), listForPatient: vi.fn(), getOrder: vi.fn(), getOrderBilling: vi.fn(), getWorklist: vi.fn(),
}))

const auth = vi.mocked(authService)
const patients = vi.mocked(patientService)
const service = vi.mocked(imagingService)

const BASE_USER = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const MEDECIN: UserContext = {
  ...BASE_USER, userId: 'u-med', displayName: 'Dr Mensah', permissions: ['patient.view', 'imaging.view', 'imaging.request'],
}
const ACCUEIL: UserContext = {
  ...BASE_USER, userId: 'u-acc', displayName: 'Accueil', permissions: ['patient.view', 'imaging.request_external'],
}
const CAISSIER: UserContext = {
  ...BASE_USER, userId: 'u-cai', displayName: 'Caissier', permissions: ['patient.view', 'billing.create', 'payment.create'],
}

const PATIENT = {
  id: 'p1', organization_id: 'o1', facility_id: 'f1', patient_number: 'PAT-2026-000002', last_name: 'DOSSOU',
  first_name: 'Aïcha', middle_name: null, gender: 'F', birth_date: '1995-01-01', birth_date_is_estimated: true,
  birth_place: null, nationality: null, marital_status: null, occupation: null, phone: null, email: null,
  address: null, blood_group: null, photo_path: null, status: 'ACTIVE', search_text: '', created_at: '', created_by: null,
  updated_at: '', updated_by: null,
} as Patient

const EXAMS: ImagingExamChoice[] = [
  { id: 'e-tho', code: 'RAD-THORAX', name: 'Radiographie du thorax', modality: 'XRAY', uses_radiation: true, requires_side: false,
    uses_contrast: false, preparation: null, price: 8000 },
  { id: 'e-gen', code: 'RAD-GENOU', name: 'Radiographie du genou', modality: 'XRAY', uses_radiation: true, requires_side: true,
    uses_contrast: false, preparation: null, price: 7000 },
  { id: 'e-abd', code: 'RAD-ECHO-ABDO', name: 'Échographie abdominale', modality: 'ULTRASOUND', uses_radiation: false, requires_side: false,
    uses_contrast: false, preparation: 'Venir à jeun depuis 6 heures.', price: 12000 },
]

const ORDER = {
  id: 'io1', organization_id: 'o1', facility_id: 'f1', patient_id: 'p1', order_number: 'RAD-2026-000001', consultation_id: 'c1',
  antenatal_visit_id: null, surgery_id: null, prescriber_id: 'u-med', prescriber_name: 'Dr Mensah', priority: 'ROUTINE',
  clinical_info: 'Toux depuis 3 semaines', status: 'REQUESTED', requested_at: '2026-12-23T08:00:00Z', scheduled_at: null,
  schedule_note: null, cancelled_at: null, cancel_reason: null, external_contact: null,
  items: [
    { id: 'i1', status: 'PENDING', side: null, version: 1, not_done_reason: null, exam_id: 'e-tho', exam_name: 'Radiographie du thorax', preparation: null },
    { id: 'i2', status: 'PENDING', side: 'LEFT', version: 1, not_done_reason: null, exam_id: 'e-gen', exam_name: 'Radiographie du genou', preparation: null },
  ],
} as unknown as ImagingOrder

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
  service.listExams.mockResolvedValue(EXAMS)
  service.listPendingExams.mockResolvedValue([])
  service.getPregnancyCheck.mockResolvedValue({ question: false, known: false })
  service.listForPatient.mockResolvedValue([])
  service.getOrder.mockResolvedValue(ORDER)
  service.getOrderBilling.mockResolvedValue({ status: 'NOT_BILLED', invoice_number: null })
  service.getWorklist.mockResolvedValue([])
})

const SEND = 'Envoyer la demande à la radiologie'
const REASON = 'Motif de l’examen : ce que vous cherchez'

describe('demande du médecin', () => {
  it('côté et motif obligatoires, les deux côtés comptent double, demande rattachée à la consultation', async () => {
    loginAs(MEDECIN)
    service.requestOrder.mockResolvedValue(ORDER)
    const router = renderAt(imagingRequestPath('p1', { consultationId: 'c1' }, '/consultations/c1'))
    await userEvent.click(await screen.findByLabelText(/Radiographie du genou/))
    await userEvent.click(screen.getByRole('button', { name: SEND }))
    expect(screen.getByRole('alert')).toHaveTextContent('Précisez le côté pour « Radiographie du genou ».')
    await userEvent.click(screen.getByLabelText('les deux côtés'))
    expect(screen.getByText('14 000 FCFA')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: SEND }))
    expect(screen.getByRole('alert')).toHaveTextContent('Écrivez le motif')
    expect(service.requestOrder).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText(REASON), 'Chute, douleur')
    await userEvent.click(screen.getByRole('button', { name: SEND }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/radiologie/demandes/io1'))
    expect(service.requestOrder.mock.calls[0][0]).toMatchObject({
      patientId: 'p1', facilityId: 'f1', items: [{ exam_id: 'e-gen', side: 'BOTH' }], priority: 'ROUTINE',
      clinicalInfo: 'Chute, douleur', origin: { consultationId: 'c1' },
    })
  })

  it('grossesse en cours : alerte pour les rayons X, pas pour une échographie', async () => {
    loginAs(MEDECIN)
    service.getPregnancyCheck.mockResolvedValue({ question: true, known: true })
    renderAt('/radiologie/demande?patient=p1')
    await userEvent.click(await screen.findByLabelText(/Échographie abdominale/))
    expect(screen.getByText(/À dire au patient : Venir à jeun/)).toBeInTheDocument()
    expect(service.getPregnancyCheck).not.toHaveBeenCalled()
    await userEvent.click(screen.getByLabelText(/Radiographie du thorax/))
    expect(await screen.findByText('Grossesse en cours')).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText(/Radiographie du thorax/))
    expect(screen.queryByText('Grossesse en cours')).not.toBeInTheDocument()
  })

  it('produit de contraste : rappel des précautions', async () => {
    loginAs(MEDECIN)
    service.listExams.mockResolvedValue([{ ...EXAMS[0], id: 'e-tdm', name: 'Scanner injecté', modality: 'CT', uses_contrast: true }])
    renderAt('/radiologie/demande?patient=p1')
    await userEvent.click(await screen.findByLabelText(/Scanner injecté/))
    expect(screen.getByText(/diabète traité par metformine/)).toBeInTheDocument()
  })

  it('un examen coché reste visible pendant une recherche', async () => {
    loginAs(MEDECIN)
    renderAt('/radiologie/demande?patient=p1')
    await userEvent.click(await screen.findByLabelText(/Radiographie du genou/))
    await userEvent.type(screen.getByLabelText('Rechercher un examen'), 'thorax')
    expect(screen.getByLabelText('côté droit')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Échographie abdominale/)).not.toBeInTheDocument()
  })

  it('signale un examen déjà demandé', async () => {
    loginAs(MEDECIN)
    service.listPendingExams.mockResolvedValue([{ imaging_exam_id: 'e-tho', order_number: 'RAD-2026-000009' }])
    renderAt('/radiologie/demande?patient=p1')
    await userEvent.click(await screen.findByLabelText(/Radiographie du thorax/))
    expect(await screen.findByText(/Déjà demandé et pas encore rendu/)).toHaveTextContent('RAD-2026-000009')
  })

  it('coupure réseau : même identifiant ; refus de la base puis correction : nouvel identifiant', async () => {
    loginAs(MEDECIN)
    service.requestOrder.mockRejectedValue(new ServiceError('Connexion perdue', null))
    renderAt('/radiologie/demande?patient=p1')
    await userEvent.click(await screen.findByLabelText(/Radiographie du thorax/))
    await userEvent.type(screen.getByLabelText(REASON), 'Toux')
    await userEvent.click(screen.getByRole('button', { name: SEND }))
    expect(await screen.findByText('Connexion perdue')).toBeInTheDocument()
    // La demande a peut-être été enregistrée : plus rien ne se modifie, on ne peut que la renvoyer.
    expect(screen.getByLabelText(REASON)).toBeDisabled()
    expect(screen.getByLabelText(/Radiographie du thorax/)).toBeDisabled()
    service.requestOrder.mockRejectedValue(new ServiceError('Examen désactivé', '22023'))
    await userEvent.click(screen.getByRole('button', { name: 'Renvoyer la même demande' }))
    expect(await screen.findByText('Examen désactivé')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText(REASON), ' fièvre')
    await userEvent.click(screen.getByRole('button', { name: SEND }))
    await waitFor(() => expect(service.requestOrder).toHaveBeenCalledTimes(3))
    const ids = service.requestOrder.mock.calls.map((c) => c[0].requestId)
    expect(ids[1]).toBe(ids[0])
    expect(ids[2]).not.toBe(ids[0])
  })
})

describe('ordonnance extérieure', () => {
  it('l’accueil l’enregistre après vérification de l’identité, sans accès aux demandes', async () => {
    loginAs(ACCUEIL)
    service.requestExternalOrder.mockResolvedValue(ORDER)
    renderAt('/radiologie/ordonnance-exterieure?patient=p1')
    await userEvent.click(await screen.findByLabelText(/Échographie abdominale/))
    expect(screen.queryByLabelText('Urgente')).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText(/Médecin prescripteur/), 'Dr Agbo')
    await userEvent.type(screen.getByLabelText('Motif écrit sur l’ordonnance'), 'Douleurs')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la demande' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Vérifiez que le nom et l’âge')
    await userEvent.click(screen.getByLabelText(/sont bien ceux de ce patient/))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la demande' }))
    expect(await screen.findByText('Demande RAD-2026-000001 enregistrée.')).toBeInTheDocument()
    expect(screen.getByText(/Venir à jeun/)).toBeInTheDocument()
    expect(screen.getByText('Échographie abdominale')).toBeInTheDocument()
    expect(service.requestExternalOrder.mock.calls[0][0]).toMatchObject({ prescriber: 'Dr Agbo', clinicalInfo: 'Douleurs', priority: 'ROUTINE' })
  })

  it('l’accueil n’ouvre ni l’accueil de la radiologie ni une demande', async () => {
    loginAs(ACCUEIL)
    renderAt('/radiologie/demandes/io1')
    await waitFor(() => expect(auth.loadUserContext).toHaveBeenCalled())
    expect(await screen.findByText(/ces demandes de radiologie/)).toBeInTheDocument()
    expect(service.getOrder).not.toHaveBeenCalled()
  })
})

describe('détail d’une demande', () => {
  it('montre examens, côté et paiement ; le médecin annule avec un motif', async () => {
    loginAs(MEDECIN)
    service.cancelOrder.mockResolvedValue(undefined)
    renderAt('/radiologie/demandes/io1')
    expect(await screen.findByText('Radiographie du genou, côté gauche')).toBeInTheDocument()
    expect(screen.getByText('Toux depuis 3 semaines')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler la demande' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez pourquoi')
    await userEvent.type(screen.getByLabelText('Motif de l’annulation'), 'Erreur de patient')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
    await waitFor(() => expect(service.cancelOrder).toHaveBeenCalledWith('io1', 'Erreur de patient'))
  })

  it('demande facturée : pas d’annulation', async () => {
    loginAs(MEDECIN)
    service.getOrderBilling.mockResolvedValue({ status: 'PAID', invoice_number: 'FAC-2026-000001' })
    renderAt('/radiologie/demandes/io1')
    expect(await screen.findByText(/facture FAC-2026-000001/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Annuler la demande' })).not.toBeInTheDocument()
  })
})

describe('accueil de la radiologie et dossier du patient', () => {
  it('liste les demandes en cours', async () => {
    loginAs(MEDECIN)
    service.getWorklist.mockResolvedValue([{
      imaging_order_id: 'io1', order_number: 'RAD-2026-000001', priority: 'URGENT', status: 'REQUESTED', requested_at: '2026-12-23T08:00:00Z',
      scheduled_at: null, completed_at: null, patient_id: 'p1', patient_name: 'DOSSOU Aïcha', patient_number: 'PAT-2026-000002',
      prescriber_name: 'Dr Mensah', payment: 'NOT_BILLED',
      items: [{ id: 'i1', name: 'Radiographie du genou', modality: 'XRAY', side: 'RIGHT', status: 'PENDING' }],
    } as never])
    renderAt('/radiologie')
    expect(await screen.findByRole('link', { name: 'RAD-2026-000001' })).toHaveAttribute('href', '/radiologie/demandes/io1?retour=%2Fradiologie')
    expect(screen.getByText(/Radiographie du genou, côté droit/)).toBeInTheDocument()
  })

  it('le caissier n’a ni le menu ni la page', async () => {
    loginAs(CAISSIER)
    renderAt('/radiologie')
    expect(await screen.findByText(/l’espace de la radiologie/)).toBeInTheDocument()
    expect(service.getWorklist).not.toHaveBeenCalled()
  })
})
