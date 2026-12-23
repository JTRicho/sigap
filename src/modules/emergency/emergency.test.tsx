import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { birthDateFromMonths } from '@/core/format/dates'
import * as patientService from '@/modules/patients/services/patientService'
import type { Patient } from '@/modules/patients/types'
import { EMPTY_VITAL_FORM } from '@/modules/vitals/types'
import { formatMinutes, groupBoard, signGroups, waitingLimit } from './components/emergencyDisplay'
import { toTriageVitals } from './components/triageForm'
import * as emergencyService from './services/emergencyService'
import type { BoardRow, TriageSign } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn(), searchPatients: vi.fn(), listRecentPatients: vi.fn(), findDuplicates: vi.fn() }
})
vi.mock('./services/emergencyService', () => ({
  getBoard: vi.fn(), listLevels: vi.fn(), listSigns: vi.fn(), registerArrival: vi.fn(), registerUnknown: vi.fn(),
  listAllSigns: vi.fn(), setLevel: vi.fn(), setSign: vi.fn(), suggestTriage: vi.fn(), saveTriage: vi.fn(), identifyPatient: vi.fn(), endWaiting: vi.fn(),
}))

const auth = vi.mocked(authService)
const patients = vi.mocked(patientService)
const service = vi.mocked(emergencyService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const ACCUEIL: UserContext = { ...BASE, userId: 'u-a', displayName: 'Accueil', permissions: ['patient.view', 'patient.create', 'emergency.view', 'emergency.register'] }
const INFIRMIER: UserContext = {
  ...BASE, userId: 'u-i', displayName: 'Estelle Infirmière',
  permissions: ['patient.view', 'emergency.view', 'emergency.view_record', 'emergency.register', 'emergency.triage'],
}
const AIDE: UserContext = { ...BASE, userId: 'u-as', displayName: 'Koffi', permissions: ['patient.view', 'emergency.view'] }

// Précision à la microseconde : la chaîne doit revenir telle quelle à la base.
const VERSION = '2026-12-23T09:00:00.123456+00:00'
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()

function row(id: string, over: Partial<BoardRow> = {}): BoardRow {
  return {
    visit_id: id, visit_number: `URG-2026-${id}`, status: 'WAITING', updated_at: VERSION, encounter_id: `e-${id}`, daily_number: 1,
    patient_id: `p-${id}`, patient_number: 'PAT-2026-000002', last_name: 'DOSSOU', first_name: 'Jean-Marc', middle_name: null,
    gender: 'M', birth_date: '1985-01-01', birth_date_is_estimated: false, identity_pending: false, reason: 'Accident de moto',
    arrival_mode: 'RESCUE', arrived_at: minutesAgo(30), triage_level: null, triage_name: null, triaged_at: null, see_before: null,
    location: null, observation_since: null, care_started_at: null, doctor_name: null, allergies: null, outcome: null, reserved_bed: null,
    ...over,
  } as BoardRow
}
const ROWS = [
  row('v1'),
  row('v2', { last_name: 'AGBO', first_name: 'Rita', gender: 'F', triage_level: 2, triage_name: 'Très urgent', see_before: minutesAgo(20) }),
  row('v3', { last_name: 'SOSSA', first_name: 'Luc', triage_level: 4, triage_name: 'Standard', see_before: minutesAgo(-90) }),
  row('v4', { last_name: 'INCONNU', first_name: 'Urgences 23-12 14h05', status: 'IN_CARE', triage_level: 1, triage_name: 'Immédiat',
              identity_pending: true, allergies: 'Pénicilline', doctor_name: 'Dr Mensah', location: 'Box 1' }),
]
const LEVELS = [
  { level: 1, name: 'Immédiat', max_wait_minutes: 0, description: null, updated_at: 'v-niveau' }, { level: 2, name: 'Très urgent', max_wait_minutes: 10, description: null, updated_at: 'v-niveau' },
  { level: 3, name: 'Urgent', max_wait_minutes: 60, description: null, updated_at: 'v-niveau' }, { level: 4, name: 'Standard', max_wait_minutes: 120, description: null, updated_at: 'v-niveau' },
  { level: 5, name: 'Non urgent', max_wait_minutes: 240, description: null, updated_at: 'v-niveau' },
]
const SIGNS: TriageSign[] = [
  { id: 's1', name: 'Convulsions en cours', level: 1, category: 'VITAL' }, { id: 's2', name: 'Morsure de serpent', level: 2, category: 'LOCAL' },
  { id: 's3', name: 'Ne tète plus', level: 2, category: 'CHILD' }, { id: 's4', name: 'Saignement pendant la grossesse', level: 2, category: 'PREGNANCY' },
]
const PATIENT = {
  id: 'p1', patient_number: 'PAT-2026-000009', last_name: 'KOUDJO', first_name: 'Awa', middle_name: null, gender: 'F',
  birth_date: '1990-01-01', birth_date_is_estimated: false, status: 'ACTIVE',
} as Patient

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
  vi.resetAllMocks()
  sessionStorage.clear()
  patients.getPatient.mockResolvedValue({ patient: PATIENT, contact: null })
  patients.listRecentPatients.mockResolvedValue([])
  patients.findDuplicates.mockResolvedValue([])
  service.getBoard.mockResolvedValue(ROWS)
  service.listLevels.mockResolvedValue(LEVELS)
  service.listSigns.mockResolvedValue(SIGNS)
  service.suggestTriage.mockImplementation(async (_id, f) =>
    f.signIds.includes('s2') ? { level: 2, reasons: [{ label: 'Morsure de serpent', level: 2 }] } : { level: null, reasons: [] })
})

