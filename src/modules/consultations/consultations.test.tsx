import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { NO_CARE } from '@/modules/hospitalization/components/careDisplay'
import * as pharmacyService from '@/modules/pharmacy/services/pharmacyService'
import * as patientService from '@/modules/patients/services/patientService'
import type { Patient } from '@/modules/patients/types'
import * as vitalsService from '@/modules/vitals/services/vitalsService'
import * as queueService from '@/modules/queue/services/queueService'
import { fromDetail, toPayload } from './components/consultationForm'
import * as referenceService from '@/core/references/referenceService'
import * as consultationService from './services/consultationService'
import * as careSheetService from './services/careSheetService'
import * as reviewService from './services/reviewService'
import { newCare, newDiagnosis, newItem, type CareBoardRow, type Consultation, type ConsultationDetail, type PastPrescription } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
})
vi.mock('@/modules/vitals/services/vitalsService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/vitals/services/vitalsService')>()
  return { ...original, listForPatient: vi.fn().mockResolvedValue([]), recordVitalSigns: vi.fn(), correctVitalSigns: vi.fn() }
})
vi.mock('@/modules/queue/services/queueService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/queue/services/queueService')>()
  return { ...original, ticketAction: vi.fn(), subscribeToTickets: vi.fn(() => () => {}),
           listQueues: vi.fn().mockResolvedValue([]), getBoard: vi.fn().mockResolvedValue([]) }
})
vi.mock('@/modules/hospitalization/services/hospitalizationService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/hospitalization/services/hospitalizationService')>()
  return { ...original, listForPatient: vi.fn().mockResolvedValue([]) }
})
vi.mock('@/modules/pharmacy/services/pharmacyService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/pharmacy/services/pharmacyService')>()
  return { ...original, getAvailability: vi.fn().mockResolvedValue([]) }
})
vi.mock('./services/careSheetService', () => ({
  listBoard: vi.fn(), listPatientCares: vi.fn(), listUnlinked: vi.fn().mockResolvedValue([]), recordSession: vi.fn(),
  markSessionError: vi.fn(), stopCare: vi.fn(),
}))
vi.mock('@/core/references/referenceService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/references/referenceService')>()), searchDiagnoses: vi.fn(), searchMedicines: vi.fn(),
}))
vi.mock('./services/consultationService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/consultationService')>()
  return {
    ...original,
    startConsultation: vi.fn(),
    getConsultation: vi.fn(),
    listToday: vi.fn(),
    listDiagnoses: vi.fn(),
    listMedications: vi.fn(),
    checkPrescription: vi.fn(),
    listPastPrescriptions: vi.fn(),
    saveDraft: vi.fn(),
    signConsultation: vi.fn(),
    takeOver: vi.fn(),
    abandonConsultation: vi.fn(),
    findByEncounter: vi.fn(),
    listForPatient: vi.fn(),
    addAddendum: vi.fn(),
  }
})
vi.mock('./services/reviewService', () => ({
  isReviewEnabled: vi.fn().mockResolvedValue(false), getReviewState: vi.fn(), requestReview: vi.fn(), decideRemark: vi.fn(),
}))

const auth = vi.mocked(authService)
const patients = vi.mocked(patientService)
const queue = vi.mocked(queueService)
const service = vi.mocked(consultationService)
const references = vi.mocked(referenceService)

const sheet = vi.mocked(careSheetService)
const vitals = vi.mocked(vitalsService)

const MEDECIN: UserContext = {
  userId: 'u-med',
  displayName: 'Dr Mensah Généraliste',
  roleLabels: ['Médecin généraliste'],
  facilityId: 'f1',
  facilityName: 'Clinique Sainte Léonie — Cotonou',
  permissions: ['patient.view', 'queue.view', 'queue.call', 'vitals.view', 'consultation.view', 'consultation.create',
                'consultation.sign'],
}
const CHIRURGIEN: UserContext = { ...MEDECIN, userId: 'u-chir', displayName: 'Dr Chirurgien' }
const ANESTHESISTE: UserContext = { ...MEDECIN, userId: 'u-anes', permissions: ['patient.view', 'consultation.view'] }

const PATIENT = {
  id: 'p1', organization_id: 'o1', facility_id: 'f1', patient_number: 'PAT-2026-000002', last_name: 'DOSSOU',
  first_name: 'Jean-Marc', middle_name: null, gender: 'M', birth_date: '1985-01-01', birth_date_is_estimated: true,
  birth_place: null, national_id: null, nationality: null, marital_status: null, occupation: null, phone: null, email: null,
  address: null, blood_group: null, photo_path: null, status: 'ACTIVE', search_text: '', created_at: '2026-12-13T07:00:00Z',
  created_by: null, updated_at: '2026-12-13T07:00:00Z', updated_by: null,
} as Patient


// Précision à la microseconde : la chaîne doit revenir telle quelle à la base.
const VERSION = '2026-12-13T09:00:00.123456+00:00'

const CONSULTATION = {
  id: 'c1', organization_id: 'o1', facility_id: 'f1', patient_id: 'p1', encounter_id: 'e1',
  consultation_number: 'CON-2026-000001', doctor_id: 'u-med', consultation_date: '2026-12-13T09:00:00Z',
  reason: 'Fièvre', clinical_notes: null, treatment_plan: null, follow_up_date: null, status: 'DRAFT',
  signed_at: null, signed_by: null, takeover_reason: null, abandoned_at: null, abandoned_by: null, abandon_reason: null, history_of_illness: null, created_at: '', created_by: null, updated_at: VERSION,
  updated_by: null,
} as Consultation

function detail(over: Partial<Consultation> = {}, rest: Partial<Omit<ConsultationDetail, 'addenda'>> & { addenda?: ConsultationDetail['addenda'] } = {}): ConsultationDetail {
  return {
    consultation: { ...CONSULTATION, ...over },
    doctorName: 'Dr Mensah Généraliste',
    signerName: null,
    diagnoses: [],
    prescription: null,
    cares: [],
    safety: null,
    addenda: [],
    ...rest,
  }
}

const DIAGNOSES = [
  { id: 'd-b54', organization_id: 'o1', code: 'B54', name: 'Paludisme, sans précision', description: null,
    classification_system: 'CIM-10', synonyms: null, search_text: null, is_active: true, created_at: '', created_by: null, updated_at: '', updated_by: null },
]
const MEDICATIONS = [
  { id: 'm-al', organization_id: 'o1', code: 'ACT-AL', name: 'Artéméther-luméfantrine', generic_name: 'artéméther',
    form: 'comprimé', strength: '20/120 mg', atc_code: null, ingredients: [], source: null, search_text: null, requires_prescription: true, is_active: true, created_at: '',
    created_by: null, updated_at: '', updated_by: null },
]


