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
import {
  CHECKLIST, checklistAnswers, formatDuration, isoToLocalInput, localInputToIso,
} from './components/surgeryDisplay'
import * as surgeryService from './services/surgeryService'
import type { Surgery, SurgeryDetail } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
})
vi.mock('./services/surgeryService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/surgeryService')>()
  return {
    ...original,
    getBoard: vi.fn(), listForPatient: vi.fn(), getSurgery: vi.fn(), listProcedures: vi.fn(), listRooms: vi.fn(),
    listStaff: vi.fn(), requestSurgery: vi.fn(), scheduleSurgery: vi.fn(), cancelSurgery: vi.fn(),
    recordAssessment: vi.fn(), startSurgery: vi.fn(), completeSafetyCheck: vi.fn(), recordTime: vi.fn(),
    abortSurgery: vi.fn(), correctDeath: vi.fn(), saveAnesthesiaRecord: vi.fn(), signAnesthesiaRecord: vi.fn(), saveOperativeReport: vi.fn(),
    signOperativeReport: vi.fn(), addAddendum: vi.fn(), getSurgeryBilling: vi.fn(),
  }
})

const auth = vi.mocked(authService)
const patients = vi.mocked(patientService)
const service = vi.mocked(surgeryService)

const BASE_USER = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const MEDECIN: UserContext = {
  ...BASE_USER, userId: 'u-med', displayName: 'Dr Mensah',
  permissions: ['patient.view', 'surgery.view', 'surgery.request'],
}
const CHIRURGIEN: UserContext = {
  ...BASE_USER, userId: 'u-chir', displayName: 'Dr Adjovi',
  permissions: ['patient.view', 'surgery.view', 'surgery.request', 'surgery.schedule', 'surgery.perform', 'surgery.sign',
                'anesthesia.view'],
}
const ANESTHESISTE: UserContext = {
  ...BASE_USER, userId: 'u-anes', displayName: 'Dr Houngbo',
  permissions: ['patient.view', 'surgery.view', 'surgery.perform', 'anesthesia.view', 'anesthesia.assess', 'anesthesia.record'],
}
// Membre de l'équipe qui n'est ni le chirurgien ni l'anesthésiste.
const AIDE: UserContext = { ...CHIRURGIEN, userId: 'u-aide', displayName: 'Dr Aide' }
const AIDE_SOIGNANT: UserContext = { ...BASE_USER, userId: 'u-as', displayName: 'Aide-soignant', permissions: ['patient.view'] }

const PATIENT = {
  id: 'p1', organization_id: 'o1', facility_id: 'f1', patient_number: 'PAT-2026-000002', last_name: 'DOSSOU',
  first_name: 'Jean-Marc', middle_name: null, gender: 'M', birth_date: '1985-01-01', birth_date_is_estimated: true,
  birth_place: null, national_id: null, nationality: null, marital_status: null, occupation: null, phone: null, email: null,
  address: null, blood_group: null, photo_path: null, status: 'ACTIVE', search_text: '', created_at: '', created_by: null,
  updated_at: '', updated_by: null,
} as Patient

// Précision à la microseconde : la chaîne doit revenir telle quelle à la base.
const VERSION = '2026-12-13T09:00:00.123456+00:00'

const SURGERY = {
  id: 's1', organization_id: 'o1', facility_id: 'f1', patient_id: 'p1', encounter_id: null, surgery_number: 'INT-2026-000001',
  procedure_id: 'pr1', indication: 'Appendicite aiguë', request_notes: null, urgency: 'URGENT', status: 'REQUESTED',
  requested_by: 'u-med', requested_at: '2026-12-13T08:00:00Z', operating_room_id: null, planned_start_at: null,
  planned_duration_minutes: null, surgeon_id: null, anesthetist_id: null, scheduled_by: null, scheduled_at: null,
  patient_in_room_at: null, anesthesia_start_at: null, incision_at: null, closure_at: null, patient_out_room_at: null,
  outcome_destination: null, aborted_reason: null, closed_at: null, cancel_reason: null, cancelled_at: null,
  cancelled_by: null, created_at: '', created_by: null, updated_at: VERSION, updated_by: null,
} as Surgery

