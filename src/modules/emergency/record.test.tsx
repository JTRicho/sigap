import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as hospitalizationService from '@/modules/hospitalization/services/hospitalizationService'
import * as pharmacyService from '@/modules/pharmacy/services/pharmacyService'
import { billingText, canStillNote, careGroup } from './components/recordDisplay'
import * as emergencyService from './services/emergencyService'
import * as recordService from './services/recordService'
import type { Care, Visit, VisitConsultation, VisitRecord } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn() }
})
vi.mock('./services/emergencyService', () => ({ getBoard: vi.fn(), listLevels: vi.fn(), listSigns: vi.fn() }))
vi.mock('./services/recordService', () => ({
  getRecord: vi.fn(), getVisitOfEncounter: vi.fn(), listForPatient: vi.fn(), getBilling: vi.fn(), listDoctors: vi.fn(), startCare: vi.fn(), restartConsultation: vi.fn(),
  updateVisit: vi.fn(), decideOutcome: vi.fn(), revokeOutcome: vi.fn(), correctDeath: vi.fn(), confirmDeparture: vi.fn(), listCares: vi.fn(), listPendingOrders: vi.fn(),
  listUnlinked: vi.fn(), orderCare: vi.fn(), recordCare: vi.fn(), recordVerbalCare: vi.fn(), answerVerbalCare: vi.fn(), closeCare: vi.fn(),
}))
vi.mock('@/modules/hospitalization/services/hospitalizationService', () => ({
  listForPatient: vi.fn(), listServices: vi.fn(), listDoctors: vi.fn(),
}))
vi.mock('@/modules/pharmacy/services/pharmacyService', () => ({
  getAvailability: vi.fn(), listPatientItems: vi.fn(), listServiceItems: vi.fn(), listItemBatches: vi.fn(), listServices: vi.fn(),
}))

const service = vi.mocked(recordService)
const hospital = vi.mocked(hospitalizationService)
const VERSION = '2026-12-23T09:00:00.123456+00:00'
const NEWER = '2026-12-23T09:05:00.654321+00:00'
const MEDECIN = ['patient.view', 'consultation.view', 'emergency.view', 'emergency.view_record', 'emergency.triage', 'emergency.treat', 'emergency.care']
const INFIRMIER = ['patient.view', 'emergency.view', 'emergency.view_record', 'emergency.triage', 'emergency.care']

const SIGNED: VisitConsultation = {
  id: 'c1', consultation_number: 'CON-1', encounter_id: 'e1', status: 'SIGNED', consultation_date: '2026-12-23T09:10:00Z', doctor_id: 'u1', doctorName: 'Dr Bio',
}
function record(visit: Partial<Visit> = {}, over: Partial<VisitRecord> = {}): VisitRecord {
  return {
    visit: {
      id: 'v1', visit_number: 'URG-1', facility_id: 'f1', encounter_id: 'e1', patient_id: 'p1', status: 'IN_CARE', updated_at: VERSION,
      reason: 'Morsure de serpent', arrival_mode: 'RESCUE', arrived_at: '2026-12-23T08:00:00Z', triage_level: 1, allergies: 'Pénicilline',
      location: 'Box 1', identity_pending: false, observation_since: null, outcome: null, departed_at: null, care_started_at: '2026-12-23T08:10:00Z',
      ...visit,
    } as Visit,
    patient: {
      id: 'p1', patient_number: 'PAT-1', last_name: 'TOSSOU', first_name: 'Gildas', middle_name: null, gender: 'M', birth_date: '1980-01-01',
      birth_date_is_estimated: false, status: 'ACTIVE',
    } as VisitRecord['patient'],
    registeredByName: null, careStartedByName: 'Dr Bio', outcomeByName: null, departedByName: null, deathCorrectedByName: null, cancelledByName: null, admission: null,
    triages: [], consultations: [SIGNED], ...over,
  }
}
const care = (over: Partial<Care> = {}) => ({
  id: 'k1', care_type: 'MONITORING', label: 'Glycémie', status: 'ORDERED', verbal_status: null, ordered_by: 'u1', orderedByName: 'Dr Bio',
  ordered_at: '2026-12-23T09:00:00Z', performed_at: null, performed_by: null, performedByName: null, product_id: null, dose: null, route: null,
  instructions: null, dose_given: null, result: null, note: null, override_reason: null, not_done_reason: null, closed_reason: null, verbal_note: null,
  product_source: null, products: [], updated_at: VERSION, ...over,
}) as Care

