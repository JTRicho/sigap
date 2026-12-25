import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { checkPayInput, issueText, openableMonths, parseSigned, quantityText, ratesAt, ratesDraft, ratesValues } from './components/payrollDisplay'
import * as hrService from './services/hrService'
import * as leaveService from './services/leaveService'
import * as payrollService from './services/payrollService'
import * as scheduleService from './services/scheduleService'
import type { Employee, PayrollRates, PayrollRun, Payslip } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/hrService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/hrService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('./services/leaveService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/leaveService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('./services/payrollService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/payrollService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('./services/scheduleService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/scheduleService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('@/core/format/dates', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/format/dates')>()
  return { ...original, todayIso: (now?: Date) => (now ? original.todayIso(now) : '2026-12-24') }
})

const auth = vi.mocked(authService)
const hr = vi.mocked(hrService)
const leaves = vi.mocked(leaveService)
const service = vi.mocked(payrollService)
const schedule = vi.mocked(scheduleService)

const user = (permissions: string[]): UserContext => ({ userId: 'u1', displayName: 'Test', facilityId: 'f1', facilityName: 'Clinique', roleLabels: [], permissions })
const AGENT = user(['hr.self'])
const RH = user(['hr.self', 'hr.view', 'hr.view_salary', 'hr.manage', 'hr.prepare_payroll'])
const FINANCE = user(['hr.self', 'hr.view_salary', 'hr.validate', 'hr.validate_payroll'])

const run = (over: Partial<PayrollRun> = {}): PayrollRun => ({
  id: 'r1', month: '2026-11-01', status: 'DRAFT', employees: 1, gross: 300000, net: 255700, employer_cost: 61200, to_fix: 0, to_check: 1, calculated_at: '2026-12-01T08:00:00Z', submitted_by_name: null, submitted_at: null,
  validated_by_name: null, validated_at: null, return_note: null, can_validate: false, ...over,
})
const slip = (over: Partial<Payslip> = {}): Payslip => ({
  id: 'p1', run_id: 'r1', employee_id: 'e2', month: '2026-11-01', payslip_number: null, validated_at: null, issues: [{ code: 'SHIFTS_MISSING', blocking: false, detail: '2' }],
  data: {
    identity: { name: 'Caisse Bella', number: 'MAT-4', position: 'Caissier', category: 'WORKER', service: 'Caisse', cnss_number: 'DEMO-4', tax_id: null, hire_date: '2023-01-01', departure_date: null, contract_type: 'PERMANENT', weekly_hours: 40 },
    lines: [
      { kind: 'EARNING', code: 'BASE', label: 'Salaire de base', amount: 300000, base: 300000 }, { kind: 'DEDUCTION', code: 'CNSS', label: 'CNSS, retraite', amount: 10800, base: 300000, rate: 3.6 },
      { kind: 'DEDUCTION', code: 'ITS', label: 'Impôt sur les salaires (ITS)', amount: 33500, base: 300000 }, { kind: 'EMPLOYER', code: 'VPS', label: 'VPS', amount: 12000, base: 300000, rate: 4 },
    ],
    gross: 300000, social_base: 300000, tax_base: 300000, cnss: 10800, tax: 33500, net: 255700, employer_total: 61200,
  }, ...over,
})
const rates = (over: Partial<PayrollRates> = {}) => ({
  id: 't1', effective_month: '2024-01-01', cnss_employee: 3.6, cnss_employer: 6.4, cnss_family: 9, cnss_accident: null, vps: 4, tv_fee_march: 1000, tv_fee_june: 3000, tv_fee_above: 60000,
  its_brackets: [{ up_to: 60000, rate: 0 }, { up_to: null, rate: 10 }], ...over,
}) as PayrollRates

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
  hr.listDirectory.mockResolvedValue([])
  hr.listContracts.mockResolvedValue([])
  hr.listQualifications.mockResolvedValue([])
  schedule.listTeam.mockResolvedValue([])
  leaves.listLeaves.mockResolvedValue([])
  service.listPayrolls.mockResolvedValue([run()])
  service.listRunPayslips.mockResolvedValue([slip()])
  service.listPayInputs.mockResolvedValue([])
  service.listPayrollGaps.mockResolvedValue([])
  service.listPayrollRates.mockResolvedValue([rates()])
  service.listEmployeePayslips.mockResolvedValue([])
})

