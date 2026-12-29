import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import * as patientService from './services/patientService'
import * as medicalService from './services/medicalService'
import { allergyState, usefulMentions } from './components/medicalDisplay'
import type { Allergy, MedicalMention, MedicalSummary } from './medicalTypes'
import { searchMedicines } from '@/core/references/referenceService'
import * as insuranceService from '@/modules/insurance/services/insuranceService'
import type { InsuranceStatus, PatientCard } from '@/modules/insurance/types'
import { validateCard } from '@/modules/insurance/components/validateCard'
import type { Patient } from './types'
import { validatePatientForm } from './components/validatePatientForm'
import { EMPTY_PATIENT_FORM } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/patientService')>()
  return {
    ...original,
    listRecentPatients: vi.fn(),
    searchPatients: vi.fn(),
    findDuplicates: vi.fn(),
    getPatient: vi.fn(),
    createPatient: vi.fn(),
    updatePatient: vi.fn(),
  }
})

vi.mock('@/core/references/referenceService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/references/referenceService')>()), searchMedicines: vi.fn(),
}))
vi.mock('./services/medicalService', () => ({
  getMedicalSummary: vi.fn(), addAllergy: vi.fn(), addHistoryItem: vi.fn(), addTreatment: vi.fn(), closeItem: vi.fn(), setNoneKnown: vi.fn(),
}))
vi.mock('@/modules/insurance/services/insuranceService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/insurance/services/insuranceService')>()
  return {
    ...original,
    listInsurers: vi.fn(),
    getInsuranceStatus: vi.fn(),
    listPatientCards: vi.fn(),
    addCard: vi.fn(),
    updateCard: vi.fn(),
    cancelCard: vi.fn(),
    setInsuranceType: vi.fn(),
    recordAttestation: vi.fn(),
    getPolicyRates: vi.fn(),
  }
})

// La fiche patient affiche l'encadré « Venue du jour » du module File d'attente.
vi.mock('@/modules/queue/services/queueService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/queue/services/queueService')>()
  return { ...original, getOpenEncounter: vi.fn().mockResolvedValue(null) }
})

const auth = vi.mocked(authService)
const insurance = vi.mocked(insuranceService)
const service = vi.mocked(patientService)
const medical = vi.mocked(medicalService)

const ACCUEIL: UserContext = {
  userId: 'u-accueil',
  displayName: 'Awa Accueil',
  roleLabels: ["Agent d'accueil"],
  facilityId: 'f1',
  facilityName: 'Clinique Sainte Léonie — Cotonou',
  permissions: ['patient.view', 'patient.create', 'patient.update', 'queue.view'],
}
const CAISSIER: UserContext = { ...ACCUEIL, userId: 'u-caisse', permissions: ['patient.view', 'payment.create'] }

const AICHA: Patient = {
  id: 'p1',
  organization_id: 'o1',
  facility_id: 'f1',
  patient_number: 'PAT-2026-000001',
  last_name: 'HOUNKPÈ',
  first_name: 'Aïcha',
  middle_name: null,
  gender: 'F',
  birth_date: '1990-04-12',
  birth_date_is_estimated: false,
  birth_place: 'Cotonou', national_id: null,
  nationality: 'Béninoise',
  marital_status: 'MARRIED',
  occupation: 'Commerçante',
  phone: '+229 97 00 11 22',
  email: null,
  address: 'Akpakpa',
  blood_group: 'O+',
  photo_path: null,
  status: 'ACTIVE',
  insurance_type: 'UNINSURED',
  search_text: 'hounkpe aicha',
  created_at: '2026-12-13T07:00:00Z',
  created_by: 'u-accueil',
  updated_at: '2026-12-13T07:00:00Z',
  updated_by: null,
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
  sessionStorage.clear()
  service.listRecentPatients.mockResolvedValue([AICHA])
  service.searchPatients.mockResolvedValue([])
  service.findDuplicates.mockResolvedValue([])
  service.getPatient.mockResolvedValue({ patient: AICHA, contact: null })
  insurance.listInsurers.mockResolvedValue([
    { id: 'ins1', code: 'ASD', name: 'Assurances Santé Démo', is_active: true, rates: { CONSULTATION: 80, LABORATORY: 70 } },
    { id: 'ins2', code: 'OLD', name: 'Ancienne Mutuelle', is_active: false, rates: {} },
  ])
  insurance.getInsuranceStatus.mockResolvedValue(UNINSURED_STATUS)
  insurance.listPatientCards.mockResolvedValue([])
  insurance.addCard.mockResolvedValue(undefined)
  insurance.getPolicyRates.mockResolvedValue(null)
})

