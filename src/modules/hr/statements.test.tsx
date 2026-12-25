import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import * as accountingService from '@/modules/accounting/services/accountingService'
import * as treasuryService from '@/modules/treasury/services/treasuryService'
import { issueText } from '@/modules/purchasing/components/invoiceChecks'
import { checkProviderInvoice, cnssTotal, defaultPeriod, periodsFor, providerState, statementGaps } from './components/statementDisplay'
import * as hrService from './services/hrService'
import * as leaveService from './services/leaveService'
import * as payrollService from './services/payrollService'
import * as scheduleService from './services/scheduleService'
import * as staffPayService from './services/staffPayService'
import type { PayrollStatement, ProviderMonth, SettledDue, StaffDue, StatementRow } from './types'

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
const ACCOUNTANT = user(['hr.self', 'hr.pay_salaries', 'purchasing.view', 'purchasing.record_invoice'])
const HR = user(['hr.self', 'hr.view', 'hr.view_salary', 'hr.prepare_payroll'])
const FINANCE = user(['hr.self', 'hr.view_salary', 'treasury.view', 'treasury.sign', 'accounting.validate'])

const row = (over: Partial<StatementRow> = {}): StatementRow => ({
  employee_id: 'e1', name: 'Caisse Bella', number: 'MAT-4', cnss_number: 'C-4', tax_id: null, position: 'Caissier', hire_date: '2020-01-01', departure_date: null,
  gross: 300000, social_base: 300000, cnss: 10800, cnss_employer: 19200, cnss_family: 27000, cnss_accident: 3000, tax_base: 300000, tax: 22500, tv_fee: 0, vps: 12000,
  by_month: [{ month: '2026-11-01', gross: 300000, social_base: 300000 }], ...over,
})
const statement = (over: Partial<PayrollStatement> = {}): PayrollStatement => ({
  employer: { name: 'Clinique Sainte Léonie', tax_id: 'IFU-1', facility: 'Site principal', address: 'Cotonou', phone: null, cnss_number: null }, months: [{ month: '2026-11-01', is_validated: true }],
  rows: [row(), row({ employee_id: 'e2', name: 'Tossou Rémi', number: 'MAT-9', cnss_number: null, tax_id: 'I-9' })], ...over,
})
const provider = (over: Partial<ProviderMonth> = {}): ProviderMonth => ({ employee_id: 'e3', employee_name: 'Zinsou Aurélie', employee_number: 'MAT-19', has_tax_id: false, month: '2026-11-01', sessions: 3, amount: 120000, unfinished: 0, has_supplier: false, same_name: false, invoices: [], ...over })
const invoice = (over: Partial<ProviderMonth['invoices'][number]> = {}): ProviderMonth['invoices'][number] => ({ id: 'i1', number: 'FF-1', reference: 'H-1', status: 'APPROVED', sessions: 3, total: 120000, paid: 0, ...over })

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
  service.listAdvances.mockResolvedValue([])
  service.listDues.mockResolvedValue([])
  service.listStaffPayments.mockResolvedValue([])
  service.listSettledDues.mockResolvedValue([])
  service.getStatement.mockResolvedValue(statement())
  service.listProviderMonths.mockResolvedValue([provider()])
  vi.mocked(accountingService).getSettings.mockResolvedValue({ start_date: '2026-12-01' } as Awaited<ReturnType<typeof accountingService.getSettings>>)
  vi.mocked(treasuryService).listAccounts.mockResolvedValue([])
})