const TEAM = [
  { id: 't1', team_role: 'SURGEON', user_id: 'u-chir', external_name: null, name: 'Dr Adjovi' },
  { id: 't2', team_role: 'ANESTHETIST', user_id: 'u-anes', external_name: null, name: 'Dr Houngbo' },
  { id: 't3', team_role: 'ASSISTANT', user_id: 'u-aide', external_name: null, name: 'Dr Aide' },
  { id: 't4', team_role: 'NURSE', user_id: null, external_name: 'Kossi', name: 'Kossi' },
] as SurgeryDetail['team']

function detail(over: Partial<Surgery> = {}, rest: Partial<SurgeryDetail> = {}): SurgeryDetail {
  return {
    surgery: { ...SURGERY, ...over },
    patient: { id: 'p1', last_name: 'DOSSOU', first_name: 'Jean-Marc', patient_number: 'PAT-2026-000002', gender: 'M' },
    procedure: { code: 'APPEND', name: 'Appendicectomie', specialty: 'Chirurgie viscérale', is_caesarean: false,
                 default_duration_minutes: 60 },
    roomName: null, requesterName: 'Dr Mensah', surgeonName: null, anesthetistName: null, cancelledByName: null, deathCorrectedByName: null,
    team: [], assessments: [], checks: [], anesthesiaRecord: null, operativeReport: null, addenda: [],
    ...rest,
  }
}

const SCHEDULED = { status: 'SCHEDULED', operating_room_id: 'r1', planned_start_at: '2026-12-14T07:00:00Z',
                    planned_duration_minutes: 60, surgeon_id: 'u-chir', anesthetist_id: 'u-anes', scheduled_by: 'u-chir',
                    scheduled_at: '2026-12-13T09:00:00Z' } as Partial<Surgery>
const IN_ROOM = { ...SCHEDULED, status: 'IN_PROGRESS', patient_in_room_at: '2026-12-14T07:05:00Z' } as Partial<Surgery>
const RECORD = {
  id: 'ar1', organization_id: 'o1', facility_id: 'f1', surgery_id: 's1', anesthetist_id: 'u-anes', anesthesia_type: null,
  drugs: null, fluids: null, monitoring_notes: null, incidents: null, blood_loss_ml: null, status: 'DRAFT', signed_at: null,
  signed_by: null, created_at: '', created_by: null, updated_at: VERSION, updated_by: null,
} as SurgeryDetail['anesthesiaRecord']

function check(phase: 'SIGN_IN' | 'TIME_OUT' | 'SIGN_OUT', at: string) {
  return { id: phase, phase, completed_at: at, completed_by: 'u-chir', notes: null } as SurgeryDetail['checks'][number]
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
  patients.getPatient.mockResolvedValue({ patient: PATIENT, contact: null })
  service.getSurgery.mockResolvedValue(detail())
  service.getSurgeryBilling.mockResolvedValue({ status: 'NOT_BILLED', invoice_number: null })
  service.listProcedures.mockResolvedValue([
    { id: 'pr1', name: 'Appendicectomie', specialty: 'Chirurgie viscérale', is_caesarean: false },
    { id: 'pr2', name: 'Césarienne', specialty: 'Obstétrique', is_caesarean: true },
  ] as never)
  service.listRooms.mockResolvedValue([{ id: 'r1', name: 'Salle d’opération 1' }, { id: 'r2', name: 'Salle d’opération 2' }] as never)
  service.listStaff.mockResolvedValue([
    { user_id: 'u-chir', display_name: 'Dr Adjovi', is_surgeon: true, is_anesthetist: false },
    { user_id: 'u-anes', display_name: 'Dr Houngbo', is_surgeon: false, is_anesthetist: true },
  ])
  service.listForPatient.mockResolvedValue([])
})

describe('aides d’affichage', () => {
  it('convertit l’heure du Bénin dans les deux sens', () => {
    expect(localInputToIso('2026-12-14T08:30')).toBe('2026-12-14T08:30:00+01:00')
    expect(isoToLocalInput('2026-12-14T07:30:00Z')).toBe('2026-12-14T08:30')
    expect(isoToLocalInput(localInputToIso('2026-12-31T23:45'))).toBe('2026-12-31T23:45')
  })
  it('écrit les durées simplement', () => {
    expect(formatDuration(45)).toBe('45 min')
    expect(formatDuration(60)).toBe('1 h')
    expect(formatDuration(95)).toBe('1 h 35')
  })
  it('n’accepte la check-list que complète, « sans objet » seulement là où c’est permis', () => {
    const all = Object.fromEntries(CHECKLIST.SIGN_IN.items.map((i) => [i.key, 'YES' as const]))
    expect(checklistAnswers('SIGN_IN', all)).toEqual(all)
    expect(checklistAnswers('SIGN_IN', { ...all, site_marked: 'NA' })).toMatchObject({ site_marked: 'NA' })
    expect(checklistAnswers('SIGN_IN', { ...all, consent_signed: 'NA' })).toBeNull()
    expect(checklistAnswers('SIGN_IN', { ...all, consent_signed: '' })).toBeNull()
  })
})