const UNINSURED_STATUS: InsuranceStatus = {
  insurance_type: 'UNINSURED', state: 'UNINSURED', patient_insurance_id: null, insurer_code: null, insurer_name: null,
  card_number: null, valid_from: null, valid_to: null, days_left: null, next_valid_from: null,
  attestation_id: null, attestation_reference: null, grace_until: null, attestation_withdrawn: false,
}
const EXPIRED_STATUS: InsuranceStatus = {
  insurance_type: 'INSURED', state: 'EXPIRED', patient_insurance_id: 'pi1', insurer_code: 'ASD',
  insurer_name: 'Assurances Santé Démo', card_number: 'ASD-1', valid_from: '2025-01-01', valid_to: '2026-11-10',
  days_left: -36, next_valid_from: null,
  attestation_id: null, attestation_reference: null, grace_until: null, attestation_withdrawn: false,
}
const EXPIRED_CARD = {
  id: 'pi1', patient_id: 'p1', insurer_id: 'ins1', card_number: 'ASD-1', policy_number: 'POL-9', subscriber_name: 'SONEB',
  valid_from: '2025-01-01', valid_to: '2026-11-10', status: 'ACTIVE', updated_at: '2026-01-01T00:00:00Z',
  cancel_reason: null, insurer: { code: 'ASD', name: 'Assurances Santé Démo' }, rates: { CONSULTATION: 80 },
} as unknown as PatientCard

/** Remplit la carte (assureur ASD, dates, taux proposés par l'assureur). */
async function fillCard() {
  await userEvent.selectOptions(screen.getByLabelText('Compagnie d’assurance *'), 'ins1')
  await userEvent.type(screen.getByLabelText('N° de carte *'), 'ASD-777')
  await userEvent.type(screen.getByLabelText('N° de police *'), 'POL-1')
  await userEvent.type(screen.getByLabelText('Entité souscriptrice *'), 'SONEB')
  await userEvent.type(screen.getByLabelText('Date d’effet *'), '2026-01-01')
  await userEvent.type(screen.getByLabelText('Fin de validité *'), '2030-12-31')
}

describe('liste des patients', () => {
  it('affiche les derniers patients avec leur âge', async () => {
    loginAs(ACCUEIL)
    renderAt('/patients')
    expect(await screen.findByRole('heading', { name: 'Liste des patients' })).toBeInTheDocument()
    const row = (await screen.findByRole('link', { name: 'HOUNKPÈ' })).closest('tr')!
    expect(within(row).getByText('PAT-2026-000001')).toBeInTheDocument()
    expect(within(row).getByText('Féminin')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Nouveau patient/ }).length).toBeGreaterThan(0)
  })

  it('recherche à partir de deux caractères', async () => {
    loginAs(ACCUEIL)
    service.searchPatients.mockResolvedValue([AICHA])
    renderAt('/patients')
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Rechercher un patient' }), 'hounk')
    await waitFor(() => expect(service.searchPatients).toHaveBeenCalledWith('hounk'))
    expect(await screen.findByRole('heading', { name: '1 résultat' })).toBeInTheDocument()
  })

  it('ne propose pas la création au caissier', async () => {
    loginAs(CAISSIER)
    renderAt('/patients')
    await screen.findByRole('link', { name: 'HOUNKPÈ' })
    expect(screen.queryByRole('link', { name: /Nouveau patient/ })).not.toBeInTheDocument()
  })

  it('refuse le formulaire de création au caissier', async () => {
    loginAs(CAISSIER)
    renderAt('/patients/nouveau')
    expect(await screen.findByRole('heading', { name: 'Accès non autorisé' })).toBeInTheDocument()
  })
})

