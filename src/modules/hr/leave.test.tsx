import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { awaitsProof, datesText, durationInDays, isAbsent, parseDays } from './components/leaveDisplay'
import * as hrService from './services/hrService'
import * as leaveService from './services/leaveService'
import * as scheduleService from './services/scheduleService'
import type { Employee, Leave, LeaveBalance, LeaveType, OvertimeRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/payrollService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/payrollService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('./services/hrService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/hrService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('./services/leaveService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/leaveService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('./services/scheduleService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/scheduleService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
// Jeudi 24 décembre 2026 ; la semaine commence le lundi 21.
vi.mock('@/core/format/dates', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/format/dates')>()
  return { ...original, todayIso: (now?: Date) => (now ? original.todayIso(now) : '2026-12-24') }
})

const auth = vi.mocked(authService)
const hr = vi.mocked(hrService)
const service = vi.mocked(leaveService)
const schedule = vi.mocked(scheduleService)

const user = (permissions: string[]): UserContext => ({ userId: 'u1', displayName: 'Test', facilityId: 'f1', facilityName: 'Clinique', roleLabels: [], permissions })
const AGENT = user(['hr.self'])
const RH = user(['hr.self', 'hr.view', 'hr.view_salary', 'hr.manage'])

const type = (over: Partial<LeaveType> = {}) => ({ id: 't1', name: 'Congé annuel', category: 'ANNUAL', day_unit: 'WORKING', max_days: null, needs_proof: false, is_active: true, updated_at: 'v1', ...over }) as LeaveType
const leave = (over: Partial<Leave> = {}): Leave => ({
  id: 'l1', employee_id: 'e2', employee_name: 'Accueil Awa', service_name: 'Accueil', type_name: 'Congé annuel', category: 'ANNUAL', day_unit: 'WORKING', needs_proof: false, start_date: '2027-02-01', end_date: '2027-02-06', days: 6, note: null,
  status: 'MANAGER_OK', manager_name: 'Paul Finances', manager_by_name: 'Paul Finances', decided_by_name: null, decision_note: null, cancel_reason: null, proof_received_on: null, created_at: '2026-12-20T09:00:00Z', created_by_name: 'Awa Accueil',
  updated_at: 'v7', is_mine: false, can_answer: true, is_final: true, balance: 12, manager_is_me: false, for_direction: false, can_cancel: true, can_record_proof: false, worked_days: 0, ...over,
})
const balance = (over: Partial<LeaveBalance> = {}): LeaveBalance => ({ employee_id: 'e2', employee_name: 'Accueil Awa', service_name: 'Accueil', hire_date: '2020-01-01', balance: null, reserved: 0, as_of: null, set_by_name: null, reason: null, can_set: true, ...over })
const overtime = (over: Partial<OvertimeRow> = {}): OvertimeRow => ({
  employee_id: 'e2', employee_name: 'Accueil Awa', service_name: 'Accueil', worked: 2520, minutes_12: 120, minutes_35: 0, minutes_50_day: 0, minutes_50_night: 0, minutes_100: 0, total: 120, unfinished: false, state: 'TO_DECIDE',
  decided_total: null, decided_by_name: null, decision_note: null, year_minutes: 0, can_decide: true, decided_version: null, ...over,
})

function renderAs(who: UserContext, path: string) {
  auth.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: who.userId } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue(who)
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}

beforeEach(() => {
  vi.resetAllMocks()
  hr.listProposals.mockResolvedValue([])
  hr.listAlerts.mockResolvedValue([])
  hr.listPositions.mockResolvedValue([])
  hr.listAllowanceTypes.mockResolvedValue([])
  hr.getOwnEmployee.mockResolvedValue({ id: 'e1', facility_id: 'f1' } as Employee)
  schedule.listShiftTypes.mockResolvedValue([])
  schedule.listTeam.mockResolvedValue([])
  service.listLeaves.mockResolvedValue([])
  service.listLeaveTypes.mockResolvedValue([type(), type({ id: 't2', name: 'Absence injustifiée', category: 'UNJUSTIFIED', day_unit: 'CALENDAR' })])
  service.listHolidays.mockResolvedValue([])
  service.listAbsences.mockResolvedValue([])
  service.listBalances.mockResolvedValue([])
  service.listOvertime.mockResolvedValue([])
  service.previewLeave.mockResolvedValue({ days: 6, balance: 4, back_on: '2027-02-08' })
})

describe('textes des congés', () => {
  it('dit les durées, les dates et les absences', () => {
    expect([durationInDays(1, 'WORKING'), durationInDays(6, 'WORKING'), durationInDays(98, 'CALENDAR')]).toEqual(['1 jour ouvrable', '6 jours ouvrables', '98 jours'])
    expect(datesText('2027-02-01', '2027-02-01')).toBe('le 01/02/2027')
    expect(isAbsent([{ employee_id: 'e2', start_date: '2027-02-01', end_date: '2027-02-06' }], 'e2', '2027-02-06')).toBe(true)
    expect(isAbsent([{ employee_id: 'e2', start_date: '2027-02-01', end_date: '2027-02-06' }], 'e2', '2027-02-07')).toBe(false)
  })

  it('lit les jours et demi-jours', () => {
    expect([parseDays('12'), parseDays('4,5'), parseDays('-2'), parseDays('4,25'), parseDays('douze')]).toEqual([12, 4.5, -2, null, null])
  })

  it('ne réclame plus de justificatif une fois l’absence refusée', () => {
    expect(awaitsProof({ needs_proof: true, proof_received_on: null, status: 'APPROVED' })).toBe(true)
    expect(awaitsProof({ needs_proof: true, proof_received_on: null, status: 'REFUSED' })).toBe(false)
  })
})

describe('congés', () => {
  it('un agent demande un congé après avoir vu la durée et son solde', async () => {
    service.listBalances.mockResolvedValue([balance({ employee_id: 'e1', balance: 10, reserved: 6 })])
    service.requestLeave.mockResolvedValue()
    renderAs(AGENT, '/personnel/conges')
    expect(await screen.findByText('10 jours, dont 6 jours déjà réservés')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Demandes du personnel' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Demander un congé' }))
    const form = screen.getByRole('form', { name: 'Demander un congé' })
    await within(form).findByRole('option', { name: 'Congé annuel' })
    expect(within(form).queryByRole('option', { name: 'Absence injustifiée' })).not.toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Choisissez le type')
    await userEvent.selectOptions(within(form).getByLabelText('Type d’absence'), 't1')
    fireEvent.change(within(form).getByLabelText('Premier jour d’absence'), { target: { value: '2027-02-01' } })
    fireEvent.change(within(form).getByLabelText('Dernier jour d’absence'), { target: { value: '2027-02-06' } })
    expect(await within(form).findByRole('status')).toHaveTextContent('6 jours ouvrables, retour le 08/02/2027. Attention : il ne reste que 4 jours à prendre à cette date')
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(service.requestLeave.mock.calls[0][0]).toEqual({ employeeId: null, typeId: 't1', from: '2027-02-01', to: '2027-02-06', note: '' }))
    await waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument())
  })

  it('les RH confirment un congé plus long que le solde', async () => {
    service.listLeaves.mockImplementation(async ({ own }) => (own ? [] : [leave({ balance: 4 })]))
    service.decideLeave.mockRejectedValueOnce(new ServiceError('Le solde est de 4 jours pour 6 demandés.', '22023', 'CONFIRM_BALANCE')).mockResolvedValueOnce()
    renderAs(RH, '/personnel/conges')
    await userEvent.click(await screen.findByRole('button', { name: 'Accepter' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Le solde est de 4 jours')
    await userEvent.click(screen.getByRole('button', { name: 'Accepter quand même' }))
    await waitFor(() => expect(service.decideLeave.mock.calls[1][0]).toEqual({ id: 'l1', accept: true, note: '', updatedAt: 'v7', confirmBalance: true }))
  })

  it('refuse avec un motif, et compte les demandes dans l’onglet', async () => {
    service.listLeaves.mockImplementation(async ({ own }) => (own ? [] : [leave(), leave({ id: 'l2', status: 'APPROVED', can_answer: false })]))
    service.decideLeave.mockResolvedValue()
    renderAs(RH, '/personnel/conges')
    await userEvent.click(await screen.findByRole('button', { name: 'Refuser' }))
    expect(within(screen.getByRole('list', { name: 'Congés de l’équipe' })).getAllByRole('listitem')).toHaveLength(1)
    expect(within(screen.getByRole('navigation', { name: 'Personnel' })).getByRole('link', { name: /Congés/ })).toHaveTextContent('1')
    await userEvent.type(screen.getByLabelText('Pourquoi'), 'Trop d’absents')
    await userEvent.click(within(screen.getByRole('form', { name: 'Refuser la demande' })).getByRole('button', { name: 'Refuser' }))
    expect(await screen.findByText('Demande refusée.')).toBeInTheDocument()
    await waitFor(() => expect(service.decideLeave.mock.calls[0][0]).toMatchObject({ accept: false, note: 'Trop d’absents' }))
  })

  it('garde le refus de la base à l’écran quand la demande a quitté la liste', async () => {
    let mine = [leave()]
    service.listLeaves.mockImplementation(async ({ own }) => (own ? [] : mine))
    service.decideLeave.mockImplementation(async () => { mine = []; throw new ServiceError('Cette demande a déjà reçu une réponse.', '22023') })
    renderAs(RH, '/personnel/conges')
    await userEvent.click(await screen.findByRole('button', { name: 'Accepter' }))
    expect(await screen.findByText('Aucune demande n’attend votre réponse.')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('déjà reçu une réponse')
  })

  it('prolonge un arrêt, mais pas un congé annuel', async () => {
    service.listLeaves.mockImplementation(async ({ own }) => (own ? [] : [leave({ status: 'APPROVED', can_answer: false, category: 'SICK', type_name: 'Maladie', end_date: '2027-02-06', worked_days: 1 })]))
    service.changeLeaveEnd.mockResolvedValue()
    renderAs(RH, '/personnel/conges')
    await userEvent.click(await screen.findByRole('button', { name: 'En attente' }))
    await userEvent.click(screen.getByRole('button', { name: /Absents/ }))
    expect(await screen.findByText(/a pointé 1 jour pendant/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Changer la fin' }))
    fireEvent.change(screen.getByLabelText('Nouveau dernier jour d’absence'), { target: { value: '2027-02-10' } })
    await userEvent.type(screen.getByLabelText(/^Pourquoi/), 'Prolongé')
    await userEvent.click(within(screen.getByRole('form', { name: 'Changer la fin' })).getByRole('button', { name: 'Changer la fin' }))
    await waitFor(() => expect(service.changeLeaveEnd.mock.calls[0][0]).toEqual({ id: 'l1', end: '2027-02-10', reason: 'Prolongé', updatedAt: 'v7' }))
    expect(await screen.findByText('Absence prolongée.')).toBeInTheDocument()
  })

  it('relève un solde inconnu', async () => {
    service.listBalances.mockImplementation(async ({ own }) => (own ? [] : [balance()]))
    service.setBalance.mockResolvedValue()
    renderAs(RH, '/personnel/conges')
    await userEvent.click(await screen.findByRole('button', { name: 'Relever le solde de Accueil Awa' }))
    await userEvent.type(screen.getByLabelText('Jours restants'), '4,5')
    await userEvent.type(screen.getByLabelText('D’où vient ce solde'), 'Registre')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.setBalance.mock.calls[0][0]).toEqual({ employeeId: 'e2', asOf: '2026-12-24', days: 4.5, reason: 'Registre' }))
  })
})

describe('heures supplémentaires', () => {
  it('arrive sur la semaine finie et accepte le total affiché', async () => {
    service.listOvertime.mockResolvedValue([overtime(), overtime({ employee_id: 'e3', employee_name: 'Tossou Prosper', worked: 3700, unfinished: true })])
    service.decideOvertime.mockResolvedValue()
    renderAs(RH, '/personnel/heures-sup')
    await userEvent.click(await screen.findByRole('button', { name: 'Accepter les heures de Accueil Awa' }))
    expect(service.listOvertime.mock.calls[0][0]).toEqual({ facilityId: 'f1', monday: '2026-12-14' })
    await waitFor(() => expect(service.decideOvertime.mock.calls[0][0]).toEqual({ employeeId: 'e2', monday: '2026-12-14', accept: true, note: '', minutes: [120, 0, 0, 0, 0], version: null }))
    expect(screen.queryByRole('button', { name: 'Accepter les heures de Tossou Prosper' })).not.toBeInTheDocument()
    expect(screen.getByText(/Plus de 60 heures/)).toBeInTheDocument()
  })
})

describe('planning et réglages', () => {
  it('montre l’absent et le jour férié, sans proposer d’horaire ce jour-là', async () => {
    schedule.getSchedule.mockResolvedValue([{ employee_id: 'e2', employee_name: 'Accueil Awa', position_name: 'Accueil', service_id: null, service_name: null, can_plan: true, is_self: false, shifts: [] }])
    service.listAbsences.mockResolvedValue([{ employee_id: 'e2', start_date: '2026-12-24', end_date: '2026-12-25' }])
    service.listHolidays.mockResolvedValue([{ id: 'h1', holiday_date: '2026-12-25', name: 'Noël', is_active: true, updated_at: 'v1' } as never])
    renderAs(RH, '/personnel/planning')
    const table = await screen.findByRole('table', { name: 'Planning' })
    await waitFor(() => expect(within(table).getAllByText('Absent')).toHaveLength(2))
    expect(within(table).getByText('Noël')).toBeInTheDocument()
    expect(within(table).getAllByRole('button', { name: /^Placer Accueil Awa/ })).toHaveLength(5)
  })

  it('remplit les fêtes d’une année vide', async () => {
    service.prepareHolidays.mockResolvedValue()
    renderAs(RH, '/personnel/reglages')
    await userEvent.click(await screen.findByRole('button', { name: '2027' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Remplir les fêtes à date connue' }))
    await waitFor(() => expect(service.prepareHolidays.mock.calls[0][0]).toBe(2027))
  })
})