describe('règles', () => {
  it('propose les périodes', () => {
    expect(defaultPeriod('CNSS', '2026-12-25').label).toBe('novembre 2026')
    expect(defaultPeriod('YEAR', '2027-04-30').label).toBe('année 2026')
    expect(defaultPeriod('YEAR', '2026-12-25').label).toBe('année 2026')
    expect(periodsFor('CNSS', '2027-01-10')[14]).toMatchObject({ label: 'octobre à décembre 2026', from: '2026-10-01', to: '2026-12-01' })
    expect(periodsFor('TAX', '2026-12-25').every((p) => p.from === p.to)).toBe(true)
  })
  it('dit ce qui manque pour déclarer', () => {
    const s = statement({ months: [{ month: '2026-11-01', is_validated: false }, { month: '2027-01-01', is_validated: false }] })
    expect(statementGaps(s, 'CNSS', '2026-12-25')).toEqual([expect.stringMatching(/pour : novembre 2026\./), expect.stringMatching(/numéro d’employeur/), expect.stringMatching(/Sans numéro CNSS : Tossou Rémi/)])
    expect(statementGaps(statement(), 'TAX', '2026-12-25')).toEqual([expect.stringMatching(/Sans numéro IFU : Caisse Bella/)])
    expect(cnssTotal(row())).toBe(60000)
  })
  it('dit où en est un mois de vacations', () => {
    expect(providerState(provider())[1]).toBe('Facture attendue')
    expect(providerState(provider({ sessions: 0 }))[1]).toBe('Rien de pointé')
    expect(providerState(provider({ invoices: [invoice({ status: 'REFUSED' })] }))[1]).toBe('Facture attendue')
    expect(providerState(provider({ invoices: [invoice({ sessions: 2 })] }))[1]).toBe('1 pas encore facturée')
    expect(providerState(provider({ invoices: [invoice(), invoice({ sessions: 1 })] }))[1]).toBe('4 facturées pour 3 pointées')
    expect(providerState(provider({ invoices: [invoice()] }))[1]).toBe('Tout est facturé')
  })
  it('contrôle la facture d’un prestataire', () => {
    const d = { sessions: '3', reference: 'H-1', invoiceDate: '2026-12-01', dueDate: '2026-12-31', total: '120000', aib: '', same: '' as const }
    expect(checkProviderInvoice(d, provider(), '2026-12-25')).toBeNull()
    expect(checkProviderInvoice({ ...d, invoiceDate: '2026-10-31' }, provider(), '2026-12-25')).toMatch(/date de la facture/)
    expect(checkProviderInvoice({ ...d, dueDate: '2026-11-30' }, provider(), '2026-12-25')).toMatch(/date limite/)
    expect(checkProviderInvoice({ ...d, sessions: '0' }, provider(), '2026-12-25')).toMatch(/nombre de vacations/)
    expect(checkProviderInvoice({ ...d, aib: '120000' }, provider(), '2026-12-25')).toMatch(/AIB/)
    expect(checkProviderInvoice(d, provider({ same_name: true }), '2026-12-25')).toMatch(/même nom/)
  })
  it('explique l’écart à qui donne le bon à payer', () => {
    const issue = { line: null, description: null, expected: 3, actual: 4, detail: 'novembre 2026' }
    expect(issueText({ ...issue, code: 'SESSIONS' })).toBe('Vacations de novembre 2026 : 4 facturées en tout, pour 3 pointées.')
  })
})

