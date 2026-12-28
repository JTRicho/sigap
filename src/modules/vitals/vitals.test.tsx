import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import * as patientService from '@/modules/patients/services/patientService'
import type { Patient } from '@/modules/patients/types'
import { ServiceError } from '@/core/data/serviceError'
import * as vitalsService from './services/vitalsService'
import type { VitalSignsWithAuthor } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
})
vi.mock('@/modules/queue/services/queueService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/queue/services/queueService')>()
  return { ...original, getOpenEncounter: vi.fn().mockResolvedValue(null), subscribeToTickets: vi.fn(() => () => {}),
           listQueues: vi.fn().mockResolvedValue([]), getBoard: vi.fn().mockResolvedValue([]) }
})
vi.mock('./services/vitalsService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/vitalsService')>()
  return {
    ...original,
    listForPatient: vi.fn(),
    listToday: vi.fn(),
    getVitalSigns: vi.fn(),
    recordVitalSigns: vi.fn(),
    correctVitalSigns: vi.fn(),
    markEnteredInError: vi.fn(),
  }
})

const auth = vi.mocked(authService)
const patients = vi.mocked(patientService)
const service = vi.mocked(vitalsService)

const AIDE: UserContext = {
  userId: 'u-aide',
  displayName: 'Koffi Aide-soignant',
  roleLabels: ['Aide-soignant'],
  facilityId: 'f1',
  facilityName: 'Clinique Sainte Léonie — Cotonou',
  permissions: ['patient.view', 'queue.view', 'queue.call', 'vitals.view', 'vitals.create', 'vitals.update'],
}
const CAISSIER: UserContext = { ...AIDE, userId: 'u-caisse', permissions: ['patient.view', 'queue.view'] }

const PATIENT = {
  id: 'p1', organization_id: 'o1', facility_id: 'f1', patient_number: 'PAT-2026-000002', last_name: 'DOSSOU',
  first_name: 'Jean-Marc', middle_name: null, gender: 'M', birth_date: '1985-01-01', birth_date_is_estimated: true,
  birth_place: null, national_id: null, nationality: null, marital_status: null, occupation: null, phone: null, email: null,
  address: null, blood_group: null, photo_path: null, status: 'ACTIVE', search_text: '', created_at: '2026-12-13T07:00:00Z',
  created_by: null, updated_at: '2026-12-13T07:00:00Z', updated_by: null,
} as Patient

const MEASURE = {
  id: 'v1', organization_id: 'o1', facility_id: 'f1', patient_id: 'p1', encounter_id: 'e1', recorded_by: 'u-aide',
  recorded_at: '2026-12-13T08:15:00Z', temperature: 38.4, heart_rate: 96, respiratory_rate: null, systolic_bp: 150,
  diastolic_bp: 95, oxygen_saturation: 97, weight: 72.5, height: 175, bmi: 23.7, notes: 'Fièvre', status: 'ACTIVE',
  created_at: '', created_by: null, updated_at: '2026-12-13T08:15:00Z', updated_by: null,
  recorded_by_name: 'Koffi Aide-soignant',
} as VitalSignsWithAuthor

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
  patients.getPatient.mockResolvedValue({ patient: PATIENT, contact: null })
  service.listForPatient.mockResolvedValue([MEASURE])
})