describe('création', () => {
  it('signale un doublon possible pendant la saisie', async () => {
    loginAs(ACCUEIL)
    service.findDuplicates.mockResolvedValue([AICHA])
    renderAt('/patients/nouveau')
    await userEvent.type(await screen.findByLabelText('Nom *'), 'Hounkpe')
    await userEvent.type(screen.getByLabelText('Prénom *'), 'Aicha')
    expect(await screen.findByText(/existe peut-être déjà/, {}, { timeout: 2000 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'HOUNKPÈ Aïcha' })).toHaveAttribute('href', '/patients/p1')
  })

  it("enregistre puis ouvre la fiche", async () => {
    loginAs(ACCUEIL)
    service.createPatient.mockResolvedValue(AICHA)
    const router = renderAt('/patients/nouveau')
    await userEvent.type(await screen.findByLabelText('Nom *'), 'Hounkpè')
    await userEvent.type(screen.getByLabelText('Prénom *'), 'Aïcha')
    await userEvent.click(screen.getByRole('radio', { name: 'Féminin' }))
    await userEvent.type(screen.getByLabelText('Ou âge estimé (en années)'), '36')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le patient' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/patients/p1'))
    const [facilityId, values] = service.createPatient.mock.calls[0]
    expect(facilityId).toBe('f1')
    expect(values).toMatchObject({ lastName: 'Hounkpè', gender: 'F', birthDateIsEstimated: true })
    expect(values.birthDate).toMatch(/^\d{4}-01-01$/)
  })

  it('affiche le message de la base en cas de refus', async () => {
    loginAs(ACCUEIL)
    service.createPatient.mockRejectedValue(new patientService.PatientServiceError("Le numéro de téléphone n'est pas valide."))
    renderAt('/patients/nouveau')
    await userEvent.type(await screen.findByLabelText('Nom *'), 'X')
    await userEvent.type(screen.getByLabelText('Prénom *'), 'Y')
    await userEvent.click(screen.getByRole('radio', { name: 'Masculin' }))
    await userEvent.type(screen.getByLabelText('Ou âge estimé (en années)'), '30')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le patient' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Le numéro de téléphone n'est pas valide.")
  })
})

describe('création d’un patient assuré', () => {
  async function fillPatient() {
    await userEvent.type(await screen.findByLabelText('Nom *'), 'Hounkpè')
    await userEvent.type(screen.getByLabelText('Prénom *'), 'Aïcha')
    await userEvent.click(screen.getByRole('radio', { name: 'Féminin' }))
    await userEvent.type(screen.getByLabelText('Ou âge estimé (en années)'), '36')
  }

  it('« Assuré(e) » ouvre la carte ; les taux de l’assureur sont proposés ; le dossier puis la carte sont enregistrés', async () => {
    loginAs(ACCUEIL)
    service.createPatient.mockResolvedValue(AICHA)
    const router = renderAt('/patients/nouveau')
    await fillPatient()
    expect(screen.queryByLabelText('N° de carte *')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: 'Assuré(e)' }))
    await screen.findByRole('option', { name: 'Assurances Santé Démo (ASD)' })
    // Un assureur suspendu n'est pas proposé pour une nouvelle carte.
    expect(screen.queryByRole('option', { name: /Ancienne Mutuelle/ })).not.toBeInTheDocument()
    await fillCard()
    expect(screen.getByLabelText('Consultation')).toHaveValue('80')
    expect(screen.getByLabelText('Laboratoire')).toHaveValue('70')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le patient' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/patients/p1'))
    const [patientId, card] = insurance.addCard.mock.calls[0]
    expect(patientId).toBe('p1')
    expect(card).toMatchObject({ insurerId: 'ins1', cardNumber: 'ASD-777', policyNumber: 'POL-1', subscriberName: 'SONEB',
                                 validFrom: '2026-01-01', validTo: '2030-12-31' })
  })

  it('police déjà connue : l’accueil peut reprendre ses taux', async () => {
    loginAs(ACCUEIL)
    insurance.getPolicyRates.mockResolvedValue({ patientCount: 3, rates: { CONSULTATION: 100, MATERNITY: 90.5 }, subscriberName: 'SONEB' })
    renderAt('/patients/nouveau')
    await fillPatient()
    await userEvent.click(screen.getByRole('radio', { name: 'Assuré(e)' }))
    await screen.findByRole('option', { name: 'Assurances Santé Démo (ASD)' })
    await userEvent.selectOptions(screen.getByLabelText('Compagnie d’assurance *'), 'ins1')
    await userEvent.type(screen.getByLabelText('N° de police *'), 'pol 77')
    await userEvent.tab()
    expect(await screen.findByText(/Police déjà connue \(3 patients couverts\) : Consultation 100 % · Maternité 90,5 %/)).toBeInTheDocument()
    expect(insurance.getPolicyRates).toHaveBeenCalledWith('ins1', 'pol 77')
    await userEvent.click(screen.getByRole('button', { name: 'Reprendre les taux de cette police' }))
    expect(screen.getByLabelText('Consultation')).toHaveValue('100')
    expect(screen.getByLabelText('Laboratoire')).toHaveValue('')
    expect(screen.getByLabelText('Maternité')).toHaveValue('90.5')
    expect(screen.getByLabelText('Entité souscriptrice *')).toHaveValue('SONEB')
    expect(screen.getByText(/Les taux saisis sont les mêmes/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Taux repris' })).toBeDisabled()
    // Un autre n° de police en cours de saisie : l'ancienne information disparaît.
    await userEvent.type(screen.getByLabelText('N° de police *'), '8')
    expect(screen.queryByText(/Police déjà connue/)).not.toBeInTheDocument()
  })

  it('carte incomplète : rien n’est enregistré, le curseur va sur le champ', async () => {
    loginAs(ACCUEIL)
    renderAt('/patients/nouveau')
    await fillPatient()
    await userEvent.click(screen.getByRole('radio', { name: 'Assuré(e)' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le patient' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez l’assureur.')
    expect(screen.getByLabelText('Compagnie d’assurance *')).toHaveFocus()
    expect(service.createPatient).not.toHaveBeenCalled()
  })

  it('carte refusée par la base : le dossier est créé et la fiche reprend la carte avec le message', async () => {
    loginAs(ACCUEIL)
    service.createPatient.mockResolvedValue(AICHA)
    insurance.addCard.mockRejectedValue(new Error('Cette carte est déjà enregistrée pour un autre patient.'))
    const router = renderAt('/patients/nouveau')
    await fillPatient()
    await userEvent.click(screen.getByRole('radio', { name: 'Assuré(e)' }))
    await screen.findByRole('option', { name: 'Assurances Santé Démo (ASD)' })
    await fillCard()
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le patient' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/patients/p1'))
    expect(await screen.findByText(/La carte n’a pas été enregistrée : Cette carte est déjà enregistrée/)).toBeInTheDocument()
    expect(screen.getByLabelText('N° de carte *')).toHaveValue('ASD-777')
  })
})