describe('tableau et demande', () => {
  it('montre les demandes, le programme par jour et les interventions closes', async () => {
    loginAs(CHIRURGIEN)
    const row = { surgery_number: 'INT-1', urgency: 'URGENT', requested_at: '2026-12-13T08:00:00Z', planned_duration_minutes: 60,
                  indication: 'Appendicite', procedureName: 'Appendicectomie', roomName: 'Salle 1', surgeonName: 'Dr Adjovi',
                  patient: { id: 'p1', last_name: 'DOSSOU', first_name: 'Jean-Marc', patient_number: 'P', gender: 'M' } }
    service.getBoard.mockResolvedValue({
      requested: [{ ...row, id: 'a', status: 'REQUESTED', planned_start_at: null }],
      planned: [{ ...row, id: 'b', status: 'SCHEDULED', planned_start_at: '2026-12-14T07:00:00Z' }],
      recent: [{ ...row, id: 'c', status: 'CLOSED', planned_start_at: null }],
    } as never)
    renderAt('/bloc')
    expect(await screen.findByText('Demandes à programmer (1)')).toBeInTheDocument()
    expect(screen.getByText('14/12/2026')).toBeInTheDocument()
    expect(screen.getByText('08:00')).toBeInTheDocument()
    expect(screen.getByText('Close')).toBeInTheDocument()
    expect(service.getBoard).toHaveBeenCalledWith('f1')
  })

  it('l’aide-soignant n’a pas accès au bloc', async () => {
    loginAs(AIDE_SOIGNANT)
    renderAt('/bloc')
    expect(await screen.findByText(/ne donne pas accès à l’espace du bloc opératoire/)).toBeInTheDocument()
  })

  it('le médecin demande une intervention depuis le dossier du patient (pas de césarienne pour un homme)', async () => {
    loginAs(MEDECIN)
    service.requestSurgery.mockResolvedValue({ ...SURGERY, id: 's9' })
    const router = renderAt('/bloc/demande?patient=p1')
    const user = userEvent.setup()
    const select = await screen.findByLabelText('Intervention')
    await waitFor(() => expect(within(select).getByText('Appendicectomie (Chirurgie viscérale)')).toBeInTheDocument())
    expect(within(select).queryByText(/Césarienne/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Envoyer la demande au bloc' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choisissez l’intervention.')
    await user.selectOptions(select, 'pr1')
    await user.selectOptions(screen.getByLabelText('Degré d’urgence'), 'URGENT')
    await user.type(screen.getByLabelText('Indication opératoire'), 'Appendicite aiguë')
    await user.click(screen.getByRole('button', { name: 'Envoyer la demande au bloc' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/bloc/s9'))
    expect(service.requestSurgery).toHaveBeenCalledWith({
      patientId: 'p1', facilityId: 'f1', procedureId: 'pr1', urgency: 'URGENT', indication: 'Appendicite aiguë', notes: '',
    })
  })
})

describe('programmation', () => {
  it('le chirurgien programme : heure du Bénin, version d’origine, équipe par nom', async () => {
    loginAs(CHIRURGIEN)
    service.scheduleSurgery.mockResolvedValue({ ...SURGERY, status: 'SCHEDULED' })
    renderAt('/bloc/s1')
    const user = userEvent.setup()
    const room = await screen.findByLabelText('Salle')
    await waitFor(() => expect(within(room).getByText('Salle d’opération 1')).toBeInTheDocument())
    await user.selectOptions(room, 'r1')
    await user.type(screen.getByLabelText('Début (date et heure)'), '2026-12-14T08:00')
    await waitFor(() => expect(within(screen.getByLabelText('Chirurgien')).getByText('Dr Adjovi')).toBeInTheDocument())
    await user.selectOptions(screen.getByLabelText('Chirurgien'), 'u-chir')
    await user.selectOptions(screen.getByLabelText('Anesthésiste'), 'u-anes')
    await user.click(screen.getByRole('button', { name: 'Ajouter un membre' }))
    await user.click(screen.getByRole('button', { name: 'Programmer l’intervention' }))
    expect(screen.getByRole('alert')).toHaveTextContent('choisissez un compte ou écrivez un nom')
    await user.type(screen.getByLabelText('Ou nom'), 'Kossi')
    await user.click(screen.getByRole('button', { name: 'Ajouter à l’équipe' }))
    expect(screen.getByText('1. Kossi').closest('li')).toHaveTextContent('sans compte')
    await user.click(screen.getByRole('button', { name: 'Programmer l’intervention' }))
    expect(await screen.findByText('Intervention programmée.')).toBeInTheDocument()
    expect(service.scheduleSurgery).toHaveBeenCalledWith('s1', {
      expectedUpdatedAt: VERSION, roomId: 'r1', plannedStartAt: '2026-12-14T08:00:00+01:00', durationMinutes: 60,
      surgeonId: 'u-chir', anesthetistId: 'u-anes', team: [{ role: 'ASSISTANT', name: 'Kossi' }],
    })
  })

  it('propose de recharger si l’intervention a changé entre-temps', async () => {
    loginAs(CHIRURGIEN)
    service.getSurgery.mockResolvedValue(detail(SCHEDULED, { team: TEAM.slice(0, 2), roomName: 'Salle 1' }))
    service.scheduleSurgery.mockRejectedValue(new ServiceError('Cette intervention a été modifiée entre-temps. Rechargez-la.', '40001'))
    renderAt('/bloc/s1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Enregistrer la nouvelle programmation' }))
    expect(await screen.findByText(/modifiée entre-temps/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Recharger l’intervention' }))
    await waitFor(() => expect(service.getSurgery).toHaveBeenCalledTimes(2))
  })

  it('le médecin demandeur retire sa demande ; il ne programme pas', async () => {
    loginAs(MEDECIN)
    service.cancelSurgery.mockResolvedValue()
    renderAt('/bloc/s1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Annuler l’intervention…' }))
    expect(screen.queryByLabelText('Salle')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Motif de l’annulation'), 'Erreur de dossier')
    await user.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
    await waitFor(() => expect(service.cancelSurgery).toHaveBeenCalledWith('s1', 'Erreur de dossier'))
  })
})

describe('consultation pré-anesthésique et entrée en salle', () => {
  it('l’anesthésiste explique un avis « à revoir » avant d’enregistrer', async () => {
    loginAs(ANESTHESISTE)
    service.recordAssessment.mockResolvedValue()
    service.getSurgery.mockResolvedValue(detail(SCHEDULED, { team: TEAM }))
    renderAt('/bloc/s1')
    const user = userEvent.setup()
    await user.selectOptions(await screen.findByLabelText('Classe ASA'), '2')
    await user.selectOptions(screen.getByLabelText('À jeun'), 'no')
    await user.selectOptions(screen.getByLabelText('Décision'), 'DEFERRED')
    await user.click(screen.getByRole('button', { name: 'Enregistrer et signer la consultation' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Expliquez pourquoi')
    await user.type(screen.getByLabelText(/Commentaire de la décision/), 'Pas à jeun')
    await user.click(screen.getByRole('button', { name: 'Enregistrer et signer la consultation' }))
    await waitFor(() => expect(service.recordAssessment).toHaveBeenCalledWith('s1', expect.objectContaining({
      asaClass: 2, mallampati: null, fastingConfirmed: false, decision: 'DEFERRED', decisionNotes: 'Pas à jeun',
    })))
  })

  it('pas d’entrée en salle sans avis « apte » (sauf urgence vitale sans consultation)', async () => {
    loginAs(CHIRURGIEN)
    service.getSurgery.mockResolvedValue(detail(SCHEDULED, { team: TEAM }))
    renderAt('/bloc/s1')
    expect(await screen.findByText(/doit d’abord être déclaré apte/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Le patient entre en salle' })).not.toBeInTheDocument()
  })

  it('seule l’équipe démarre ; l’heure peut être saisie après coup', async () => {
    loginAs(CHIRURGIEN)
    service.startSurgery.mockResolvedValue()
    service.getSurgery.mockResolvedValue(detail(SCHEDULED, {
      team: TEAM,
      assessments: [{ id: 'a1', decision: 'FIT', asa_class: 2, assessed_at: '2026-12-13T10:00:00Z', fasting_confirmed: true,
                      anesthetist_name: 'Dr Houngbo' } as SurgeryDetail['assessments'][number]],
    }))
    renderAt('/bloc/s1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Saisir une autre heure (après coup)' }))
    await user.type(screen.getByLabelText('Heure d’entrée en salle'), '2026-12-14T08:05')
    await user.click(screen.getByRole('button', { name: 'Le patient entre en salle' }))
    await waitFor(() => expect(service.startSurgery).toHaveBeenCalledWith('s1', '2026-12-14T08:05:00+01:00'))
  })

  it('un chirurgien hors de l’équipe ne peut pas démarrer', async () => {
    loginAs({ ...CHIRURGIEN, userId: 'u-autre' })
    service.getSurgery.mockResolvedValue(detail(SCHEDULED, { team: TEAM }))
    renderAt('/bloc/s1')
    expect(await screen.findByText(/Seule l’équipe de l’intervention/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Le patient entre en salle' })).not.toBeInTheDocument()
  })
})

describe('pendant l’intervention', () => {
  it('la check-list se valide seulement complète', async () => {
    loginAs(CHIRURGIEN)
    service.completeSafetyCheck.mockResolvedValue()
    service.getSurgery.mockResolvedValue(detail(IN_ROOM, { team: TEAM, anesthesiaRecord: RECORD }))
    renderAt('/bloc/s1')
    const user = userEvent.setup()
    const submit = await screen.findByRole('button', { name: 'Valider « Avant l’anesthésie »' })
    const form = submit.closest('form') as HTMLFormElement
    const boxes = within(form).getAllByLabelText(/ : vérifié$/)
    for (const box of boxes.slice(1)) await user.click(box)
    await user.click(submit)
    expect(within(form).getByRole('alert')).toHaveTextContent('Tous les points doivent être vérifiés')
    await user.click(boxes[0])
    await user.click(submit)
    await waitFor(() => expect(service.completeSafetyCheck).toHaveBeenCalledWith(
      's1', 'SIGN_IN', expect.objectContaining({ identity_confirmed: 'YES', consent_signed: 'YES' }), '', undefined))
    // Pas d'heure tant que la check-list n'est pas faite : on explique ce qui manque.
    expect(screen.getByText(/Prochaine étape : début de l’anesthésie\. Remplissez d’abord/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Noter : début de l’anesthésie' })).not.toBeInTheDocument()
  })

  it('sortie de salle : destination obligatoire ; « décédé » réservé au chirurgien et à l’anesthésiste', async () => {
    loginAs(AIDE)
    service.recordTime.mockResolvedValue()
    const t = '2026-12-14T07:10:00Z'
    service.getSurgery.mockResolvedValue(detail(
      { ...IN_ROOM, anesthesia_start_at: t, incision_at: t, closure_at: t },
      { team: TEAM, anesthesiaRecord: RECORD, checks: [check('SIGN_IN', t), check('TIME_OUT', t), check('SIGN_OUT', t)] },
    ))
    renderAt('/bloc/s1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Noter : sortie de salle' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez où va le patient.')
    const destination = screen.getByLabelText('Destination à la sortie de salle')
    expect(within(destination).queryByText('Décédé')).not.toBeInTheDocument()
    await user.selectOptions(destination, 'WARD')
    await user.click(screen.getByRole('button', { name: 'Noter : sortie de salle' }))
    await waitFor(() => expect(service.recordTime).toHaveBeenCalledWith('s1', 'PATIENT_OUT', undefined, 'WARD'))
    // Fermeture notée : on n'interrompt plus, on sort par la check-list.
    expect(screen.queryByRole('button', { name: 'Interrompre l’intervention…' })).not.toBeInTheDocument()
  })

  it('le chirurgien peut interrompre avant la fermeture et déclarer un décès', async () => {
    loginAs(CHIRURGIEN)
    service.abortSurgery.mockResolvedValue()
    service.getSurgery.mockResolvedValue(detail(IN_ROOM, { team: TEAM, anesthesiaRecord: RECORD }))
    renderAt('/bloc/s1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Interrompre l’intervention…' }))
    await user.type(screen.getByLabelText('Motif de l’interruption'), 'Arrêt cardiaque')
    const destinations = screen.getAllByLabelText('Destination à la sortie de salle')
    const select = destinations[destinations.length - 1]
    await user.selectOptions(select, 'DECEASED')
    await user.click(screen.getByRole('button', { name: 'Confirmer l’interruption' }))
    await waitFor(() => expect(service.abortSurgery).toHaveBeenCalledWith('s1', 'Arrêt cardiaque', 'DECEASED', undefined))
  })
})

describe('décès déclaré par erreur', () => {
  const DEAD = { ...IN_ROOM, status: 'CLOSED', closed_at: '2026-12-14T09:00:00Z', patient_out_room_at: '2026-12-14T08:10:00Z', outcome_destination: 'DECEASED' } as Partial<Surgery>

  it('le chirurgien de l’intervention corrige : motif et vraie destination obligatoires', async () => {
    loginAs(CHIRURGIEN)
    service.correctDeath.mockResolvedValue({ still_declared: null })
    service.getSurgery.mockResolvedValue(detail(DEAD, { team: TEAM, anesthesiaRecord: RECORD }))
    renderAt('/bloc/s1')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Corriger un décès déclaré par erreur…' }))
    await user.type(screen.getByLabelText('Motif de la correction'), 'Erreur de saisie')
    await user.click(screen.getByRole('button', { name: 'Confirmer la correction' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez où est allé le patient.')
    const destination = screen.getByLabelText('Vraie destination à la sortie de salle')
    expect(within(destination).queryByText('Décédé')).not.toBeInTheDocument()
    await user.selectOptions(destination, 'ICU')
    await user.click(screen.getByRole('button', { name: 'Confirmer la correction' }))
    await waitFor(() => expect(service.correctDeath).toHaveBeenCalledWith('s1', 'Erreur de saisie', 'ICU'))
  })

  it('le reste de l’équipe ne corrige pas', async () => {
    loginAs(AIDE)
    service.getSurgery.mockResolvedValue(detail(DEAD, { team: TEAM, anesthesiaRecord: RECORD }))
    renderAt('/bloc/s1')
    expect(await screen.findByText('Décédé')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Corriger un décès/ })).not.toBeInTheDocument()
  })
})

describe('documents', () => {
  const DONE = { ...IN_ROOM, status: 'COMPLETED', anesthesia_start_at: '2026-12-14T07:10:00Z', incision_at: '2026-12-14T07:20:00Z',
                 closure_at: '2026-12-14T08:00:00Z', patient_out_room_at: '2026-12-14T08:10:00Z', outcome_destination: 'WARD' } as Partial<Surgery>

  it('le chirurgien rédige puis signe le compte rendu (enregistré juste avant)', async () => {
    loginAs(CHIRURGIEN)
    const saved = { id: 'or1', updated_at: '2026-12-14T09:00:00.654321+00:00' }
    service.saveOperativeReport.mockResolvedValue(saved as never)
    service.signOperativeReport.mockResolvedValue()
    service.getSurgery.mockResolvedValue(detail(DONE, { team: TEAM, anesthesiaRecord: RECORD }))
    renderAt('/bloc/s1')
    const user = userEvent.setup()
    expect(await screen.findByLabelText('Intervention réalisée')).toHaveValue('Appendicectomie')
    await user.type(screen.getByLabelText('Technique'), 'McBurney')
    await user.click(screen.getByRole('button', { name: 'Signer' }))
    await user.click(screen.getByRole('button', { name: 'Confirmer la signature' }))
    await waitFor(() => expect(service.signOperativeReport).toHaveBeenCalledWith('s1', saved.updated_at))
    expect(service.saveOperativeReport).toHaveBeenCalledWith('s1', null, expect.objectContaining({
      procedurePerformed: 'Appendicectomie', technique: 'McBurney',
    }))
    // Le chirurgien lit la feuille d'anesthésie sans pouvoir la modifier.
    expect(screen.queryByLabelText('Médicaments et doses')).not.toBeInTheDocument()
  })

  it('l’anesthésiste ne signe pas pendant l’intervention ; contrôle des pertes sanguines', async () => {
    loginAs(ANESTHESISTE)
    service.saveAnesthesiaRecord.mockResolvedValue({ ...RECORD, updated_at: 'v2' } as never)
    service.getSurgery.mockResolvedValue(detail(IN_ROOM, { team: TEAM, anesthesiaRecord: RECORD }))
    renderAt('/bloc/s1')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Médicaments et doses'), 'Bupivacaïne')
    expect(screen.queryByRole('button', { name: 'Signer' })).not.toBeInTheDocument()
    expect(screen.getByText('La feuille se signe après la sortie de salle.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Pertes sanguines (ml)'), '25000')
    await user.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Pertes sanguines')
    await user.clear(screen.getByLabelText('Pertes sanguines (ml)'))
    await user.type(screen.getByLabelText('Pertes sanguines (ml)'), '150')
    await user.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }))
    expect(await screen.findByText('Brouillon enregistré.')).toBeInTheDocument()
    expect(service.saveAnesthesiaRecord).toHaveBeenCalledWith('s1', VERSION, expect.objectContaining({
      drugs: 'Bupivacaïne', bloodLossMl: 150,
    }))
  })

  it('document signé : lecture et avenant', async () => {
    loginAs(CHIRURGIEN)
    service.addAddendum.mockResolvedValue()
    const report = { id: 'or1', procedure_performed: 'Appendicectomie', technique: 'McBurney', findings: null, complications: null,
                     specimens: null, postoperative_orders: null, status: 'SIGNED', signed_at: '2026-12-14T09:00:00Z',
                     signed_by: 'u-chir', updated_at: VERSION } as SurgeryDetail['operativeReport']
    service.getSurgery.mockResolvedValue(detail({ ...DONE, status: 'CLOSED', closed_at: '2026-12-14T10:00:00Z' }, {
      team: TEAM, surgeonName: 'Dr Adjovi', operativeReport: report,
      anesthesiaRecord: { ...RECORD, status: 'SIGNED', signed_at: '2026-12-14T09:30:00Z' } as SurgeryDetail['anesthesiaRecord'],
    }))
    renderAt('/bloc/s1')
    const user = userEvent.setup()
    expect(await screen.findByText(/Intervention close le/)).toBeInTheDocument()
    expect(screen.getByText('McBurney')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Ajouter un avenant'), 'Pièce envoyée en anatomopathologie')
    await user.click(screen.getByRole('button', { name: 'Ajouter l’avenant' }))
    await waitFor(() => expect(service.addAddendum).toHaveBeenCalledWith('s1', 'OPERATIVE_REPORT', 'Pièce envoyée en anatomopathologie'))
  })
})

describe('forfait de l’intervention', () => {
  it('l’équipe voit si le forfait est réglé', async () => {
    loginAs(CHIRURGIEN)
    service.getSurgery.mockResolvedValue(detail(SCHEDULED, { team: TEAM }))
    service.getSurgeryBilling.mockResolvedValue({ status: 'PAID', invoice_number: 'FAC-2026-000004' })
    renderAt('/bloc/s1')
    expect(await screen.findByText('Réglé (facture FAC-2026-000004)')).toBeInTheDocument()
  })

  it('intervention annulée mais facturée : on prévient de faire annuler la facture', async () => {
    loginAs(CHIRURGIEN)
    service.getSurgery.mockResolvedValue(detail({ status: 'CANCELLED', cancel_reason: 'Patient transféré',
      cancelled_at: '2026-12-14T07:00:00Z', cancelled_by: 'u-chir' }))
    service.getSurgeryBilling.mockResolvedValue({ status: 'DUE', invoice_number: 'FAC-2026-000005' })
    renderAt('/bloc/s1')
    expect(await screen.findByText(/demandez au directeur financier d’annuler la facture/)).toBeInTheDocument()
  })

  it('intervention annulée mais forfait payé : remboursement à voir avec le directeur financier', async () => {
    loginAs(CHIRURGIEN)
    service.getSurgery.mockResolvedValue(detail({ status: 'CANCELLED', cancel_reason: 'Patient transféré',
      cancelled_at: '2026-12-14T07:00:00Z', cancelled_by: 'u-chir' }))
    service.getSurgeryBilling.mockResolvedValue({ status: 'PAID', invoice_number: 'FAC-2026-000006' })
    renderAt('/bloc/s1')
    expect(await screen.findByText(/voyez le remboursement avec le directeur financier/)).toBeInTheDocument()
  })
})