describe('urgences : affichage', () => {
  it('range les patients et calcule les délais', () => {
    expect(groupBoard(ROWS).map((g) => g.rows.length)).toEqual([1, 2, 1, 0])
    expect(formatMinutes(125)).toBe('2 h 05')
    const now = Date.parse('2026-12-23T10:00:00Z')
    expect(waitingLimit({ status: 'WAITING', see_before: '2026-12-23T09:40:00Z' }, now)).toEqual({ late: true, text: 'Délai dépassé de 20 min' })
    expect(waitingLimit({ status: 'WAITING', see_before: '2026-12-23T10:10:00Z' }, now)).toEqual({ late: false, text: 'À voir dans 10 min au plus' })
    expect(waitingLimit({ status: 'IN_CARE', see_before: '2026-12-23T09:40:00Z' }, now)).toBeNull()
  })
  it('ne propose les signes d’enfant et de grossesse que s’ils peuvent concerner le patient', () => {
    const kinds = (gender: string, birth: string) => signGroups(SIGNS, { gender, birth_date: birth }).map((g) => g.category)
    expect(kinds('M', '1985-01-01')).toEqual(['VITAL', 'LOCAL'])
    expect(kinds('F', '1995-01-01')).toEqual(['VITAL', 'PREGNANCY', 'LOCAL'])
    expect(kinds('M', '2025-01-01')).toEqual(['VITAL', 'CHILD', 'LOCAL'])
  })
  it('accepte des constantes partielles et signale une valeur impossible', () => {
    expect(toTriageVitals(EMPTY_VITAL_FORM)).toEqual({ vitals: null, problem: null })
    expect(toTriageVitals({ ...EMPTY_VITAL_FORM, temperature: '39,5' }).vitals).toEqual({ temperature: 39.5 })
    expect(toTriageVitals({ ...EMPTY_VITAL_FORM, oxygenSaturation: '900' })).toMatchObject({ vitals: null, problem: { field: 'oxygenSaturation' } })
  })
})