function open(permissions: string[], userId = 'u1', path = '/urgences/v1', roleCodes: string[] = []) {
  vi.mocked(authService).onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: userId } } as never))
    return () => {}
  })
  vi.mocked(authService).loadUserContext.mockResolvedValue({
    userId, displayName: 'Moi', roleLabels: [], facilityId: 'f1', facilityName: 'Clinique', permissions, roleCodes,
  })
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  vi.resetAllMocks()
  sessionStorage.clear()
  vi.mocked(emergencyService).listLevels.mockResolvedValue([{ level: 1, name: 'Immédiat', max_wait_minutes: 0, description: null, updated_at: 'v-niveau' }])
  vi.mocked(emergencyService).getBoard.mockResolvedValue([])
  vi.mocked(pharmacyService).getAvailability.mockResolvedValue([])
  service.getRecord.mockResolvedValue(record())
  service.getBilling.mockResolvedValue({ status: 'NOTHING_DUE', unbilled_consultation: false, unbilled_cares: 0, amount_due: 0, mismatched_cares: 0 })
  service.listCares.mockResolvedValue([])
  service.listUnlinked.mockResolvedValue([])
  service.listPendingOrders.mockResolvedValue([])
  service.listDoctors.mockResolvedValue([{ id: 'u1', name: 'Dr Bio' }])
  hospital.listForPatient.mockResolvedValue([])
  hospital.listServices.mockResolvedValue([{ id: 's1', name: 'Médecine' }] as never)
  hospital.listDoctors.mockResolvedValue([{ id: 'u1', name: 'Dr Bio' }] as never)
})