const SIGNED_DETAIL = (): ConsultationDetail => detail(
  { status: 'SIGNED', signed_at: '2026-12-13T09:30:00Z', signed_by: 'u-med', follow_up_date: '2026-12-20' },
  {
    signerName: 'Dr Mensah Généraliste',
    diagnoses: [{ id: 'x', diagnosis_id: 'd-b54', free_text: null, diagnosis_type: 'PRIMARY',
                  diagnosis: { code: 'B54', name: 'Paludisme, sans précision' } } as never],
    prescription: {
      id: 'rx1', organization_id: 'o1', facility_id: 'f1', patient_id: 'p1', consultation_id: 'c1', prescriber_id: 'u-med',
      prescription_number: 'ORD-2026-000001', prescription_date: '2026-12-13T09:30:00Z', instructions: 'Boire beaucoup',
      status: 'SIGNED', created_at: '', created_by: null, updated_at: '', updated_by: null,
      items: [{ id: 'i1', organization_id: 'o1', facility_id: 'f1', prescription_id: 'rx1', line_number: 1,
                medication_id: 'm-al', free_text: null, dosage: '4 comprimés', frequency: '2 fois par jour', route: null,
                duration: '3 jours', quantity: null, instructions: null, created_at: '', created_by: null, updated_at: '',
                updated_by: null,
                medication: { code: 'ACT-AL', name: 'Artéméther + luméfantrine 20/120 mg, comprimé', form: 'comprimé', strength: '20/120 mg' } }],
    },
    addenda: [{ id: 'a1', organization_id: 'o1', facility_id: 'f1', consultation_id: 'c1', author_id: 'u-med',
                content: 'Goutte épaisse positive.', created_at: '2026-12-13T11:00:00Z', created_by: null, updated_at: '',
                updated_by: null, author_name: 'Dr Mensah Généraliste' }],
  },
)

function loginAs(user: UserContext) {
  auth.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: user.userId } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue(user)
}

/** Cherche dans un référentiel et choisit une ligne. */
async function pick(field: HTMLElement, text: string, option: RegExp) {
  await userEvent.type(field, text)
  await userEvent.click(await screen.findByRole('option', { name: option }))
}

/** Déplie une section du formulaire. */
async function unfold(title: string) {
  await userEvent.click(await screen.findByRole('button', { name: new RegExp(`^${title}`), expanded: false }))
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  patients.getPatient.mockResolvedValue({ patient: PATIENT, contact: null })
  references.searchDiagnoses.mockResolvedValue(DIAGNOSES)
  references.searchMedicines.mockResolvedValue(MEDICATIONS.map((m) => ({ id: m.id, label: m.name, row: m, note: null })))
  service.checkPrescription.mockResolvedValue({ alerts: [], fingerprint: 'f0' })
  service.listPastPrescriptions.mockResolvedValue([])
  service.getConsultation.mockResolvedValue(detail())
})

describe('saisie → données envoyées', () => {
  it('ignore les lignes vides et distingue liste et texte libre', () => {
    const payload = toPayload({
      reason: ' Fièvre ', historyOfIllness: '', cares: [newCare()], clinicalNotes: '', treatmentPlan: '', followUpDate: '',
      primary: { ...newDiagnosis(), diagnosisId: 'd-b54' },
      secondary: [{ ...newDiagnosis(), freeText: 'Suspicion de typhoïde' }, newDiagnosis()],
      items: [{ ...newItem(), medicationId: 'm-al', dosage: '4 cp' }, newItem(),
              { ...newItem(), freeText: 'Sirop' }],
      prescriptionInstructions: '',
    })
    expect(payload).toEqual({
      reason: 'Fièvre', historyOfIllness: null, clinicalNotes: null, treatmentPlan: null, followUpDate: null,
      diagnoses: [
        { diagnosis_id: 'd-b54', diagnosis_type: 'PRIMARY' },
        { free_text: 'Suspicion de typhoïde', diagnosis_type: 'SECONDARY' },
      ],
      items: [{ medication_id: 'm-al', dosage: '4 cp' }, { free_text: 'Sirop' }],
      cares: [],
      prescriptionInstructions: null,
    })
  })

  it('n’envoie pas de consignes d’ordonnance sans médicament', () => {
    const values = fromDetail(detail())
    expect(toPayload({ ...values, prescriptionInstructions: 'À jeun' }).prescriptionInstructions).toBeNull()
    // Ligne laissée vide mais consignes visibles : envoyées, la base explique le refus.
    expect(toPayload({ ...values, items: [newItem()], prescriptionInstructions: 'À jeun' }).prescriptionInstructions).toBe('À jeun')
  })

  it('relit une consultation enregistrée', () => {
    const values = fromDetail(detail({}, {
      diagnoses: [{ id: 'x', diagnosis_id: null, free_text: 'Toux', diagnosis_type: 'PRIMARY', diagnosis: null } as never],
    }))
    expect(values.primary).toMatchObject({ diagnosisId: '', freeText: 'Toux' })
    expect(toPayload(values).diagnoses).toEqual([{ free_text: 'Toux', diagnosis_type: 'PRIMARY' }])
  })
})