describe('règles de saisie', () => {
  it('propose la suite de la dernière paie, ou trois mois pour la première', () => {
    expect(openableMonths([], '2026-01-10')).toEqual(['2026-01-01', '2025-12-01', '2025-11-01'])
    expect(openableMonths([run({ status: 'VALIDATED' })], '2026-12-24')).toEqual(['2026-12-01'])
    expect(openableMonths([run({ status: 'VALIDATED', month: '2026-12-01' })], '2026-12-24')).toEqual([])
    expect(openableMonths([run()], '2026-12-24')).toEqual([])
  })
  it('lit un montant signé', () => {
    expect(parseSigned('-20 000')).toBe(-20000)
    expect(parseSigned('0')).toBeNull()
    expect(parseSigned('12,5')).toBeNull()
    expect(checkPayInput({ employeeId: 'e2', kind: 'BONUS', label: 'x', amount: '-5' })).toMatch(/négative/)
    expect(checkPayInput({ employeeId: 'e2', kind: 'ADJUSTMENT', label: 'x', amount: '-5' })).toBeNull()
  })
  it('relit les taux sans les changer, et refuse des tranches en désordre', () => {
    const draft = ratesDraft(rates())
    expect(ratesValues(draft)).toMatchObject({ cnss_employee: 3.6, tv_fee_above: 60000, its_brackets: [{ up_to: 60000, rate: 0 }, { up_to: null, rate: 10 }] })
    expect(ratesAt([rates({ effective_month: '2027-06-01', vps: 9 }), rates()], '2026-10-01')?.vps).toBe(4)
    expect(ratesValues({ ...draft, vps: '' })).toMatch(/illisible/)
    expect(ratesValues({ ...draft, brackets: [{ up_to: '60000', rate: '0' }, { up_to: '50000', rate: '5' }, { up_to: '', rate: '10' }] })).toMatch(/plus haute/)
  })
  it('dit les points à vérifier en clair', () => {
    expect(issueText({ code: 'LEAVING', blocking: false, detail: '4.5' })).toContain('4,5 jours')
    expect(issueText({ code: 'LEAVING', blocking: false })).toContain('reste à calculer')
    expect(quantityText({ kind: 'EARNING', code: 'OVERTIME', label: '', amount: 1, quantity: 1.5 })).toBe('1,5 h')
  })
})