describe('dossier des urgences : affichage', () => {
  it('range les soins, compte 24 heures après le départ et résume le paiement', () => {
    expect(careGroup({ status: 'DONE', verbal_status: 'PENDING' })).toBe('verbal')
    expect(careGroup({ status: 'ENTERED_IN_ERROR', verbal_status: 'PENDING' })).toBe('closed')
    const now = Date.parse('2026-12-24T10:00:00Z')
    expect(canStillNote({ status: 'CLOSED', departed_at: '2026-12-23T10:30:00Z' }, now)).toBe(true)
    expect(canStillNote({ status: 'CLOSED', departed_at: '2026-12-23T09:30:00Z' }, now)).toBe(false)
    expect(canStillNote({ status: 'CANCELLED', departed_at: null }, now)).toBe(false)
    expect(billingText({ status: 'TO_BILL', unbilled_consultation: true, unbilled_cares: 2, amount_due: 0, mismatched_cares: 0 }))
      .toBe('À passer à la caisse : la consultation d’urgence et 2 soins')
    expect(billingText({ status: 'SETTLED', unbilled_consultation: false, unbilled_cares: 0, amount_due: 0, mismatched_cares: 1 })).toMatch(/à vérifier/)
    expect(billingText({ status: 'DUE', unbilled_consultation: false, unbilled_cares: 0, amount_due: null, mismatched_cares: 0 })).toBe('Une facture reste à payer')
  })
  it('ne laisse pas l’infirmier décider ni prescrire', async () => {
    service.listCares.mockResolvedValue([care()])
    open(INFIRMIER, 'u2')
    expect(await screen.findByRole('button', { name: 'Noter : Glycémie' })).toBeInTheDocument()
    expect(screen.getByText('Allergies : Pénicilline')).toBeInTheDocument()
    for (const name of ['Décider la suite', 'Prescrire un soin', 'Nouvelle consultation', 'Annuler : Glycémie']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
  })
})

describe('dossier des urgences : consultation et suite', () => {
  it('prend en charge et ouvre la consultation, qui revient au dossier', async () => {
    service.getRecord.mockResolvedValue(record({ status: 'WAITING' }, { consultations: [] }))
    service.startCare.mockResolvedValue({ consultation_id: 'c9' } as never)
    const router = open(MEDECIN)
    await userEvent.click(await screen.findByRole('button', { name: 'Prendre en charge : TOSSOU Gildas' }))
    await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe('/consultations/c9?urgence=v1'))
    expect(service.startCare).toHaveBeenCalledWith({ id: 'v1', updatedAt: VERSION })
  })
  it('n’ouvre la décision qu’après la signature', async () => {
    service.getRecord.mockResolvedValue(record({}, { consultations: [{ ...SIGNED, status: 'DRAFT' }] }))
    open(MEDECIN)
    expect(await screen.findByRole('link', { name: 'Continuer la consultation' })).toHaveAttribute('href', '/consultations/c1?urgence=v1')
    expect(screen.queryByRole('button', { name: 'Décider la suite' })).toBeNull()
  })
  it('demande l’hospitalisation avec le service et le médecin', async () => {
    service.decideOutcome.mockResolvedValue({ status: 'ORIENTED' } as never)
    open(MEDECIN)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Décider la suite' }))
    expect(screen.queryByRole('option', { name: 'Maternité' })).toBeNull()
    await user.selectOptions(await screen.findByLabelText('Suite'), 'HOSPITALIZED')
    await screen.findByRole('option', { name: 'Médecine' })
    await user.click(screen.getByRole('button', { name: 'Enregistrer la suite' }))
    expect(screen.getByText('Choisissez le service.')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Service'), 's1')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la suite' }))
    await screen.findByText(/Hospitalisation demandée/)
    expect(service.decideOutcome).toHaveBeenCalledWith({ id: 'v1', updatedAt: VERSION }, expect.objectContaining({
      outcome: 'HOSPITALIZED', admission: { serviceId: 's1', doctorId: 'u1', reason: 'Morsure de serpent' },
    }))
  })
  it('fait relire un décès avant de l’enregistrer', async () => {
    service.decideOutcome.mockResolvedValue({ status: 'ORIENTED' } as never)
    open(MEDECIN)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Décider la suite' }))
    await user.selectOptions(await screen.findByLabelText('Suite'), 'DECEASED')
    await user.type(screen.getByLabelText('Date et heure du décès'), '2026-12-23T09:30')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la suite' }))
    expect(service.decideOutcome).not.toHaveBeenCalled()
    await user.click(within(screen.getByRole('group', { name: 'Confirmer le décès' })).getByRole('button', { name: 'Déclarer le décès' }))
    await waitFor(() => expect(service.decideOutcome).toHaveBeenCalledTimes(1))
  })
  it('confirme le départ en rappelant les soins oubliés, sans bloquer', async () => {
    service.getRecord.mockResolvedValue(record({ status: 'ORIENTED', outcome: 'HOME' }))
    service.listCares.mockResolvedValue([care()])
    service.confirmDeparture.mockResolvedValue({ status: 'CLOSED', open_cares: 1 } as never)
    open(INFIRMIER, 'u2')
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmer le départ' }))
    expect(await screen.findByText(/pas encore notés : Glycémie/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Le patient est parti' }))
    expect(await screen.findByText(/Il reste 1 soin à noter/)).toBeInTheDocument()
  })
  it('n’écrase pas l’allergie notée par un collègue pendant la saisie', async () => {
    open(INFIRMIER, 'u2')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Place, observation, allergies' }))
    const place = await screen.findByLabelText(/^Place .box/)
    await user.clear(place)
    await user.type(place, 'Box 2')
    service.updateVisit.mockRejectedValueOnce(new ServiceError('Ce passage a changé.', '40001')).mockResolvedValue({} as never)
    service.getRecord.mockResolvedValue(record({ updated_at: NEWER, allergies: 'Pénicilline ; Aspirine' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await screen.findByText('Ce passage a changé.')
    await waitFor(() => expect(screen.getByLabelText(/^Allergies/)).toHaveValue('Pénicilline ; Aspirine'))
    await user.click(within(screen.getByRole('alert')).getByRole('button'))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.updateVisit).toHaveBeenLastCalledWith({ id: 'v1', updatedAt: NEWER },
      { location: 'Box 2', allergies: 'Pénicilline ; Aspirine', inObservation: false }))
  })
})

describe('dossier des urgences : sécurité de la saisie', () => {
  it('fait confirmer une allergie qui disparaît', async () => {
    service.updateVisit.mockResolvedValue({} as never)
    open(INFIRMIER, 'u2')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Place, observation, allergies' }))
    const field = await screen.findByLabelText(/^Allergies/)
    await user.clear(field)
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(screen.getByText(/Écrivez les allergies/)).toBeInTheDocument()
    await user.type(field, 'Aucune connue')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(screen.getByText(/confirmez-vous le remplacement/)).toBeInTheDocument()
    expect(service.updateVisit).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Oui, remplacer et enregistrer' }))
    await waitFor(() => expect(service.updateVisit).toHaveBeenCalledTimes(1))
  })
  it('garde les consignes écrites quand un confrère a déjà décidé', async () => {
    open(MEDECIN)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Décider la suite' }))
    await user.selectOptions(await screen.findByLabelText('Suite'), 'HOME')
    await user.type(screen.getByLabelText(/^Consignes pour la maison/), 'Revenir si fièvre')
    service.decideOutcome.mockRejectedValue(new ServiceError('Ce passage a changé.', '40001'))
    service.getRecord.mockResolvedValue(record({ status: 'ORIENTED', outcome: 'HOME', updated_at: NEWER }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer la suite' }))
    expect(await screen.findByText(/cette action n’est plus possible/)).toBeInTheDocument()
    expect(screen.getByLabelText(/^Consignes pour la maison/)).toHaveValue('Revenir si fièvre')
    expect(screen.getByRole('button', { name: 'Enregistrer la suite' })).toBeDisabled()
  })
})

describe('dossier des urgences : soins', () => {
  it('prescrit, et fait confirmer un doublon', async () => {
    service.orderCare.mockRejectedValueOnce(new ServiceError('Déjà prescrit.', '23505', 'CONFIRM_DUPLICATE')).mockResolvedValue()
    open(MEDECIN)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Prescrire un soin' }))
    const form = screen.getByRole('form', { name: 'Prescription' })
    await user.selectOptions(within(form).getByLabelText('Type de soin'), 'MONITORING')
    await user.type(within(form).getByLabelText('Soin à faire'), 'Glycémie')
    await user.click(within(form).getByRole('button', { name: 'Prescrire' }))
    await user.click(await within(form).findByRole('button', { name: /prescrire quand même/ }))
    await screen.findByText(/^Prescrit : Glycémie/)
    expect(service.orderCare.mock.calls[1]?.[0]).toMatchObject({ visitId: 'v1', label: 'Glycémie', confirmDuplicate: true })
  })
  it('note un ordre oral avec le médecin nommé', async () => {
    service.recordVerbalCare.mockResolvedValue()
    open(INFIRMIER, 'u2')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Noter un ordre oral' }))
    const form = screen.getByRole('form', { name: 'Ordre oral' })
    await user.click(within(form).getByRole('button', { name: 'Enregistrer : soin fait' }))
    expect(within(form).getByText(/Choisissez le médecin/)).toBeInTheDocument()
    await user.selectOptions(within(form).getByLabelText('Médecin qui a donné l’ordre'), 'u1')
    await user.selectOptions(within(form).getByLabelText('Type de soin'), 'MONITORING')
    await user.type(within(form).getByLabelText('Soin fait'), 'Glycémie')
    await user.type(within(form).getByLabelText('Résultat relevé'), '0,45')
    await user.click(within(form).getByRole('button', { name: 'Enregistrer : soin fait' }))
    await waitFor(() => expect(service.recordVerbalCare).toHaveBeenCalledWith(expect.objectContaining({ doctorId: 'u1', label: 'Glycémie', result: '0,45' })))
  })
  it('montre au médecin nommé les ordres oraux à confirmer', async () => {
    service.listCares.mockResolvedValue([care({ status: 'DONE', verbal_status: 'PENDING', performed_by: 'u2', performed_at: '2026-12-23T09:01:00Z' })])
    service.answerVerbalCare.mockResolvedValue()
    open(MEDECIN)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Confirmer : Glycémie' }))
    await user.click(screen.getByRole('button', { name: 'Je confirme cet ordre' }))
    await waitFor(() => expect(service.answerVerbalCare).toHaveBeenCalledWith({ id: 'k1', updatedAt: VERSION }, true, ''))
  })
  it('garde la saisie ouverte si un collègue note le soin entre-temps', async () => {
    service.listCares.mockResolvedValue([care()])
    service.recordCare.mockRejectedValue(new ServiceError('Ce soin est déjà noté.', '40001'))
    open(INFIRMIER, 'u2')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Noter : Glycémie' }))
    await user.type(screen.getByLabelText('Résultat relevé'), '0,45')
    service.listCares.mockResolvedValue([care({ status: 'DONE', performed_by: 'u3', performed_at: '2026-12-23T09:01:00Z', updated_at: NEWER })])
    await user.click(screen.getByRole('button', { name: 'Enregistrer : soin fait' }))
    expect(await screen.findByText(/Ce soin a changé pendant votre saisie/)).toBeInTheDocument()
    expect(screen.getByLabelText('Résultat relevé')).toHaveValue('0,45')
  })
})

describe('décès déclaré par erreur', () => {
  const dead = (over: Partial<Visit> = {}) => record({ status: 'ORIENTED', outcome: 'DECEASED', outcome_by: 'u1', ...over })
  const BUTTON = 'Corriger un décès déclaré par erreur…'

  it('l’auteur corrige : motif obligatoire, le patient redevient pris en charge', async () => {
    vi.mocked(recordService).getRecord.mockResolvedValue(dead())
    vi.mocked(recordService).correctDeath.mockResolvedValue({ still_declared: 'au bloc opératoire' })
    open(MEDECIN)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: BUTTON }))
    expect(await screen.findByText(/redevient « pris en charge »/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Vraie suite du passage')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirmer la correction' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez le motif de la correction.')
    await user.type(screen.getByLabelText('Motif de la correction'), 'Mauvais dossier')
    await user.click(screen.getByRole('button', { name: 'Confirmer la correction' }))
    expect(await screen.findByText(/Un décès reste déclaré au bloc opératoire/)).toBeInTheDocument()
    expect(vi.mocked(recordService).correctDeath).toHaveBeenCalledWith({ id: 'v1', updatedAt: VERSION }, { reason: 'Mauvais dossier', outcome: '', destination: '' })
  })

  it('un autre médecin ne voit pas le bouton', async () => {
    vi.mocked(recordService).getRecord.mockResolvedValue(dead())
    open(MEDECIN, 'u2')
    await screen.findByText('Morsure de serpent')
    expect(screen.queryByRole('button', { name: BUTTON })).not.toBeInTheDocument()
  })

  it('le médecin-chef corrige ; patient déjà parti : la vraie suite est demandée', async () => {
    vi.mocked(recordService).getRecord.mockResolvedValue(dead({ status: 'CLOSED', departed_at: '2026-12-23T10:00:00Z' }))
    open(MEDECIN, 'u2', '/urgences/v1', ['MEDECIN_CHEF'])
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: BUTTON }))
    await user.type(await screen.findByLabelText('Motif de la correction'), 'Erreur')
    await user.selectOptions(screen.getByLabelText('Vraie suite du passage'), 'TRANSFERRED')
    await user.click(screen.getByRole('button', { name: 'Confirmer la correction' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez l’établissement d’accueil.')
    expect(vi.mocked(recordService).correctDeath).not.toHaveBeenCalled()
  })
})
