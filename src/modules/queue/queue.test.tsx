import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import * as patientService from '@/modules/patients/services/patientService'
import type { Patient } from '@/modules/patients/types'
import { ServiceError, toServiceError } from '@/core/data/serviceError'
import * as cashService from '@/modules/cash/services/cashService'
import * as queueService from './services/queueService'
import type { BoardTicket, Encounter, Queue, VisitType } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/queueService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/queueService')>()
  return {
    ...original,
    listQueues: vi.fn(),
    getBoard: vi.fn(),
    getOpenEncounter: vi.fn(),
    openEncounter: vi.fn(),
    listVisitTypes: vi.fn(),
    changeVisitType: vi.fn(),
    cancelEncounter: vi.fn(),
    callNext: vi.fn(),
    ticketAction: vi.fn(),
    subscribeToTickets: vi.fn(() => () => {}),
  }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
})

vi.mock('@/modules/vitals/services/vitalsService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/vitals/services/vitalsService')>()
  return { ...original, listForPatient: vi.fn().mockResolvedValue([]) }
})

vi.mock('@/modules/cash/services/cashService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/cash/services/cashService')>()
  return {
    ...original,
    getEncounterPaidInvoice: vi.fn().mockResolvedValue(null),
    getEncounterOpenInvoice: vi.fn().mockResolvedValue(null),
    getVisitBilling: vi.fn().mockResolvedValue({ visit_type_name: null, service_id: null, complement: null }),
  }
})
const auth = vi.mocked(authService)
const service = vi.mocked(queueService)
const patients = vi.mocked(patientService)

const BASE: UserContext = {
  userId: 'u-accueil',
  displayName: 'Awa Accueil',
  roleLabels: ["Agent d'accueil"],
  facilityId: 'f1',
  facilityName: 'Clinique Sainte Léonie — Cotonou',
  permissions: ['patient.view', 'queue.view', 'queue.manage'],
}
const ACCUEIL = BASE
const AIDE: UserContext = {
  ...BASE,
  userId: 'u-aide',
  displayName: 'Koffi Aide-soignant',
  permissions: ['patient.view', 'queue.view', 'queue.call', 'vitals.view', 'vitals.create'],
}

function queue(code: string, name: string, step: number, perm: string): Queue {
  return {
    id: `q-${code}`, organization_id: 'o1', facility_id: 'f1', service_id: null, code, name, step_order: step,
    serve_permission: perm, is_active: true, created_at: '', created_by: null, updated_at: '', updated_by: null,
  }
}
const QUEUES = [
  queue('VITALS', 'Constantes', 1, 'vitals.create'),
  queue('CASHIER', 'Caisse', 2, 'payment.create'),
  queue('CONSULTATION', 'Consultation', 3, 'consultation.create'),
]

const VISIT_TYPES: VisitType[] = [
  { id: 'v-gen', name: 'Consultation générale', kind: 'CONSULTATION', receivers: [{ id: 'd1', name: 'Dr Mensah', status: 'OPEN' }] },
  { id: 'v-chir', name: 'Consultation de chirurgie', kind: 'CONSULTATION', receivers: [{ id: 'd2', name: 'Dr Dossa', status: 'ABSENT' }] },
]