describe('états', () => {
  it('montre l’état de la CNSS du dernier mois fini, avec ses totaux et ce qui manque', async () => {
    open('/personnel/etats', HR)
    const table = await screen.findByRole('table', { name: /cotisations CNSS/ })
    expect(service.getStatement).toHaveBeenCalledWith('f1', '2026-11-01', '2026-11-01')
    expect(flat(within(table).getByRole('row', { name: /^Total/ }))).toBe('Total600 00021 60038 40054 0006 000120 000')
    expect(within(screen.getByRole('list', { name: 'À compléter' })).getAllByRole('listitem')).toHaveLength(2)
  })
  it('détaille un trimestre mois par mois', async () => {
    service.getStatement.mockResolvedValue(statement({ months: ['2026-07-01', '2026-08-01', '2026-09-01'].map((month) => ({ month, is_validated: true })), rows: [row({ by_month: [{ month: '2026-08-01', gross: 1000, social_base: 900 }] })] }))
    open('/personnel/etats', ACCOUNTANT)
    await userEvent.selectOptions(await screen.findByLabelText('Période'), 'juillet à septembre 2026')
    await waitFor(() => expect(service.getStatement).toHaveBeenLastCalledWith('f1', '2026-07-01', '2026-09-01'))
    expect(flat(await screen.findByRole('row', { name: /Caisse Bella/ }))).toMatch(/MAT-409000300 000/)
  })
  it('note le numéro d’employeur', async () => {
    service.saveEmployerNumber.mockResolvedValue()
    open('/personnel/etats', ACCOUNTANT)
    await userEvent.click(await screen.findByRole('button', { name: /Noter le numéro/ }))
    await userEvent.type(screen.getByLabelText(/Numéro d’employeur de la clinique/), 'EMP-1')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveEmployerNumber.mock.calls[0][0]).toEqual({ kind: 'CNSS', number: 'EMP-1' }))
  })
  it('note le numéro IFU de la clinique', async () => {
    service.saveEmployerNumber.mockResolvedValue()
    service.getStatement.mockResolvedValue(statement({ employer: { ...statement().employer, tax_id: null } }))
    open('/personnel/etats', ACCOUNTANT)
    await userEvent.click(await screen.findByRole('button', { name: 'Impôt et VPS' }))
    await userEvent.click(await screen.findByRole('button', { name: /Noter le numéro IFU/ }))
    await userEvent.type(screen.getByLabelText('Numéro IFU de la clinique'), '320')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveEmployerNumber.mock.calls[0][0]).toEqual({ kind: 'TAX', number: '320' }))
  })
  it('laisse les stagiaires hors de l’état de la CNSS seulement', async () => {
    service.getStatement.mockResolvedValue(statement({ rows: [row(), row({ employee_id: 'e5', name: 'Stage Awa', social_base: 0 })] }))
    open('/personnel/etats', HR)
    await screen.findByRole('row', { name: /Caisse Bella/ })
    expect(screen.queryByText(/Stage Awa/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Impôt et VPS' }))
    expect(await screen.findByRole('row', { name: /Stage Awa/ })).toBeInTheDocument()
  })
  it('reste fermé à qui ne lit pas les salaires', async () => {
    open('/personnel/etats', user(['hr.self']))
    await screen.findByText(/ne donne pas accès aux états/)
    expect(service.getStatement).not.toHaveBeenCalled()
  })
})

describe('prestataires', () => {
  it('enregistre une facture', async () => {
    service.recordProviderInvoice.mockResolvedValue('i1')
    open('/personnel/prestataires', ACCOUNTANT)
    await userEvent.click(await screen.findByRole('button', { name: 'Saisir la facture de Zinsou Aurélie, novembre 2026' }))
    const form = within(screen.getByRole('form', { name: 'Facture de Zinsou Aurélie' }))
    await userEvent.type(form.getByLabelText('Numéro de la facture'), 'H-1')
    await userEvent.type(form.getByLabelText('Date de la facture'), '2026-12-02')
    await userEvent.type(form.getByLabelText('À payer avant le'), '2026-12-31')
    await userEvent.type(form.getByLabelText('Vacations facturées'), '3')
    await userEvent.type(form.getByLabelText('Total de la facture (FCFA)'), '120000')
    await userEvent.click(form.getByRole('button', { name: 'Enregistrer la facture' }))
    await screen.findByText(/Facture enregistrée/)
    expect(service.recordProviderInvoice.mock.calls[0][0]).toMatchObject({ employeeId: 'e3', month: '2026-11-01', sessions: 3, total: 120000, aib: 0, sameSupplier: null })
  })
  it('corrige une facture refusée', async () => {
    service.recordProviderInvoice.mockResolvedValue('i2')
    service.listProviderMonths.mockResolvedValue([provider({ has_supplier: true, invoices: [invoice({ status: 'REFUSED' })] })])
    open('/personnel/prestataires?corrige=i1&mois=e3/2026-11-01', ACCOUNTANT)
    const form = within(await screen.findByRole('form', { name: 'Facture de Zinsou Aurélie' }))
    await userEvent.type(form.getByLabelText('Numéro de la facture'), 'H-1')
    await userEvent.type(form.getByLabelText('Date de la facture'), '2026-12-02')
    await userEvent.type(form.getByLabelText('À payer avant le'), '2026-12-31')
    await userEvent.type(form.getByLabelText('Vacations facturées'), '3')
    await userEvent.type(form.getByLabelText('Total de la facture (FCFA)'), '120000')
    await userEvent.click(form.getByRole('button', { name: 'Enregistrer la facture' }))
    await waitFor(() => expect(service.recordProviderInvoice.mock.calls[0][0]).toMatchObject({ replacesId: 'i1' }))
  })
  it('ne propose pas la saisie aux ressources humaines', async () => {
    open('/personnel/prestataires', HR)
    expect(await screen.findByRole('link', { name: 'Relevé de Zinsou Aurélie, novembre 2026' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Saisir la facture/ })).not.toBeInTheDocument()
  })
  it('imprime le relevé', async () => {
    service.getProviderSessions.mockResolvedValue({ name: 'Zinsou Aurélie', number: 'MAT-19', tax_id: null, position: 'Médecin', month: '2026-11-01', sessions: [{ day: '2026-11-02', clocked_in_at: '2026-11-02T07:00:00Z', clocked_out_at: '2026-11-02T14:00:00Z', rate: 40000 }] })
    open('/personnel/prestataires/e3/2026-11-01', HR)
    expect(flat(await screen.findByRole('row', { name: /1 vacation/ }))).toBe('1 vacation40 000 FCFA')
    expect(screen.getByRole('button', { name: 'Imprimer' })).toBeInTheDocument()
  })
})