describe('paie', () => {
  it('ouvre la paie du mois suivant', async () => {
    service.listPayrolls.mockResolvedValue([run({ status: 'VALIDATED' })])
    service.openPayroll.mockResolvedValue('r2')
    renderAs(RH, '/personnel/paie')
    await userEvent.click(await screen.findByRole('button', { name: 'Préparer la paie de décembre 2026' }))
    expect(service.openPayroll).toHaveBeenCalledWith({ facilityId: 'f1', month: '2026-12-01' }, expect.anything())
  })
  it('ajoute un élément du mois à la personne ouverte', async () => {
    service.addPayInput.mockResolvedValue()
    renderAs(RH, '/personnel/paie/r1')
    await userEvent.click(await screen.findByRole('button', { name: 'Caisse Bella' }))
    expect(within(screen.getByRole('table', { name: 'Calcul de Caisse Bella' })).getByText('Net à payer').closest('tr')).toHaveTextContent(/255\s700/)
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un élément' }))
    const form = await screen.findByRole('form', { name: 'Ajouter un élément du mois' })
    await userEvent.selectOptions(within(form).getByLabelText('Type'), 'BONUS')
    await userEvent.type(within(form).getByLabelText('Libellé sur le bulletin'), 'Prime')
    await userEvent.type(within(form).getByLabelText('Montant en francs'), '20 000')
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter' }))
    await waitFor(() => expect(service.addPayInput).toHaveBeenCalledWith({ runId: 'r1', employeeId: 'e2', kind: 'BONUS', label: 'Prime', amount: 20000 }, expect.anything()))
  })
  it('demande une confirmation quand il reste des points à vérifier', async () => {
    const at = '2026-12-01T08:00:00Z'
    service.submitPayroll.mockResolvedValueOnce({ result: 'TO_CONFIRM', calculated_at: at }).mockResolvedValueOnce({ result: 'SENT', calculated_at: at })
    renderAs(RH, '/personnel/paie/r1')
    expect(await screen.findByText(/2 horaires du planning sans pointage/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer au directeur financier' }))
    await userEvent.click(await screen.findByRole('button', { name: 'J’ai vérifié : envoyer' }))
    expect(service.submitPayroll.mock.calls.map(([input]) => input)).toEqual([{ runId: 'r1', confirmedAt: undefined }, { runId: 'r1', confirmedAt: at }])
  })
  it('redemande la confirmation si la paie a été recalculée depuis', async () => {
    service.submitPayroll.mockResolvedValue({ result: 'TO_CONFIRM', calculated_at: '2026-12-01T08:00:00Z' })
    service.calculatePayroll.mockResolvedValue()
    service.listPayrollGaps.mockResolvedValue([{ employee_id: 'e9', employee_name: 'Dossa Luc', reason: 'LEFT' }])
    renderAs(RH, '/personnel/paie/r1')
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer au directeur financier' }))
    await screen.findByRole('button', { name: 'J’ai vérifié : envoyer' })
    service.listPayrolls.mockResolvedValue([run({ calculated_at: '2026-12-01T09:00:00Z' })])
    // Un élément ajouté relit la paie.
    service.addPayInput.mockResolvedValue()
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un élément pour une personne partie' }))
    const form = await screen.findByRole('form', { name: 'Ajouter un élément du mois' })
    expect(within(form).getByLabelText('Personne')).toHaveDisplayValue('Dossa Luc (parti)')
    await userEvent.selectOptions(within(form).getByLabelText('Type'), 'BONUS')
    await userEvent.type(within(form).getByLabelText('Libellé sur le bulletin'), 'Congé non pris')
    await userEvent.type(within(form).getByLabelText('Montant en francs'), '50000')
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter' }))
    expect(await screen.findByRole('button', { name: 'Envoyer au directeur financier' })).toBeInTheDocument()
  })
  it('arrête la validation si la paie a été renvoyée entre-temps', async () => {
    const sent = { status: 'SUBMITTED', submitted_by_name: 'Solange', can_validate: true } as const
    service.listPayrolls.mockResolvedValue([run({ ...sent, submitted_at: '2026-12-02T08:00:00Z' })])
    service.validatePayroll.mockRejectedValue(new Error('Relisez-la.'))
    renderAs(FINANCE, '/personnel/paie/r1')
    await userEvent.click(await screen.findByRole('button', { name: 'Valider la paie' }))
    service.listPayrolls.mockResolvedValue([run({ ...sent, submitted_at: '2026-12-02T09:00:00Z', net: 999 })])
    await userEvent.click(screen.getByRole('button', { name: 'Valider' }))
    expect(await screen.findByText(/viennent de renvoyer cette paie/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Valider' })).not.toBeInTheDocument()
    expect(service.validatePayroll).toHaveBeenCalledTimes(1)
  })
  it('revient à la liste après un abandon', async () => {
    service.cancelPayroll.mockImplementation(async () => { service.listPayrolls.mockResolvedValue([]) })
    renderAs(RH, '/personnel/paie/r1')
    await userEvent.click(await screen.findByRole('button', { name: 'Abandonner cette paie' }))
    await userEvent.click(screen.getByRole('button', { name: 'Abandonner' }))
    expect(await screen.findByText('Aucune paie pour le moment.')).toBeInTheDocument()
  })
  it('montre au directeur financier ce qu’il valide, sans rien à modifier', async () => {
    service.listPayrolls.mockResolvedValue([run({ status: 'SUBMITTED', submitted_at: '2026-12-02T08:00:00Z', submitted_by_name: 'Solange', can_validate: true })])
    service.validatePayroll.mockResolvedValue()
    renderAs(FINANCE, '/personnel/paie/r1')
    await userEvent.click(await screen.findByRole('button', { name: 'Valider la paie' }))
    const group = screen.getByRole('group', { name: 'Valider la paie' })
    expect(group).toHaveTextContent(/255\s700 FCFA/)
    expect(screen.queryByRole('button', { name: 'Recalculer' })).not.toBeInTheDocument()
    await userEvent.click(within(group).getByRole('button', { name: 'Valider' }))
    expect(service.validatePayroll).toHaveBeenCalledWith({ runId: 'r1', netTotal: 255700, submittedAt: '2026-12-02T08:00:00Z' }, expect.anything())
  })
  it('signale le taux des accidents du travail à choisir', async () => {
    service.setAccidentRate.mockResolvedValue()
    renderAs(RH, '/personnel/paie/taux')
    expect(await screen.findByText(/aucune paie ne se calcule/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Changer les autres taux' })).not.toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Choisir le taux des accidents du travail' }))
    await userEvent.type(screen.getByLabelText('Taux en %'), '5')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('entre 1 et 4')
    await userEvent.clear(screen.getByLabelText('Taux en %'))
    await userEvent.type(screen.getByLabelText('Taux en %'), '1,5')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.setAccidentRate).toHaveBeenCalledWith({ month: '2026-10-01', rate: 1.5 }, expect.anything()))
  })
  it('ferme la paie à un agent, qui lit ses propres bulletins', async () => {
    renderAs(AGENT, '/personnel/paie')
    await waitFor(() => expect(screen.queryByRole('table', { name: 'Paies' })).not.toBeInTheDocument())
    expect(service.listPayrolls).not.toHaveBeenCalled()
  })
  it('liste ses bulletins dans son dossier, et les imprime', async () => {
    hr.getOwnEmployee.mockResolvedValue({ id: 'e2', facility_id: 'f1', first_name: 'Bella', last_name: 'Caisse', birth_date: '1994-01-01', hire_date: '2023-01-01' } as Employee)
    service.listEmployeePayslips.mockResolvedValue([slip({ payslip_number: 'BUL-1', validated_at: '2026-12-02' })])
    service.getPayslip.mockResolvedValue({ ...slip({ payslip_number: 'BUL-1', validated_at: '2026-12-02' }), facility: { name: 'Clinique', address: null, phone: null }, organization: null })
    renderAs(AGENT, '/personnel/mon-dossier')
    await userEvent.click(await screen.findByRole('link', { name: 'novembre 2026' }))
    expect(await screen.findByRole('table', { name: 'Détail du bulletin' })).toHaveTextContent('Salaire brut')
    expect(screen.getByRole('button', { name: 'Imprimer' })).toBeInTheDocument()
  })
})
