import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { todayIso } from '@/core/format/dates'
import * as patientService from '@/modules/patients/services/patientService'
import type { Patient } from '@/modules/patients/types'
import { addDays, appointmentWarning, confirmCodes, formatAppointmentAt, isIsoDay, mondayOf } from './components/appointmentDisplay'
import { hoursError, summarizeHours } from './components/openingHours'
import { reminderText } from './components/reminderText'
import * as appointmentService from './services/appointmentService'
import * as reminderService from './services/reminderService'
import type { Appointment, Consent, Practitioner, ReminderSettings, ReminderState } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn(), searchPatients: vi.fn(), listRecentPatients: vi.fn() }
})
vi.mock('./services/appointmentService', () => ({
  listPractitioners: vi.fn(), listSlots: vi.fn(), listAppointments: vi.fn(), bookAppointment: vi.fn(), rescheduleAppointment: vi.fn(),
  updateAppointment: vi.fn(), confirmAppointment: vi.fn(), cancelAppointment: vi.fn(), markNoShow: vi.fn(), checkIn: vi.fn(),
  recordUnansweredCall: vi.fn(), getFacilityContact: vi.fn(), listFollowUps: vi.fn(), listServices: vi.fn(), saveAgenda: vi.fn(), listAbsences: vi.fn(), addAbsence: vi.fn(), cancelAbsence: vi.fn(),
}))
vi.mock('./services/reminderService', () => ({
  getReminderSettings: vi.fn(), saveReminderSettings: vi.fn(), listReminders: vi.fn(), getReminderConsent: vi.fn(), setReminderConsent: vi.fn(),
}))

const auth = vi.mocked(authService)
const patients = vi.mocked(patientService)
const service = vi.mocked(appointmentService)
const reminders = vi.mocked(reminderService)

const BASE_USER = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const ACCUEIL: UserContext = {
  ...BASE_USER, userId: 'u-acc', displayName: 'Accueil', permissions: ['patient.view', 'appointment.view', 'appointment.manage', 'queue.manage'],
}
const MEDECIN: UserContext = {
  ...BASE_USER, userId: 'u-med', displayName: 'Dr Mensah', permissions: ['patient.view', 'appointment.view', 'appointment.manage_own'],
}
const ANESTH: UserContext = { ...BASE_USER, userId: 'u-ane', displayName: 'Anesthésiste', permissions: ['patient.view', 'appointment.view'] }

const PATIENT = {
  id: 'p1', patient_number: 'PAT-2026-000002', last_name: 'DOSSOU', first_name: 'Aïcha', middle_name: null, gender: 'F',
  birth_date: '1995-01-01', birth_date_is_estimated: false, phone: '+229 01', status: 'ACTIVE',
} as Patient

const TODAY = todayIso()
const NEXT_WEEK = addDays(mondayOf(TODAY), 7)
const at = (day: string, time: string) => `${day}T${time}:00+01:00`

function practitioner(over: Partial<Practitioner> = {}): Practitioner {
  return {
    practitioner_id: 'u-med', display_name: 'Dr Mensah', agenda_id: 'g1', service_id: 's1', service_name: 'Consultation', slot_minutes: 20,
    is_active: true, receives: true, hours: [], updated_at: 'v1', can_manage: true, ...over,
  }
}

function appointment(over: Partial<Appointment> = {}): Appointment {
  return {
    id: 'a1', appointment_number: 'RDV-2026-000001', status: 'SCHEDULED', appointment_type: 'CONSULTATION', starts_at: at(TODAY, '00:00'),
    ends_at: at(TODAY, '00:20'), reason: 'Mal de dos', notes: null, updated_at: 'v1', practitioner_id: 'u-med', practitioner_name: 'Dr Mensah',
    service_id: 's1', service_name: 'Consultation', patient_id: 'p1', patient_number: 'PAT-2026-000002', last_name: 'DOSSOU', first_name: 'Aïcha',
    gender: 'F', birth_date: '1995-01-01', birth_date_is_estimated: false, phone: '+229 01', patient_status: 'ACTIVE', confirmed_at: null,
    arrived_at: null, encounter_id: null, cancel_origin: null, cancel_reason: null, cancelled_at: null, rescheduled_from_id: null,
    previous_starts_at: null, replaced_by_id: null, replaced_starts_at: null, practitioner_absent: false, seen_by_name: null, can_manage: true,
    created_at: at(TODAY, '00:00'), created_by_name: 'Accueil', last_call_at: null, unanswered_calls: 0, ...over,
  }
}