describe('assurance sur la fiche patient', () => {
  it('carte expirée : l’accueil est alerté et peut saisir la nouvelle carte, qui remplace l’ancienne', async () => {
    loginAs(ACCUEIL)
    service.getPatient.mockResolvedValue({ patient: { ...AICHA, insurance_type: 'INSURED' }, contact: null })
    insurance.getInsuranceStatus.mockResolvedValue(EXPIRED_STATUS)
    insurance.listPatientCards.mockResolvedValue([EXPIRED_CARD])
    renderAt('/patients/p1')
    expect(await screen.findByText(/Carte expirée depuis le 10\/11\/2026/)).toHaveTextContent('le patient paie le tarif non assuré')
    expect(screen.getByText('POL-9')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Nouvelle carte' }))
    // Même assureur et mêmes taux proposés ; n° et dates à ressaisir.
    await waitFor(() => expect(screen.getByLabelText('Compagnie d’assurance *')).toHaveValue('ins1'))
    expect(screen.getByLabelText('N° de carte *')).toHaveValue('')
    expect(screen.getByLabelText('Consultation')).toHaveValue('80')
    await userEvent.type(screen.getByLabelText('N° de carte *'), 'ASD-2')
    await userEvent.type(screen.getByLabelText('Date d’effet *'), '2026-12-01')
    await userEvent.type(screen.getByLabelText('Fin de validité *'), '2027-12-31')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la carte' }))
    await waitFor(() => expect(insurance.addCard).toHaveBeenCalled())
    expect(insurance.addCard.mock.calls[0][0]).toBe('p1')
    expect(insurance.addCard.mock.calls[0][2]).toBe('pi1')
  })

  it('carte expirée depuis peu : l’accueil note l’attestation de renouvellement', async () => {
    loginAs(ACCUEIL)
    service.getPatient.mockResolvedValue({ patient: { ...AICHA, insurance_type: 'INSURED' }, contact: null })
    const recent = { ...EXPIRED_STATUS, valid_to: '2026-12-24', days_left: -3 }
    insurance.getInsuranceStatus.mockResolvedValueOnce(recent).mockResolvedValue({
      ...recent, state: 'RENEWAL_PENDING', days_left: 27, attestation_id: 'att1', attestation_reference: 'ATT-77', grace_until: '2027-01-23',
    })
    insurance.listPatientCards.mockResolvedValue([{ ...EXPIRED_CARD, valid_to: '2026-12-24' } as PatientCard])
    insurance.recordAttestation.mockResolvedValue()
    renderAt('/patients/p1')
    await userEvent.click(await screen.findByRole('button', { name: 'Attestation de renouvellement' }))
    expect(screen.getByText(/jusqu’au 23\/01\/2027/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer l’attestation' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez la référence')
    await userEvent.type(screen.getByLabelText('Référence de l’attestation *'), 'att-77')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer l’attestation' }))
    await waitFor(() => expect(insurance.recordAttestation).toHaveBeenCalledWith('pi1', 'att-77', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)))
    expect(await screen.findByText(/tarif assuré maintenu sur attestation de renouvellement n° ATT-77 jusqu’au 23\/01\/2027/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Attestation de renouvellement' })).not.toBeInTheDocument()
  })

  it('carte expirée depuis plus de 30 jours : pas de dérogation proposée', async () => {
    loginAs(ACCUEIL)
    service.getPatient.mockResolvedValue({ patient: { ...AICHA, insurance_type: 'INSURED' }, contact: null })
    insurance.getInsuranceStatus.mockResolvedValue(EXPIRED_STATUS)
    insurance.listPatientCards.mockResolvedValue([EXPIRED_CARD])
    renderAt('/patients/p1')
    expect(await screen.findByText(/Carte expirée depuis le 10\/11\/2026/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Attestation de renouvellement' })).not.toBeInTheDocument()
  })

  it('le caissier voit l’état de la carte mais ne la modifie pas', async () => {
    loginAs(CAISSIER)
    service.getPatient.mockResolvedValue({ patient: { ...AICHA, insurance_type: 'INSURED' }, contact: null })
    insurance.getInsuranceStatus.mockResolvedValue(EXPIRED_STATUS)
    insurance.listPatientCards.mockResolvedValue([EXPIRED_CARD])
    renderAt('/patients/p1')
    expect(await screen.findByText(/Carte expirée/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nouvelle carte' })).not.toBeInTheDocument()
  })

  it('annuler une carte demande un motif', async () => {
    loginAs(ACCUEIL)
    service.getPatient.mockResolvedValue({ patient: { ...AICHA, insurance_type: 'INSURED' }, contact: null })
    insurance.getInsuranceStatus.mockResolvedValue(EXPIRED_STATUS)
    insurance.listPatientCards.mockResolvedValue([EXPIRED_CARD])
    insurance.cancelCard.mockResolvedValue(undefined)
    renderAt('/patients/p1')
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler la carte' }))
    await userEvent.click(screen.getByRole('button', { name: 'Annuler la carte' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez pourquoi la carte est annulée.')
    await userEvent.type(screen.getByLabelText('Motif *'), 'Erreur de patient')
    await userEvent.click(screen.getByRole('button', { name: 'Annuler la carte' }))
    await waitFor(() => expect(insurance.cancelCard).toHaveBeenCalledWith(EXPIRED_CARD, 'Erreur de patient'))
  })
})

describe('assurance : confirmations et cas particuliers', () => {
  it('« Passer en non assuré » demande une confirmation', async () => {
    loginAs(ACCUEIL)
    service.getPatient.mockResolvedValue({ patient: { ...AICHA, insurance_type: 'INSURED' }, contact: null })
    insurance.getInsuranceStatus.mockResolvedValue(EXPIRED_STATUS)
    insurance.listPatientCards.mockResolvedValue([EXPIRED_CARD])
    insurance.setInsuranceType.mockResolvedValue(undefined)
    renderAt('/patients/p1')
    await userEvent.click(await screen.findByRole('button', { name: 'Passer en non assuré' }))
    expect(insurance.setInsuranceType).not.toHaveBeenCalled()
    expect(screen.getByText(/paiera le tarif non assuré/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer : non assuré' }))
    await waitFor(() => expect(insurance.setInsuranceType).toHaveBeenCalledWith('p1', AICHA.updated_at, 'UNINSURED'))
  })

  it('carte bientôt expirée mais déjà renouvelée : rien à demander au patient', async () => {
    loginAs(ACCUEIL)
    service.getPatient.mockResolvedValue({ patient: { ...AICHA, insurance_type: 'INSURED' }, contact: null })
    insurance.getInsuranceStatus.mockResolvedValue({ ...EXPIRED_STATUS, state: 'EXPIRING', valid_to: '2026-12-20', days_left: 4,
                                                     next_valid_from: '2026-12-21' })
    renderAt('/patients/p1')
    const banner = await screen.findByText(/expire le 20\/12\/2026/)
    expect(banner).toHaveTextContent('Une nouvelle carte prend le relais le 21/12/2026.')
    expect(banner).not.toHaveTextContent('Demandez')
  })
})

describe('validateCard', () => {
  it('refuse plus de 2 décimales', () =>
    expect(validateCard({ insurerId: 'i', cardNumber: 'C', policyNumber: 'P', subscriberName: 'S', validFrom: '2026-01-01',
                          validTo: '2027-01-01', rates: { CONSULTATION: '80.555' } }, '2026-12-16')?.field).toBe('rate.CONSULTATION'))
  const ok = { insurerId: 'i', cardNumber: 'C1', policyNumber: 'P', subscriberName: 'S', validFrom: '2026-01-01',
               validTo: '2026-12-31', rates: { CONSULTATION: '80', LABORATORY: '' } }
  it('accepte une carte complète', () => expect(validateCard(ok, '2026-12-16')).toBeNull())
  it('refuse une carte déjà expirée', () => expect(validateCard({ ...ok, validTo: '2026-12-15' }, '2026-12-16')?.field).toBe('validTo'))
  it('refuse une fin avant l’effet', () => expect(validateCard({ ...ok, validFrom: '2027-01-01' }, '2026-12-16')?.field).toBe('validTo'))
  it('exige au moins un taux', () => expect(validateCard({ ...ok, rates: { CONSULTATION: '0' } }, '2026-12-16')?.message).toMatch(/au moins un taux/))
  it('exige le n° de police et l’entité souscriptrice', () => {
    expect(validateCard({ ...ok, policyNumber: '  ' }, '2026-12-16')?.field).toBe('policyNumber')
    expect(validateCard({ ...ok, subscriberName: '' }, '2026-12-16')?.field).toBe('subscriberName')
  })
  it('refuse un taux au-delà de 100 %', () =>
    expect(validateCard({ ...ok, rates: { CONSULTATION: '120' } }, '2026-12-16')?.field).toBe('rate.CONSULTATION'))
})

describe('fiche patient', () => {
  it("ouvre le dossier en onglet et l'affiche dans le panneau de droite", async () => {
    loginAs(ACCUEIL)
    renderAt('/patients/p1')
    expect(await screen.findByRole('heading', { name: 'HOUNKPÈ Aïcha' })).toBeInTheDocument()
    const tabs = await screen.findByRole('group', { name: 'Dossiers ouverts' })
    expect(within(tabs).getByText('HOUNKPÈ')).toBeInTheDocument()
    const panel = screen.getByRole('complementary', { name: 'Contexte' })
    expect(within(panel).getByText('HOUNKPÈ Aïcha')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Modifier/ })).toHaveAttribute('href', '/patients/p1/modifier')
  })

  it('ferme un dossier ouvert', async () => {
    loginAs(ACCUEIL)
    renderAt('/patients/p1')
    await userEvent.click(await screen.findByRole('button', { name: 'Fermer le dossier de HOUNKPÈ Aïcha' }))
    expect(screen.queryByRole('group', { name: 'Dossiers ouverts' })).not.toBeInTheDocument()
  })
})

describe('validatePatientForm', () => {
  const base = { ...EMPTY_PATIENT_FORM, lastName: 'A', firstName: 'B', gender: 'F' as const, birthDate: '2000-01-01' }
  it('accepte une fiche complète', () => expect(validatePatientForm(base, '2026-12-13')).toBeNull())
  it('refuse une date future', () =>
    expect(validatePatientForm({ ...base, birthDate: '2027-01-01' }, '2026-12-13')?.field).toBe('birthDate'))
  it('exige le sexe', () => expect(validatePatientForm({ ...base, gender: '' }, '2026-12-13')?.field).toBe('gender'))
  it('exige le nom du contact si son téléphone est saisi', () =>
    expect(validatePatientForm({ ...base, contactPhone: '+229 01 90 00 00 00' }, '2026-12-13')?.field).toBe('contactName'))
  it('refuse un téléphone trop court', () =>
    expect(validatePatientForm({ ...base, phone: '1-----' }, '2026-12-13')?.field).toBe('phone'))
  it('refuse un téléphone de plus de 15 chiffres', () =>
    expect(validatePatientForm({ ...base, phone: '1234567890123456' }, '2026-12-13')?.field).toBe('phone'))
  it('ne compte pas l’indicatif du Bénin', () =>
    expect(validatePatientForm({ ...base, phone: '00229 01 90 11 22 33' }, '2026-12-13')).toBeNull())
})

describe('modification', () => {
  it('propose de recharger la fiche si quelqu’un l’a modifiée entre-temps', async () => {
    loginAs(ACCUEIL)
    service.updatePatient.mockRejectedValue(
      new patientService.PatientServiceError('La fiche a été modifiée entre-temps.', '40001'),
    )
    renderAt('/patients/p1/modifier')
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer les modifications' }))
    expect(service.updatePatient).toHaveBeenCalledWith('p1', AICHA.updated_at, expect.anything())
    const reload = await screen.findByRole('button', { name: 'Recharger la fiche' })
    service.getPatient.mockResolvedValue({ patient: { ...AICHA, occupation: 'Couturière', updated_at: '2026-12-13T08:00:00Z' }, contact: null })
    await userEvent.click(reload)
    expect(await screen.findByDisplayValue('Couturière')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Recharger la fiche' })).not.toBeInTheDocument()
  })
})

describe('résumé médical', () => {
  const INFIRMIER: UserContext = { ...ACCUEIL, userId: 'u-inf', permissions: ['patient.view', 'patient.view_medical', 'patient.edit_medical'] }
  const EMPTY: MedicalSummary = { allergies: [], history: [], treatments: [], none: null, mentions: [] }
  const allergy = (id: string, substance: string, severity: string | null, status = 'ACTIVE') => ({
    id, substance, severity, status, category: 'MEDICATION', reaction: null, recorded_at: '2026-12-20T09:00:00Z',
    recorder: { display_name: 'Dr Mensah' }, closer: null, closed_at: status === 'ACTIVE' ? null : '2026-12-21T09:00:00Z', close_reason: status === 'ACTIVE' ? null : 'test négatif',
  }) as unknown as Allergy
  const mention = (content: string, says_none = false) => ({
    topic: 'ALLERGIES', content, source: 'EMERGENCY', document_number: 'URG-2026-000001', noted_at: '2026-12-19T09:00:00Z', says_none,
  }) as MedicalMention

  beforeEach(() => {
    medical.getMedicalSummary.mockResolvedValue(EMPTY)
    medical.setNoneKnown.mockResolvedValue(undefined)
    medical.addAllergy.mockResolvedValue(undefined)
    medical.closeItem.mockResolvedValue(undefined)
  })

  it('ne confond pas « non renseigné » et « aucune connue »', () => {
    expect(allergyState(EMPTY).kind).toBe('UNKNOWN')
    expect(allergyState({ ...EMPTY, none: { no_known_allergies_at: '2026-12-20T09:00:00Z' } as MedicalSummary['none'] }).kind).toBe('NONE')
    expect(allergyState({ ...EMPTY, allergies: [allergy('a1', 'Iode', null, 'INACTIVE')] }).kind).toBe('UNKNOWN')
  })

  it('met les allergies graves en premier', () => {
    const state = allergyState({ ...EMPTY, allergies: [allergy('a1', 'Iode', 'MILD'), allergy('a2', 'Pénicilline', 'SEVERE')] })
    expect(state.kind === 'KNOWN' && state.allergies.map((a) => a.substance)).toEqual(['Pénicilline', 'Iode'])
  })

  it('ne montre que les textes d’ailleurs qui apportent quelque chose', () => {
    const summary = {
      ...EMPTY, allergies: [allergy('a1', 'Pénicilline', 'SEVERE')],
      mentions: [mention('penicilline (grave)'), mention('Aucune connue', true), mention('Pénicilline, arachide'), mention('pénicilline, Arachide')],
    }
    expect(usefulMentions(summary, 'ALLERGIES').map((m) => m.content)).toEqual(['Pénicilline, arachide'])
  })

  it('éteint le rappel une fois l’allergie reportée, sans masquer un mot de plus', () => {
    const left = (content: string, substance = 'Pénicilline', status = 'ACTIVE') =>
      usefulMentions({ ...EMPTY, allergies: [allergy('a1', substance, null, status)], mentions: [mention(content)] }, 'ALLERGIES').length
    expect(left('pénicilline (éruption)')).toBe(0)
    expect(left('Allergique à la pénicilline.')).toBe(0)
    expect(left('Œufs et lait', 'Œufs et lait')).toBe(0)
    expect(left('pénicilline arachide')).toBe(1)
    // Écartée le 21/12 : le texte du 19/12 est couvert ; un texte plus récent réapparaît.
    expect(left('Pénicilline', 'Pénicilline', 'INACTIVE')).toBe(0)
    const later = { ...mention('Pénicilline'), noted_at: '2026-12-25T09:00:00Z' }
    expect(usefulMentions({ ...EMPTY, allergies: [allergy('a1', 'Pénicilline', null, 'INACTIVE')], mentions: [later] }, 'ALLERGIES')).toHaveLength(1)
  })

  it('ne garde pas une saisie en cours en passant au dossier d’un autre patient', async () => {
    loginAs(INFIRMIER)
    service.getPatient.mockImplementation(async (id) => ({ patient: { ...AICHA, id, last_name: id === 'p2' ? 'DOSSOU' : 'HOUNKPÈ' }, contact: null }))
    const router = renderAt('/patients/p2')
    await screen.findByRole('button', { name: 'Ajouter une allergie' })
    await act(() => router.navigate('/patients/p1'))
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter une allergie' }))
    await userEvent.type(screen.getByLabelText('Allergie à'), 'Pénicilline')
    await act(() => router.navigate('/patients/p2'))
    expect((await screen.findAllByText(/DOSSOU/)).length).toBeGreaterThan(0)
    expect(screen.queryByLabelText('Allergie à')).not.toBeInTheDocument()
  })

  it('traitement au long cours : se cherche par nom ou DCI, jamais enregistré à moitié tapé', async () => {
    vi.mocked(searchMedicines).mockResolvedValue([{ id: 'n1', label: 'COUMA 5mg (DCI : WARFARINE)', row: null, note: null }])
    loginAs(INFIRMIER)
    renderAt('/patients/p1')
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un traitement' }))
    await userEvent.type(screen.getByLabelText('Médicament'), 'warfa')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choisissez une ligne de la liste')
    expect(medical.addTreatment).not.toHaveBeenCalled()
    await userEvent.click(screen.getByLabelText('Médicament'))
    await userEvent.click(await screen.findByRole('option', { name: /COUMA/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(medical.addTreatment).toHaveBeenCalled())
    expect(medical.addTreatment.mock.calls[0]).toEqual(['p1', expect.objectContaining({ medicationId: '', freeText: 'COUMA 5mg (DCI : WARFARINE)' })])
  })

  it('note « aucune allergie connue » en un clic', async () => {
    loginAs(INFIRMIER)
    renderAt('/patients/p1')
    expect(await screen.findByText(/Allergies non renseignées : posez la question/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Aucune allergie connue' }))
    await waitFor(() => expect(medical.setNoneKnown).toHaveBeenCalledWith('p1', 'ALLERGIES', true))
  })

  it('reporte dans le dossier une allergie écrite aux urgences', async () => {
    loginAs(INFIRMIER)
    medical.getMedicalSummary.mockResolvedValue({ ...EMPTY, mentions: [mention('Pénicilline')] })
    renderAt('/patients/p1')
    await userEvent.click(await screen.findByRole('button', { name: 'Reporter' }))
    expect(screen.getByLabelText('Allergie à')).toHaveValue('Pénicilline')
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'MEDICATION')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(medical.addAllergy).toHaveBeenCalledWith('p1', { substance: 'Pénicilline', category: 'MEDICATION', reaction: '', severity: '' }))
  })

  it('demande un motif pour écarter une allergie', async () => {
    loginAs(INFIRMIER)
    medical.getMedicalSummary.mockResolvedValue({ ...EMPTY, allergies: [allergy('a1', 'Pénicilline', 'SEVERE')] })
    renderAt('/patients/p1')
    await userEvent.click(await screen.findByRole('button', { name: 'Changer : Pénicilline' }))
    await userEvent.type(screen.getByLabelText('Motif'), 'test négatif')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(medical.closeItem).toHaveBeenCalledWith('ALLERGY', 'a1', 'INACTIVE', 'test négatif'))
  })

  it('range le dossier en onglets pour un soignant, pas pour l’accueil', async () => {
    loginAs(INFIRMIER)
    renderAt('/patients/p1?onglet=administratif')
    expect(await screen.findByRole('link', { name: 'Administratif' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { name: 'Coordonnées' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Antécédents' })).not.toBeInTheDocument()
  })

  it('laisse à l’accueil la fiche sur une page, sans contenu médical', async () => {
    loginAs(ACCUEIL)
    renderAt('/patients/p1')
    expect(await screen.findByRole('heading', { name: 'Coordonnées' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Rubriques du dossier' })).not.toBeInTheDocument()
    expect(medical.getMedicalSummary).not.toHaveBeenCalled()
  })
})