describe('saisie des constantes', () => {
  it('depuis la file : enregistre, termine le passage et revient à la file', async () => {
    loginAs(AIDE)
    service.recordVitalSigns.mockResolvedValue(MEASURE)
    const router = renderAt('/constantes/saisie?patient=p1&venue=e1&ticket=t1&suite=Caisse')
    await userEvent.type(await screen.findByLabelText('Température'), '38,4')
    await userEvent.type(screen.getByLabelText('Maxima'), '135')
    await userEvent.type(screen.getByLabelText('Minima'), '85')
    await userEvent.type(screen.getByLabelText('Poids'), '72,5')
    await userEvent.type(screen.getByLabelText('Taille'), '175')
    expect(screen.getByText('23,7')).toBeInTheDocument()
    expect(screen.getByText('Élevée (repère adulte)')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer et envoyer à : Caisse' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/file-attente'))
    const [input] = service.recordVitalSigns.mock.calls[0]
    expect(input).toMatchObject({
      patientId: 'p1', facilityId: 'f1', encounterId: 'e1', completeTicketId: 't1',
      measures: { temperature: 38.4, systolicBp: 135, diastolicBp: 85, weight: 72.5, height: 175, heartRate: null },
    })
  })

  it('depuis la fiche : enregistre sans ticket et revient à la fiche', async () => {
    loginAs(AIDE)
    service.recordVitalSigns.mockResolvedValue(MEASURE)
    const router = renderAt('/constantes/saisie?patient=p1')
    await userEvent.type(await screen.findByLabelText('Poids'), '70')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/patients/p1'))
    expect(service.recordVitalSigns.mock.calls[0][0]).toMatchObject({ completeTicketId: undefined, encounterId: undefined })
  })

  it('si le passage ne peut pas être terminé, propose de garder les mesures sans toucher à la file', async () => {
    loginAs(AIDE)
    service.recordVitalSigns
      .mockRejectedValueOnce(new ServiceError('Ce patient n’est pas en cours de prise en charge.', '22023'))
      .mockResolvedValueOnce(MEASURE)
    const router = renderAt('/constantes/saisie?patient=p1&venue=e1&ticket=t1&suite=Caisse')
    await userEvent.type(await screen.findByLabelText('Poids'), '70')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer et envoyer à : Caisse' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ce patient n’est pas en cours de prise en charge.')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer sans terminer le passage' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/file-attente'))
    expect(service.recordVitalSigns.mock.calls[1][0]).toMatchObject({ completeTicketId: undefined, encounterId: 'e1' })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('refuse une saisie vide sans appeler la base', async () => {
    loginAs(AIDE)
    renderAt('/constantes/saisie?patient=p1')
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Saisissez au moins une mesure.')
    expect(service.recordVitalSigns).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Température')).toHaveFocus()
  })

  it('refuse la saisie au caissier', async () => {
    loginAs(CAISSIER)
    renderAt('/constantes/saisie?patient=p1')
    expect(await screen.findByRole('heading', { name: 'Accès non autorisé' })).toBeInTheDocument()
  })
})

describe('constantes sur la fiche patient', () => {
  it('affiche les dernières mesures, signale les valeurs à surveiller et propose de corriger', async () => {
    loginAs(AIDE)
    renderAt('/patients/p1')
    const card = await screen.findByRole('region', { name: 'Constantes' })
    const table = await within(card).findByRole('table', { name: 'Dernières constantes du patient' })
    expect(within(table).getByText('150/95')).toBeInTheDocument()
    expect(within(table).getAllByText('(élevée)', { exact: false }).length).toBeGreaterThanOrEqual(2)
    expect(within(card).getByRole('link', { name: 'Corriger' })).toHaveAttribute('href', '/constantes/v1/corriger')
    expect(within(card).getByRole('link', { name: 'Saisir des constantes' })).toHaveAttribute('href', '/constantes/saisie?patient=p1')
  })

  it("n'apparaît pas pour un rôle sans droit sur les constantes", async () => {
    loginAs(CAISSIER)
    renderAt('/patients/p1')
    await screen.findByRole('heading', { name: 'DOSSOU Jean-Marc' })
    expect(screen.queryByRole('region', { name: 'Constantes' })).not.toBeInTheDocument()
    expect(service.listForPatient).not.toHaveBeenCalled()
  })
})

describe('correction', () => {
  it('corrige une saisie en envoyant la date de dernière modification', async () => {
    loginAs(AIDE)
    service.getVitalSigns.mockResolvedValue(MEASURE)
    service.correctVitalSigns.mockResolvedValue(MEASURE)
    const router = renderAt('/constantes/v1/corriger')
    const weight = await screen.findByLabelText('Poids')
    expect(weight).toHaveValue('72,5')
    await userEvent.clear(weight)
    await userEvent.type(weight, '73,5')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la correction' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/patients/p1'))
    expect(service.correctVitalSigns).toHaveBeenCalledWith('v1', MEASURE.updated_at, expect.objectContaining({ weight: 73.5 }))
  })

  it('annule une saisie faite sur le mauvais patient, après confirmation', async () => {
    loginAs(AIDE)
    service.getVitalSigns.mockResolvedValue(MEASURE)
    service.markEnteredInError.mockResolvedValue(MEASURE)
    renderAt('/constantes/v1/corriger')
    await userEvent.click(await screen.findByRole('button', { name: 'Saisie faite sur le mauvais patient' }))
    expect(service.markEnteredInError).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer l’annulation de la saisie' }))
    expect(service.markEnteredInError).toHaveBeenCalledWith('v1', MEASURE.updated_at)
  })
})
