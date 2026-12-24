import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { checkAttendance, durationText, gapsText, nextShift, toLocalInput, toTimestamp } from './components/scheduleDisplay'
import * as hrService from './services/hrService'
import * as scheduleService from './services/scheduleService'
import type { AttendanceRow, Employee, ScheduleRow, ShiftType } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/hrService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/hrService')>()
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
const service = vi.mocked(scheduleService)

const user = (permissions: string[]): UserContext => ({ userId: 'u1', displayName: 'Test', facilityId: 'f1', facilityName: 'Clinique', roleLabels: [], permissions })
const AGENT = user(['hr.self'])
const RH = user(['hr.self', 'hr.view', 'hr.view_salary', 'hr.manage'])

const person = (over: Partial<ScheduleRow> = {}): ScheduleRow => ({ employee_id: 'e1', employee_name: 'Tossou Prosper', position_name: 'Gardien', service_id: null, service_name: null, can_plan: true, shifts: [], ...over })
const attendance = (over: Partial<AttendanceRow> = {}): AttendanceRow => ({
  employee_id: 'e1', employee_name: 'Tossou Prosper', service_name: null, work_date: '2026-12-22', shift_id: 's1', shift_name: 'Matin', starts_at: '2026-12-22T06:00:00Z', ends_at: '2026-12-22T13:00:00Z', attendance_id: null,
  clocked_in_at: null, clocked_out_at: null, handed_to_name: null, corrected_by_name: null, correction_reason: null, updated_at: null, state: 'MISSING', late_minutes: 0, early_minutes: 0, worked_minutes: null, planned_minutes: 420, can_correct: true, ...over,
})
const type = { id: 't1', code: 'M', name: 'Matin', start_time: '07:00:00', end_time: '14:00:00', break_minutes: 0, is_active: true, updated_at: '2026-12-01T00:00:00Z' } as ShiftType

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
  hr.listDirectory.mockResolvedValue([{ employee_id: 'e2', last_name: 'Mensah', first_name: 'Didier', position_name: 'Médecin', service_name: null, work_phone: null, work_email: null, manager_name: null }])
  hr.getOwnEmployee.mockResolvedValue({ id: 'e1', facility_id: 'f1' } as Employee)
  service.listShiftTypes.mockResolvedValue([type])
  service.getSchedule.mockResolvedValue([person()])
  service.listOwnAttendance.mockResolvedValue([])
  service.listTeamAttendance.mockResolvedValue([attendance()])
  service.listTeam.mockResolvedValue([{ employee_id: 'e1', employee_name: 'Tossou Prosper', has_account: false }])
})

describe('durées et écarts', () => {
  it('dit les durées et les écarts en clair', () => {
    expect([durationText(45), durationText(420), durationText(425)]).toEqual(['45 min', '7 h', '7 h 05'])
    expect(gapsText({ late_minutes: 25, early_minutes: 30, shift_id: 's1' })).toBe('retard de 25 min, parti(e) 30 min avant la fin')
    expect(gapsText({ late_minutes: 0, early_minutes: 0, shift_id: null })).toBe('pas au planning')
  })

  it('lit et écrit les heures à l’heure du Bénin', () => {
    expect(toTimestamp('2026-12-22T07:05')).toBe('2026-12-22T07:05:00+01:00')
    expect(toLocalInput('2026-12-22T23:30:00Z')).toBe('2026-12-23T00:30')
  })

  it('contrôle les heures notées', () => {
    const now = Date.parse('2026-12-24T12:00:00Z')
    const d = { employeeId: 'e1', clockedIn: '2026-12-24T08:00', clockedOut: '', reason: 'Oubli' }
    expect(checkAttendance(d, now)).toBeNull()
    expect(checkAttendance({ ...d, clockedOut: '2026-12-24T07:00' }, now)).toBe('Le départ vient après l’arrivée.')
    expect(checkAttendance({ ...d, clockedOut: '2026-12-24T14:00' }, now)).toBe('Notez seulement des heures déjà passées.')
    expect(checkAttendance({ ...d, reason: ' ' }, now)).toMatch(/pourquoi/)
  })

  it('montre l’horaire en retard avant le suivant', () => {
    expect(nextShift([attendance(), attendance({ shift_id: 's3', state: 'UPCOMING' }), attendance({ shift_id: 's2', state: 'EXPECTED' })])?.shift_id).toBe('s2')
  })
})