function ticket(over: Partial<BoardTicket>): BoardTicket {
  return {
    ticket_id: 't1', queue_id: 'q-VITALS', status: 'WAITING', priority: 'NORMAL',
    enqueued_at: new Date(Date.now() - 12 * 60_000).toISOString(), requeued_at: null, no_show_count: 0,
    called_at: null, called_by: null, called_by_name: null, started_at: null,
    encounter_id: 'e1', encounter_number: 'VIS-2026-000001', daily_number: 1, reason: 'Fièvre',
    arrived_at: '', patient_id: 'p1', patient_number: 'PAT-2026-000001', last_name: 'DOSSOU',
    first_name: 'Jean-Marc', gender: 'M', birth_date: '1985-01-01', birth_date_is_estimated: true,
    appointment_at: null, appointment_practitioner_id: null, appointment_practitioner_name: null,
    visit_type_id: null, visit_type_name: null, for_me: true,
    ...over,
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
  sessionStorage.clear()
  service.listQueues.mockResolvedValue(QUEUES)
  service.getBoard.mockResolvedValue([
    ticket({}),
    ticket({ ticket_id: 't2', daily_number: 2, priority: 'URGENT', last_name: 'AGOSSOU', first_name: 'Rachidatou',
             patient_id: 'p2', gender: 'F', no_show_count: 1 }),
  ])
  service.subscribeToTickets.mockImplementation(() => () => {})
})