describe('urgences : tableau', () => {
  it('montre à l’infirmier les patients, les retards et les allergies', async () => {
    loginAs(INFIRMIER)
    renderAt('/urgences')
    const waiting = await screen.findByRole('region', { name: 'Attendent le médecin (2)' })
    expect(within(waiting).getByText('Délai dépassé de 20 min')).toBeInTheDocument()
    expect(within(waiting).getByText('Orange · Très urgent')).toBeInTheDocument()
    expect(screen.getByText('Allergies : Pénicilline')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Trier : DOSSOU Jean-Marc' })).toHaveAttribute('href', '/urgences/v1/tri')
    expect(screen.getByRole('link', { name: /Compléter l’identité : INCONNU/ })).toHaveAttribute('href', '/urgences/v4/identite')
  })
  it('laisse l’aide-soignant regarder sans rien modifier', async () => {
    loginAs(AIDE)
    renderAt('/urgences')
    await screen.findByText('AGBO Rita')
    expect(screen.queryByRole('link', { name: /Trier/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Autres actions/ })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Enregistrer une arrivée' })).toBeNull()
  })
  it('renvoie un cas non urgent en consultation ordinaire', async () => {
    loginAs(INFIRMIER)
    service.endWaiting.mockResolvedValue({} as never)
    renderAt('/urgences')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Autres actions : AGBO Rita' }))
    expect(screen.queryByRole('button', { name: 'Renvoyer en consultation ordinaire' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Autres actions : SOSSA Luc' }))
    await user.click(screen.getByRole('button', { name: 'Renvoyer en consultation ordinaire' }))
    await user.click(screen.getByRole('button', { name: /^Confirmer/ }))
    expect(service.endWaiting).toHaveBeenCalledWith('redirect', { id: 'v3', updatedAt: VERSION }, '')
    expect(await screen.findByText('SOSSA Luc a rejoint la file d’attente ordinaire.')).toBeInTheDocument()
  })
  it('propose de repartir de la dernière version si le passage a changé', async () => {
    loginAs(INFIRMIER)
    service.endWaiting.mockRejectedValueOnce(new ServiceError('Ce passage a été modifié entre-temps. Rechargez-le.', '40001'))
    renderAt('/urgences')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Autres actions : DOSSOU Jean-Marc' }))
    await user.click(screen.getByRole('button', { name: 'Parti sans voir le médecin' }))
    await user.click(screen.getByRole('button', { name: /^Confirmer/ }))
    await user.click(await screen.findByRole('button', { name: 'Reprendre avec la dernière version' }))
    expect(screen.queryByText(/modifié entre-temps/)).toBeNull()
  })
})

describe('urgences : arrivée', () => {
  it('enregistre un patient connu et revient au tableau pour l’accueil', async () => {
    loginAs(ACCUEIL)
    service.registerArrival.mockResolvedValue({ id: 'v9', visit_number: 'URG-2026-000009' } as never)
    const router = renderAt('/urgences/arrivee?patient=p1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Enregistrer l’arrivée' }))
    expect(screen.getByText('Indiquez le motif de l’arrivée.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Motif de l’arrivée'), 'Fièvre')
    await user.selectOptions(screen.getByLabelText('Comment est-il arrivé ?'), 'WALK_IN')
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’arrivée' }))
    await waitFor(() => expect(service.registerArrival.mock.calls[0]?.[0]).toMatchObject({ patientId: 'p1', facilityId: 'f1', reason: 'Fièvre', mode: 'WALK_IN', arrivedAt: undefined }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/urgences'))
    expect(await screen.findByText(/Prévenez l’infirmier pour le tri/)).toBeInTheDocument()
  })
  it('garde le même envoi après une coupure du réseau', async () => {
    loginAs(ACCUEIL)
    service.registerArrival.mockRejectedValue(new ServiceError('Une erreur est survenue. Vérifiez le réseau puis réessayez.'))
    renderAt('/urgences/arrivee?patient=p1')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Motif de l’arrivée'), 'Fièvre')
    await user.selectOptions(screen.getByLabelText('Comment est-il arrivé ?'), 'WALK_IN')
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’arrivée' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('peut-être déjà enregistrée')
    // Une correction serait perdue si le premier envoi était passé : la saisie est figée.
    expect(screen.getByLabelText('Motif de l’arrivée')).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Renvoyer' }))
    await waitFor(() => expect(service.registerArrival).toHaveBeenCalledTimes(2))
    expect(service.registerArrival.mock.calls[1][0].requestId).toBe(service.registerArrival.mock.calls[0][0].requestId)
  })
  it('demande l’âge en mois pour un bébé inconnu, puis passe au tri', async () => {
    loginAs(INFIRMIER)
    service.registerUnknown.mockResolvedValue({ id: 'v1', visit_number: 'URG-2026-000009' } as never)
    const router = renderAt('/urgences/inconnu')
    const user = userEvent.setup()
    await user.selectOptions(await screen.findByLabelText('Sexe'), 'F')
    await user.type(screen.getByLabelText('Âge estimé (années)'), '0')
    await user.type(screen.getByLabelText('Motif de l’arrivée'), 'Convulsions')
    await user.selectOptions(screen.getByLabelText('Comment est-il arrivé ?'), 'POLICE')
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’arrivée' }))
    expect(screen.getByText(/l’âge en mois, de 0 à 11/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Âge total en mois'), '7')
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’arrivée' }))
    await waitFor(() => expect(service.registerUnknown.mock.calls[0]?.[0]).toMatchObject({ gender: 'F', age: 0, ageMonths: 7 }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/urgences/v1/tri'))
  })
  it('signale un patient déjà aux urgences', async () => {
    loginAs(ACCUEIL)
    service.getBoard.mockResolvedValue([row('v1', { patient_id: 'p1' })])
    renderAt('/urgences/arrivee?patient=p1')
    expect(await screen.findByText(/est déjà aux urgences/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enregistrer l’arrivée' })).toBeNull()
  })
  it('l’aide-soignant n’enregistre pas d’arrivée', async () => {
    loginAs(AIDE)
    renderAt('/urgences/inconnu')
    await waitFor(() => expect(screen.queryByLabelText('Motif de l’arrivée')).toBeNull())
    expect(service.registerUnknown).not.toHaveBeenCalled()
  })
})

describe('urgences : tri', () => {
  it('propose un niveau, demande pourquoi si on choisit moins grave, puis enregistre', async () => {
    loginAs(INFIRMIER)
    service.saveTriage.mockResolvedValue({} as never)
    renderAt('/urgences/v1/tri')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Morsure de serpent' }))
    expect(await screen.findByText('Niveau proposé :', undefined, { timeout: 3000 })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Température (°C)'), '38,2')
    await user.click(screen.getByRole('radio', { name: /Standard/ }))
    await waitFor(() => expect(screen.getByLabelText(/Pourquoi un niveau moins grave/)).toBeInTheDocument(), { timeout: 3000 })
    await user.click(screen.getByRole('button', { name: 'Enregistrer le tri' }))
    expect(service.saveTriage).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText(/Pourquoi un niveau moins grave/), 'Serpent non venimeux')
    await user.click(screen.getByRole('button', { name: 'Enregistrer le tri' }))
    await waitFor(() => expect(service.saveTriage).toHaveBeenCalledWith({ id: 'v1', updatedAt: VERSION },
      expect.objectContaining({ level: 4, signIds: ['s2'], vitals: { temperature: 38.2 }, overrideReason: 'Serpent non venimeux' })))
    expect(await screen.findByText('DOSSOU Jean-Marc : vert, Standard.')).toBeInTheDocument()
  })
  it('demande l’explication quand c’est la base qui la réclame', async () => {
    loginAs(INFIRMIER)
    service.saveTriage.mockRejectedValueOnce(new ServiceError('Le niveau proposé est plus grave (niveau 1).', '22023', 'OVERRIDE_REASON'))
    renderAt('/urgences/v1/tri')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('radio', { name: /Non urgent/ }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer le tri' }))
    expect(await screen.findByLabelText(/Pourquoi un niveau moins grave/)).toBeInTheDocument()
  })
  it('n’exige plus d’explication quand on choisit ensuite un niveau plus grave', async () => {
    loginAs(INFIRMIER)
    service.saveTriage.mockRejectedValueOnce(new ServiceError('Le niveau proposé est plus grave (niveau 1).', '22023', 'OVERRIDE_REASON'))
    service.saveTriage.mockResolvedValue({} as never)
    renderAt('/urgences/v1/tri')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('radio', { name: /Non urgent/ }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer le tri' }))
    await screen.findByLabelText(/Pourquoi un niveau moins grave/)
    await user.click(screen.getByRole('radio', { name: /Immédiat/ }))
    expect(screen.queryByLabelText(/Pourquoi un niveau moins grave/)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Enregistrer le tri' }))
    await waitFor(() => expect(service.saveTriage).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ level: 1, overrideReason: '' })))
  })
  it('un signe retiré par l’administrateur pendant la saisie ne fait rien perdre', async () => {
    loginAs(INFIRMIER)
    service.saveTriage.mockRejectedValueOnce(new ServiceError('Un signe de gravité n’existe plus. Rechargez la page.', '22023'))
    service.saveTriage.mockResolvedValue({} as never)
    renderAt('/urgences/v1/tri')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Convulsions en cours' }))
    await user.click(screen.getByRole('checkbox', { name: 'Morsure de serpent' }))
    await user.type(screen.getByLabelText('Température (°C)'), '38,2')
    await user.click(screen.getByRole('radio', { name: /Immédiat/ }))
    service.listSigns.mockResolvedValue(SIGNS.filter((s) => s.id !== 's2'))
    await user.click(screen.getByRole('button', { name: 'Enregistrer le tri' }))
    expect(await screen.findByText(/vient de retirer du tri : « Morsure de serpent »/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enregistrer le tri' }))
    await waitFor(() => expect(service.saveTriage).toHaveBeenLastCalledWith(expect.anything(),
      expect.objectContaining({ level: 1, signIds: ['s1'], vitals: { temperature: 38.2 } })))
  })
  it('garde l’allergie notée entre-temps par un collègue', async () => {
    loginAs(INFIRMIER)
    service.getBoard.mockResolvedValue([row('v1', { allergies: 'Aucune connue' })])
    service.saveTriage.mockRejectedValueOnce(new ServiceError('Ce passage a été modifié.', '40001'))
    service.saveTriage.mockResolvedValue({} as never)
    renderAt('/urgences/v1/tri')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('radio', { name: /Immédiat/ }))
    service.getBoard.mockResolvedValue([row('v1', { allergies: 'Pénicilline', updated_at: 'V2' })])
    await user.click(screen.getByRole('button', { name: 'Enregistrer le tri' }))
    expect(await screen.findByText(/Un collègue a modifié ce passage.*allergies : Pénicilline/)).toBeInTheDocument()
    expect(screen.getByLabelText('Allergies')).toHaveValue('Pénicilline')
    await user.click(screen.getByRole('button', { name: 'Reprendre avec la dernière version' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer le tri' }))
    await waitFor(() => expect(service.saveTriage).toHaveBeenLastCalledWith({ id: 'v1', updatedAt: 'V2' }, expect.objectContaining({ allergies: '' })))
  })
  it('dit que la proposition est indisponible au lieu de « aucun niveau »', async () => {
    loginAs(INFIRMIER)
    service.suggestTriage.mockRejectedValue(new ServiceError('Une erreur est survenue.'))
    renderAt('/urgences/v1/tri')
    expect(await screen.findByText(/Proposition indisponible/, undefined, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.queryByText(/Aucun niveau proposé/)).toBeNull()
  })
  it('refuse une constante impossible au lieu de l’ignorer', async () => {
    loginAs(INFIRMIER)
    renderAt('/urgences/v1/tri')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Saturation (%)'), '900')
    await user.click(screen.getByRole('radio', { name: /Non urgent/ }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer le tri' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Saturation')
    expect(service.saveTriage).not.toHaveBeenCalled()
  })
})

describe('urgences : identité et fiche patient', () => {
  it('demande les mois avant 2 ans, pour que les repères du bébé restent justes', async () => {
    expect(birthDateFromMonths(1, '2026-12-23')).toBe('2026-11-23')
    expect(birthDateFromMonths(1, '2026-03-31')).toBe('2026-02-28')
    loginAs(INFIRMIER)
    service.identifyPatient.mockResolvedValue({} as never)
    renderAt('/urgences/v4/identite')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Nom'), 'Kiki')
    await user.type(screen.getByLabelText('Prénom(s)'), 'Paul')
    await user.type(screen.getByLabelText('ou âge estimé (années)'), '1')
    await user.type(screen.getByLabelText('Âge total en mois'), '3')
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’identité' }))
    expect(screen.getByRole('alert')).toHaveTextContent('de 12 à 23')
    await user.clear(screen.getByLabelText('Âge total en mois'))
    await user.type(screen.getByLabelText('Âge total en mois'), '15')
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’identité' }))
    await waitFor(() => expect(service.identifyPatient.mock.calls[0]?.[1].birthDate).toBe(birthDateFromMonths(15)))
  })
  it('complète l’identité d’un inconnu en gardant l’âge estimé', async () => {
    loginAs(INFIRMIER)
    service.identifyPatient.mockResolvedValue({} as never)
    renderAt('/urgences/v4/identite')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Nom'), 'Kiki')
    await user.type(screen.getByLabelText('Prénom(s)'), 'Paul')
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’identité' }))
    await waitFor(() => expect(service.identifyPatient).toHaveBeenCalledWith({ id: 'v4', updatedAt: VERSION },
      expect.objectContaining({ lastName: 'Kiki', firstName: 'Paul', gender: 'M', birthDate: '1985-01-01', birthDateIsEstimated: true })))
    expect(await screen.findByText('Identité complétée : KIKI Paul.')).toBeInTheDocument()
  })
  it('propose l’enregistrement aux urgences sur la fiche patient', async () => {
    loginAs(ACCUEIL)
    renderAt('/patients/p1')
    expect(await screen.findByRole('link', { name: 'Enregistrer aux urgences' })).toHaveAttribute('href', '/urgences/arrivee?patient=p1')
  })
})

describe('urgences : réglages du tri', () => {
  const ADMIN: UserContext = { ...BASE, userId: 'u-admin', displayName: 'Admin', permissions: ['admin.manage_settings'] }
  it('l’administrateur arrive sur les réglages, sans voir les patients, et change un délai', async () => {
    loginAs(ADMIN)
    service.listAllSigns.mockResolvedValue(SIGNS.map((s) => ({ ...s, is_active: true, updated_at: 'v-signe' })))
    service.setLevel.mockResolvedValue()
    const router = renderAt('/urgences')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Modifier le niveau Orange' }))
    expect(router.state.location.pathname).toBe('/urgences/reglages')
    expect(service.getBoard).not.toHaveBeenCalled()
    const minutes = screen.getByLabelText('Attente maximale (minutes)')
    await user.clear(minutes)
    await user.type(minutes, '15')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.setLevel).toHaveBeenCalledWith({ level: 2, name: 'Très urgent', minutes: 15, description: '', updatedAt: 'v-niveau' }))
  })
  it('retire un signe du tri sans l’effacer', async () => {
    loginAs(ADMIN)
    service.listAllSigns.mockResolvedValue(SIGNS.map((s) => ({ ...s, is_active: true, updated_at: 'v-signe' })))
    service.setSign.mockResolvedValue()
    renderAt('/urgences/reglages')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Modifier : Morsure de serpent' }))
    await user.click(screen.getByLabelText('Proposé pendant le tri'))
    await user.click(screen.getByRole('button', { name: 'Enregistrer le signe' }))
    await waitFor(() => expect(service.setSign).toHaveBeenCalledWith({ id: 's2', name: 'Morsure de serpent', level: 2, category: 'LOCAL', isActive: false, updatedAt: 'v-signe' }))
  })
  it('l’infirmier ne règle pas le tri', async () => {
    loginAs(INFIRMIER)
    renderAt('/urgences/reglages')
    expect(await screen.findByText(/réglages du tri/)).toBeInTheDocument()
    expect(service.listAllSigns).not.toHaveBeenCalled()
  })
})
