import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import * as patientService from './services/patientService'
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

// La fiche patient affiche l'encadré « Venue du jour » du module File d'attente.
vi.mock('@/modules/queue/services/queueService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/queue/services/queueService')>()
  return { ...original, getOpenEncounter: vi.fn().mockResolvedValue(null) }
})

const auth = vi.mocked(authService)
const service = vi.mocked(patientService)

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
  birth_place: 'Cotonou',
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
})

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