const SETTINGS: ReminderSettings = {
  is_enabled: false, send_from: '09:00:00', updated_at: null, connected: false, working: false, sms_available: false,
  facility_phone: null, last_sent_at: null, problem: null,
}
const NOT_ASKED: Consent = { accepts: null, stopped_at: null, phone_ok: true }
function reminder(over: Partial<ReminderState> = {}): ReminderState {
  return { appointment_id: 'a1', plan: null, channel: null, status: null, status_at: null, ...over }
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
  reminders.getReminderSettings.mockResolvedValue(SETTINGS)
  reminders.listReminders.mockResolvedValue([])
  reminders.getReminderConsent.mockResolvedValue(NOT_ASKED)
  reminders.setReminderConsent.mockResolvedValue(undefined)
  reminders.saveReminderSettings.mockResolvedValue(undefined)
  patients.getPatient.mockResolvedValue({ patient: PATIENT, contact: null })
  patients.searchPatients.mockResolvedValue([PATIENT])
  patients.listRecentPatients.mockResolvedValue([])
  service.listPractitioners.mockResolvedValue([practitioner(), practitioner({ practitioner_id: 'u-chi', display_name: 'Dr Adjovi' })])
  service.listAppointments.mockResolvedValue([])
  service.listSlots.mockResolvedValue([
    { starts_at: at(NEXT_WEEK, '08:00'), ends_at: at(NEXT_WEEK, '08:20'), taken: true, absent: false },
    { starts_at: at(NEXT_WEEK, '08:20'), ends_at: at(NEXT_WEEK, '08:40'), taken: false, absent: false },
    { starts_at: at(NEXT_WEEK, '08:40'), ends_at: at(NEXT_WEEK, '09:00'), taken: false, absent: true },
  ])
  service.checkIn.mockResolvedValue(undefined)
  service.updateAppointment.mockResolvedValue(undefined)
  service.saveAgenda.mockResolvedValue({ id: 'g1', updated_at: 'v2' })
  service.recordUnansweredCall.mockResolvedValue(undefined)
  service.getFacilityContact.mockResolvedValue({ phone: '+229 01 21 00 00 00', address: null })
  service.addAbsence.mockResolvedValue(undefined)
  service.cancelAbsence.mockResolvedValue(undefined)
  service.listAbsences.mockResolvedValue([])
  service.listFollowUps.mockResolvedValue([])
  service.listServices.mockResolvedValue([{ id: 's1', name: 'Consultation' }])
  service.confirmAppointment.mockResolvedValue(undefined)
  service.cancelAppointment.mockResolvedValue(undefined)
  service.markNoShow.mockResolvedValue(undefined)
  service.bookAppointment.mockResolvedValue({ id: 'a9' } as never)
  service.rescheduleAppointment.mockResolvedValue({ id: 'a9' } as never)
})

describe('dates et indices', () => {
  it('semaine, jours et points à confirmer', () => {
    expect(mondayOf('2027-01-03')).toBe('2026-12-28')
    expect(mondayOf('2027-01-04')).toBe('2027-01-04')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(isIsoDay('2026-02-30')).toBe(false)
    expect(formatAppointmentAt('2027-01-04T07:20:00Z')).toBe('lundi 4 janvier 2027 à 08:20')
    expect(confirmCodes('CONFIRM:SLOT_TAKEN,SAME_DAY')).toEqual(['SLOT_TAKEN', 'SAME_DAY'])
    expect(confirmCodes('AUTRE')).toBeNull()
  })

  it('ce que l’accueil doit savoir', () => {
    expect(appointmentWarning(appointment())).toBeNull()
    expect(appointmentWarning(appointment({ patient_status: 'DECEASED' }))).toMatch(/décédé/)
    expect(appointmentWarning(appointment({ practitioner_absent: true }))).toMatch(/à déplacer/)
    expect(appointmentWarning(appointment({ status: 'ARRIVED', practitioner_absent: true }))).toMatch(/un autre peut recevoir/)
    expect(appointmentWarning(appointment({ status: 'COMPLETED' }))).toBe('Reparti sans consultation.')
    expect(appointmentWarning(appointment({ starts_at: at(addDays(TODAY, -1), '09:00') }))).toMatch(/Jour passé/)
  })
})

