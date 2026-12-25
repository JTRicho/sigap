import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import * as accountingService from '@/modules/accounting/services/accountingService'
import * as treasuryService from '@/modules/treasury/services/treasuryService'
import { advanceState, advanceText, checkAdvance, checkStaffPayment, staffNextStep } from './components/staffPayDisplay'
import * as hrService from './services/hrService'
import * as leaveService from './services/leaveService'
import * as payrollService from './services/payrollService'
import * as scheduleService from './services/scheduleService'
import * as staffPayService from './services/staffPayService'
import type { AdvanceRoom, Employee, SalaryAdvance, StaffDue, StaffPayment, StaffPaymentLine } from './types'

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
vi.mock('./services/staffPayService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/staffPayService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('@/modules/accounting/services/accountingService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/accounting/services/accountingService')>()
  return { ...original, getSettings: vi.fn() }
})
vi.mock('@/modules/treasury/services/treasuryService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/treasury/services/treasuryService')>()
  return { ...original, listAccounts: vi.fn() }
})
vi.mock('@/core/format/dates', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/format/dates')>()
  return { ...original, todayIso: (now?: Date) => (now ? original.todayIso(now) : '2026-12-25') }
})

const auth = vi.mocked(authService)
const hr = vi.mocked(hrService)
const service = vi.mocked(staffPayService)

const user = (permissions: string[]): UserContext => ({ userId: 'u1', displayName: 'Test', facilityId: 'f1', facilityName: 'Clinique', roleLabels: [], permissions })
const AGENT = user(['hr.self'])
const FINANCE = user(['hr.self', 'hr.view_salary', 'hr.grant_advances', 'treasury.view', 'treasury.sign'])
const ACCOUNTANT = user(['hr.self', 'hr.pay_salaries', 'treasury.view', 'treasury.record'])

const room = (over: Partial<AdvanceRoom> = {}): AdvanceRoom => ({ base_salary: 200000, max_percent: 50, max_months: 3, allowed: 100000, in_progress: 20000, available: 80000, ...over })
const advance = (over: Partial<SalaryAdvance> = {}): SalaryAdvance => ({
  id: 'a1', employee_id: 'e2', employee_name: 'Caisse Bella', employee_number: 'MAT-4', amount: 60000, months: 2, reason: null, status: 'REQUESTED', requested_by_name: 'Bella Caisse', requested_at: '2026-12-20T08:00:00Z',
  decided_by_name: null, decided_at: null, decision_note: null, payment_number: null, payment_status: null, paid_on: null, repaid: 0, is_stopped: false, can_decide: false, can_cancel: false, ...over,
})
const due = (over: Partial<StaffDue> = {}): StaffDue => ({ kind: 'SALARY', target_id: 's1', employee_name: 'Caisse Bella', employee_number: 'MAT-4', month: '2026-11-01', amount: 255700, is_stopped: false, ...over })
const line = (over: Partial<StaffPaymentLine> = {}): StaffPaymentLine => ({ id: 'l1', name: 'Caisse Bella', number: 'MAT-4', month: '2026-11-01', amount: 255700, returned_on: null, return_reason: null, can_return: false, ...over })
const payment = (over: Partial<StaffPayment> = {}): StaffPayment => ({
  id: 'p1', payment_number: 'PP-2026-000001', kind: 'SALARY', subject: 'Salaires, novembre 2026', method: 'TRANSFER', account_name: 'Banque principale', amount: 315700, fees: 0, reference: null, received_by: null, notes: null,
  direction_required: false, status: 'TO_SIGN', recorded_by_name: 'Paul Compta', recorded_at: '2026-12-24T08:00:00Z', finance_name: null, finance_at: null, direction_name: null, direction_at: null, paid_on: null, paid_by_name: null,
  ended_by_name: null, ended_at: null, end_reason: null, lines: [line(), line({ id: 'l2', name: 'Tossou Rémi', number: 'MAT-9', amount: 60000 })],
  can_sign: false, can_complete: false, can_cancel: false, ...over,
})