describe('planning', () => {
  it('place une personne plusieurs jours', async () => {
    renderAs(RH, '/personnel/planning')
    await userEvent.click(await screen.findByRole('button', { name: 'Placer Tossou Prosper le 24/12/2026' }))
    const form = screen.getByRole('form', { name: 'Placer au planning' })
    await userEvent.click(within(form).getByRole('button', { name: 'Placer' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Choisissez l’horaire.')
    await userEvent.selectOptions(within(form).getByLabelText('Horaire'), 't1')
    await userEvent.click(within(form).getByLabelText(/22\/12/))
    await userEvent.click(within(form).getByRole('button', { name: 'Placer' }))
    await waitFor(() => expect(service.planShifts).toHaveBeenCalledWith({ employeeId: 'e1', shiftTypeId: 't1', dates: ['2026-12-22', '2026-12-24'] }, expect.anything()))
  })

  it('demande un motif pour un horaire déjà commencé', async () => {
    const shift = { id: 's1', date: '2026-12-21', code: 'M', name: 'Matin', starts_at: '2020-12-21T06:00:00Z', ends_at: '2020-12-21T13:00:00Z', minutes: 420 }
    service.getSchedule.mockResolvedValue([person({ shifts: [shift] })])
    renderAs(RH, '/personnel/planning')
    await userEvent.click(await screen.findByRole('button', { name: /^Retirer Tossou Prosper/ }))
    const form = screen.getByRole('form', { name: 'Retirer du planning' })
    await userEvent.type(within(form).getByLabelText('Pourquoi'), 'Échange')
    await userEvent.click(within(form).getByRole('button', { name: 'Retirer' }))
    await waitFor(() => expect(service.removeShift).toHaveBeenCalledWith({ id: 's1', reason: 'Échange' }, expect.anything()))
  })

  it('recopie la semaine d’avant et dit ce qui est laissé', async () => {
    service.copyWeek.mockResolvedValue({ copied: 5, skipped: 1 })
    renderAs(RH, '/personnel/planning')
    await userEvent.click(await screen.findByRole('button', { name: 'Recopier la semaine d’avant' }))
    expect(await screen.findByText(/5 horaires recopiés, 1 laissé de côté/)).toBeInTheDocument()
    expect(service.copyWeek).toHaveBeenCalledWith({ facilityId: 'f1', from: '2026-12-14', to: '2026-12-21' }, expect.anything())
  })

  it('un agent lit sans rien pouvoir changer', async () => {
    service.listTeam.mockResolvedValue([])
    service.getSchedule.mockResolvedValue([person({ can_plan: false })])
    renderAs(AGENT, '/personnel/planning')
    expect(await screen.findByRole('table', { name: 'Planning' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Placer|Recopier/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Présences' })).not.toBeInTheDocument()
  })
})

describe('pointage', () => {
  it('pointe l’arrivée', async () => {
    renderAs(AGENT, '/personnel/pointage')
    await userEvent.click(await screen.findByRole('button', { name: 'J’arrive' }))
    expect(service.clockIn).toHaveBeenCalled()
  })

  it('pointe le départ et la passation', async () => {
    service.listOwnAttendance.mockResolvedValue([attendance({ attendance_id: 'a1', clocked_in_at: '2026-12-24T06:02:00Z', state: 'PRESENT' })])
    renderAs(AGENT, '/personnel/pointage')
    await userEvent.selectOptions(await screen.findByLabelText(/Je passe la suite à/), await screen.findByRole('option', { name: /Mensah/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Je pars' }))
    expect(service.clockOut).toHaveBeenCalledWith('e2', expect.anything())
  })

  it('montre le refus de la base', async () => {
    service.clockIn.mockRejectedValue(new ServiceError('Votre arrivée est déjà notée à 07h02.', '22023'))
    renderAs(AGENT, '/personnel/pointage')
    await userEvent.click(await screen.findByRole('button', { name: 'J’arrive' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('déjà notée à 07h02')
  })
})

describe('présences', () => {
  it('le responsable, sans rôle à part, note les heures oubliées', async () => {
    renderAs(AGENT, '/personnel/presences')
    expect(await screen.findByRole('link', { name: 'Présences' })).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: /Noter les heures de Tossou/ }))
    const form = screen.getByRole('form', { name: 'Noter des heures' })
    expect(within(form).getByLabelText('Arrivée')).toHaveValue('2026-12-22T07:00')
    await userEvent.type(within(form).getByLabelText('Pourquoi'), 'Pas de compte')
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-24T12:00:00Z'))
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    vi.mocked(Date.now).mockRestore()
    await waitFor(() => expect(service.saveAttendance).toHaveBeenCalledWith({
      employeeId: 'e1', id: null, clockedIn: '2026-12-22T07:00:00+01:00', clockedOut: '2026-12-22T14:00:00+01:00', reason: 'Pas de compte', updatedAt: null,
    }, expect.anything()))
  })

  it('ne montre d’abord que ce qui est à vérifier', async () => {
    service.listTeamAttendance.mockResolvedValue([attendance({ state: 'DONE', attendance_id: 'a1', clocked_in_at: '2026-12-22T06:00:00Z', clocked_out_at: '2026-12-22T13:00:00Z', worked_minutes: 420 })])
    renderAs(RH, '/personnel/presences')
    expect(await screen.findByText('Rien à vérifier cette semaine.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Tout' }))
    expect(within(screen.getByRole('table', { name: 'Présences' })).getByText('7 h')).toBeInTheDocument()
  })
})

describe('horaires', () => {
  it('ajoute un horaire de nuit', async () => {
    renderAs(RH, '/personnel/reglages')
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un horaire' }))
    await userEvent.type(screen.getByLabelText('Nom de l’horaire'), 'Nuit courte')
    await userEvent.type(screen.getByLabelText('Abréviation'), 'nc')
    await userEvent.type(screen.getByLabelText('Début'), '22:00')
    await userEvent.type(screen.getByLabelText('Fin'), '05:00')
    expect(screen.getByText(/finit le lendemain à 05:00/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveShiftType).toHaveBeenCalledWith({ id: null, code: 'NC', name: 'Nuit courte', start: '22:00', end: '05:00', breakMinutes: 0, isActive: true, updatedAt: null }, expect.anything()))
  })
})