describe('agenda', () => {
  it('l’accueil voit tous les praticiens et note une arrivée', async () => {
    loginAs(ACCUEIL)
    service.listAppointments.mockResolvedValue([appointment(), appointment({ id: 'a2', status: 'CANCELLED', last_name: 'TOSSOU' })])
    renderAt('/rendez-vous')
    await userEvent.click(await screen.findByRole('button', { name: 'Noter l’arrivée de DOSSOU Aïcha' }))
    expect(service.checkIn.mock.calls[0][0]).toEqual({ id: 'a1', updatedAt: 'v1' })
    expect(await screen.findByText(/arrivée notée/)).toBeInTheDocument()
    expect(service.listAppointments).toHaveBeenCalledWith('f1', { from: TODAY, to: TODAY, practitionerId: undefined })
    expect(screen.queryByText(/TOSSOU/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByLabelText(/Montrer les annulés/))
    expect(screen.getByText(/TOSSOU/)).toBeInTheDocument()
  })

  it('un refus de la base s’affiche à côté du bouton', async () => {
    loginAs(ACCUEIL)
    service.listAppointments.mockResolvedValue([appointment()])
    service.checkIn.mockRejectedValue(new ServiceError('Ce patient a déjà une venue en cours.', '22023'))
    renderAt('/rendez-vous')
    await userEvent.click(await screen.findByRole('button', { name: /Noter l’arrivée/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ce patient a déjà une venue en cours.')
  })

  it('le praticien voit d’abord son agenda, sans noter les arrivées', async () => {
    loginAs(MEDECIN)
    service.listAppointments.mockResolvedValue([appointment()])
    renderAt('/rendez-vous?vue=semaine')
    expect(await screen.findByText('Mal de dos')).toBeInTheDocument()
    expect(service.listAppointments).toHaveBeenCalledWith('f1', { from: mondayOf(TODAY), to: addDays(mondayOf(TODAY), 6), practitionerId: 'u-med' })
    expect(screen.queryByRole('button', { name: /Noter l’arrivée/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Donner un rendez-vous' })).toBeInTheDocument()
  })

  it('en lecture seule : ni prise de rendez-vous, ni son écran', async () => {
    loginAs(ANESTH)
    renderAt('/rendez-vous')
    expect(await screen.findByText('Aucun rendez-vous ce jour.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Donner un rendez-vous' })).not.toBeInTheDocument()
  })
})

describe('donner un rendez-vous', () => {
  const BOOK = `/rendez-vous/nouveau?patient=p1&praticien=u-chi&jour=${NEXT_WEEK}`

  it('heure libre, motif obligatoire, puis la fiche dit quoi annoncer au patient', async () => {
    loginAs(ACCUEIL)
    const router = renderAt(BOOK)
    const submit = await screen.findByRole('button', { name: 'Donner ce rendez-vous' })
    await userEvent.click(submit)
    expect(screen.getByRole('alert')).toHaveTextContent('Choisissez une heure')
    expect(await screen.findByRole('button', { name: /08:40, praticien absent/ })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: /08:20, libre/ }))
    await userEvent.click(submit)
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez le motif.')
    await userEvent.type(screen.getByLabelText('Motif'), 'Hernie')
    service.listAppointments.mockResolvedValue([appointment({ id: 'a9', starts_at: at(NEXT_WEEK, '08:20'), phone: null })])
    await userEvent.click(submit)
    await waitFor(() => expect(router.state.location.pathname).toBe('/rendez-vous/a9'))
    expect(service.bookAppointment.mock.calls[0][0]).toMatchObject({
      facilityId: 'f1', patientId: 'p1', practitionerId: 'u-chi', startsAt: at(NEXT_WEEK, '08:20'), type: 'CONSULTATION', reason: 'Hernie',
      durationMinutes: null, confirmed: [],
    })
    expect(await screen.findByText(/À dire au patient/)).toHaveTextContent(/08:20.*téléphone/)
  })

  it('heure déjà prise : confirmation, avec le même identifiant de demande', async () => {
    loginAs(ACCUEIL)
    service.bookAppointment.mockRejectedValueOnce(
      new ServiceError('Le praticien a déjà un rendez-vous à cette heure.', '22023', 'CONFIRM:SLOT_TAKEN'))
    renderAt(BOOK)
    await userEvent.click(await screen.findByRole('button', { name: /08:00, déjà pris/ }))
    await userEvent.type(screen.getByLabelText('Motif'), 'Hernie')
    await userEvent.click(screen.getByRole('button', { name: 'Donner ce rendez-vous' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Donner quand même' }))
    await waitFor(() => expect(service.bookAppointment).toHaveBeenCalledTimes(2))
    const [[first], [second]] = service.bookAppointment.mock.calls
    expect(second.confirmed).toEqual(['SLOT_TAKEN'])
    expect(second.requestId).toBe(first.requestId)
  })

  it('changer d’heure fait tomber la confirmation demandée', async () => {
    loginAs(ACCUEIL)
    service.bookAppointment.mockRejectedValueOnce(new ServiceError('Déjà pris.', '22023', 'CONFIRM:SLOT_TAKEN'))
    renderAt(BOOK)
    await userEvent.click(await screen.findByRole('button', { name: /08:00, déjà pris/ }))
    await userEvent.type(screen.getByLabelText('Motif'), 'Hernie')
    await userEvent.click(screen.getByRole('button', { name: 'Donner ce rendez-vous' }))
    await screen.findByRole('button', { name: 'Donner quand même' })
    await userEvent.click(screen.getByRole('button', { name: /08:20, libre/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Donner ce rendez-vous' }))
    await waitFor(() => expect(service.bookAppointment).toHaveBeenCalledTimes(2))
    expect(service.bookAppointment.mock.calls[1][0].confirmed).toEqual([])
  })

  it('réponse perdue : l’écran se fige et renvoie la même demande', async () => {
    loginAs(ACCUEIL)
    service.bookAppointment.mockRejectedValueOnce(new ServiceError('Une erreur est survenue.'))
    renderAt(BOOK)
    await userEvent.click(await screen.findByRole('button', { name: /08:20, libre/ }))
    await userEvent.type(screen.getByLabelText('Motif'), 'Hernie')
    await userEvent.click(screen.getByRole('button', { name: 'Donner ce rendez-vous' }))
    const again = await screen.findByRole('button', { name: 'Renvoyer' })
    expect(screen.getByLabelText('Motif')).toBeDisabled()
    await userEvent.click(again)
    await waitFor(() => expect(service.bookAppointment).toHaveBeenCalledTimes(2))
    expect(service.bookAppointment.mock.calls[1][0]).toEqual(service.bookAppointment.mock.calls[0][0])
  })

  it('réponse perdue et relecture ratée : « Renvoyer » reste accessible', async () => {
    loginAs(ACCUEIL)
    renderAt(BOOK)
    await userEvent.click(await screen.findByRole('button', { name: /08:20, libre/ }))
    await userEvent.type(screen.getByLabelText('Motif'), 'Hernie')
    const lost = new ServiceError('Une erreur est survenue.')
    service.bookAppointment.mockRejectedValueOnce(lost)
    service.listPractitioners.mockRejectedValue(lost)
    service.listSlots.mockRejectedValue(lost)
    await userEvent.click(screen.getByRole('button', { name: 'Donner ce rendez-vous' }))
    expect(await screen.findByRole('button', { name: 'Renvoyer' }, { timeout: 6000 })).toBeEnabled()
    expect(screen.getByRole('button', { name: /08:20, libre/ })).toBeInTheDocument()
  }, 10_000)

  it('autre heure : une année mal tapée n’est pas envoyée', async () => {
    loginAs(ACCUEIL)
    renderAt(BOOK)
    await userEvent.click(await screen.findByLabelText(/Autre heure/))
    fireEvent.change(screen.getByLabelText('Date et heure'), { target: { value: '20260-12-24T09:00' } })
    expect(screen.getByText('Aucune heure choisie')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Date et heure'), { target: { value: `${NEXT_WEEK}T19:30` } })
    expect(screen.getByText('19:30')).toBeInTheDocument()
  })

  it('depuis l’agenda, on cherche d’abord le patient', async () => {
    loginAs(ACCUEIL)
    renderAt('/rendez-vous/nouveau')
    await userEvent.type(await screen.findByLabelText('Pour quel patient ?'), 'dossou')
    await userEvent.click(await screen.findByRole('button', { name: /DOSSOU Aïcha/ }))
    expect(await screen.findByRole('heading', { name: 'DOSSOU Aïcha' })).toBeInTheDocument()
  })

  it('un praticien part de son propre agenda et ne choisit pas celui d’un collègue', async () => {
    loginAs(MEDECIN)
    service.listPractitioners.mockResolvedValue([practitioner(), practitioner({ practitioner_id: 'u-chi', display_name: 'Dr Adjovi', can_manage: false })])
    renderAt('/rendez-vous/nouveau?patient=p1&type=FOLLOW_UP')
    const select = await screen.findByLabelText('Praticien')
    expect(select).toHaveValue('u-med')
    expect(within(select).queryByText(/Adjovi/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Motif')).toHaveValue('Contrôle')
  })
})

describe('fiche du rendez-vous', () => {
  it('confirmer, noter absent, annuler avec qui et pourquoi', async () => {
    loginAs(ACCUEIL)
    service.listAppointments.mockResolvedValue([appointment()])
    renderAt('/rendez-vous/a1')
    await userEvent.click(await screen.findByRole('button', { name: 'Le patient confirme' }))
    expect(service.confirmAppointment.mock.calls[0][0]).toEqual({ id: 'a1', updatedAt: 'v1', confirmed: true })
    await userEvent.click(await screen.findByRole('button', { name: 'Le patient n’est pas venu' }))
    expect(service.markNoShow).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Noter absent' }))
    expect(service.markNoShow.mock.calls[0][0]).toEqual({ id: 'a1', updatedAt: 'v1' })
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler le rendez-vous' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez qui annule')
    await userEvent.click(screen.getByLabelText('Le patient'))
    await userEvent.type(screen.getByLabelText('Motif de l’annulation'), 'En voyage')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
    await waitFor(() => expect(service.cancelAppointment.mock.calls[0][0]).toEqual({ id: 'a1', updatedAt: 'v1', origin: 'PATIENT', reason: 'En voyage' }))
  })

  it('le praticien ne note pas les absents ; un collègue ne fait rien', async () => {
    loginAs(MEDECIN)
    service.listAppointments.mockResolvedValue([appointment()])
    renderAt('/rendez-vous/a1')
    expect(await screen.findByRole('button', { name: 'Le patient confirme' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Le patient n’est pas venu' })).not.toBeInTheDocument()
  })

  it('modifier : une coupure n’autorise pas à écraser un collègue ; un conflit montre sa valeur', async () => {
    loginAs(ACCUEIL)
    service.listAppointments.mockResolvedValue([appointment()])
    renderAt('/rendez-vous/a1')
    await userEvent.click(await screen.findByRole('button', { name: /^Modifier/ }))
    await userEvent.type(screen.getByLabelText(/Remarque/), 'Vient avec sa mère')
    const first = appointment().updated_at
    service.updateAppointment.mockRejectedValueOnce(new ServiceError('Vérifiez le réseau.'))
    service.listAppointments.mockResolvedValue([appointment({ updated_at: 'v2', reason: 'Motif du collègue' })])
    const save = () => userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await save()
    await screen.findByText('Vérifiez le réseau.')
    service.updateAppointment.mockRejectedValueOnce(new ServiceError('Modifié entre-temps.', '40001'))
    await save()
    expect(service.updateAppointment.mock.calls[1][0].updatedAt).toBe(first)
    await waitFor(() => expect(screen.getByLabelText('Motif')).toHaveValue('Motif du collègue'))
    expect(screen.getByLabelText(/Remarque/)).toHaveValue('Vient avec sa mère')
    await save()
    await waitFor(() => expect(service.updateAppointment).toHaveBeenCalledTimes(3))
    expect(service.updateAppointment.mock.calls[2][0]).toMatchObject({ updatedAt: 'v2', reason: 'Motif du collègue', notes: 'Vient avec sa mère' })
  })

  it('jour passé sans suite : « Il est venu » ; en lecture seule, aucune consigne', async () => {
    loginAs(ACCUEIL)
    service.listAppointments.mockResolvedValue([appointment({ starts_at: at(addDays(TODAY, -1), '09:00') })])
    renderAt('/rendez-vous/a1')
    await userEvent.click(await screen.findByRole('button', { name: /Noter l’arrivée/ }))
    expect(await screen.findByText(/venue notée/)).toBeInTheDocument()
  })

  it('déplacer un rendez-vous modifié entre-temps : on recharge et on recommence', async () => {
    loginAs(ACCUEIL)
    service.listAppointments.mockResolvedValue([appointment()])
    service.rescheduleAppointment.mockRejectedValueOnce(new ServiceError('Ce rendez-vous a été modifié entre-temps. Rechargez-le.', '40001'))
    renderAt('/rendez-vous/a1/deplacer')
    const move = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Semaine suivante' }))
      await userEvent.click(await screen.findByRole('button', { name: /08:20, libre/ }))
      await userEvent.click(screen.getByRole('button', { name: 'Déplacer le rendez-vous' }))
    }
    await screen.findByText(/Rendez-vous actuel/)
    service.listAppointments.mockResolvedValue([appointment({ updated_at: 'v2' })])
    await move()
    await userEvent.click(await screen.findByRole('button', { name: 'Recharger le rendez-vous' }))
    await move()
    await waitFor(() => expect(service.rescheduleAppointment).toHaveBeenCalledTimes(2))
    expect(service.rescheduleAppointment.mock.calls[1][0].updatedAt).toBe('v2')
  })

  it('patient décédé : on ne peut qu’annuler', async () => {
    loginAs(ACCUEIL)
    service.listAppointments.mockResolvedValue([appointment({ patient_status: 'DECEASED' })])
    renderAt('/rendez-vous/a1')
    expect(await screen.findByRole('button', { name: 'Annuler le rendez-vous' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Le patient confirme' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Déplacer' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Noter l’arrivée/ })).not.toBeInTheDocument()
  })

  it('déplacer : l’ancien est rappelé, sans redemander le motif', async () => {
    loginAs(ACCUEIL)
    service.listAppointments.mockResolvedValue([appointment()])
    const router = renderAt('/rendez-vous/a1/deplacer')
    expect(await screen.findByText(/Rendez-vous actuel/)).toHaveTextContent('Mal de dos')
    expect(screen.queryByLabelText('Motif')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Semaine suivante' }))
    await userEvent.click(await screen.findByRole('button', { name: /08:20, libre/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Déplacer le rendez-vous' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/rendez-vous/a9'))
    expect(service.rescheduleAppointment.mock.calls[0][0]).toMatchObject({
      id: 'a1', updatedAt: 'v1', practitionerId: 'u-med', startsAt: at(NEXT_WEEK, '08:20'), durationMinutes: null, confirmed: [],
    })
  })
})

describe('appels de la veille', () => {
  const TOMORROW = addDays(TODAY, 1)
  it('confirme, note une absence de réponse et signale les cas à part', async () => {
    loginAs(ACCUEIL)
    service.listAppointments.mockResolvedValue([
      appointment({ starts_at: at(TOMORROW, '08:00'), notes: 'En fauteuil' }),
      appointment({ id: 'a2', last_name: 'TOSSOU', starts_at: at(TOMORROW, '09:00'), phone: null }),
      appointment({ id: 'a3', last_name: 'KOSSI', starts_at: at(TOMORROW, '10:00'), patient_status: 'DECEASED' }),
      appointment({ id: 'a4', last_name: 'AUTRE JOUR', starts_at: at(addDays(TODAY, 2), '10:00') }),
    ])
    renderAt('/rendez-vous/appels')
    await userEvent.click(await screen.findByRole('button', { name: 'DOSSOU Aïcha viendra' }))
    expect(service.confirmAppointment.mock.calls[0][0]).toEqual({ id: 'a1', updatedAt: 'v1', confirmed: true })
    service.listAppointments.mockResolvedValue([
      appointment({ starts_at: at(TOMORROW, '08:00'), last_call_at: new Date().toISOString(), unanswered_calls: 1 }),
      appointment({ id: 'a2', last_name: 'TOSSOU', starts_at: at(TOMORROW, '09:00'), phone: null }),
      appointment({ id: 'a3', last_name: 'KOSSI', starts_at: at(TOMORROW, '10:00'), patient_status: 'DECEASED' }),
    ])
    await userEvent.click(screen.getByRole('button', { name: 'DOSSOU Aïcha : pas de réponse' }))
    expect(service.recordUnansweredCall.mock.calls[0][0]).toEqual({ id: 'a1', updatedAt: 'v1' })
    // Un second clic trop rapide ne compte pas un second appel.
    expect(await screen.findByText(/1 appel sans réponse/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'DOSSOU Aïcha : pas de réponse' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'KOSSI Aïcha viendra' })).not.toBeInTheDocument()
    expect(screen.getByText(/n’appelez pas, annulez/)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Sans téléphone' })).getByText(/TOSSOU/)).toBeInTheDocument()
    expect(screen.queryByText(/AUTRE JOUR/)).not.toBeInTheDocument()
  })

  it('une ligne traitée, ou annulée par un collègue, garde sa place et son message', async () => {
    loginAs(ACCUEIL)
    const row = (over: Partial<Appointment>) => appointment({ starts_at: at(TOMORROW, '08:00'), ...over })
    service.listAppointments.mockResolvedValue([row({}), row({ id: 'a2', last_name: 'TOSSOU' })])
    renderAt('/rendez-vous/appels')
    await screen.findByRole('button', { name: 'DOSSOU Aïcha viendra' })
    service.confirmAppointment.mockRejectedValueOnce(new ServiceError('Modifié.', '40001'))
    service.listAppointments.mockResolvedValue([row({ status: 'CANCELLED', updated_at: 'v2' }), row({ id: 'a2', last_name: 'TOSSOU', status: 'CONFIRMED' })])
    await userEvent.click(screen.getByRole('button', { name: 'DOSSOU Aïcha viendra' }))
    const list = within(await screen.findByRole('region', { name: 'À appeler' }))
    expect(await list.findByText(/venait d’être modifié/)).toBeInTheDocument()
    expect(list.getByText('Annulé')).toBeInTheDocument()
    expect(list.getByText('Confirmé')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Reclasser la liste' }))
    expect(within(await screen.findByRole('region', { name: 'Confirmés' })).getByText(/TOSSOU/)).toBeInTheDocument()
    expect(screen.queryByText(/DOSSOU/)).not.toBeInTheDocument()
  })
})

describe('contrôles, bulletin', () => {
  it('le contrôle à programmer ouvre l’écran prérempli', async () => {
    loginAs(ACCUEIL)
    const due = addDays(TODAY, 20)
    service.listFollowUps.mockResolvedValue([{
      patient_id: 'p1', patient_number: 'PAT-2026-000002', last_name: 'DOSSOU', first_name: 'Aïcha', phone: null, practitioner_id: 'u-med',
      practitioner_name: 'Dr Mensah', practitioner_bookable: true, due_date: due, requested_on: TODAY,
    }])
    const router = renderAt('/rendez-vous/controles')
    await userEvent.click(await screen.findByRole('link', { name: 'Donner un rendez-vous à DOSSOU Aïcha' }))
    expect(router.state.location.search).toContain(`patient=p1&praticien=u-med&type=FOLLOW_UP&jour=${due}`)
    expect(await screen.findByLabelText('Motif')).toHaveValue('Contrôle')
  })

  it('le bulletin ne montre ni le motif ni le service ; rien pour un rendez-vous annulé', async () => {
    loginAs(ACCUEIL)
    service.listAppointments.mockResolvedValue([appointment({ starts_at: at(NEXT_WEEK, '08:20'), service_name: 'Maternité' })])
    renderAt('/rendez-vous/a1/bulletin')
    expect(await screen.findByText('08:20')).toBeInTheDocument()
    expect(screen.queryByText(/Mal de dos|Maternité/)).not.toBeInTheDocument()
    service.listAppointments.mockResolvedValue([appointment({ status: 'CANCELLED' })])
    renderAt('/rendez-vous/a2/bulletin')
    expect(await screen.findByText(/n’est plus valable/)).toBeInTheDocument()
  })
})

describe('horaires et absences', () => {
  const HOURS = [{ weekday: 1, start: '08:00', end: '12:00' }]

  it('résume et contrôle les horaires', () => {
    expect(summarizeHours([1, 2, 3, 5].map((weekday) => ({ weekday, start: '08:00', end: '12:00' })))).toEqual(['Lundi au mercredi 08:00–12:00', 'Vendredi 08:00–12:00'])
    expect(hoursError([], 20)).toMatch(/au moins une plage/)
    expect(hoursError([{ weekday: 2, start: '08:00', end: '08:10' }], 20)).toMatch(/Mardi : une plage est plus courte/)
    expect(hoursError([...HOURS, { weekday: 1, start: '11:00', end: '13:00' }], 20)).toMatch(/chevauchent/)
    expect(hoursError([{ weekday: 1, start: '08:02', end: '12:00' }], 20)).toMatch(/5 minutes/)
    expect(hoursError(HOURS, 20)).toBeNull()
  })

  it('recopie le lundi et enregistre avec la version lue', async () => {
    loginAs(ACCUEIL)
    service.listPractitioners.mockResolvedValue([practitioner({ hours: HOURS })])
    renderAt('/rendez-vous/horaires')
    await userEvent.click(await screen.findByRole('link', { name: 'Horaires et absences de Dr Mensah' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Mêmes heures du mardi au vendredi' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer les horaires' }))
    expect(service.saveAgenda.mock.calls[0][0]).toEqual({
      practitionerId: 'u-med', facilityId: 'f1', serviceId: 's1', slotMinutes: 20, updatedAt: 'v1', active: true,
      hours: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: '08:00', end: '12:00' })),
    })
    expect(await screen.findByText(/Horaires enregistrés/)).toBeInTheDocument()
  })

  it('praticien parti : on ne peut que fermer, après confirmation', async () => {
    loginAs(ACCUEIL)
    service.listPractitioners.mockResolvedValueOnce([practitioner({ hours: HOURS, receives: false })])
    service.listPractitioners.mockResolvedValue([])
    renderAt('/rendez-vous/horaires/u-med')
    await userEvent.click(await screen.findByRole('button', { name: 'Fermer l’agenda…' }))
    expect(screen.queryByRole('button', { name: /Enregistrer/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Fermer l’agenda' }))
    expect(service.saveAgenda.mock.calls[0][0]).toMatchObject({ active: false, hours: HOURS })
    expect(await screen.findByText(/Agenda fermé : aucun nouveau/)).toBeInTheDocument()
  })

  it('horaires changés par un collègue : la saisie reste, avec les horaires actuels à côté', async () => {
    loginAs(ACCUEIL)
    service.listPractitioners.mockResolvedValue([practitioner({ hours: HOURS })])
    renderAt('/rendez-vous/horaires/u-med')
    fireEvent.change(await screen.findByLabelText('Lundi, plage 1, fin'), { target: { value: '11:00' } })
    service.saveAgenda.mockRejectedValueOnce(new ServiceError('Modifiés.', '40001'))
    service.listPractitioners.mockResolvedValue([practitioner({ hours: [{ weekday: 2, start: '09:00', end: '10:00' }], updated_at: 'v9' })])
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer les horaires' }))
    expect(await screen.findByText(/Mardi 09:00–10:00/)).toBeInTheDocument()
    expect(screen.getByLabelText('Lundi, plage 1, fin')).toHaveValue('11:00')
    await userEvent.click(screen.getByRole('button', { name: 'Les remplacer par ma saisie' }))
    expect(service.saveAgenda.mock.calls[1][0]).toMatchObject({ updatedAt: 'v9', hours: [{ weekday: 1, start: '08:00', end: '11:00' }] })
  })

  it('réponse perdue mais horaires bien enregistrés : on le dit', async () => {
    loginAs(ACCUEIL)
    service.listPractitioners.mockResolvedValue([practitioner({ hours: HOURS })])
    renderAt('/rendez-vous/horaires/u-med')
    fireEvent.change(await screen.findByLabelText('Lundi, plage 1, fin'), { target: { value: '11:00' } })
    service.saveAgenda.mockRejectedValueOnce(new ServiceError('Vérifiez le réseau.'))
    service.listPractitioners.mockResolvedValue([practitioner({ hours: [{ weekday: 1, start: '08:00', end: '11:00' }], updated_at: 'v9' })])
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer les horaires' }))
    expect(await screen.findByText(/Horaires enregistrés/)).toBeInTheDocument()
    expect(screen.queryByText('Vérifiez le réseau.')).not.toBeInTheDocument()
  })

  it('praticien parti, réponse perdue à la fermeture : la fermeture est reconnue', async () => {
    loginAs(ACCUEIL)
    service.listPractitioners.mockResolvedValue([practitioner({ hours: HOURS, receives: false })])
    renderAt('/rendez-vous/horaires/u-med')
    await userEvent.click(await screen.findByRole('button', { name: 'Fermer l’agenda…' }))
    service.saveAgenda.mockRejectedValueOnce(new ServiceError('Vérifiez le réseau.'))
    service.listPractitioners.mockResolvedValue([])
    await userEvent.click(screen.getByRole('button', { name: 'Fermer l’agenda' }))
    expect(await screen.findByText(/Agenda fermé : aucun nouveau/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Fermer/ })).not.toBeInTheDocument()
  })

  it('absence de plusieurs jours entiers, puis retrait confirmé', async () => {
    loginAs(MEDECIN)
    service.listAbsences.mockResolvedValue([{ id: 'b1', starts_at: at('2027-01-04', '00:00'), ends_at: at('2027-01-09', '00:00'), reason: 'Congé' }])
    renderAt('/rendez-vous/horaires/u-med')
    expect(await screen.findByText('du lundi 4 janvier 2027 au vendredi 8 janvier 2027 inclus')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Absent du'), { target: { value: '0026-12-30' } })
    fireEvent.change(screen.getByLabelText('au (inclus)'), { target: { value: NEXT_WEEK } })
    await userEvent.click(screen.getByRole('button', { name: 'Noter l’absence' }))
    expect(screen.getByText(/trop ancien/)).toBeInTheDocument()
    expect(service.addAbsence).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Absent du'), { target: { value: NEXT_WEEK } })
    fireEvent.change(screen.getByLabelText('au (inclus)'), { target: { value: addDays(NEXT_WEEK, 1) } })
    await userEvent.click(screen.getByRole('button', { name: 'Noter l’absence' }))
    expect(service.addAbsence.mock.calls[0][0]).toMatchObject({ startsAt: at(NEXT_WEEK, '00:00'), endsAt: at(addDays(NEXT_WEEK, 2), '00:00') })
    await userEvent.click(screen.getByRole('button', { name: 'Retirer' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer le retrait' }))
    expect(service.cancelAbsence.mock.calls[0][0]).toBe('b1')
  })
})

describe('rappels automatiques', () => {
  const ADMIN: UserContext = { ...BASE_USER, userId: 'u-admin', displayName: 'Admin', permissions: ['admin.manage_settings'] }

  it('dit où en est le rappel', () => {
    const on = (status: Appointment['status'], cancel_origin: Appointment['cancel_origin'] = null) => ({ status, cancel_origin, starts_at: at(NEXT_WEEK, '08:00') })
    expect(reminderText(undefined, on('SCHEDULED'))).toBeNull()
    expect(reminderText(reminder({ plan: 'OFF' }), on('SCHEDULED'))).toBeNull()
    expect(reminderText(reminder({ plan: 'PLANNED' }), on('CONFIRMED'))).toBe('Rappel automatique prévu la veille')
    expect(reminderText(reminder({ plan: 'PLANNED' }), on('CANCELLED'))).toBeNull()
    expect(reminderText(reminder({ plan: 'LATE' }), on('SCHEDULED'))).toContain('trop tard : appelez le patient')
    expect(reminderText(reminder({ plan: 'BROKEN' }), on('SCHEDULED'))).toContain('en panne : appelez le patient')
    // La consigne d'appeler ne vaut que pour un rendez-vous à venir.
    expect(reminderText(reminder({ channel: 'SMS', status: 'FAILED' }), on('SCHEDULED'))).toBe('Rappel SMS pas arrivé : appelez le patient')
    expect(reminderText(reminder({ channel: 'SMS', status: 'FAILED' }), on('COMPLETED'))).toBe('Rappel SMS pas arrivé')
    expect(reminderText(reminder({ channel: 'WHATSAPP', status: 'READ' }), on('CANCELLED'))).toContain('vérifiez que le patient sait')
    expect(reminderText(reminder({ channel: 'WHATSAPP', status: 'READ' }), on('CANCELLED', 'PATIENT'))).toBeNull()
  })

  it('l’accueil note l’accord sur le rendez-vous ; sans droit, on le lit seulement', async () => {
    loginAs(ACCUEIL)
    const tomorrow = addDays(TODAY, 1)
    service.listAppointments.mockResolvedValue([appointment({ starts_at: at(tomorrow, '08:00'), ends_at: at(tomorrow, '08:20') })])
    renderAt('/rendez-vous/a1')
    expect(await screen.findByText('à demander au patient')).toBeInTheDocument()
    reminders.getReminderConsent.mockResolvedValue({ ...NOT_ASKED, accepts: true })
    await userEvent.click(screen.getByRole('button', { name: 'Accepte' }))
    expect(reminders.setReminderConsent.mock.calls[0][0]).toEqual({ patientId: 'p1', accepts: true, confirmed: false })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Accepte' })).toHaveAttribute('aria-pressed', 'true'))
    // Rappuyer sur le choix déjà noté n'envoie rien.
    await userEvent.click(screen.getByRole('button', { name: 'Accepte' }))
    expect(reminders.setReminderConsent).toHaveBeenCalledTimes(1)
  })

  it('numéro qui a répondu STOP : l’accord demande une confirmation', async () => {
    loginAs(ACCUEIL)
    const tomorrow = addDays(TODAY, 1)
    service.listAppointments.mockResolvedValue([appointment({ starts_at: at(tomorrow, '08:00'), ends_at: at(tomorrow, '08:20') })])
    reminders.getReminderConsent.mockResolvedValue({ accepts: false, stopped_at: at(TODAY, '09:00'), phone_ok: true })
    reminders.setReminderConsent.mockRejectedValueOnce(new ServiceError('Ce numéro a répondu STOP.', '22023', 'CONFIRM:STOPPED'))
    renderAt('/rendez-vous/a1')
    expect(await screen.findByText(/Ce numéro a répondu STOP le/)).toBeInTheDocument()
    expect(await screen.findByText(/ne promettez pas de message/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Accepte' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Le patient les redemande' }))
    expect(reminders.setReminderConsent.mock.calls[1][0]).toEqual({ patientId: 'p1', accepts: true, confirmed: true })
  })

  it('l’anesthésiste lit l’accord sans pouvoir le changer', async () => {
    loginAs(ANESTH)
    const tomorrow = addDays(TODAY, 1)
    service.listAppointments.mockResolvedValue([appointment({ starts_at: at(tomorrow, '08:00'), ends_at: at(tomorrow, '08:20'), can_manage: false })])
    renderAt('/rendez-vous/a1')
    expect(await screen.findByText(/WhatsApp ou SMS : pas encore demandé/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accepte' })).not.toBeInTheDocument()
  })

  it('la liste des appels montre l’état du rappel', async () => {
    loginAs(ACCUEIL)
    const tomorrow = addDays(TODAY, 1)
    service.listAppointments.mockResolvedValue([appointment({ starts_at: at(tomorrow, '08:00'), ends_at: at(tomorrow, '08:20') })])
    reminders.listReminders.mockResolvedValue([reminder({ channel: 'WHATSAPP', status: 'DELIVERED' })])
    renderAt('/rendez-vous/appels')
    expect(await screen.findByText('Rappel WhatsApp arrivé sur le téléphone')).toBeInTheDocument()
    expect(reminders.listReminders).toHaveBeenCalledWith('f1', tomorrow, tomorrow)
  })

  it('état des rappels illisible : on le dit au lieu de se taire', async () => {
    loginAs(ACCUEIL)
    reminders.listReminders.mockRejectedValue(new ServiceError('Réseau coupé'))
    renderAt('/rendez-vous/appels')
    expect(await screen.findByText(/État des rappels automatiques non actualisé/, {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('l’administrateur arrive sur les réglages ; sans compte relié, impossible d’allumer', async () => {
    loginAs(ADMIN)
    renderAt('/rendez-vous')
    expect(await screen.findByText(/Aucun message ne peut partir pour l’instant/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Envoyer les rappels automatiques' })).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Téléphone de l’établissement'), '01 21 00 00 00')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(reminders.saveReminderSettings.mock.calls[0][0]).toEqual({ facilityId: 'f1', isEnabled: false, sendFrom: '09:00', phone: '01 21 00 00 00', updatedAt: null })
    expect(await screen.findByText(/Les rappels sont éteints/)).toBeInTheDocument()
    expect(service.listAppointments).not.toHaveBeenCalled()
  })

  it('l’administrateur ne lit pas les rendez-vous des patients', async () => {
    loginAs(ADMIN)
    renderAt('/rendez-vous/a1')
    await waitFor(() => expect(auth.loadUserContext).toHaveBeenCalled())
    expect(await screen.findByText(/ne donne pas accès aux rendez-vous/)).toBeInTheDocument()
    expect(service.listAppointments).not.toHaveBeenCalled()
    expect(reminders.listReminders).not.toHaveBeenCalled()
  })

  it('compte relié : panne visible ; réglage changé par un collègue : version relue, message gardé', async () => {
    loginAs(ADMIN)
    const linked = { ...SETTINGS, connected: true, is_enabled: true, facility_phone: '01 21 00 00 00', updated_at: 'v1', problem: 'WHATSAPP : 190 : clé expirée' }
    reminders.getReminderSettings.mockResolvedValueOnce(linked).mockResolvedValue({ ...linked, updated_at: 'v2', send_from: '10:00:00' })
    reminders.saveReminderSettings.mockRejectedValueOnce(new ServiceError('Ces réglages ont été modifiés entre-temps. Rechargez-les.', '40001'))
    renderAt('/rendez-vous/rappels')
    expect(await screen.findByText(/190 : clé expirée/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Envoyer les rappels automatiques' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(screen.getByLabelText('Envoyer la veille à partir de')).toHaveValue('10:00'))
    expect(screen.getByText(/Ces réglages ont changé entre-temps/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Envoyer les rappels automatiques' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText(/Réglages enregistrés. Les rappels sont éteints/)).toBeInTheDocument()
    expect(reminders.saveReminderSettings.mock.calls[1][0]).toMatchObject({ isEnabled: false, sendFrom: '10:00', phone: null, updatedAt: 'v2' })
  })
})
