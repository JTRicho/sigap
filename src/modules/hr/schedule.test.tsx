import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { checkAttendance, currentPresence, durationText, gapsText, keepOrParse, legend, nextShift, toLocalInput, toTimestamp } from './components/scheduleDisplay'
import * as hrService from './services/hrService'
import * as leaveService from './services/leaveService'
import * as scheduleService from './services/scheduleService'
import type { AttendanceRow, Employee, ScheduleRow, ShiftType } from './types'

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
const service = vi.mocked(scheduleService)

const user = (permissions: string[]): UserContext => ({ userId: 'u1', displayName: 'Test', facilityId: 'f1', facilityName: 'Clinique', roleLabels: [], permissions })
const AGENT = user(['hr.self'])
const RH = user(['hr.self', 'hr.view', 'hr.view_salary', 'hr.manage'])

const person = (over: Partial<ScheduleRow> = {}): ScheduleRow => ({ employee_id: 'e1', employee_name: 'Tossou Prosper', position_name: 'Gardien', service_id: null, service_name: null, can_plan: true, is_self: false, shifts: [], ...over })
const attendance = (over: Partial<AttendanceRow> = {}): AttendanceRow => ({
  employee_id: 'e1', employee_name: 'Tossou Prosper', service_name: null, work_date: '2026-12-22', shift_id: 's1', shift_name: 'Matin', starts_at: '2026-12-22T06:00:00Z', ends_at: '2026-12-22T13:00:00Z', attendance_id: null,
  clocked_in_at: null, clocked_out_at: null, handed_to_id: null, handed_to_name: null, corrected_by_name: null, correction_reason: null, updated_at: null, state: 'MISSING', late_minutes: 0, early_minutes: 0, worked_minutes: null, planned_minutes: 420, continued: false, can_correct: true, ...over,
})
const SHIFT = { id: 's1', date: '2026-12-21', code: 'M', name: 'Matin', starts_at: '2020-12-21T06:00:00Z', ends_at: '2020-12-21T13:00:00Z', minutes: 420 }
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
  const leave = vi.mocked(leaveService)
  leave.listLeaves.mockResolvedValue([])
  leave.listLeaveTypes.mockResolvedValue([])
  leave.listHolidays.mockResolvedValue([])
  leave.listAbsences.mockResolvedValue([])
  leave.listOwnOvertime.mockResolvedValue([])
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
    expect(gapsText({ late_minutes: 25, early_minutes: 30, shift_id: 's1', continued: false })).toBe('retard de 25 min, parti(e) 30 min avant la fin')
    expect(gapsText({ late_minutes: 0, early_minutes: 0, shift_id: null, continued: false })).toBe('pas au planning')
  })

  it('lit et écrit les heures à l’heure du Bénin', () => {
    expect(toTimestamp('2026-12-22T07:05')).toBe('2026-12-22T07:05:00+01:00')
    expect(toLocalInput('2026-12-22T23:30:00Z')).toBe('2026-12-23T00:30')
  })

  it('garde l’heure pointée à la seconde près si le champ n’a pas changé', () => {
    expect(keepOrParse('2026-12-22T07:00', '2026-12-22T06:00:25Z')).toBe('2026-12-22T06:00:25Z')
    expect(keepOrParse('2026-12-22T07:01', '2026-12-22T06:00:25Z')).toBe('2026-12-22T07:01:00+01:00')
  })

  it('lit la présence en cours sur le dernier horaire couvert, et la légende sur le planning', () => {
    expect(currentPresence([attendance({ state: 'DONE' }), attendance({ shift_id: 's2', state: 'OVERDUE' })])?.shift_id).toBe('s2')
    expect(legend([SHIFT, { ...SHIFT, id: 's9' }])).toEqual(['M : matin, 07:00 à 14:00'])
  })

  it('contrôle les heures notées', () => {
    const now = Date.parse('2026-12-24T12:00:00Z')
    const d = { employeeId: 'e1', clockedIn: '2026-12-24T08:00', clockedOut: '', reason: 'Oubli' }
    expect(checkAttendance(d, false, now)).toBeNull()
    expect(checkAttendance(d, true, now)).toBe('Indiquez l’heure du départ oublié.')
    expect(checkAttendance({ ...d, clockedOut: '2026-12-24T07:00' }, false, now)).toBe('Le départ vient après l’arrivée.')
    expect(checkAttendance({ ...d, clockedOut: '2026-12-24T14:00' }, false, now)).toBe('Notez seulement des heures déjà passées.')
    expect(checkAttendance({ ...d, reason: ' ' }, false, now)).toMatch(/pourquoi/)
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
    service.getSchedule.mockResolvedValue([person({ shifts: [SHIFT] })])
    renderAs(RH, '/personnel/planning')
    await userEvent.click(await screen.findByRole('button', { name: /^Retirer Tossou Prosper/ }))
    const form = screen.getByRole('form', { name: 'Retirer du planning' })
    await userEvent.click(within(form).getByRole('button', { name: 'Retirer' }))
    expect(service.removeShift).not.toHaveBeenCalled()
    await userEvent.type(within(form).getByLabelText('Pourquoi'), 'Échange')
    await userEvent.click(within(form).getByRole('button', { name: 'Retirer' }))
    await waitFor(() => expect(service.removeShift).toHaveBeenCalledWith({ id: 's1', reason: 'Échange' }, expect.anything()))
  })

  it('garde l’horaire choisi quand on clique sur un autre jour, et accepte un second horaire', async () => {
    service.getSchedule.mockResolvedValue([person({ shifts: [{ ...SHIFT, date: '2026-12-24' }] })])
    renderAs(RH, '/personnel/planning')
    await userEvent.click(await screen.findByRole('button', { name: 'Placer Tossou Prosper le 24/12/2026' }))
    await userEvent.selectOptions(screen.getByLabelText('Horaire'), 't1')
    await userEvent.click(screen.getByRole('button', { name: 'Placer Tossou Prosper le 25/12/2026' }))
    expect(screen.getByLabelText('Horaire')).toHaveValue('t1')
    expect(screen.getByRole('checkbox', { name: /24\/12/ })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /25\/12/ })).toBeChecked()
  })

  it('ne propose pas de retirer son propre horaire commencé', async () => {
    service.getSchedule.mockResolvedValue([person({ is_self: true, shifts: [SHIFT] })])
    renderAs(RH, '/personnel/planning')
    expect(await screen.findByText('M')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Retirer/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Placer Tossou Prosper le 22/12/2026' })).not.toBeInTheDocument()
  })

  it('recopie la semaine d’avant et dit ce qui est laissé', async () => {
    service.copyWeek.mockResolvedValue({ copied: 5, skipped: 1 })
    renderAs(RH, '/personnel/planning')
    await userEvent.click(await screen.findByRole('button', { name: 'Recopier la semaine d’avant' }))
    expect(service.copyWeek).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Recopier' }))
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
    expect(service.clockIn).toHaveBeenCalledWith(false, expect.anything())
  })

  it('déclare un départ oublié la veille et arrive', async () => {
    service.listOwnAttendance.mockResolvedValue([attendance({ attendance_id: 'a1', clocked_in_at: '2026-12-23T06:02:00Z', state: 'OVERDUE' })])
    renderAs(AGENT, '/personnel/pointage')
    await userEvent.click(await screen.findByRole('button', { name: 'J’ai oublié mon départ, j’arrive' }))
    expect(service.clockIn).toHaveBeenCalledWith(true, expect.anything())
    expect(service.clockOut).not.toHaveBeenCalled()
  })

  it('pointe le départ et la passation', async () => {
    service.listOwnAttendance.mockResolvedValue([attendance({ attendance_id: 'a1', clocked_in_at: '2026-12-24T06:02:00Z', state: 'PRESENT' })])
    renderAs(AGENT, '/personnel/pointage')
    await userEvent.selectOptions(await screen.findByLabelText(/Je passe la suite à/), await screen.findByRole('option', { name: /Mensah/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Je pars' }))
    expect(screen.queryByRole('button', { name: /oublié mon départ/ })).not.toBeInTheDocument()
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
      employeeId: 'e1', id: null, clockedIn: '2026-12-22T07:00:00+01:00', clockedOut: '2026-12-22T14:00:00+01:00', handedToId: null, reason: 'Pas de compte', updatedAt: null,
    }, expect.anything()))
  })

  it('corrige un départ oublié sans toucher à l’arrivée, puis annule un pointage', async () => {
    service.listTeamAttendance.mockResolvedValue([attendance({ state: 'FORGOTTEN', attendance_id: 'a1', clocked_in_at: '2026-12-22T06:00:25Z', updated_at: 'v1', handed_to_id: 'e9', handed_to_name: 'Ancien Paul' })])
    renderAs(RH, '/personnel/presences')
    await userEvent.click(await screen.findByRole('button', { name: /Corriger les heures de Tossou/ }))
    const form = screen.getByRole('form', { name: 'Noter des heures' })
    await userEvent.type(within(form).getByLabelText('Pourquoi'), 'Oubli')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('départ oublié')
    fireEvent.change(within(form).getByLabelText('Départ'), { target: { value: '2026-12-22T14:00' } })
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-24T12:00:00Z'))
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    vi.mocked(Date.now).mockRestore()
    await waitFor(() => expect(service.saveAttendance).toHaveBeenCalledWith({
      employeeId: 'e1', id: 'a1', clockedIn: '2026-12-22T06:00:25Z', clockedOut: '2026-12-22T14:00:00+01:00', handedToId: 'e9', reason: 'Oubli', updatedAt: 'v1',
    }, expect.anything()))
    await userEvent.click(await screen.findByRole('button', { name: /Annuler le pointage de Tossou/ }))
    const cancel = screen.getByRole('form', { name: 'Annuler le pointage' })
    await userEvent.type(within(cancel).getByLabelText('Pourquoi'), 'Erreur')
    await userEvent.click(within(cancel).getByRole('button', { name: 'Annuler le pointage' }))
    await waitFor(() => expect(service.cancelAttendance).toHaveBeenCalledWith({ id: 'a1', reason: 'Erreur' }, expect.anything()))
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