describe('payé avant la comptabilité', () => {
  const due: StaffDue = { kind: 'SALARY', target_id: 's1', employee_name: 'Caisse Bella', employee_number: 'MAT-4', month: '2026-11-01', amount: 255700, is_stopped: false }
  it('se note par le directeur financier', async () => {
    service.listDues.mockResolvedValue([due])
    service.settleDues.mockResolvedValue()
    open('/personnel/paiements', FINANCE)
    await userEvent.click(await screen.findByRole('button', { name: 'À payer' }))
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Choisir Caisse Bella, novembre 2026' }))
    await userEvent.click(screen.getByRole('button', { name: /Déjà payé avant/ }))
    const form = within(screen.getByRole('form', { name: 'Déjà payé' }))
    await userEvent.type(form.getByLabelText('Payé le'), '2026-11-30')
    await userEvent.type(form.getByLabelText('Comment'), 'virement')
    await userEvent.click(form.getByRole('button', { name: 'Noter comme déjà payé' }))
    await waitFor(() => expect(service.settleDues.mock.calls[0][0]).toEqual({ facilityId: 'f1', kind: 'SALARY', targets: ['s1'], paidOn: '2026-11-30', reason: 'virement' }))
  })
  it('prévient le comptable', async () => {
    service.listDues.mockResolvedValue([due])
    open('/personnel/paiements', ACCOUNTANT)
    await userEvent.click(await screen.findByRole('button', { name: 'À payer' }))
    expect(await screen.findByText(/Ne le préparez pas/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Cochez ce qui était payé/ })).not.toBeInTheDocument()
  })
  it('ne se propose pas après le départ', async () => {
    service.listDues.mockResolvedValue([{ ...due, month: '2026-12-01' }])
    open('/personnel/paiements', FINANCE)
    await userEvent.click(await screen.findByRole('button', { name: 'À payer' }))
    await screen.findByText('Caisse Bella')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })
  it('se corrige', async () => {
    const settled: SettledDue = { id: 'z1', kind: 'CNSS', employee_name: null, employee_number: null, month: '2026-11-01', amount: 60000, paid_on: '2026-11-30', reason: 'virement', recorded_by_name: 'Test', recorded_at: '2026-12-20T08:00:00Z', can_undo: true }
    service.listSettledDues.mockResolvedValue([settled])
    service.unsettleDue.mockResolvedValue()
    open('/personnel/paiements', FINANCE)
    await userEvent.click(await screen.findByRole('button', { name: 'À payer' }))
    await userEvent.click(await screen.findByText(/Payé avant la comptabilité \(1\)/))
    await userEvent.click(screen.getByRole('button', { name: 'Remettre à payer : CNSS, novembre 2026' }))
    await waitFor(() => expect(service.unsettleDue.mock.calls[0][0]).toBe('z1'))
  })
})
