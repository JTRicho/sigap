import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { AuthProvider } from '@/core/auth/AuthProvider'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as patientService from '@/modules/patients/services/patientService'
import type { Patient } from '@/modules/patients/types'
import { ImagingOrdersCard } from './components/ImagingOrdersCard'
import { fileProblem } from './components/fileRules'
import { imagingRequestPath } from './components/imagingPaths'
import * as imagingService from './services/imagingService'
import type { ImagingExamChoice, ImagingFile, ImagingItemDetail, ImagingOrderDetail, ImagingReport } from './types'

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
  scheduleOrder: vi.fn(), performExam: vi.fn(), redoExam: vi.fn(), markNotDone: vi.fn(), restoreItem: vi.fn(), saveReport: vi.fn(),
  validateReport: vi.fn(), correctReport: vi.fn(), listCatalogExams: vi.fn(), listImagingServices: vi.fn(), saveExam: vi.fn(),
  listToRead: vi.fn(), markSeen: vi.fn(), attachFile: vi.fn(), downloadFile: vi.fn(), withdrawFile: vi.fn(),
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
const MANIP: UserContext = {
  ...BASE_USER, userId: 'u-man', displayName: 'Luc', permissions: ['patient.view', 'imaging.view', 'imaging.perform', 'imaging.request_external'],
}
const RADIO: UserContext = {
  ...BASE_USER, userId: 'u-rad', displayName: 'Dr Radio',
  permissions: ['patient.view', 'imaging.view', 'imaging.perform', 'imaging.report', 'imaging.manage_catalog', 'imaging.request_external'],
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

function itemOf(over: Partial<ImagingItemDetail> = {}): ImagingItemDetail {
  return {
    id: 'i1', status: 'PENDING', side: null, version: 1, not_done_reason: null, exam_id: 'e-tho', exam_name: 'Radiographie du thorax',
    preparation: null, uses_contrast: false, critical: false, conclusion: null, files: [], updated_at: 'v1', performance_id: null, performances: [], reports: [],
    exam: { modality: 'XRAY', uses_radiation: true, uses_contrast: false, report_technique: 'Cliché de face.', report_findings: 'Cœur ___.', report_conclusion: 'Normal.' },
    ...over,
  }
}

const PERFORMED = {
  status: 'PERFORMED' as const, performance_id: 'pf1',
  performances: [{ id: 'pf1', status: 'DONE', performed_at: '2026-12-23T09:00:00Z', performed_by_name: 'Luc', images_count: 2, dose: null,
    pregnancy: 'NO', pregnancy_note: null, contrast_product: null, note: null, created_at: 'a' } as never],
}

function reportOf(over: Partial<ImagingReport> = {}): ImagingReport {
  return {
    id: 'r1', version: 1, performance_id: 'pf1', technique: null, findings: 'Poumons clairs', conclusion: 'Thorax normal', is_critical: false,
    critical_notice: null, correction_reason: null, validated_at: '2026-12-23T10:00:00Z', validated_by_name: 'Dr Radio', written_by_name: 'Dr Radio', ...over,
  } as ImagingReport
}

function fileOf(over: Partial<ImagingFile> = {}): ImagingFile {
  return { id: 'f-1', performance_id: 'pf1', storage_path: 'pf1/a.jpg', file_name: 'thorax.jpg', mime_type: 'image/jpeg', size_bytes: 1_572_864,
    status: 'ACTIVE', added_at: '2026-12-24T09:00:00Z', withdrawn_at: null, withdraw_reason: null, ...over }
}

const ORDER = {
  id: 'io1', organization_id: 'o1', facility_id: 'f1', patient_id: 'p1', order_number: 'RAD-2026-000001', consultation_id: 'c1',
  antenatal_visit_id: null, surgery_id: null, prescriber_id: 'u-med', prescriber_name: 'Dr Mensah', priority: 'ROUTINE',
  clinical_info: 'Toux depuis 3 semaines', status: 'REQUESTED', requested_at: '2026-12-23T08:00:00Z', scheduled_at: null,
  schedule_note: null, results_seen_at: null, results_seen_by: null, seen_by_name: null, facility: null, cancelled_at: null, cancel_reason: null, external_contact: null,
  items: [itemOf(), itemOf({ id: 'i2', side: 'LEFT', exam_id: 'e-gen', exam_name: 'Radiographie du genou' })],
} as unknown as ImagingOrderDetail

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
    loginAs(MANIP)
    service.getWorklist.mockResolvedValue([{
      imaging_order_id: 'io1', order_number: 'RAD-2026-000001', priority: 'URGENT', status: 'REQUESTED', requested_at: '2026-12-23T08:00:00Z',
      scheduled_at: null, completed_at: null, patient_id: 'p1', patient_name: 'DOSSOU Aïcha', patient_number: 'PAT-2026-000002',
      prescriber_name: 'Dr Mensah', payment: 'NOT_BILLED', can_perform: true,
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

describe('réalisation par le manipulateur', () => {
  function paid(items: ImagingItemDetail[], over: Partial<ImagingOrderDetail> = {}) {
    service.getOrderBilling.mockResolvedValue({ status: 'PAID', invoice_number: 'FAC-1' })
    service.getOrder.mockResolvedValue({ ...ORDER, ...over, items })
  }

  it('pas payé et pas urgent : pas de réalisation', async () => {
    loginAs(MANIP)
    service.getOrder.mockResolvedValue({ ...ORDER, items: [itemOf()] })
    renderAt('/radiologie/demandes/io1')
    expect(await screen.findByText(/Pas encore payé/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Noter l’examen réalisé' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Examen non réalisé' })).toBeInTheDocument()
  })

  it('identité, côté et grossesse obligatoires', async () => {
    loginAs(MANIP)
    paid([itemOf({ side: 'LEFT', exam_name: 'Radiographie du genou' })])
    service.getPregnancyCheck.mockResolvedValue({ question: true, known: false })
    renderAt('/radiologie/demandes/io1')
    await userEvent.click(await screen.findByRole('button', { name: 'Noter l’examen réalisé' }))
    const save = screen.getByRole('button', { name: 'Enregistrer l’examen réalisé' })
    await screen.findByText(/peut-elle être enceinte \?/)
    await userEvent.click(save)
    expect(screen.getByRole('alert')).toHaveTextContent('Vérifiez l’identité')
    await userEvent.click(screen.getByLabelText(/J’ai vérifié l’identité/))
    await userEvent.click(screen.getByLabelText('côté droit'))
    await userEvent.click(save)
    expect(screen.getByRole('alert')).toHaveTextContent('Le côté demandé est : côté gauche')
    await userEvent.click(screen.getByLabelText('côté gauche'))
    await userEvent.click(save)
    expect(screen.getByRole('alert')).toHaveTextContent('Demandez à la patiente')
    await userEvent.click(screen.getByLabelText(/Peut-être/))
    await userEvent.click(save)
    expect(screen.getByRole('alert')).toHaveTextContent('quel médecin a donné son accord')
    await userEvent.type(screen.getByLabelText(/Pourquoi l’examen est nécessaire/), 'Fracture, accord Dr Mensah')
    expect(service.performExam).not.toHaveBeenCalled()
    await userEvent.click(save)
    await waitFor(() => expect(service.performExam).toHaveBeenCalled())
    expect(service.performExam.mock.calls[0][0]).toMatchObject({
      itemId: 'i1', expectedUpdatedAt: 'v1', side: 'LEFT', pregnancy: 'POSSIBLE', pregnancyNote: 'Fracture, accord Dr Mensah', contrastProduct: '',
    })
  })

  it('contraste prévu : produit et vérifications obligatoires', async () => {
    loginAs(MANIP)
    const base = itemOf()
    paid([itemOf({ exam_name: 'Scanner', uses_contrast: true, exam: { ...base.exam, uses_contrast: true } })])
    renderAt('/radiologie/demandes/io1')
    await userEvent.click(await screen.findByRole('button', { name: 'Noter l’examen réalisé' }))
    await userEvent.click(screen.getByLabelText(/J’ai vérifié l’identité/))
    const save = screen.getByRole('button', { name: 'Enregistrer l’examen réalisé' })
    await waitFor(async () => {
      await userEvent.click(save)
      expect(screen.getByRole('alert')).toHaveTextContent('Indiquez si un produit de contraste')
    })
    await userEvent.click(screen.getByLabelText('Oui'))
    await userEvent.type(screen.getByLabelText('Produit et quantité'), 'Iohexol')
    await userEvent.click(save)
    expect(screen.getByRole('alert')).toHaveTextContent('Vérifiez les allergies')
    await userEvent.click(screen.getByLabelText(/Allergies vérifiées avant/))
    await userEvent.click(save)
    await waitFor(() => expect(service.performExam).toHaveBeenCalled())
    expect(service.performExam.mock.calls[0][0]).toMatchObject({ contrastProduct: 'Iohexol', contrastChecked: true })
  })

  it('compte rendu commencé : le manipulateur ne peut plus faire refaire, ni écrire', async () => {
    loginAs(MANIP)
    paid([itemOf({ ...PERFORMED, status: 'REPORTED' })])
    renderAt('/radiologie/demandes/io1')
    expect(await screen.findByText('Compte rendu en cours')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Examen à refaire' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Conclusion')).not.toBeInTheDocument()
  })
})

describe('compte rendu par le radiologue', () => {
  function order(item: ImagingItemDetail) {
    service.getOrderBilling.mockResolvedValue({ status: 'PAID', invoice_number: 'FAC-1' })
    service.getOrder.mockResolvedValue({ ...ORDER, status: 'IN_PROGRESS', items: [item] })
  }

  it('modèle : « ___ » bloque ; puis le texte affiché est enregistré et validé après confirmation', async () => {
    loginAs(RADIO)
    order(itemOf(PERFORMED))
    service.saveReport.mockResolvedValue({ updated_at: 'v2' })
    renderAt('/radiologie/demandes/io1')
    await userEvent.click(await screen.findByRole('button', { name: 'Partir du modèle (examen normal)' }))
    await userEvent.click(screen.getByRole('button', { name: 'Valider le compte rendu' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Il reste des « ___ »')
    await userEvent.clear(screen.getByLabelText('Résultats'))
    await userEvent.type(screen.getByLabelText('Résultats'), 'Coeur normal')
    await userEvent.click(screen.getByRole('button', { name: 'Valider le compte rendu' }))
    expect(service.saveReport).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Oui, valider' }))
    await waitFor(() => expect(service.validateReport.mock.calls[0]?.[0]).toEqual({ itemId: 'i1', expectedUpdatedAt: 'v2' }))
    expect(service.saveReport.mock.calls[0][0]).toMatchObject({ expectedUpdatedAt: 'v1', findings: 'Coeur normal', conclusion: 'Normal.' })
  })

  it('résultat grave : dire qui a été prévenu', async () => {
    loginAs(RADIO)
    order(itemOf({ ...PERFORMED, status: 'REPORTED', reports: [reportOf({ validated_at: null, is_critical: true })] }))
    renderAt('/radiologie/demandes/io1')
    await userEvent.click(await screen.findByRole('button', { name: 'Valider le compte rendu' }))
    expect(screen.getByRole('alert')).toHaveTextContent('qui a été prévenu')
  })

  it('modifié sur un autre poste : le texte reste à l’écran, rien n’est écrasé', async () => {
    loginAs(RADIO)
    order(itemOf(PERFORMED))
    service.saveReport.mockRejectedValue(new ServiceError('Cet examen a été modifié entre-temps. Rechargez-le.', '40001'))
    renderAt('/radiologie/demandes/io1')
    await userEvent.type(await screen.findByLabelText('Conclusion'), 'Mon texte')
    service.getOrder.mockResolvedValue({ ...ORDER, status: 'IN_PROGRESS', items: [itemOf({ ...PERFORMED, status: 'REPORTED', updated_at: 'v9',
      reports: [reportOf({ validated_at: null, conclusion: 'Texte du collègue' })] })] })
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    const show = await screen.findByRole('button', { name: /afficher la version enregistrée/ })
    expect(screen.getByLabelText('Conclusion')).toHaveValue('Mon texte')
    await userEvent.click(show)
    expect(screen.getByLabelText('Conclusion')).toHaveValue('Texte du collègue')
  })

  it('compte rendu validé par un autre pendant que j’écris : mon texte reste lisible', async () => {
    loginAs(RADIO)
    order(itemOf(PERFORMED))
    service.saveReport.mockRejectedValue(new ServiceError('Modifié entre-temps', '40001'))
    renderAt('/radiologie/demandes/io1')
    await userEvent.type(await screen.findByLabelText('Conclusion'), 'Mon texte')
    order(itemOf({ ...PERFORMED, status: 'VALIDATED', updated_at: 'v9', reports: [reportOf()] }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    await userEvent.click(await screen.findByRole('button', { name: /afficher la version enregistrée/ }))
    await waitFor(() => expect(screen.queryByLabelText('Conclusion')).not.toBeInTheDocument())
    expect(screen.getByText('Thorax normal')).toBeInTheDocument()
  })

  it('correction publiée par un autre pendant la mienne : mon texte reste à l’écran', async () => {
    loginAs(RADIO)
    order(itemOf({ ...PERFORMED, status: 'VALIDATED', reports: [reportOf()] }))
    service.correctReport.mockRejectedValue(new ServiceError('Modifié entre-temps', '40001'))
    renderAt('/radiologie/demandes/io1')
    await userEvent.click(await screen.findByRole('button', { name: 'Corriger le compte rendu' }))
    await userEvent.type(screen.getByLabelText('Conclusion'), ' (moi)')
    await userEvent.type(screen.getByLabelText('Motif de la correction'), 'Oubli')
    await userEvent.click(screen.getByRole('button', { name: 'Valider la correction' }))
    order(itemOf({ ...PERFORMED, status: 'VALIDATED', version: 2, updated_at: 'v9', reports: [reportOf(), reportOf({ id: 'r2', version: 2, conclusion: 'Autre' })] }))
    await userEvent.click(screen.getByRole('button', { name: 'Oui, valider' }))
    expect(await screen.findByRole('button', { name: /afficher la version enregistrée/ })).toBeInTheDocument()
    expect(screen.getByLabelText('Conclusion')).toHaveValue('Thorax normal (moi)')
  })

  it('réponse perdue mais texte enregistré : on continue sans faux conflit', async () => {
    loginAs(RADIO)
    order(itemOf(PERFORMED))
    service.saveReport.mockRejectedValue(new ServiceError('Réseau', null))
    renderAt('/radiologie/demandes/io1')
    await userEvent.type(await screen.findByLabelText('Conclusion'), 'Normal')
    order(itemOf({ ...PERFORMED, status: 'REPORTED', updated_at: 'v2', reports: [reportOf({ validated_at: null, findings: null, conclusion: 'Normal' })] }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    expect(await screen.findByText('Brouillon enregistré.')).toBeInTheDocument()
    expect(screen.queryByText('Réseau')).not.toBeInTheDocument()
  })

  it('correction publiée mais réponse perdue : le formulaire se ferme, sans fausse alerte', async () => {
    loginAs(RADIO)
    order(itemOf({ ...PERFORMED, status: 'VALIDATED', reports: [reportOf()] }))
    service.correctReport.mockRejectedValue(new ServiceError('Réseau', null))
    renderAt('/radiologie/demandes/io1')
    await userEvent.click(await screen.findByRole('button', { name: 'Corriger le compte rendu' }))
    await userEvent.type(screen.getByLabelText('Conclusion'), ' (moi)')
    await userEvent.type(screen.getByLabelText('Motif de la correction'), 'Oubli')
    await userEvent.click(screen.getByRole('button', { name: 'Valider la correction' }))
    order(itemOf({ ...PERFORMED, status: 'VALIDATED', version: 2, updated_at: 'v9',
      reports: [reportOf(), reportOf({ id: 'r2', version: 2, conclusion: 'Thorax normal (moi)', correction_reason: 'Oubli' })] }))
    await userEvent.click(screen.getByRole('button', { name: 'Oui, valider' }))
    await waitFor(() => expect(screen.queryByLabelText('Conclusion')).not.toBeInTheDocument())
    expect(screen.getByText('Thorax normal (moi)')).toBeInTheDocument()
    expect(screen.queryByText(/modifié sur un autre poste/)).not.toBeInTheDocument()
  })

  it('quitter la page avec un texte non enregistré demande confirmation', async () => {
    loginAs(RADIO)
    order(itemOf(PERFORMED))
    const router = renderAt('/radiologie/demandes/io1?retour=%2Fradiologie')
    await userEvent.type(await screen.findByLabelText('Conclusion'), 'Mon texte')
    await userEvent.click(screen.getByRole('link', { name: 'Retour' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Rester et enregistrer' }))
    expect(screen.getByLabelText('Conclusion')).toHaveValue('Mon texte')
    await userEvent.click(screen.getByRole('link', { name: 'Retour' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Quitter sans enregistrer' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/radiologie'))
  })

  it('résultats du modèle normal et conclusion différente : avertissement', async () => {
    loginAs(RADIO)
    const base = itemOf(PERFORMED)
    order({ ...base, exam: { ...base.exam, report_findings: 'Os normaux.' } })
    renderAt('/radiologie/demandes/io1')
    await userEvent.click(await screen.findByRole('button', { name: 'Partir du modèle (examen normal)' }))
    await userEvent.type(screen.getByLabelText('Conclusion'), ' Fracture')
    await userEvent.click(screen.getByRole('button', { name: 'Valider le compte rendu' }))
    expect(screen.getByText(/encore ceux du modèle normal/)).toBeInTheDocument()
  })

  it('correction : motif obligatoire', async () => {
    loginAs(RADIO)
    order(itemOf({ ...PERFORMED, status: 'VALIDATED', reports: [reportOf()] }))
    renderAt('/radiologie/demandes/io1')
    await userEvent.click(await screen.findByRole('button', { name: 'Corriger le compte rendu' }))
    await userEvent.type(screen.getByLabelText('Conclusion'), ' sauf côte')
    await userEvent.click(screen.getByRole('button', { name: 'Valider la correction' }))
    expect(screen.getByRole('alert')).toHaveTextContent('motif de la correction')
    await userEvent.type(screen.getByLabelText('Motif de la correction'), 'Oubli')
    await userEvent.click(screen.getByRole('button', { name: 'Valider la correction' }))
    await userEvent.click(screen.getByRole('button', { name: 'Oui, valider' }))
    await waitFor(() => expect(service.correctReport.mock.calls[0]?.[0]).toMatchObject({ conclusion: 'Thorax normal sauf côte', reason: 'Oubli', expectedUpdatedAt: 'v1' }))
  })

  it('examen refait après validation : l’ancien compte rendu est ANNULÉ, pour le médecin aussi', async () => {
    loginAs(MEDECIN)
    order(itemOf({ version: 2, performances: [{ ...PERFORMED.performances[0] as object, status: 'REJECTED', reject_reason: 'Mauvais patient', rejected_at: '2026-12-23T11:00:00Z' } as never],
      reports: [reportOf()] }))
    renderAt('/radiologie/demandes/io1')
    expect(await screen.findByText(/Le compte rendu précédent est ANNULÉ/)).toBeInTheDocument()
    expect(screen.getByText(/^ANNULÉ : l’examen a été noté/)).toBeInTheDocument()
  })
})

describe('catalogue de la radiologie', () => {
  it('le radiologue modifie un modèle, sans changer l’acte ; le manipulateur n’y entre pas', async () => {
    loginAs(RADIO)
    service.listCatalogExams.mockResolvedValue([{ id: 'e-tho', code: 'THORAX', name: 'Radiographie du thorax', modality: 'XRAY', requires_side: false,
      uses_contrast: false, preparation: null, report_technique: null, report_findings: 'Poumons clairs', report_conclusion: null, display_order: 1,
      is_active: true, updated_at: 'v1', service_catalog_id: 's1', service: { code: 'RAD-THORAX', unit_price: 8000, tax_rate: 0, is_active: true } } as never])
    service.listImagingServices.mockResolvedValue([{ id: 's1', code: 'RAD-THORAX', name: 'Thorax', unit_price: 8000, tax_rate: 0, is_active: true, used_by_exam_id: 'e-tho' }])
    service.saveExam.mockResolvedValue({ id: 'e-tho' })
    renderAt('/radiologie/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: 'Radiographie du thorax' }))
    expect(screen.getByLabelText(/Acte du catalogue des prix/)).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Modèle : conclusion'), 'Normal')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer l’examen' }))
    expect(await screen.findByText('Examen enregistré.')).toBeInTheDocument()
    expect(service.saveExam.mock.calls[0][0]).toMatchObject({ id: 'e-tho', serviceCatalogId: 's1', conclusion: 'Normal', expectedUpdatedAt: 'v1' })
  })

  it('le manipulateur n’ouvre pas le catalogue', async () => {
    loginAs(MANIP)
    renderAt('/radiologie/catalogue')
    expect(await screen.findByText(/accès au catalogue de la radiologie/)).toBeInTheDocument()
    expect(service.listCatalogExams).not.toHaveBeenCalled()
  })
})

describe('lecture par le médecin', () => {
  const VALIDATED = { ...PERFORMED, status: 'VALIDATED' as const, reports: [reportOf()] }

  function open(over: Partial<ImagingOrderDetail>, user = MEDECIN, path = '/radiologie/demandes/io1') {
    loginAs(user)
    service.getOrder.mockResolvedValue({ ...ORDER, ...over })
    service.getOrderBilling.mockResolvedValue({ status: 'PAID' } as never)
    return renderAt(path)
  }

  it('accueil du médecin : ses comptes rendus à voir, puis ceux de la clinique', async () => {
    loginAs(MEDECIN)
    service.listToRead.mockResolvedValue({ truncated: false, rows: [{
      id: 'io1', order_number: 'RAD-2026-000001', priority: 'ROUTINE', requested_at: '2026-12-23T08:00:00Z', prescriber_name: 'Dr Mensah',
      patient: { id: 'p1', last_name: 'DOSSOU', first_name: 'Aïcha', patient_number: 'PAT-2026-000002' },
      validated: [{ label: 'Radiographie du thorax', critical: true, corrected: true }], not_done: [], retracted: ['Radiographie du genou, côté gauche'], pending_count: 1,
    }] })
    renderAt('/radiologie')
    expect(await screen.findByText('Résultat grave')).toBeInTheDocument()
    expect(screen.getByText('Compte rendu ANNULÉ : Radiographie du genou, côté gauche')).toBeInTheDocument()
    expect(service.listToRead).toHaveBeenCalledWith('f1', 'u-med')
    await userEvent.click(screen.getByRole('button', { name: 'Toute la clinique' }))
    await waitFor(() => expect(service.listToRead).toHaveBeenCalledWith('f1', null))
  })

  it('« J’ai vu » envoie exactement ce qui est lu, annulé compris', async () => {
    service.markSeen.mockResolvedValue()
    open({ items: [itemOf(VALIDATED), itemOf({ id: 'i2' }), itemOf({ id: 'i3', version: 2 })] })
    expect(await screen.findByText(/Un compte rendu a été ANNULÉ/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'J’ai vu les comptes rendus' }))
    await waitFor(() => expect(service.markSeen).toHaveBeenCalled())
    expect(service.markSeen.mock.calls[0][0]).toEqual({ orderId: 'io1',
      seen: [{ id: 'i1', status: 'VALIDATED', version: 1, files: [] }, { id: 'i3', status: 'PENDING', version: 2, files: [] }] })
  })

  it('un autre médecin confirme avant ; la radiologie ne peut pas marquer « vu »', async () => {
    open({ prescriber_id: 'u-autre', prescriber_name: 'Dr Sossa', items: [itemOf(VALIDATED)] })
    await userEvent.click(await screen.findByRole('button', { name: 'J’ai vu les comptes rendus' }))
    expect(service.markSeen).not.toHaveBeenCalled()
    expect(screen.getByText(/pas le prescripteur \(Dr Sossa\)/)).toBeInTheDocument()
  })

  it('compte rendu changé pendant la lecture : relire avant « J’ai vu »', async () => {
    service.markSeen.mockRejectedValueOnce(new ServiceError('Relisez la demande.', '40001'))
    open({ items: [itemOf(VALIDATED)] })
    const button = await screen.findByRole('button', { name: 'J’ai vu les comptes rendus' })
    service.getOrder.mockResolvedValue({ ...ORDER, items: [itemOf({ ...VALIDATED, version: 2, reports: [reportOf(), reportOf({ id: 'r2', version: 2, conclusion: 'Fracture' })] })] })
    await userEvent.click(button)
    expect(await screen.findByText(/relisez les examens ci-dessus/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'J’ai relu' }))
    expect(screen.getByText(/nouvelle version d’un compte rendu/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'J’ai vu les comptes rendus' })).toBeInTheDocument()
  })

  it('ordonnance extérieure corrigée : prévenir le patient et son médecin', async () => {
    open({ prescriber_id: null, external_contact: '01 90 00 00 00', items: [itemOf({ ...VALIDATED, version: 2, reports: [reportOf({ version: 2 })] })] }, MANIP)
    expect(await screen.findByText(/prévenez le patient et son médecin \(01 90 00 00 00\)/)).toBeInTheDocument()
  })

  it('imprimer relit d’abord : un compte rendu annulé entre-temps ne sort pas', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    open({ items: [itemOf(VALIDATED)] }, MEDECIN, '/radiologie/demandes/io1/compte-rendu')
    const button = await screen.findByRole('button', { name: 'Imprimer' })
    print.mockImplementation(() => { expect(screen.queryByText('Thorax normal')).not.toBeInTheDocument() })
    service.getOrder.mockResolvedValue({ ...ORDER, items: [itemOf({ version: 2 })] })
    await userEvent.click(button)
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
    service.getOrder.mockRejectedValue(new ServiceError('Réseau', '22023'))
    await userEvent.click(await screen.findByRole('button', { name: 'Imprimer' }))
    expect(await screen.findByText(/Impossible de relire/, {}, { timeout: 4000 })).toBeInTheDocument()
    expect(print).toHaveBeenCalledTimes(1)
    print.mockRestore()
  })

  it('rien à lire : ni bouton « vu », ni impression', async () => {
    open({})
    await screen.findByText('Examens demandés')
    expect(screen.queryByRole('button', { name: /J’ai vu/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Imprimer le compte rendu' })).not.toBeInTheDocument()
  })

  it('impression : validé en vigueur seulement, l’annulé est signalé sans son texte', async () => {
    const cancelled = itemOf({ id: 'i2', exam_name: 'Radiographie du genou', version: 2,
      performances: [{ ...PERFORMED.performances[0] as object, id: 'pf2', status: 'REJECTED' } as never],
      reports: [reportOf({ id: 'r9', performance_id: 'pf2', conclusion: 'Ancien texte' })] })
    open({ items: [itemOf(VALIDATED), cancelled] }, MEDECIN, '/radiologie/demandes/io1/compte-rendu')
    expect(await screen.findByText('Thorax normal')).toBeInTheDocument()
    expect(screen.getByText(/est ANNULÉ/)).toBeInTheDocument()
    expect(screen.getByText(/COMPTE RENDU PARTIEL/)).toBeInTheDocument()
    expect(screen.queryByText('Ancien texte')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Imprimer' })).toBeInTheDocument()
  })
})

describe('images jointes', () => {
  const jpg = (name = 'thorax.jpg') => new File(['x'], name, { type: 'image/jpeg' })
  function open(over: object, user = RADIO, path = '/radiologie/demandes/io1') {
    loginAs(user)
    service.getOrder.mockResolvedValue({ ...ORDER, status: 'IN_PROGRESS', ...over } as ImagingOrderDetail)
    return renderAt(path)
  }

  it('type, taille : refus avant l’envoi', () => {
    expect(fileProblem({ name: 'a.JPG', type: '', size: 5 })).toBeNull()
    expect(fileProblem({ name: 'a.dcm', type: '', size: 5 })).toMatch(/pas accepté/)
    expect(fileProblem({ name: 'a.jpg', type: 'text/html', size: 5 })).toMatch(/pas accepté/)
    expect(fileProblem({ name: 'a.pdf', type: 'application/pdf', size: 0 })).toBe('fichier vide')
    expect(fileProblem({ name: 'a.pdf', type: 'application/pdf', size: 20 * 1024 * 1024 + 1 })).toMatch(/20 Mo/)
  })

  it('le radiologue choisit, vérifie le patient, joint ; après un échec, le nouvel essai garde le même chemin', async () => {
    open({ items: [itemOf(PERFORMED)] })
    await screen.findByRole('button', { name: 'Joindre des images ou un PDF' })
    await userEvent.upload(screen.getByLabelText('Fichiers à joindre'), [jpg('face.jpg'), jpg('profil.jpg')])
    expect(screen.getByText(/Vérifiez que ces fichiers sont bien de : .*DOSSOU/)).toBeInTheDocument()
    expect(service.attachFile).not.toHaveBeenCalled()
    service.attachFile.mockResolvedValueOnce().mockRejectedValueOnce(new ServiceError('Le fichier n’est pas parti.')).mockResolvedValueOnce()
    await userEvent.click(screen.getByRole('button', { name: 'Joindre au dossier du patient' }))
    expect(await screen.findByText('Le fichier n’est pas parti.')).toBeInTheDocument()
    expect(screen.queryByText('face.jpg')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Joindre au dossier du patient' }))
    await waitFor(() => expect(screen.queryByText('profil.jpg')).not.toBeInTheDocument())
    const calls = service.attachFile.mock.calls.map(([c]) => c)
    expect(calls).toHaveLength(3)
    expect(calls[0]).toMatchObject({ itemId: 'i1', mime: 'image/jpeg' })
    expect(calls[0].path).toMatch(/^pf1\/[0-9a-f-]{36}\.jpg$/)
    expect(calls[2].path).toBe(calls[1].path)
  })

  it('fichiers choisis mais pas joints : quitter demande confirmation', async () => {
    const router = open({ items: [itemOf(PERFORMED)] }, RADIO, '/radiologie/demandes/io1?retour=%2Fradiologie')
    await screen.findByRole('button', { name: 'Joindre des images ou un PDF' })
    await userEvent.upload(screen.getByLabelText('Fichiers à joindre'), jpg())
    await userEvent.click(screen.getByRole('link', { name: 'Retour' }))
    expect(await screen.findByText(/pas encore tous joints au dossier/)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/radiologie/demandes/io1')
  })

  it('le médecin ouvre l’image, sans pouvoir joindre ni retirer ; un fichier retiré garde son motif', async () => {
    const create = vi.fn(() => 'blob:x')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }))
    service.downloadFile.mockResolvedValue(new Blob(['x']))
    service.markSeen.mockResolvedValue()
    open({ items: [itemOf({ ...PERFORMED, status: 'VALIDATED', reports: [reportOf()], files: [
      fileOf(), fileOf({ id: 'f-2', file_name: 'faux.jpg', status: 'WITHDRAWN', withdrawn_at: '2026-12-24T10:00:00Z', withdraw_reason: 'Autre patient' })] })] }, MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Voir thorax.jpg' }))
    expect(await screen.findByRole('img', { name: 'thorax.jpg' })).toHaveAttribute('src', 'blob:x')
    expect(screen.getByRole('dialog')).toHaveTextContent(/DOSSOU.*Radiographie du thorax/)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText(/Fichier retiré.*Autre patient/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Retirer/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Joindre/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'J’ai vu les comptes rendus' }))
    await waitFor(() => expect(service.markSeen).toHaveBeenCalled())
    expect(service.markSeen.mock.calls[0][0].seen).toEqual([{ id: 'i1', status: 'VALIDATED', version: 1, files: ['f-1'] }])
  })

  it('retirer demande un motif', async () => {
    service.withdrawFile.mockResolvedValue()
    open({ items: [itemOf({ ...PERFORMED, files: [fileOf()] })] })
    await userEvent.click(await screen.findByRole('button', { name: 'Retirer thorax.jpg' }))
    await userEvent.click(screen.getByRole('button', { name: 'Retirer le fichier' }))
    expect(service.withdrawFile).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('Pourquoi ce fichier est retiré'), 'Autre patient')
    await userEvent.click(screen.getByRole('button', { name: 'Retirer le fichier' }))
    await waitFor(() => expect(service.withdrawFile).toHaveBeenCalled())
    expect(service.withdrawFile.mock.calls[0][0]).toEqual({ fileId: 'f-1', reason: 'Autre patient' })
  })

  it('valider en oubliant des fichiers choisis : rappel dans la confirmation', async () => {
    open({ items: [itemOf({ ...PERFORMED, status: 'REPORTED', reports: [reportOf({ validated_at: null })] })] })
    await screen.findByRole('button', { name: 'Joindre des images ou un PDF' })
    await userEvent.upload(screen.getByLabelText('Fichiers à joindre'), jpg())
    await userEvent.click(screen.getByRole('button', { name: 'Valider le compte rendu' }))
    expect(await screen.findByText(/1 fichier choisi n’est pas encore joint/)).toBeInTheDocument()
  })

  it('page quittée pendant l’envoi : les fichiers suivants ne partent pas', async () => {
    let done = () => {}
    service.attachFile.mockImplementationOnce(() => new Promise((resolve) => { done = () => resolve() }))
    open({ items: [itemOf(PERFORMED)] }, RADIO, '/radiologie/demandes/io1?retour=%2Fradiologie')
    await screen.findByRole('button', { name: 'Joindre des images ou un PDF' })
    await userEvent.upload(screen.getByLabelText('Fichiers à joindre'), [jpg('a.jpg'), jpg('b.jpg')])
    await userEvent.click(screen.getByRole('button', { name: 'Joindre au dossier du patient' }))
    await userEvent.click(screen.getByRole('link', { name: 'Retour' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Quitter sans joindre' }))
    await waitFor(() => expect(screen.queryByText('a.jpg')).not.toBeInTheDocument())
    expect(service.attachFile.mock.calls[0][0].signal.aborted).toBe(true)
    done()
    await new Promise((r) => setTimeout(r, 20))
    expect(service.attachFile).toHaveBeenCalledTimes(1)
  })

  it('image ajoutée après la validation : le médecin en est averti', async () => {
    open({ items: [itemOf({ ...PERFORMED, status: 'VALIDATED', reports: [reportOf()], files: [fileOf()] })] }, MEDECIN)
    expect(await screen.findByText(/ajouté après le compte rendu/)).toBeInTheDocument()
  })

  it('dossier du patient : conclusion et image ; examen annulé puis non réalisé, sans faire attendre un résultat', async () => {
    loginAs(MEDECIN)
    service.listForPatient.mockResolvedValue([{ ...ORDER, status: 'COMPLETED', items: [
      itemOf({ ...PERFORMED, status: 'VALIDATED', conclusion: 'Thorax normal', files: [fileOf()] }),
      itemOf({ id: 'i2', exam_name: 'Radiographie du genou', status: 'NOT_DONE', version: 2, not_done_reason: 'Panne' })] } as never])
    render(<QueryClientProvider client={new QueryClient()}><AuthProvider><MemoryRouter>
      <ImagingOrdersCard patientId="p1" deceased={false} /></MemoryRouter></AuthProvider></QueryClientProvider>)
    expect(await screen.findByText('Thorax normal')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Voir thorax.jpg' })).toBeInTheDocument()
    expect(screen.getByText(/ANNULÉ/)).toBeInTheDocument()
    expect(screen.queryByText(/attendre le nouveau/)).not.toBeInTheDocument()
    expect(screen.getByText(/non réalisé \(Panne\)/)).toBeInTheDocument()
  })
})