describe('tableau des files', () => {
  it('montre les trois postes et les patients en attente', async () => {
    loginAs(ACCUEIL)
    renderAt('/file-attente')
    const vitals = await screen.findByRole('region', { name: 'Constantes' })
    const list = within(vitals).getByRole('list', { name: 'Patients en attente, Constantes' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(within(vitals).getByText('URGENT')).toBeInTheDocument()
    expect(within(vitals).getByText('absent 1×')).toBeInTheDocument()
    expect(within(vitals).getAllByText('12 min')).toHaveLength(2)
    expect(screen.getByRole('region', { name: 'Caisse' })).toHaveTextContent('Personne n’attend.')
    expect(service.subscribeToTickets).toHaveBeenCalledWith('f1', expect.any(Function))
  })

  it("l'accueil voit les files mais n'appelle personne", async () => {
    loginAs(ACCUEIL)
    renderAt('/file-attente')
    await screen.findByRole('region', { name: 'Constantes' })
    expect(screen.queryByRole('button', { name: 'Appeler le suivant' })).not.toBeInTheDocument()
  })

  it("l'aide-soignant appelle seulement aux constantes", async () => {
    loginAs(AIDE)
    service.callNext.mockResolvedValue(null)
    renderAt('/file-attente')
    const vitals = await screen.findByRole('region', { name: 'Constantes' })
    expect(screen.getAllByRole('button', { name: 'Appeler le suivant' })).toHaveLength(1)
    await userEvent.click(within(vitals).getByRole('button', { name: 'Appeler le suivant' }))
    expect(service.callNext).toHaveBeenCalledWith('q-VITALS', expect.anything())
    expect(await screen.findByRole('status')).toHaveTextContent('Personne n’attend à : Constantes.')
  })

  it('une urgence absente, qui laisse passer un patient, ne masque pas le bouton « Appeler » des autres', async () => {
    loginAs(AIDE)
    renderAt('/file-attente')
    const vitals = await screen.findByRole('region', { name: 'Constantes' })
    // Ordre renvoyé par la base : DOSSOU, puis l'urgence absente.
    expect(within(vitals).getByRole('button', { name: /^Appeler DOSSOU/ })).toBeInTheDocument()
  })

  it('explique pourquoi le même patient revient quand personne d’autre n’attend', async () => {
    loginAs(AIDE)
    service.getBoard.mockResolvedValue([ticket({ status: 'CALLED', called_by: AIDE.userId, called_at: new Date().toISOString() })])
    service.ticketAction.mockResolvedValue({ id: 't1' } as never)
    renderAt('/file-attente')
    const absent = await screen.findByRole('button', { name: 'Absent, remettre en attente' })
    service.getBoard.mockResolvedValue([ticket({ no_show_count: 1 })])
    await userEvent.click(absent)
    service.callNext.mockResolvedValue({ id: 't1' } as never)
    await userEvent.click(await screen.findByRole('button', { name: 'Appeler le suivant' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Le même patient est rappelé : personne d’autre n’attend.')
  })

  it('propose « présent » ou « absent » pour le patient appelé', async () => {
    loginAs(AIDE)
    service.getBoard.mockResolvedValue([
      ticket({ status: 'CALLED', called_by: 'u-aide', called_by_name: 'Koffi Aide-soignant', called_at: new Date().toISOString() }),
    ])
    service.ticketAction.mockResolvedValue({} as never)
    renderAt('/file-attente')
    await userEvent.click(await screen.findByRole('button', { name: 'Patient présent' }))
    expect(service.ticketAction).toHaveBeenCalledWith('start', 't1')
    await userEvent.click(screen.getByRole('button', { name: 'Absent, remettre en attente' }))
    expect(service.ticketAction).toHaveBeenCalledWith('requeue', 't1')
  })

  it('au poste du médecin, mène à la consultation sans proposer de terminer', async () => {
    loginAs({ ...AIDE, userId: 'u-med', permissions: ['patient.view', 'queue.view', 'queue.call', 'consultation.create'] })
    service.getBoard.mockResolvedValue([
      ticket({ queue_id: 'q-CONSULTATION', status: 'IN_SERVICE', called_by: 'u-med', called_at: new Date().toISOString(),
               started_at: new Date().toISOString(), daily_number: 4 }),
    ])
    service.ticketAction.mockResolvedValue({} as never)
    renderAt('/file-attente')
    const link = await screen.findByRole('link', { name: 'Consulter' })
    expect(link).toHaveAttribute('href', '/consultations/nouvelle?ticket=t1&venue=e1')
    expect(screen.queryByRole('button', { name: /Terminer/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Remettre en attente' }))
    expect(service.ticketAction).toHaveBeenCalledWith('requeue', 't1')
  })

  it('permet de remettre en attente un patient appelé par un collègue', async () => {
    loginAs(AIDE)
    service.getBoard.mockResolvedValue([
      ticket({ status: 'CALLED', called_by: 'u-autre', called_by_name: 'Collègue', called_at: new Date().toISOString() }),
    ])
    service.ticketAction.mockResolvedValue({} as never)
    renderAt('/file-attente')
    await userEvent.click(await screen.findByRole('button', { name: 'Remettre en attente DOSSOU Jean-Marc' }))
    expect(service.ticketAction).toHaveBeenCalledWith('requeue', 't1')
  })

  it("ne propose pas d'appeler un patient normal devant une urgence", async () => {
    loginAs(AIDE)
    // La base renvoie l'urgence en tête.
    service.getBoard.mockResolvedValue([
      ticket({ ticket_id: 't2', priority: 'URGENT', last_name: 'AGOSSOU', first_name: 'Rachidatou' }),
      ticket({}),
    ])
    renderAt('/file-attente')
    await screen.findByRole('region', { name: 'Constantes' })
    expect(screen.getByRole('button', { name: 'Appeler AGOSSOU Rachidatou' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Appeler DOSSOU Jean-Marc' })).not.toBeInTheDocument()
  })

  it('affiche le refus de la base', async () => {
    loginAs(AIDE)
    service.callNext.mockRejectedValue(new ServiceError('Vous ne pouvez pas appeler les patients de cette file.', '42501'))
    renderAt('/file-attente')
    await userEvent.click(await screen.findByRole('button', { name: 'Appeler le suivant' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Vous ne pouvez pas appeler les patients de cette file.')
  })

  it('prévient si le compte n’a pas d’établissement', async () => {
    loginAs({ ...ACCUEIL, facilityId: null })
    renderAt('/file-attente')
    expect(await screen.findByText(/rattaché à aucun établissement/)).toBeInTheDocument()
    expect(service.listQueues).not.toHaveBeenCalled()
  })

  it('termine et envoie à la file suivante', async () => {
    loginAs(AIDE)
    service.getBoard.mockResolvedValue([
      ticket({ status: 'IN_SERVICE', called_by: 'u-aide', called_at: new Date().toISOString(), started_at: new Date().toISOString() }),
    ])
    service.ticketAction.mockResolvedValue({} as never)
    renderAt('/file-attente')
    const link = await screen.findByRole('link', { name: 'Saisir les constantes' })
    expect(link).toHaveAttribute('href', '/constantes/saisie?patient=p1&venue=e1&ticket=t1&suite=Caisse')
    await userEvent.click(screen.getByRole('button', { name: 'Terminer sans saisie, envoyer à : Caisse' }))
    expect(service.ticketAction).toHaveBeenCalledWith('complete', 't1')
  })

  it('à la caisse, propose seulement « Facturer » (pas de passage sans payer)', async () => {
    loginAs({ ...AIDE, userId: 'u-caisse', permissions: ['patient.view', 'queue.view', 'queue.call', 'billing.create', 'payment.create'] })
    service.getBoard.mockResolvedValue([
      ticket({ queue_id: 'q-CASHIER', status: 'IN_SERVICE', called_by: 'u-caisse', called_at: new Date().toISOString(),
               started_at: new Date().toISOString() }),
    ])
    renderAt('/file-attente')
    const link = await screen.findByRole('link', { name: 'Facturer' })
    expect(link).toHaveAttribute('href', '/caisse/facturer?patient=p1&venue=e1&ticket=t1&suite=Consultation')
    expect(screen.queryByRole('button', { name: /Terminer/ })).not.toBeInTheDocument()
  })

  it('à la caisse, une venue déjà payée part chez le médecin sans seconde facture', async () => {
    vi.mocked(cashService.getEncounterPaidInvoice).mockResolvedValue('FAC-2026-000004')
    loginAs({ ...AIDE, userId: 'u-caisse',
              permissions: ['patient.view', 'queue.view', 'queue.call', 'billing.view', 'billing.create', 'payment.create'] })
    service.getBoard.mockResolvedValue([
      ticket({ queue_id: 'q-CASHIER', status: 'IN_SERVICE', called_by: 'u-caisse', called_at: new Date().toISOString(),
               started_at: new Date().toISOString() }),
    ])
    service.ticketAction.mockResolvedValue({} as never)
    renderAt('/file-attente')
    await userEvent.click(await screen.findByRole('button', { name: 'Déjà payé (FAC-2026-000004), envoyer à : Consultation' }))
    expect(service.ticketAction).toHaveBeenCalledWith('complete', 't1')
    expect(screen.queryByRole('link', { name: 'Facturer' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Remettre en attente' }))
    expect(service.ticketAction).toHaveBeenCalledWith('requeue', 't1')
  })

  it('caisse : patient réorienté, le complément remplace « Déjà payé »', async () => {
    vi.mocked(cashService.getEncounterPaidInvoice).mockResolvedValue('FAC-2026-000004')
    vi.mocked(cashService.getVisitBilling).mockResolvedValueOnce({
      visit_type_name: 'Consultation de chirurgie', service_id: 'c9', complement: { id: 'x1', service_id: 'c9', amount: 5000 },
    })
    loginAs({ ...AIDE, userId: 'u-caisse', permissions: ['queue.view', 'queue.call', 'payment.create', 'billing.create', 'billing.view', 'patient.view'] })
    service.getBoard.mockResolvedValue([
      ticket({ queue_id: 'q-CASHIER', status: 'IN_SERVICE', called_by: 'u-caisse', started_at: new Date().toISOString() }),
    ])
    renderAt('/file-attente')
    expect(await screen.findByRole('link', { name: 'Encaisser le complément' })).toHaveAttribute('href', expect.stringContaining('complement=e1'))
    expect(screen.queryByRole('button', { name: /Déjà payé/ })).not.toBeInTheDocument()
    // La caisse encaisse l'écart, elle ne réoriente pas.
    expect(screen.queryByRole('button', { name: 'Réorienter' })).not.toBeInTheDocument()
  })

  it('le médecin voit le type de venue et qui vient pour un autre', async () => {
    loginAs({ ...AIDE, userId: 'u-med', permissions: ['patient.view', 'queue.view', 'queue.call', 'consultation.create'] })
    service.getBoard.mockResolvedValue([
      ticket({ queue_id: 'q-CONSULTATION', visit_type_id: 'v-chir', visit_type_name: 'Consultation de chirurgie', for_me: false }),
    ])
    service.callNext.mockResolvedValue(null)
    renderAt('/file-attente')
    expect(await screen.findByText(/Consultation de chirurgie/)).toHaveTextContent('pour un autre praticien')
    await userEvent.click(screen.getByRole('button', { name: 'Appeler le suivant' }))
    expect(await screen.findByRole('status')).toHaveTextContent('viennent pour un autre praticien')
    expect(screen.getByRole('button', { name: 'Appeler DOSSOU Jean-Marc' })).toBeInTheDocument()
  })
})

describe('venue depuis la fiche patient', () => {
  const PATIENT = {
    id: 'p1', organization_id: 'o1', facility_id: 'f1', patient_number: 'PAT-2026-000002', last_name: 'DOSSOU',
    first_name: 'Jean-Marc', middle_name: null, gender: 'M', birth_date: '1985-01-01', birth_date_is_estimated: true,
    birth_place: null, national_id: null, nationality: null, marital_status: null, occupation: null, phone: null, email: null,
    address: null, blood_group: null, photo_path: null, status: 'ACTIVE', search_text: '', created_at: '2026-12-13T07:00:00Z',
    created_by: null, updated_at: '2026-12-13T07:00:00Z', updated_by: null,
  } as Patient

  beforeEach(() => {
    patients.getPatient.mockResolvedValue({ patient: PATIENT, contact: null })
    service.listVisitTypes.mockResolvedValue(VISIT_TYPES)
  })

  it("l'accueil envoie le patient en file, en urgence", async () => {
    loginAs(ACCUEIL)
    service.getOpenEncounter.mockResolvedValue(null)
    service.openEncounter.mockResolvedValue({} as never)
    renderAt('/patients/p1')
    await userEvent.type(await screen.findByLabelText('Motif de la venue (facultatif)'), 'Malaise')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Urgent' }))
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer en file d’attente' }))
    expect(service.openEncounter).toHaveBeenCalledWith(
      { patientId: 'p1', facilityId: 'f1', reason: 'Malaise', priority: 'URGENT', visitTypeId: undefined },
      expect.anything(),
    )
  })

  it('le type de venue est obligatoire et part avec la venue', async () => {
    loginAs(ACCUEIL)
    service.getOpenEncounter.mockResolvedValue(null)
    service.openEncounter.mockResolvedValue({} as never)
    renderAt('/patients/p1')
    await screen.findByRole('option', { name: 'Consultation générale' })
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer en file d’attente' }))
    expect(service.openEncounter).not.toHaveBeenCalled()
    await userEvent.selectOptions(screen.getByLabelText('Type de venue *'), 'v-gen')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer en file d’attente' }))
    expect(service.openEncounter).toHaveBeenCalledWith(
      { patientId: 'p1', facilityId: 'f1', reason: '', priority: 'NORMAL', visitTypeId: 'v-gen' }, expect.anything(),
    )
  })

  it('praticien absent : l’accueil est prévenu avant la caisse', async () => {
    loginAs({ ...ACCUEIL, permissions: [...ACCUEIL.permissions, 'appointment.manage'] })
    service.getOpenEncounter.mockResolvedValue(null)
    renderAt('/patients/p1')
    await screen.findByRole('option', { name: 'Consultation de chirurgie' })
    await userEvent.selectOptions(screen.getByLabelText('Type de venue *'), 'v-chir')
    expect(screen.getByText(/Dr Dossa \(absent\)/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'donner un rendez-vous' })).toHaveAttribute('href', expect.stringContaining('/rendez-vous/nouveau?patient=p1'))
    expect(screen.getByRole('button', { name: 'Envoyer quand même en file d’attente' })).toBeInTheDocument()
  })

  it('examens sur ordonnance extérieure : pas de venue, l’écran d’ordonnance s’ouvre', async () => {
    loginAs({ ...ACCUEIL, permissions: [...ACCUEIL.permissions, 'lab.request_external'] })
    service.getOpenEncounter.mockResolvedValue(null)
    renderAt('/patients/p1')
    await screen.findByRole('option', { name: 'Consultation générale' })
    await userEvent.selectOptions(screen.getByLabelText('Type de venue *'), 'external-lab')
    expect(screen.getByRole('link', { name: 'Saisir l’ordonnance extérieure' }))
      .toHaveAttribute('href', expect.stringContaining('/laboratoire/ordonnance-exterieure?patient=p1'))
    expect(screen.queryByRole('button', { name: /file d’attente/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /radiologie/ })).not.toBeInTheDocument()
  })

  it('l’accueil réoriente un patient déjà payé : complément annoncé', async () => {
    loginAs(ACCUEIL)
    service.getOpenEncounter.mockResolvedValue({
      encounter: { id: 'e1', facility_id: 'f1', daily_number: 4, priority: 'NORMAL', reason: 'Fièvre', visit_type_id: 'v-gen' } as Encounter,
      ticket: { status: 'WAITING', enqueued_at: new Date().toISOString() } as never,
      queueName: 'Consultation',
      visitTypeName: 'Consultation générale',
    })
    service.changeVisitType.mockResolvedValue({ visit_type_name: 'Consultation de chirurgie', sent_to_cashier: true, price: 'TO_PAY' })
    renderAt('/patients/p1')
    await userEvent.click(await screen.findByRole('button', { name: 'Réorienter' }))
    await screen.findByRole('option', { name: 'Consultation de chirurgie' })
    // Le type actuel n'est pas reproposé.
    expect(screen.queryByRole('option', { name: 'Consultation générale' })).not.toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Nouveau type de venue'), 'v-chir')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer' }))
    expect(service.changeVisitType.mock.calls[0][0]).toEqual({ encounterId: 'e1', visitTypeId: 'v-chir', currentTypeId: 'v-gen' })
    expect(await screen.findByText(/payer un complément : envoyez-le à la caisse/)).toBeInTheDocument()
  })

  it('affiche où en est le patient et permet d’annuler la venue', async () => {
    loginAs(ACCUEIL)
    service.getOpenEncounter.mockResolvedValue({
      encounter: { id: 'e1', daily_number: 4, priority: 'NORMAL', reason: 'Fièvre' } as Encounter,
      ticket: { status: 'WAITING', enqueued_at: new Date().toISOString() } as never,
      queueName: 'Caisse',
      visitTypeName: null,
    })
    service.cancelEncounter.mockResolvedValue({} as never)
    renderAt('/patients/p1')
    expect(await screen.findByText(/En attente : Caisse/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Annuler la venue' }))
    await userEvent.type(screen.getByLabelText('Motif de l’annulation *'), 'Reparti')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
    expect(service.cancelEncounter).toHaveBeenCalledWith('e1', 'Reparti')
  })

  it("l'aide-soignant voit la venue mais ne l'ouvre pas", async () => {
    loginAs(AIDE)
    service.getOpenEncounter.mockResolvedValue(null)
    renderAt('/patients/p1')
    expect(await screen.findByText('Pas de venue en cours.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Envoyer en file d’attente' })).not.toBeInTheDocument()
  })
})

describe('toServiceError', () => {
  it('garde le message de la base pour un refus métier, masque le reste', () => {
    expect(toServiceError({ code: '22023', message: 'Priorité inconnue.' } as never).message).toBe('Priorité inconnue.')
    expect(toServiceError({ code: '08006', message: 'connection failure' } as never).message).toMatch(/Vérifiez le réseau/)
  })
})