describe('consultation', () => {
  it('depuis la file : ouvre le brouillon puis affiche le formulaire', async () => {
    loginAs(MEDECIN)
    service.startConsultation.mockResolvedValue(CONSULTATION)
    const router = renderAt('/consultations/nouvelle?ticket=t1&venue=e1')
    expect(await screen.findByLabelText('Motif de consultation')).toHaveValue('Fièvre')
    expect(service.startConsultation).toHaveBeenCalledWith('t1')
    expect(router.state.location.pathname).toBe('/consultations/c1')
    expect(router.state.location.search).toBe('?ticket=t1')
  })

  it('brouillon d’un confrère : propose de voir la consultation pour la reprendre', async () => {
    loginAs(CHIRURGIEN)
    service.startConsultation.mockRejectedValue(new ServiceError(
      'Cette consultation est en cours de rédaction par Dr Mensah Généraliste. Reprenez-la si ce médecin est absent.', '22023'))
    service.findByEncounter.mockResolvedValue({ id: 'c1', status: 'DRAFT' })
    renderAt('/consultations/nouvelle?ticket=t1&venue=e1')
    expect(await screen.findByRole('alert')).toHaveTextContent('en cours de rédaction par Dr Mensah')
    await userEvent.click(await screen.findByRole('link', { name: 'Voir la consultation' }))
    expect(await screen.findByText(/Si ce médecin est absent/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Pourquoi reprenez-vous cette consultation ?'), 'Appelé au bloc')
    service.takeOver.mockResolvedValue({ ...CONSULTATION, doctor_id: 'u-chir' })
    await userEvent.click(screen.getByRole('button', { name: 'Reprendre la consultation' }))
    expect(service.takeOver).toHaveBeenCalledWith('c1', 'Appelé au bloc')
  })

  it('enregistre le brouillon en renvoyant la version reçue telle quelle', async () => {
    loginAs(MEDECIN)
    service.saveDraft.mockResolvedValue({ ...CONSULTATION, updated_at: '2026-12-13T09:05:00.654321+00:00' })
    renderAt('/consultations/c1')
    await pick(await screen.findByLabelText('Diagnostic principal'), 'palu', /B54/)
    await unfold('Ordonnance')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un médicament' }))
    await pick(screen.getByLabelText('Médicament 1'), 'artém', /Artéméther/)
    await userEvent.type(screen.getByLabelText('Dose 1'), '4 comprimés')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    await waitFor(() => expect(service.saveDraft).toHaveBeenCalledTimes(1))
    const [id, version, payload] = service.saveDraft.mock.calls[0]
    expect([id, version]).toEqual(['c1', VERSION])
    expect(payload.diagnoses).toEqual([{ diagnosis_id: 'd-b54', diagnosis_type: 'PRIMARY' }])
    expect(payload.items).toEqual([{ medication_id: 'm-al', dosage: '4 comprimés' }])
    expect(await screen.findByRole('status')).toHaveTextContent('Brouillon enregistré')
    expect(screen.getByLabelText('Motif de consultation')).toBeEnabled()
    // L'enregistrement suivant part de la nouvelle version.
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    await waitFor(() => expect(service.saveDraft).toHaveBeenCalledTimes(2))
    expect(service.saveDraft.mock.calls[1][1]).toBe('2026-12-13T09:05:00.654321+00:00')
  })

  it('fige la saisie pendant l’enregistrement', async () => {
    loginAs(MEDECIN)
    let resolve: (c: Consultation) => void = () => {}
    service.saveDraft.mockReturnValue(new Promise((r) => { resolve = r }))
    renderAt('/consultations/c1')
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer le brouillon' }))
    expect(screen.getByLabelText('Motif de consultation')).toBeDisabled()
    resolve(CONSULTATION)
    await waitFor(() => expect(screen.getByLabelText('Motif de consultation')).toBeEnabled())
  })

  it('signe après confirmation, termine le passage et revient à la file', async () => {
    loginAs(MEDECIN)
    const saved = { ...CONSULTATION, updated_at: '2026-12-13T09:06:00.000001+00:00' }
    service.saveDraft.mockResolvedValue(saved)
    service.signConsultation.mockResolvedValue({ ...saved, status: 'SIGNED' })
    const router = renderAt('/consultations/c1?ticket=t1')
    await userEvent.click(await screen.findByRole('button', { name: 'Signer' }))
    expect(service.signConsultation).not.toHaveBeenCalled()
    expect(screen.getByText(/ne pourront plus être modifiées/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer : signer et terminer le passage' }))
    await waitFor(() => expect(service.signConsultation).toHaveBeenCalledWith('c1', saved.updated_at, 't1', undefined))
    await waitFor(() => expect(router.state.location.pathname).toBe('/file-attente'))
  })

  it('garde la saisie si la base refuse, et propose de signer sans terminer le passage', async () => {
    loginAs(MEDECIN)
    service.saveDraft.mockResolvedValue(CONSULTATION)
    service.signConsultation.mockRejectedValueOnce(new ServiceError('Ce patient n’est pas en cours de prise en charge.', '22023'))
    renderAt('/consultations/c1?ticket=t1')
    const notes = await screen.findByLabelText('Examen et observation')
    await userEvent.type(notes, 'T 39 °C')
    await userEvent.click(screen.getByRole('button', { name: 'Signer' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer : signer et terminer le passage' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('pas en cours de prise en charge')
    expect(screen.getByLabelText('Examen et observation')).toHaveValue('T 39 °C')
    service.signConsultation.mockResolvedValueOnce({ ...CONSULTATION, status: 'SIGNED' })
    await userEvent.click(screen.getByRole('button', { name: 'Signer sans terminer le passage' }))
    await userEvent.click(screen.getByRole('button', { name: 'Signer' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer la signature' }))
    await waitFor(() => expect(service.signConsultation).toHaveBeenLastCalledWith('c1', VERSION, undefined, undefined))
  })

  it('conflit de version : propose de recharger', async () => {
    loginAs(MEDECIN)
    service.saveDraft.mockRejectedValue(new ServiceError('Cette consultation a été modifiée entre-temps (autre onglet ou autre poste). Rechargez-la.', '40001'))
    renderAt('/consultations/c1')
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer le brouillon' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('modifiée entre-temps')
    service.getConsultation.mockResolvedValue(detail({ reason: 'Toux', updated_at: '2026-12-13T10:00:00.5+00:00' }))
    await userEvent.click(screen.getByRole('button', { name: 'Recharger la consultation' }))
    await waitFor(() => expect(screen.getByLabelText('Motif de consultation')).toHaveValue('Toux'))
  })

  it('relecture par l’IA : enregistre d’abord la saisie, puis fait relire cette version', async () => {
    loginAs(MEDECIN)
    const review = vi.mocked(reviewService)
    review.isReviewEnabled.mockResolvedValueOnce(true)
    review.getReviewState.mockResolvedValue({ last: null, pending: false })
    review.requestReview.mockResolvedValue()
    renderAt('/consultations/c1')
    const button = await screen.findByRole('button', { name: 'Relire avec l’IA' })
    await userEvent.click(button)
    await waitFor(() => expect(review.requestReview).toHaveBeenCalledExactlyOnceWith('c1', VERSION))
    expect(service.saveDraft).not.toHaveBeenCalled()

    service.saveDraft.mockResolvedValueOnce({ ...CONSULTATION, updated_at: 'v2' })
    await userEvent.type(screen.getByLabelText('Examen et observation'), 'T 39 °C')
    await userEvent.click(button)
    await waitFor(() => expect(review.requestReview).toHaveBeenLastCalledWith('c1', 'v2'))
    expect(service.saveDraft).toHaveBeenCalledOnce()

    service.saveDraft.mockRejectedValueOnce(new ServiceError('Enregistrement refusé.', '22023'))
    await userEvent.type(screen.getByLabelText('Examen et observation'), ' toux')
    await userEvent.click(button)
    expect(await screen.findByText('Enregistrement refusé.')).toBeInTheDocument()
    expect(review.requestReview).toHaveBeenCalledTimes(2)
  })

  it('consultation signée : lecture seule, et fin du passage depuis la file', async () => {
    loginAs(MEDECIN)
    service.getConsultation.mockResolvedValue(detail(
      { status: 'SIGNED', signed_at: '2026-12-13T09:30:00Z', signed_by: 'u-med' },
      {
        signerName: 'Dr Mensah Généraliste',
        diagnoses: [{ id: 'x', diagnosis_id: 'd-b54', free_text: null, diagnosis_type: 'PRIMARY',
                      diagnosis: { code: 'B54', name: 'Paludisme, sans précision' } } as never],
      },
    ))
    queue.ticketAction.mockResolvedValue({} as never)
    const router = renderAt('/consultations/c1?ticket=t1')
    expect(await screen.findByText('B54 — Paludisme, sans précision')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enregistrer le brouillon' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Terminer le passage' }))
    expect(queue.ticketAction).toHaveBeenCalledWith('complete', 't1')
    await waitFor(() => expect(router.state.location.pathname).toBe('/file-attente'))
  })

  it('l’anesthésiste lit sans pouvoir rédiger ni reprendre', async () => {
    loginAs(ANESTHESISTE)
    renderAt('/consultations/c1')
    expect(await screen.findByText(/Brouillon en cours de rédaction par Dr Mensah/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Motif de consultation')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reprendre la consultation' })).not.toBeInTheDocument()
  })

  it('avenant : affiché, et ajouté par un médecin', async () => {
    loginAs(MEDECIN)
    service.getConsultation.mockResolvedValue(SIGNED_DETAIL())
    service.addAddendum.mockResolvedValue({} as never)
    renderAt('/consultations/c1')
    expect(await screen.findByText('Goutte épaisse positive.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Ajouter un avenant'), 'Traitement bien toléré.')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter l’avenant' }))
    expect(service.addAddendum).toHaveBeenCalledWith('c1', 'Traitement bien toléré.')
    expect(await screen.findByRole('status')).toHaveTextContent('Avenant ajouté.')
    expect(screen.getByLabelText('Ajouter un avenant')).toHaveValue('')
  })

  it('l’anesthésiste ne peut pas ajouter d’avenant', async () => {
    loginAs(ANESTHESISTE)
    service.getConsultation.mockResolvedValue(SIGNED_DETAIL())
    renderAt('/consultations/c1')
    expect(await screen.findByText('Goutte épaisse positive.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Ajouter un avenant')).not.toBeInTheDocument()
  })

  it('ordonnance imprimable : médicaments, posologie, numéro et signataire', async () => {
    loginAs(MEDECIN)
    service.getConsultation.mockResolvedValue(SIGNED_DETAIL())
    renderAt('/consultations/c1')
    await userEvent.click(await screen.findByRole('link', { name: 'Imprimer l’ordonnance' }))
    expect(await screen.findByText('ORD-2026-000001')).toBeInTheDocument()
    expect(screen.getByText('Artéméther + luméfantrine 20/120 mg, comprimé')).toBeInTheDocument()
    expect(screen.getByText('4 comprimés, 2 fois par jour, pendant 3 jours')).toBeInTheDocument()
    expect(screen.getByText('Boire beaucoup')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Imprimer' })).toBeInTheDocument()
  })

  it('pas d’ordonnance imprimable avant la signature', async () => {
    loginAs(MEDECIN)
    renderAt('/consultations/c1/ordonnance')
    expect(await screen.findByText('Cette consultation n’a pas d’ordonnance.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Imprimer' })).not.toBeInTheDocument()
  })

  it('fiche patient : historique des consultations pour les soignants', async () => {
    loginAs(MEDECIN)
    service.listForPatient.mockResolvedValue([
      { id: 'c1', consultation_number: 'CON-2026-000001', consultation_date: '2026-12-13T09:00:00Z', status: 'SIGNED',
        reason: 'Fièvre', abandon_reason: null, doctorName: 'Dr Mensah Généraliste', primaryDiagnosis: 'B54 — Paludisme, sans précision', otherDiagnoses: [] },
      { id: 'c0', consultation_number: 'CON-2026-000000', consultation_date: '2026-12-12T09:00:00Z', status: 'ABANDONED',
        reason: 'Toux', abandon_reason: 'Patient parti', doctorName: 'Dr Mensah Généraliste', primaryDiagnosis: null, otherDiagnoses: [] },
    ])
    renderAt('/patients/p1')
    expect(await screen.findByRole('link', { name: 'CON-2026-000001' })).toHaveAttribute('href', '/consultations/c1')
    expect(screen.getByText('B54 — Paludisme, sans précision')).toBeInTheDocument()
    expect(screen.getByText('abandonnée')).toBeInTheDocument()
    expect(screen.getByText('Motif de l’abandon : Patient parti')).toBeInTheDocument()
  })

  it('ordonnance d’un brouillon : pas encore imprimable', async () => {
    loginAs(MEDECIN)
    const d = SIGNED_DETAIL()
    service.getConsultation.mockResolvedValue({
      ...d,
      consultation: { ...d.consultation, status: 'DRAFT', signed_at: null, signed_by: null },
      prescription: { ...d.prescription!, status: 'DRAFT', prescription_number: null, prescription_date: null },
    })
    renderAt('/consultations/c1/ordonnance')
    expect(await screen.findByText('L’ordonnance sera imprimable une fois la consultation signée.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Imprimer' })).not.toBeInTheDocument()
  })

  it('abandon : motif et suite obligatoires, la saisie est d’abord enregistrée, puis retour à la file', async () => {
    loginAs(MEDECIN)
    const saved = { ...CONSULTATION, updated_at: '2026-12-13T09:07:00.000001+00:00' }
    service.saveDraft.mockResolvedValue(saved)
    service.abandonConsultation.mockResolvedValue({ ...saved, status: 'ABANDONED' })
    const router = renderAt('/consultations/c1?ticket=t1')
    await userEvent.type(await screen.findByLabelText('Examen et observation'), 'Refuse l’examen')
    await userEvent.click(screen.getByRole('button', { name: 'Abandonner' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Abandonner la consultation' }))
    expect(dialog.getByLabelText('Motif de l’abandon')).toHaveFocus()
    await userEvent.click(dialog.getByRole('button', { name: 'Abandonner la consultation' }))
    expect(dialog.getByRole('alert')).toHaveTextContent('Indiquez le motif de l’abandon.')
    await userEvent.type(dialog.getByLabelText('Motif de l’abandon'), ' Patient parti ')
    await userEvent.click(dialog.getByRole('button', { name: 'Abandonner la consultation' }))
    expect(dialog.getByRole('alert')).toHaveTextContent('Indiquez ce que devient le patient.')
    expect(service.abandonConsultation).not.toHaveBeenCalled()
    await userEvent.click(dialog.getByRole('radio', { name: /Il revient dans la file/ }))
    await userEvent.click(dialog.getByRole('button', { name: 'Abandonner la consultation' }))
    await waitFor(() => expect(service.abandonConsultation).toHaveBeenCalledWith('c1', saved.updated_at, 'Patient parti', 'REQUEUE'))
    expect(service.saveDraft.mock.calls[0][2].clinicalNotes).toBe('Refuse l’examen')
    await waitFor(() => expect(router.state.location.pathname).toBe('/file-attente'))
  })

  it('abandon : saisie refusée par la base, on peut abandonner sans elle ; Échap garde la consultation', async () => {
    loginAs(MEDECIN)
    service.saveDraft.mockRejectedValue(new ServiceError('Un seul diagnostic principal.', '22023'))
    service.abandonConsultation.mockResolvedValue({ ...CONSULTATION, status: 'ABANDONED' })
    renderAt('/consultations/c1')
    await userEvent.type(await screen.findByLabelText('Examen et observation'), 'x')
    await userEvent.click(screen.getByRole('button', { name: 'Abandonner' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Abandonner' })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Abandonner' }))
    const dialog = within(screen.getByRole('dialog'))
    await userEvent.type(dialog.getByLabelText('Motif de l’abandon'), 'Parti')
    await userEvent.click(dialog.getByRole('radio', { name: /Il quitte la consultation/ }))
    await userEvent.click(dialog.getByRole('button', { name: 'Abandonner la consultation' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('n’ont pas pu être enregistrées')
    expect(service.abandonConsultation).not.toHaveBeenCalled()
    await userEvent.click(dialog.getByRole('button', { name: 'Abandonner sans ces saisies' }))
    await waitFor(() => expect(service.abandonConsultation).toHaveBeenCalledWith('c1', VERSION, 'Parti', 'END'))
  })

  it('consultation abandonnée : motif visible, plus rien à modifier', async () => {
    loginAs(MEDECIN)
    service.getConsultation.mockResolvedValue(detail({
      status: 'ABANDONED', abandoned_at: '2026-12-13T09:30:00Z', abandoned_by: 'u-med', abandon_reason: 'Patient parti fâché',
    }))
    renderAt('/consultations/c1')
    expect(await screen.findByText('Patient parti fâché')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Consultation abandonnée' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Abandonner' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Ajouter un avenant')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reprendre la consultation' })).not.toBeInTheDocument()
  })

  it('aux urgences : pas de bouton « Abandonner »', async () => {
    loginAs(MEDECIN)
    renderAt('/consultations/c1?urgence=v1')
    expect(await screen.findByRole('button', { name: 'Signer' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Abandonner' })).not.toBeInTheDocument()
  })

  it('fiche patient : pas d’historique des consultations pour l’aide-soignant', async () => {
    loginAs({ ...MEDECIN, userId: 'u-aide', permissions: ['patient.view', 'queue.view', 'vitals.view'] })
    renderAt('/patients/p1')
    expect(await screen.findByText('DOSSOU Jean-Marc')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Consultations' })).not.toBeInTheDocument()
    expect(service.listForPatient).not.toHaveBeenCalled()
  })
})

describe('formulaire complet', () => {
  it('envoie l’histoire de la maladie et le plan de soins', async () => {
    loginAs(MEDECIN)
    service.saveDraft.mockResolvedValue(CONSULTATION)
    renderAt('/consultations/c1')
    await userEvent.type(await screen.findByLabelText('Histoire de la maladie'), 'Depuis 3 jours')
    await unfold('Plan de soins')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un soin' }))
    await userEvent.selectOptions(screen.getByLabelText('Type de soin'), 'MEDICATION')
    await userEvent.type(screen.getByLabelText('Médicament'), 'Artésunate')
    // Soin incomplet : rien ne part, le manque est dit sur la ligne.
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    expect(await screen.findByText('Indiquez la dose.')).toBeInTheDocument()
    expect(service.saveDraft).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('Dose à chaque fois'), '120 mg')
    await userEvent.type(screen.getByLabelText('Voie'), 'Intraveineuse')
    await userEvent.clear(screen.getByLabelText('Nombre de fois'))
    await userEvent.type(screen.getByLabelText('Nombre de fois'), '3')
    await userEvent.selectOptions(screen.getByLabelText('Rythme'), '12')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    await waitFor(() => expect(service.saveDraft).toHaveBeenCalledTimes(1))
    const payload = service.saveDraft.mock.calls[0][2]
    expect(payload.historyOfIllness).toBe('Depuis 3 jours')
    expect(payload.cares).toEqual([
      { care_type: 'MEDICATION', label: 'Artésunate', dose: '120 mg', route: 'Intraveineuse', sessions_planned: 3, interval_hours: 12 },
    ])
  })

  it('un soin fait une fois n’a pas de rythme', () => {
    const values = fromDetail(detail())
    const care = { ...newCare(), what: { ...NO_CARE, type: 'OTHER' as const, label: 'Lavage de nez' }, interval: '24' }
    expect(toPayload({ ...values, cares: [care] }).cares).toEqual([{ care_type: 'OTHER', label: 'Lavage de nez', sessions_planned: 1 }])
  })

  it('montre l’ordonnance sans quitter la consultation ni perdre la saisie', async () => {
    loginAs(MEDECIN)
    renderAt('/consultations/c1')
    await unfold('Ordonnance')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un médicament' }))
    await pick(screen.getByLabelText('Médicament 1'), 'artém', /Artéméther/)
    await userEvent.type(screen.getByLabelText('Dose 1'), '4 comprimés')
    await userEvent.click(screen.getByRole('button', { name: 'Voir l’ordonnance' }))
    const preview = screen.getByRole('dialog', { name: 'Aperçu de l’ordonnance' })
    expect(preview).toHaveTextContent('Aperçu, pas encore signée')
    expect(preview).toHaveTextContent('4 comprimés')
    expect(preview).toHaveTextContent('DOSSOU')
    await userEvent.click(within(preview).getByRole('button', { name: 'Revenir à la consultation' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Dose 1')).toHaveValue('4 comprimés')
    expect(service.saveDraft).not.toHaveBeenCalled()
  })

  it('complète les constantes de la venue sans quitter la consultation', async () => {
    loginAs({ ...MEDECIN, permissions: [...MEDECIN.permissions, 'vitals.create', 'vitals.update'] })
    const row = { id: 'v1', patient_id: 'p1', encounter_id: 'e1', status: 'ACTIVE', recorded_at: '2026-12-13T08:30:00Z', updated_at: 'V1',
                  temperature: 39, systolic_bp: null, diastolic_bp: null, heart_rate: null, respiratory_rate: null, oxygen_saturation: null,
                  weight: null, height: null, bmi: null, recorded_by_name: 'Aide', notes: null }
    vitals.listForPatient.mockResolvedValue([row as never])
    vitals.correctVitalSigns.mockResolvedValue(row as never)
    renderAt('/consultations/c1')
    await userEvent.click(await screen.findByRole('button', { name: 'Compléter ou corriger' }))
    const box = screen.getByRole('dialog', { name: 'Compléter ou corriger les constantes' })
    expect(within(box).getByLabelText('Température')).toHaveValue('39')
    await userEvent.type(within(box).getByLabelText('Pouls'), '100')
    await userEvent.click(within(box).getByRole('button', { name: 'Enregistrer les constantes' }))
    await waitFor(() => expect(vitals.correctVitalSigns).toHaveBeenCalledWith('v1', 'V1', expect.objectContaining({ temperature: 39, heartRate: 100 })))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    vitals.listForPatient.mockResolvedValue([])
  })

  it('enregistre la saisie avant d’aller demander une hospitalisation', async () => {
    loginAs({ ...MEDECIN, permissions: [...MEDECIN.permissions, 'hospitalization.view_record', 'hospitalization.request'] })
    service.saveDraft.mockRejectedValueOnce(new ServiceError('Refusé.', '22023')).mockResolvedValue(CONSULTATION)
    const router = renderAt('/consultations/c1')
    await userEvent.type(await screen.findByLabelText('Examen et observation'), 'T 39')
    const link = await screen.findByRole('link', { name: 'Demander une hospitalisation' })
    await userEvent.click(link)
    expect(await screen.findByText('Refusé.')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/consultations/c1')
    await userEvent.click(link)
    await waitFor(() => expect(router.state.location.pathname).toBe('/hospitalisation/demande'))
    expect(service.saveDraft.mock.calls[1][2].clinicalNotes).toBe('T 39')
  })
})

describe('feuille de soins', () => {
  const INFIRMIER: UserContext = { ...MEDECIN, userId: 'u-inf', permissions: ['patient.view', 'consultation.view', 'consultation.care'] }
  const ROW: CareBoardRow = {
    care_id: 'k1', patient_id: 'p1', patient_number: 'PAT-2026-000002', last_name: 'DOSSOU', first_name: 'Jean-Marc', birth_date: '1985-01-01',
    gender: 'M', consultation_id: 'c1', doctor_name: 'Dr Mensah', care_type: 'DRESSING', label: 'Pansement du genou', product_id: null,
    dose: null, route: null, instructions: 'Compresses sèches', sessions_planned: 3, interval_hours: 48, activated_at: new Date().toISOString(),
    sessions_done: 0, last_done_at: null, last_not_done_at: null, last_not_done_reason: null, due_at: new Date().toISOString(), phone: null, ward_name: null,
  }

  it('l’infirmier voit le soin à faire et le note', async () => {
    loginAs(INFIRMIER)
    sheet.listBoard.mockResolvedValue([ROW])
    renderAt('/feuille-de-soins')
    expect(await screen.findByRole('heading', { name: 'À faire aujourd’hui (1)' })).toBeInTheDocument()
    expect(screen.getByText('· 3 fois, un jour sur deux')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Noter : Pansement du genou, DOSSOU Jean-Marc' }))
    sheet.recordSession.mockRejectedValueOnce(new ServiceError('Attention : la séance précédente est trop proche pour le rythme prescrit.', '22023', 'OVERRIDE_REASON'))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : soin fait' }))
    await userEvent.type(await screen.findByLabelText('Explication de l’écart (le médecin la verra)'), 'Pansement mouillé')
    sheet.recordSession.mockResolvedValue(undefined)
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : soin fait' }))
    expect(await screen.findByText('Noté pour DOSSOU Jean-Marc : Pansement du genou.')).toBeInTheDocument()
    const [first, second] = sheet.recordSession.mock.calls.map((c) => c[0])
    expect(second).toMatchObject({ careId: 'k1', done: true, overrideReason: 'Pansement mouillé' })
    expect(second.requestId).not.toBe(first.requestId)
  })

  it('un collègue note le même soin pendant la saisie : le formulaire et l’avertissement restent', async () => {
    loginAs(INFIRMIER)
    sheet.listBoard.mockResolvedValueOnce([ROW]).mockResolvedValue([{ ...ROW, sessions_done: 1, last_done_at: new Date().toISOString(),
      due_at: new Date(Date.now() + 48 * 3_600_000).toISOString() }])
    sheet.recordSession.mockRejectedValueOnce(new ServiceError('Attention : la séance précédente est trop proche pour le rythme prescrit.', '22023', 'OVERRIDE_REASON'))
    renderAt('/feuille-de-soins')
    await userEvent.click(await screen.findByRole('button', { name: /^Noter : / }))
    await userEvent.type(screen.getByLabelText('Remarque (facultatif)'), 'Bande changée')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : soin fait' }))
    expect(await screen.findByText(/^1 sur 3 fait/)).toBeInTheDocument()
    expect(screen.getByText(/la séance précédente est trop proche/)).toBeInTheDocument()
    expect(screen.getByLabelText('Remarque (facultatif)')).toHaveValue('Bande changée')
  })

  it('sépare les soins en retard, et signale un patient hospitalisé', async () => {
    loginAs(INFIRMIER)
    const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
    sheet.listBoard.mockResolvedValue([
      { ...ROW, care_id: 'a', interval_hours: 8, due_at: ago(2), ward_name: 'Médecine' },
      { ...ROW, care_id: 'b', due_at: ago(24 * 6), phone: '0197000000' },
    ])
    renderAt('/feuille-de-soins')
    expect(await screen.findByRole('heading', { name: 'En retard (1)' })).toBeInTheDocument()
    expect(screen.getByText(/Hospitalisé \(Médecine\)/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Pas revenu depuis plus de 3 jours (1)' })).toBeInTheDocument()
    expect(screen.getByText('Téléphone : 0197000000')).toBeInTheDocument()
  })

  it('pas fait : le motif est obligatoire', async () => {
    loginAs(INFIRMIER)
    sheet.listBoard.mockResolvedValue([ROW])
    renderAt('/feuille-de-soins')
    await userEvent.click(await screen.findByRole('button', { name: /^Noter : / }))
    await userEvent.click(screen.getByLabelText('Pas fait'))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : pas fait' }))
    expect(await screen.findByText('Indiquez pourquoi le soin n’est pas fait.')).toBeInTheDocument()
    expect(sheet.recordSession).not.toHaveBeenCalled()
  })

  it('sur la feuille d’un patient, le médecin arrête un soin avec un motif', async () => {
    loginAs(MEDECIN)
    sheet.listPatientCares.mockResolvedValue([{
      ...ROW, id: 'k1', starts_on: null, organization_id: 'o1', facility_id: 'f1', position: 1, status: 'ACTIVE', ordered_by: 'u-med', stopped_at: null, stopped_by: null,
      stop_reason: null, created_at: '', created_by: null, updated_at: 'V7', updated_by: null, orderedByName: 'Dr Mensah', stoppedByName: null,
      sessions: [],
    }])
    sheet.stopCare.mockResolvedValue(undefined)
    renderAt('/feuille-de-soins/p1')
    await userEvent.click(await screen.findByRole('button', { name: 'Arrêter : Pansement du genou' }))
    expect(screen.queryByRole('button', { name: /Noter/ })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Pourquoi arrêter ce soin'), 'Plaie fermée')
    await userEvent.click(screen.getByRole('button', { name: 'Arrêter le soin' }))
    await waitFor(() => expect(sheet.stopCare).toHaveBeenCalledWith(expect.objectContaining({ id: 'k1', updated_at: 'V7' }), 'Plaie fermée'))
  })
  it('l’infirmier demande à la pharmacie les articles d’un soin en cours', async () => {
    loginAs({ ...INFIRMIER, permissions: [...INFIRMIER.permissions, 'pharmacy.request'] })
    sheet.listPatientCares.mockResolvedValue([{
      ...ROW, id: 'k1', starts_on: null, organization_id: 'o1', facility_id: 'f1', position: 1, status: 'ACTIVE', ordered_by: 'u-med', stopped_at: null, stopped_by: null,
      stop_reason: null, created_at: '', created_by: null, updated_at: 'V7', updated_by: null, orderedByName: 'Dr Mensah', stoppedByName: null,
      sessions: [],
    }])
    renderAt('/feuille-de-soins/p1')
    const link = await screen.findByRole('link', { name: 'Articles pour ce soin : Pansement du genou' })
    const url = new URL(link.getAttribute('href') as string, 'http://x')
    expect(url.pathname).toBe('/pharmacie/demandes/nouvelle')
    expect(Object.fromEntries(url.searchParams)).toEqual({ patient: 'p1', soin: 'k1', soinLibelle: 'Pansement du genou', retour: '/feuille-de-soins/p1' })
  })

  it('depuis la feuille de soins de tous les patients, l’infirmier demande les articles d’un soin', async () => {
    loginAs({ ...INFIRMIER, permissions: [...INFIRMIER.permissions, 'pharmacy.request'] })
    sheet.listBoard.mockResolvedValue([ROW])
    renderAt('/feuille-de-soins')
    const link = await screen.findByRole('link', { name: 'Articles pour ce soin : Pansement du genou, DOSSOU Jean-Marc' })
    const url = new URL(link.getAttribute('href') as string, 'http://x')
    expect(url.pathname).toBe('/pharmacie/demandes/nouvelle')
    expect(Object.fromEntries(url.searchParams)).toEqual({ patient: 'p1', soin: 'k1', soinLibelle: 'Pansement du genou', retour: '/feuille-de-soins' })
  })

  it('feuille de soins sans droit de demander à la pharmacie : pas de bouton « Articles pour ce soin »', async () => {
    loginAs(INFIRMIER)
    sheet.listBoard.mockResolvedValue([ROW])
    renderAt('/feuille-de-soins')
    expect(await screen.findByRole('button', { name: 'Noter : Pansement du genou, DOSSOU Jean-Marc' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Articles pour ce soin/ })).not.toBeInTheDocument()
  })

  it('sans droit de demander à la pharmacie, pas de bouton « Articles pour ce soin »', async () => {
    loginAs(INFIRMIER)
    sheet.listPatientCares.mockResolvedValue([{
      ...ROW, id: 'k1', starts_on: null, organization_id: 'o1', facility_id: 'f1', position: 1, status: 'ACTIVE', ordered_by: 'u-med', stopped_at: null, stopped_by: null,
      stop_reason: null, created_at: '', created_by: null, updated_at: 'V7', updated_by: null, orderedByName: 'Dr Mensah', stoppedByName: null,
      sessions: [],
    }])
    renderAt('/feuille-de-soins/p1')
    expect(await screen.findByRole('button', { name: 'Noter une séance : Pansement du genou' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Articles pour ce soin/ })).not.toBeInTheDocument()
  })
})

describe('contrôle de l’ordonnance et renouvellement', () => {
  const STRONG = {
    kind: 'ITEM', index: 1, rule: 'ALL-01', type: 'ALLERGY', severity: 'STRONG', source: null,
    message: 'Artéméther : allergie notée au dossier.',
  } as const
  const withItem = () => detail({}, { prescription: { ...SIGNED_DETAIL().prescription!, status: 'DRAFT' } })
  const PAST: PastPrescription = {
    id: 'rx0', consultation_id: 'c0', prescription_number: 'ORD-2026-000009', prescription_date: '2026-11-13T09:30:00Z',
    instructions: 'Revenir à jeun', prescriberName: 'Dr Mensah',
    items: [
      { ...SIGNED_DETAIL().prescription!.items[0], medication: { name: 'Artéméther', form: '', strength: null, is_active: true } },
      { ...SIGNED_DETAIL().prescription!.items[0], id: 'i2', medication_id: 'm-old', medication: { name: 'Ancien sirop', form: '', strength: null, is_active: false } },
    ],
  }

  it('montre l’alerte sous le médicament et exige une raison avant de signer', async () => {
    loginAs(MEDECIN)
    service.getConsultation.mockResolvedValue(withItem())
    service.checkPrescription.mockResolvedValue({ alerts: [STRONG], fingerprint: 'f1' })
    service.saveDraft.mockResolvedValue(CONSULTATION)
    service.signConsultation.mockResolvedValue({ ...CONSULTATION, status: 'SIGNED' })
    renderAt('/consultations/c1')
    // Section repliée : l'alerte s'annonce dans son titre.
    expect(await screen.findByText('Contre-indication : 1 alerte à lire')).toBeInTheDocument()
    await unfold('Ordonnance')
    expect(screen.getByText(/allergie notée au dossier/)).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Signer' }))
    const confirm = screen.getByRole('button', { name: 'Confirmer la signature' })
    expect(confirm).toBeDisabled()
    await userEvent.type(screen.getByLabelText(/Pourquoi prescrivez-vous malgré l’alerte/), 'Allergie écartée')
    await waitFor(() => expect(confirm).toBeEnabled())
    await userEvent.click(confirm)
    await waitFor(() => expect(service.signConsultation)
      .toHaveBeenCalledWith('c1', VERSION, undefined, { reason: 'Allergie écartée', fingerprint: 'f1' }))
  })

  it('redemande la raison si une alerte apparaît au moment de signer', async () => {
    loginAs(MEDECIN)
    service.getConsultation.mockResolvedValue(withItem())
    service.saveDraft.mockResolvedValue(CONSULTATION)
    service.signConsultation.mockRejectedValueOnce(new ServiceError('Les alertes de l’ordonnance ont changé.', '22023', 'OVERRIDE_REASON'))
    renderAt('/consultations/c1')
    await userEvent.click(await screen.findByRole('button', { name: 'Signer' }))
    const confirm = screen.getByRole('button', { name: 'Confirmer la signature' })
    await waitFor(() => expect(confirm).toBeEnabled())
    service.checkPrescription.mockResolvedValue({ alerts: [STRONG], fingerprint: 'f2' })
    await userEvent.click(confirm)
    expect(await screen.findByLabelText(/Pourquoi prescrivez-vous malgré l’alerte/)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('ont changé')
  })

  it('laisse les alertes sous le bon médicament quand une ligne est retirée', async () => {
    loginAs(MEDECIN)
    const item = SIGNED_DETAIL().prescription!.items[0]
    service.getConsultation.mockResolvedValue(detail({}, { prescription: { ...SIGNED_DETAIL().prescription!, status: 'DRAFT', items: [
      item, { ...item, id: 'i2', line_number: 2, medication_id: null, medication: null, free_text: 'Sirop' },
    ] } }))
    service.checkPrescription.mockResolvedValueOnce({ alerts: [STRONG], fingerprint: 'f1' })
    service.checkPrescription.mockReturnValue(new Promise(() => {}))
    renderAt('/consultations/c1')
    await unfold('Ordonnance')
    expect(await screen.findByText(/allergie notée au dossier/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retirer le médicament 1' }))
    expect(screen.getByText('1. Sirop')).toBeInTheDocument()
    expect(screen.queryByText(/allergie notée au dossier/)).not.toBeInTheDocument()
  })

  it('dit quand le contrôle n’a pas pu être fait', async () => {
    loginAs(MEDECIN)
    service.getConsultation.mockResolvedValue(withItem())
    service.checkPrescription.mockRejectedValue(new ServiceError('Vérifiez le réseau.'))
    renderAt('/consultations/c1')
    expect(await screen.findByText(/n’ont pas pu être vérifiées/, undefined, { timeout: 5000 })).toBeInTheDocument()
  })

  it('n’enregistre pas un médicament tapé mais pas choisi', async () => {
    loginAs(MEDECIN)
    renderAt('/consultations/c1')
    await unfold('Ordonnance')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un médicament' }))
    await userEvent.type(screen.getByLabelText('Médicament 1'), 'amox')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    expect(await screen.findByText(/« amox » n’est pas encore choisi/)).toBeInTheDocument()
    expect(service.saveDraft).not.toHaveBeenCalled()
  })

  it('« Ajouter à l’ordonnance » replie le médicament sur une ligne, à rouvrir pour le modifier', async () => {
    loginAs(MEDECIN)
    service.saveDraft.mockResolvedValue(CONSULTATION)
    renderAt('/consultations/c1')
    await unfold('Ordonnance')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un médicament' }))
    expect(screen.getByLabelText('Médicament 1')).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter à l’ordonnance' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choisissez le médicament.')
    await pick(screen.getByLabelText('Médicament 1'), 'artém', /Artéméther/)
    await userEvent.type(screen.getByLabelText('Dose 1'), '4 comprimés')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter à l’ordonnance' }))
    expect(screen.queryByLabelText('Dose 1')).not.toBeInTheDocument()
    expect(screen.getByText(/^1\. Artéméther/).closest('li')).toHaveTextContent('4 comprimés')
    expect(screen.getByText('À préciser : fréquence, durée.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ajouter un médicament' })).toHaveFocus()

    await userEvent.click(screen.getByRole('button', { name: 'Modifier le médicament 1' }))
    await userEvent.type(screen.getByLabelText('Durée 1'), '3 jours')
    await userEvent.click(screen.getByRole('button', { name: 'Valider la modification' }))
    expect(screen.getByRole('button', { name: 'Modifier le médicament 1' })).toHaveFocus()

    // Section repliée : le résumé reste lisible et la saisie part avec le brouillon.
    await userEvent.click(screen.getByRole('button', { name: /^Ordonnance/, expanded: true }))
    expect(screen.getByRole('button', { name: /^Ordonnance/ })).toHaveTextContent('1 médicament : Artéméther-luméfantrine')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    await waitFor(() => expect(service.saveDraft).toHaveBeenCalledOnce())
    expect(service.saveDraft.mock.calls[0][2].items).toEqual([{ medication_id: 'm-al', dosage: '4 comprimés', duration: '3 jours' }])
  })

  it('nomme à la signature un médicament resté ouvert, et garde le curseur quand une ligne est retirée', async () => {
    loginAs(MEDECIN)
    service.getConsultation.mockResolvedValue(withItem())
    renderAt('/consultations/c1')
    await unfold('Ordonnance')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un médicament' }))
    await userEvent.type(screen.getByLabelText('Médicament 2'), 'Sirop')
    await userEvent.click(await screen.findByRole('option', { name: /Écrire en clair/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Signer' }))
    expect(screen.getByText(/^Ordonnance à signer : .* ; Sirop\.$/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retirer le médicament 1' }))
    expect(screen.getByRole('button', { name: 'Changer : Médicament 1' })).toHaveFocus()
  })

  it('soin replié : l’alerte « ne s’injecte pas » reste, et la dose d’un pansement n’est pas montrée', async () => {
    loginAs({ ...MEDECIN, permissions: [...MEDECIN.permissions, 'pharmacy.request'] })
    vi.mocked(pharmacyService.getAvailability).mockResolvedValueOnce([
      { product_id: 'pr1', name: 'Paracétamol 500 mg', form: 'comprimé', category: 'MEDICATION', quantity_available: 5 } as never,
    ])
    const care = { product_id: 'pr1', label: 'Paracétamol 500 mg', dose: '1 g', route: 'Intraveineuse', instructions: null,
                   sessions_planned: 1, interval_hours: null, starts_on: null }
    service.getConsultation.mockResolvedValue(detail({}, { cares: [
      { ...care, care_type: 'MEDICATION' } as never, { ...care, care_type: 'DRESSING', product_id: null, label: 'Pansement' } as never,
    ] }))
    renderAt('/consultations/c1')
    expect(await screen.findByText('Contre-indication : 1 alerte à lire')).toBeInTheDocument()
    await unfold('Plan de soins')
    expect(screen.getByText(/il ne s’injecte pas/)).toBeVisible()
    expect(screen.getByText('2. Pansement').closest('li')).not.toHaveTextContent('1 g')
  })

  it('« Ajouter au plan » replie le soin ; une saisie en cours garde la section ouverte', async () => {
    loginAs(MEDECIN)
    renderAt('/consultations/c1')
    await unfold('Plan de soins')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un soin' }))
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter au plan' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choisissez le type de soin.')
    await userEvent.selectOptions(screen.getByLabelText('Type de soin'), 'DRESSING')
    await userEvent.click(screen.getByRole('button', { name: /^Plan de soins/ }))
    expect(screen.getByLabelText('Soin à faire')).toBeVisible()
    await userEvent.type(screen.getByLabelText('Soin à faire'), 'Pansement du genou')
    await userEvent.clear(screen.getByLabelText('Nombre de fois'))
    await userEvent.type(screen.getByLabelText('Nombre de fois'), '3')
    await userEvent.selectOptions(screen.getByLabelText('Rythme'), '48')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter au plan' }))
    expect(screen.queryByLabelText('Type de soin')).not.toBeInTheDocument()
    expect(screen.getByText('1. Pansement du genou').closest('li')).toHaveTextContent('3 fois, un jour sur deux')
    await userEvent.click(screen.getByRole('button', { name: /^Plan de soins/ }))
    expect(screen.getByRole('button', { name: /^Plan de soins/ })).toHaveTextContent('1 soin : Pansement du genou')
  })

  it('renouvelle une ordonnance en un clic, sans doublon', async () => {
    loginAs(MEDECIN)
    service.listPastPrescriptions.mockResolvedValue([PAST])
    renderAt('/consultations/c1')
    await unfold('Ordonnance')
    await userEvent.click(await screen.findByRole('button', { name: /Renouveler l’ordonnance du/ }))
    expect(screen.getByText(/2 médicaments ajoutés/)).toBeInTheDocument()
    // Les lignes renouvelées arrivent repliées, avec leur posologie.
    expect(screen.getByText('1. Artéméther').closest('li')).toHaveTextContent('4 comprimés, 2 fois par jour, pendant 3 jours')
    // Retiré du référentiel : repris en clair.
    expect(screen.getByText('2. Ancien sirop')).toBeInTheDocument()
    expect(screen.getByLabelText('Consignes de l’ordonnance')).toHaveValue('Revenir à jeun')
    await userEvent.click(screen.getByRole('button', { name: /Renouveler l’ordonnance du/ }))
    expect(screen.getByText('Ces médicaments sont déjà sur l’ordonnance.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Modifier le médicament 3' })).not.toBeInTheDocument()
  })

  it('montre la raison sur la consultation signée', async () => {
    loginAs(MEDECIN)
    service.getConsultation.mockResolvedValue({ ...SIGNED_DETAIL(), safety: { alerts: [STRONG], override_reason: 'Allergie écartée' } })
    renderAt('/consultations/c1')
    expect(await screen.findByText('Prescrit malgré une alerte')).toBeInTheDocument()
    expect(screen.getByText('Allergie écartée')).toBeInTheDocument()
  })
})

describe('accueil du médecin', () => {
  it('liste ses consultations du jour, pour rouvrir vite un dossier', async () => {
    loginAs(MEDECIN)
    service.listToday.mockResolvedValue([
      { id: 'c1', consultation_number: 'CONS-1', status: 'SIGNED', consultation_date: '2026-12-26T08:05:00Z', reason: 'Fièvre', doctor_id: 'u-med', patient_id: 'p1', doctor: null, patient: { last_name: 'DOSSOU', first_name: 'Jean-Marc', patient_number: 'PAT-2026-000002' } },
      { id: 'c2', consultation_number: 'CONS-2', status: 'ABANDONED', consultation_date: '2026-12-26T07:00:00Z', reason: null, doctor_id: 'u-med', patient_id: 'p2', doctor: null, patient: null },
    ] as never)
    renderAt('/')
    expect(await screen.findByRole('link', { name: 'DOSSOU Jean-Marc' })).toHaveAttribute('href', '/patients/p1')
    expect(screen.getByRole('link', { name: 'Ouvrir la consultation de DOSSOU Jean-Marc' })).toHaveAttribute('href', '/consultations/c1')
    expect(screen.getByText('09:05')).toBeInTheDocument()
    expect(screen.getByText('Abandonnée')).toBeInTheDocument()
    expect(service.listToday).toHaveBeenCalledWith('f1', 'u-med')
  })

  it('ne la montre pas à qui ne consulte pas', async () => {
    loginAs(ANESTHESISTE)
    renderAt('/')
    expect(await screen.findByRole('heading', { name: 'Tableau de bord' })).toBeInTheDocument()
    expect(service.listToday).not.toHaveBeenCalled()
  })
})