function open(path: string, as: UserContext) {
  auth.loadUserContext.mockResolvedValue(as)
  auth.onSessionChange.mockImplementation((callback) => {
    callback({ user: { id: as.userId } } as Parameters<Parameters<typeof authService.onSessionChange>[0]>[0])
    return () => undefined
  })
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}
const flat = (node: Element | null) => node?.textContent?.replace(/\s/g, ' ') ?? ''

beforeEach(() => {
  vi.clearAllMocks()
  for (const list of [hr.listProposals, hr.listAlerts, hr.listStaff, vi.mocked(leaveService).listLeaves, vi.mocked(payrollService).listPayrolls, vi.mocked(scheduleService).listTeam]) (list as ReturnType<typeof vi.fn>).mockResolvedValue([])
  hr.getOwnEmployee.mockResolvedValue({ id: 'e1', facility_id: 'f1', pay_profile: 'EMPLOYEE' } as Employee)
  service.listAdvances.mockResolvedValue([])
  service.getAdvanceRoom.mockResolvedValue(room())
  service.getAdvanceRules.mockResolvedValue({ max_percent: 50, max_months: 3 })
  service.listDues.mockResolvedValue([])
  service.listStaffPayments.mockResolvedValue([])
  service.listSettledDues.mockResolvedValue([])
  vi.mocked(accountingService).getSettings.mockResolvedValue({ start_date: '2026-01-01' } as Awaited<ReturnType<typeof accountingService.getSettings>>)
  vi.mocked(treasuryService).listAccounts.mockResolvedValue([{ account_id: 'b1', account_number: '5211', account_name: 'Banque principale', balance: 0 }, { account_id: 'm1', account_number: '552', account_name: 'Mobile money', balance: 0 }])
})

describe('règles', () => {
  it('dit où en est une avance', () => {
    expect(advanceState(advance())[1]).toBe('Attend la direction')
    expect(advanceState(advance({ status: 'APPROVED' }))[1]).toBe('Accordée, à payer')
    expect(advanceState(advance({ status: 'APPROVED', payment_status: 'PAID', paid_on: '2026-12-21', repaid: 60000 }))[1]).toBe('Remboursée')
    expect(advanceText(advance({ status: 'APPROVED', payment_status: 'PAID', paid_on: '2026-12-21', repaid: 30000 })).replace(/\s/g, ' ')).toBe('versée le 21/12/2026, retenue sur 2 paies ; reste 30 000 FCFA')
  })
  it('contrôle une demande', () => {
    const d = { employeeId: 'e1', amount: '80000', months: '1' }
    expect(checkAdvance(d, room())).toBeNull()
    expect(checkAdvance({ ...d, amount: '80001' }, room())).toMatch(/Il reste/)
    expect(checkAdvance({ ...d, amount: '' }, room())).toMatch(/montant/)
    expect(checkAdvance({ ...d, employeeId: '' }, undefined)).toMatch(/personne/)
  })
  it('contrôle un paiement', () => {
    const d = { method: 'CASH' as const, accountId: '', reference: '' }
    expect(checkStaffPayment(d, [due({ amount: 99999 })])).toBeNull()
    expect(checkStaffPayment(d, [due({ amount: 100000 })])).toMatch(/100 000/)
    expect(checkStaffPayment(d, [due({ amount: 1 }), due({ amount: 2 })])).toMatch(/une seule ligne/)
    expect(checkStaffPayment({ ...d, method: 'CHEQUE', accountId: 'b1' }, [due()])).toMatch(/numéro du chèque/)
    expect(checkStaffPayment({ ...d, method: 'TRANSFER' }, [due()])).toMatch(/compte/)
    expect(staffNextStep(payment({ direction_required: true, finance_at: 'x' }))).toBe('Attend la signature du directeur (il faut deux personnes différentes).')
  })
})

describe('avances', () => {
  it('un agent demande une avance, dans sa limite', async () => {
    open('/personnel/avances', AGENT)
    await userEvent.click(await screen.findByRole('button', { name: 'Demander une avance' }))
    expect(flat(await screen.findByText(/Limite : 50 %/))).toContain('Encore possible : 80 000 FCFA')
    await userEvent.type(screen.getByLabelText('Montant (FCFA)'), '90000')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Il reste')
    await userEvent.clear(screen.getByLabelText('Montant (FCFA)'))
    await userEvent.type(screen.getByLabelText('Montant (FCFA)'), '60000')
    await userEvent.selectOptions(screen.getByLabelText('Retenue sur'), '2')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }))
    expect(service.requestAdvance).toHaveBeenCalledWith(expect.objectContaining({ employeeId: 'e1', amount: 60000, months: 2 }), expect.anything())
    expect(await screen.findByRole('status')).toHaveTextContent('Demande envoyée')
    expect(screen.queryByRole('heading', { name: 'Avances du personnel' })).not.toBeInTheDocument()
    expect(service.listAdvances).not.toHaveBeenCalledWith('f1')
  })
  it('un prestataire n’en demande pas', async () => {
    hr.getOwnEmployee.mockResolvedValue({ id: 'e1', facility_id: 'f1', pay_profile: 'PROVIDER' } as Employee)
    open('/personnel/avances', AGENT)
    expect(await screen.findByText(/Vous êtes prestataire/)).toBeInTheDocument()
  })
  it('la direction accorde, refuse avec un motif, et change la limite', async () => {
    service.listAdvances.mockImplementation(async (facility) => (facility ? [advance({ can_decide: true }), advance({ id: 'a2', employee_name: 'Tossou Rémi', can_decide: true }), advance({ id: 'a3', employee_name: 'Payée Avance', status: 'APPROVED' })] : []))
    open('/personnel/avances', FINANCE)
    const list = await screen.findByRole('list', { name: 'Avances du personnel' })
    expect(within(list).queryByText('Payée Avance')).not.toBeInTheDocument()
    await userEvent.click(within(list).getByRole('button', { name: /^Accorder .* Caisse Bella$/ }))
    expect(service.decideAdvance).toHaveBeenCalledWith({ id: 'a1', accept: true }, expect.anything())
    await userEvent.click(within(list).getByRole('button', { name: /^Refuser .* Tossou Rémi$/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Refuser' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez pourquoi')
    await userEvent.type(screen.getByLabelText('Pourquoi'), 'Déjà une avance')
    await userEvent.click(screen.getByRole('button', { name: 'Refuser' }))
    expect(service.decideAdvance).toHaveBeenLastCalledWith({ id: 'a2', accept: false, note: 'Déjà une avance' }, expect.anything())
    await userEvent.click(screen.getByRole('button', { name: 'Changer la limite' }))
    const percent = screen.getByLabelText(/en % du salaire/)
    await userEvent.clear(percent)
    await userEvent.type(percent, '2000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('0 à 1000')
    await userEvent.clear(percent)
    await userEvent.type(percent, '30')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(service.saveAdvanceRules).toHaveBeenCalledWith({ max_percent: 30, max_months: 3 }, expect.anything())
  })
})

describe('paiements', () => {
  it('le comptable paie tous les salaires par virement', async () => {
    service.listDues.mockResolvedValue([due(), due({ target_id: 's2', employee_name: 'Tossou Rémi', amount: 60000 }), due({ kind: 'CNSS', target_id: 'r1', employee_name: null, employee_number: null, amount: 9000 })])
    open('/personnel/paiements', ACCOUNTANT)
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Tout cocher' }))
    await userEvent.click(screen.getByRole('button', { name: /^Préparer le paiement de 315/ }))
    await userEvent.selectOptions(screen.getByLabelText('Moyen de paiement'), 'CASH')
    await userEvent.click(screen.getByRole('button', { name: 'Préparer le paiement' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('une seule ligne')
    await userEvent.selectOptions(screen.getByLabelText('Moyen de paiement'), 'TRANSFER')
    expect(within(screen.getByLabelText('Compte qui paie')).queryByText(/Mobile money/)).not.toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Compte qui paie'), 'b1')
    await userEvent.click(screen.getByRole('button', { name: 'Préparer le paiement' }))
    expect(service.recordStaffPayment).toHaveBeenCalledWith(expect.objectContaining({ kind: 'SALARY', targets: ['s1', 's2'], method: 'TRANSFER', accountId: 'b1' }), expect.anything())
    expect(await screen.findByText(/Paiement préparé/)).toBeInTheDocument()
  })
  it('prévient le comptable tant que la comptabilité n’est pas démarrée', async () => {
    vi.mocked(accountingService).getSettings.mockResolvedValue(null)
    open('/personnel/paiements', ACCOUNTANT)
    expect(await screen.findByText(/La comptabilité n’est pas démarrée/)).toBeInTheDocument()
  })
  it('le comptable note le départ', async () => {
    service.listStaffPayments.mockResolvedValue([payment({ status: 'TO_PAY', can_complete: true, can_cancel: true })])
    open('/personnel/paiements', ACCOUNTANT)
    await userEvent.click(await screen.findByRole('button', { name: 'Prêts à partir' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Noter le départ de PP-2026-000001' }))
    await userEvent.click(screen.getByRole('button', { name: 'Le paiement est fait' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('numéro du virement')
    await userEvent.type(screen.getByLabelText('Numéro du virement'), 'VIR-7')
    await userEvent.click(screen.getByRole('button', { name: 'Le paiement est fait' }))
    expect(service.completeStaffPayment).toHaveBeenCalledWith({ id: 'p1', paidOn: '2026-12-25', reference: 'VIR-7', fees: 0 }, expect.anything())
  })
  it('le directeur financier lit le détail et signe', async () => {
    service.listStaffPayments.mockResolvedValue([payment({ can_sign: true, can_cancel: true })])
    open('/personnel/paiements', FINANCE)
    expect(within(await screen.findByRole('table', { name: 'Détail de PP-2026-000001' })).getByText('Tossou Rémi')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Annuler/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Signer PP-2026-000001' }))
    await waitFor(() => expect(service.signStaffPayment).toHaveBeenCalledWith({ id: 'p1', accept: true }, expect.anything()))
  })
  it('la direction note l’argent revenu d’une seule personne', async () => {
    service.listStaffPayments.mockResolvedValue([payment({ status: 'PAID', paid_on: '2026-12-20', lines: [line({ can_return: true }), line({ id: 'l2', name: 'Tossou Rémi', returned_on: '2026-12-22', return_reason: 'Compte fermé' })] })])
    open('/personnel/paiements', FINANCE)
    await userEvent.click(await screen.findByRole('button', { name: 'Payés' }))
    await userEvent.click(await screen.findByText(/^Détail/))
    expect(screen.getByText('Revenu le 22/12/2026 : Compte fermé')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Noter que l’argent de Caisse Bella est revenu' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le retour' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez pourquoi')
    await userEvent.type(screen.getByLabelText('Pourquoi'), 'Numéro faux')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le retour' }))
    expect(service.returnStaffPaymentLine).toHaveBeenCalledWith({ lineId: 'l1', returnedOn: '2026-12-25', reason: 'Numéro faux' }, expect.anything())
  })
  it('ne propose pas de payer l’avance d’une personne partie', async () => {
    service.listDues.mockResolvedValue([due({ kind: 'ADVANCE', month: null, is_stopped: true })])
    open('/personnel/paiements', ACCOUNTANT)
    await userEvent.click(await screen.findByRole('button', { name: /^Avances accordées/ }))
    expect(screen.getByText(/Départ noté ou contrat fini/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /^Payer Caisse/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cochez ce que vous payez' })).toBeDisabled()
  })
  it('reste fermé à un agent', async () => {
    open('/personnel/paiements', AGENT)
    expect(await screen.findByText(/pas accès|n’avez pas/)).toBeInTheDocument()
    expect(service.listStaffPayments).not.toHaveBeenCalled()
  })
})
