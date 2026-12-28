import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { checkContract, checkIdentity, checkTerm, contractValues, effectiveMonths, EMPTY_IDENTITY, isBelowMinimum, isLongTrial, parseHours, termValues } from './components/hrChecks'
import { alertText, seniorityText } from './components/hrDisplay'
import * as hrService from './services/hrService'
import * as leaveService from './services/leaveService'
import * as scheduleService from './services/scheduleService'
import type { Contract, Employee, Proposal, StaffRow, Term } from './types'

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
vi.mock('@/core/format/dates', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/format/dates')>()
  return { ...original, todayIso: () => '2026-12-24' }
})

const auth = vi.mocked(authService)
const service = vi.mocked(hrService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const ACCUEIL: UserContext = { ...BASE, userId: 'u-acc', displayName: 'Awa', permissions: ['hr.self'] }
const RH: UserContext = { ...BASE, userId: 'u-rh', displayName: 'Solange', permissions: ['hr.self', 'hr.view', 'hr.view_salary', 'hr.manage'] }
const DIRECTRICE: UserContext = { ...BASE, userId: 'u-dir', displayName: 'Clarisse', permissions: ['hr.self', 'hr.view', 'hr.view_salary', 'hr.validate'] }
const FINANCES: UserContext = { ...BASE, userId: 'u-fin', displayName: 'Paul', permissions: ['hr.self', 'hr.view_salary', 'hr.validate'] }

const STAMP = { organization_id: 'o1', facility_id: 'f1', created_at: '2026-01-02T09:00:00Z', created_by: null, updated_at: '2026-01-02T09:00:00Z', updated_by: null }
const employee = (over: Partial<Employee> = {}): Employee => ({
  ...STAMP, id: 'e1', employee_number: 'MAT-1', pay_profile: 'EMPLOYEE', last_name: 'Tossou', first_name: 'Prosper', sex: 'M', birth_date: '1981-11-23', birth_place: null, nationality: 'Béninoise', marital_status: null, dependent_children: 2,
  work_phone: null, work_email: null, personal_phone: '+229 01', personal_email: null, address: 'Cotonou', national_id: null, cnss_number: null, tax_id: null, emergency_contact_name: null, emergency_contact_phone: null,
  emergency_contact_relation: null, position_id: 'p1', service_id: null, manager_id: null, profile_id: null, hire_date: '2020-01-01', departure_date: null, departure_reason: null, submission_id: null, account_name: null, ...over,
})
const row = (over: Partial<StaffRow> = {}): StaffRow => ({
  employee_id: 'e1', employee_number: 'MAT-1', pay_profile: 'EMPLOYEE', last_name: 'Tossou', first_name: 'Prosper', position_name: 'Gardien', category: 'WORKER', service_name: null, manager_name: null, has_account: false, hire_date: '2020-01-01',
  departure_date: null, is_gone: false, contract_id: 'c1', contract_type: 'PERMANENT', contract_end_date: null, base_salary: 65000, has_pending_term: false, ...over,
})
const term = (over: Partial<Term> = {}): Term => ({
  ...STAMP, id: 't1', contract_id: 'c1', term_number: 1, effective_date: '2020-01-01', base_salary: 65000, weekly_hours: 40, reason: null, status: 'ACTIVE', recorded_by: 'u-rh', decided_by: 'u-dir', decided_at: null,
  decision_note: null, cancelled_by: null, cancelled_at: null, cancel_reason: null, cancelled_by_name: null, allowances: [{ allowance_type_id: 'a1', name: 'Transport', amount: 10000 }], recorded_by_name: 'Solange', decided_by_name: 'Clarisse', ...over,
})
const contract = (over: Partial<Contract> = {}): Contract => ({
  ...STAMP, id: 'c1', employee_id: 'e1', contract_number: 'CTR-1', contract_type: 'PERMANENT', pay_profile: 'EMPLOYEE', start_date: '2020-01-01', end_date: null, trial_end_date: null, ended_on: null, end_reason: null, before_departure: null, replaced_by: null,
  status: 'ACTIVE', submission_id: null, terms: [term()], ...over,
})
const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  term_id: 't2', contract_id: 'c1', contract_number: 'CTR-1', employee_id: 'e1', employee_number: 'MAT-1', employee_name: 'Prosper Tossou', position_name: 'Gardien', contract_type: 'PERMANENT', pay_profile: 'EMPLOYEE', start_date: '2020-01-01',
  end_date: null, trial_end_date: null, term_number: 2, effective_date: '2027-01-01', base_salary: 45000, weekly_hours: 40, allowances: [], reason: 'Révision', previous_type: 'PERMANENT', previous_salary: 65000, previous_allowances: 10000,
  recorded_by: 'u-rh', recorded_by_name: 'Solange', recorded_at: '2026-12-23T09:00:00Z', is_mine: false, below_minimum: true, ...over,
})

function renderAs(user: UserContext, path: string) {
  auth.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: user.userId } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue(user)
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  vi.resetAllMocks()
  const leave = vi.mocked(leaveService)
  leave.listLeaves.mockResolvedValue([])
  leave.listLeaveTypes.mockResolvedValue([])
  leave.listHolidays.mockResolvedValue([])
  leave.listAbsences.mockResolvedValue([])
  leave.listOwnOvertime.mockResolvedValue([])
  vi.mocked(scheduleService.listTeam).mockResolvedValue([])
  vi.mocked(scheduleService.listShiftTypes).mockResolvedValue([])
  service.listDirectory.mockResolvedValue([
    { employee_id: 'e1', last_name: 'Tossou', first_name: 'Prosper', position_name: 'Gardien', service_name: null, work_phone: '+229 01 02', work_email: null, manager_name: null },
    { employee_id: 'e2', last_name: 'Mensah', first_name: 'Didier', position_name: 'Médecin généraliste', service_name: 'Consultation', work_phone: null, work_email: null, manager_name: null },
  ])
  service.listStaff.mockResolvedValue([row(), row({ employee_id: 'e3', employee_number: 'MAT-3', last_name: 'Ancien', is_gone: true, departure_date: '2026-01-31', contract_type: null, base_salary: null })])
  service.getStaffRow.mockResolvedValue(row())
  service.getEmployee.mockResolvedValue(employee())
  service.getOwnEmployee.mockResolvedValue(null)
  service.listContracts.mockResolvedValue([contract()])
  service.listHistory.mockResolvedValue([])
  service.listQualifications.mockResolvedValue([])
  service.listProposals.mockResolvedValue([])
  service.listAlerts.mockResolvedValue([])
  service.listAccounts.mockResolvedValue([])
  service.listServices.mockResolvedValue([{ id: 's1', name: 'Consultation' }])
  service.listPositions.mockResolvedValue([{ ...STAMP, id: 'p1', name: 'Gardien', category: 'WORKER', requires_license: false, is_active: true }])
  service.listAllowanceTypes.mockResolvedValue([{ ...STAMP, id: 'a1', name: 'Transport', is_active: true }])
})

describe('règles des formulaires', () => {
  it('contrôle l’identité', () => {
    const ok = { ...EMPTY_IDENTITY, pay_profile: 'EMPLOYEE', last_name: 'A', first_name: 'B', sex: 'F', birth_date: '1990-01-01' }
    expect(checkIdentity(ok)).toBeNull()
    expect(checkIdentity({ ...ok, last_name: ' ' })).toMatch(/nom et le prénom/)
    expect(checkIdentity({ ...ok, dependent_children: '31' })).toMatch(/30 au plus/)
  })

  it('lit les heures avec une virgule', () => {
    expect([parseHours('37,5'), parseHours('40'), parseHours('0'), parseHours('61'), parseHours('')]).toEqual([37.5, 40, null, null, null])
  })

  it('compare au SMIG selon le temps de travail', () => {
    const d = (base_salary: string, weekly_hours: string) => ({ base_salary, weekly_hours, allowances: [] })
    expect(isBelowMinimum('PERMANENT', d('51 999', '40'))).toBe(true)
    expect(isBelowMinimum('PERMANENT', d('52 000', '48'))).toBe(false)
    expect(isBelowMinimum('PERMANENT', d('26 000', '20'))).toBe(false)
    expect(isBelowMinimum('INTERNSHIP', d('10 000', '40'))).toBe(false)
  })

  it('demande une fin pour un CDD et oublie celle d’un CDI', () => {
    const d = { contract_type: 'FIXED_TERM', start_date: '2027-01-01', end_date: '', trial_end_date: '', base_salary: '100 000', weekly_hours: '40', allowances: [] }
    expect(checkContract(d)).toBe('Indiquez la date de fin.')
    expect(contractValues({ ...d, contract_type: 'PERMANENT', end_date: '2027-06-30' })).toMatchObject({ end_date: null, base_salary: 100000, weekly_hours: '40' })
  })

  it('n’envoie ni heures ni primes pour un vacataire', () => {
    const d = { base_salary: '15000', weekly_hours: '', allowances: [{ key: 'k1', allowance_type_id: 'a1', amount: '5' }] }
    expect(checkTerm('SESSIONAL', d)).toBeNull()
    expect(termValues('SESSIONAL', d)).toEqual({ base_salary: 15000, weekly_hours: null, allowances: [] })
    expect(checkTerm('PERMANENT', { ...d, weekly_hours: '40', allowances: [...d.allowances, ...d.allowances] })).toMatch(/deux fois/)
  })

  it('propose des premiers jours de mois après la dernière condition, avant la fin du contrat', () => {
    expect(effectiveMonths('2026-12-24', '2026-12-01', '2027-03-15')).toEqual(['2027-03-01', '2027-02-01', '2027-01-01'])
    const all = effectiveMonths('2026-12-24', '2020-01-01', null)
    expect([all[0], all.at(-1)]).toEqual(['2027-06-01', '2020-02-01'])
  })

  it('signale un essai plus long que l’usage', () => {
    expect(isLongTrial('WORKER', '2027-01-01', '2027-01-31')).toBe(false)
    expect(isLongTrial('WORKER', '2027-01-01', '2027-02-01')).toBe(true)
    expect(isLongTrial('EXECUTIVE', '2027-01-01', '2027-03-31')).toBe(false)
  })

  it('dit l’ancienneté et les alertes en clair', () => {
    expect(seniorityText('2020-01-01', '2026-12-24')).toBe('6 ans et 11 mois')
    expect(seniorityText('2026-12-01', '2026-12-24')).toBe('moins d’un mois')
    expect(alertText({ code: 'CONTRACT_ENDING', employee_id: 'e1', employee_number: '', employee_name: '', due_date: '2027-01-15', detail: 'CTR-9' }).text).toBe('Son contrat CTR-9 finit le 15/01/2027')
  })
})

describe('annuaire et dossier personnel', () => {
  it('l’accueil cherche dans l’annuaire et ne voit pas les autres onglets', async () => {
    renderAs(ACCUEIL, '/personnel/annuaire')
    const table = await screen.findByRole('table', { name: 'Annuaire' })
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    await userEvent.type(screen.getByLabelText(/Chercher un nom/), 'medecin')
    expect(within(screen.getByRole('table', { name: 'Annuaire' })).getAllByRole('row')).toHaveLength(2)
    const nav = screen.getByRole('navigation', { name: 'Personnel' })
    expect(within(nav).getAllByRole('link').map((l) => l.textContent)).toEqual(['Mon dossier', 'Planning', 'Pointage', 'Annuaire', 'Congés', 'Avances'])
  })

  it('explique un compte sans dossier', async () => {
    renderAs(ACCUEIL, '/personnel/mon-dossier')
    expect(await screen.findByText(/pas encore relié à un dossier/)).toBeInTheDocument()
  })

  it('montre son contrat à l’agent, sans rien à modifier', async () => {
    service.getOwnEmployee.mockResolvedValue(employee())
    renderAs(ACCUEIL, '/personnel/mon-dossier')
    expect(await screen.findByText(/CDI depuis le 01\/01\/2020/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Modifier|Ajouter|Proposer/ })).not.toBeInTheDocument()
  })

  it('refuse les dossiers à l’accueil', async () => {
    renderAs(ACCUEIL, '/personnel/dossiers')
    expect(await screen.findByText(/Votre rôle ne donne pas accès aux dossiers du personnel/)).toBeInTheDocument()
    expect(service.listStaff).not.toHaveBeenCalled()
  })
})

describe('dossiers', () => {
  it('sépare les présents et les partis', async () => {
    renderAs(RH, '/personnel/dossiers')
    expect(await screen.findByRole('link', { name: 'Tossou Prosper' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ancien Prosper' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Partis' }))
    expect(screen.getByRole('link', { name: 'Ancien Prosper' })).toBeInTheDocument()
  })

  it('crée un dossier, puis demande confirmation pour un homonyme', async () => {
    service.registerEmployee.mockRejectedValueOnce(new ServiceError('Une personne du même nom est née le même jour (MAT-9).', '22023', 'CONFIRM_DUPLICATE')).mockResolvedValueOnce('e9')
    const router = renderAs(RH, '/personnel/dossiers/nouveau')
    await userEvent.click(await screen.findByRole('button', { name: 'Créer le dossier' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Le nom et le prénom sont obligatoires.')
    await userEvent.selectOptions(screen.getByLabelText('Salarié ou prestataire'), 'EMPLOYEE')
    await userEvent.type(screen.getByLabelText('Nom'), 'Zola')
    await userEvent.type(screen.getByLabelText('Prénom'), 'Ama')
    await userEvent.selectOptions(screen.getByLabelText('Sexe'), 'F')
    await userEvent.type(screen.getByLabelText('Date de naissance'), '1995-03-02')
    await userEvent.selectOptions(screen.getByLabelText('Poste'), 'p1')
    await userEvent.type(screen.getByLabelText(/Date d’embauche/), '2026-12-24')
    await userEvent.click(screen.getByRole('button', { name: 'Créer le dossier' }))
    await userEvent.click(await screen.findByRole('button', { name: /créer quand même/ }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/personnel/dossiers/e9'))
    const [first, second] = service.registerEmployee.mock.calls.map(([input]) => input)
    expect(first).toMatchObject({ confirmDuplicate: false, values: { pay_profile: 'EMPLOYEE', last_name: 'Zola', position_id: 'p1', service_id: null, hire_date: '2026-12-24', dependent_children: 0 } })
    expect(second).toMatchObject({ confirmDuplicate: true, submissionId: first.submissionId })
  })

  it('propose une augmentation depuis le dossier', async () => {
    renderAs(RH, '/personnel/dossiers/e1')
    await userEvent.click(await screen.findByRole('button', { name: 'Changer le salaire ou les primes' }))
    const form = screen.getByRole('form', { name: 'Changer le salaire' })
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer pour validation' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Changez le salaire, les heures ou une prime.')
    const salary = within(form).getByLabelText(/Salaire de base/)
    await userEvent.clear(salary)
    await userEvent.type(salary, '80 000')
    // La prime déjà au contrat est repliée ; une seconde, laissée ouverte et vide, bloque l'envoi.
    expect(within(form).getByRole('listitem')).toHaveTextContent(/10\s000 FCFA par mois/)
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter une prime' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer pour validation' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Chaque prime a un nom et un montant.')
    await userEvent.click(within(form).getByRole('button', { name: 'Retirer la prime 2' }))
    await userEvent.selectOptions(within(form).getByLabelText('À partir du'), '2027-01-01')
    await userEvent.type(within(form).getByLabelText('Motif'), 'Ancienneté')
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer pour validation' }))
    await waitFor(() => expect(service.proposeChange).toHaveBeenCalledWith({
      contractId: 'c1', values: { base_salary: 80000, weekly_hours: '40', allowances: [{ allowance_type_id: 'a1', amount: 10000 }] }, date: '2027-01-01', reason: 'Ancienneté',
    }, expect.anything()))
  })

  it('ajoute une prime au contrat, repliée puis envoyée', async () => {
    service.listAllowanceTypes.mockResolvedValue([{ ...STAMP, id: 'a1', name: 'Transport', is_active: true }, { ...STAMP, id: 'a2', name: 'Logement', is_active: true }])
    renderAs(RH, '/personnel/dossiers/e1')
    await userEvent.click(await screen.findByRole('button', { name: 'Changer le salaire ou les primes' }))
    const form = within(screen.getByRole('form', { name: 'Changer le salaire' }))
    await userEvent.click(form.getByRole('button', { name: 'Ajouter une prime' }))
    await userEvent.selectOptions(form.getByLabelText('Prime'), 'a2')
    await userEvent.type(form.getByLabelText('Montant par mois (FCFA)'), '5000{Enter}')
    expect(form.getAllByRole('listitem')[1]).toHaveTextContent(/Logement.*5\s000 FCFA par mois/)
    await userEvent.selectOptions(form.getByLabelText('À partir du'), '2027-01-01')
    await userEvent.type(form.getByLabelText('Motif'), 'Logement')
    await userEvent.click(form.getByRole('button', { name: 'Envoyer pour validation' }))
    await waitFor(() => expect(service.proposeChange).toHaveBeenCalled())
    expect(service.proposeChange.mock.calls[0][0].values).toMatchObject({ allowances: [{ allowance_type_id: 'a1', amount: 10000 }, { allowance_type_id: 'a2', amount: 5000 }] })
  })

  it('ne propose que des vacations à un prestataire', async () => {
    service.getStaffRow.mockResolvedValue(row({ pay_profile: 'PROVIDER', contract_id: null, contract_type: null }))
    service.listContracts.mockResolvedValue([contract({ contract_type: 'FIXED_TERM', end_date: '2026-11-30' })])
    renderAs(RH, '/personnel/dossiers/e1')
    expect(await screen.findByText('Prestataire')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Proposer un nouveau contrat' }))
    // L'ancien salaire du mois ne devient pas le prix d'une vacation.
    expect(screen.getByLabelText(/Montant d’une vacation/)).toHaveValue('')
    const type = within(screen.getByRole('form', { name: 'Nouveau contrat' })).getByLabelText('Type de contrat')
    expect(type).toHaveValue('SESSIONAL')
    expect(within(type).getAllByRole('option').map((o) => o.textContent)).not.toContain('CDI')
  })

  it('une proposition en attente se retire, et bloque les autres', async () => {
    service.listContracts.mockResolvedValue([contract({ terms: [term(), term({ id: 't2', term_number: 2, status: 'TO_VALIDATE' })] })])
    renderAs(RH, '/personnel/dossiers/e1')
    await userEvent.click(await screen.findByRole('button', { name: 'Retirer la proposition' }))
    expect(service.withdrawTerm).toHaveBeenCalledWith('t2', expect.anything())
    expect(screen.queryByRole('button', { name: /Proposer un/ })).not.toBeInTheDocument()
  })

  it('ne propose le retour qu’après le départ, et corrige la date d’embauche', async () => {
    const leaving = { departure_date: '2027-01-31' }
    service.getStaffRow.mockResolvedValue(row(leaving))
    service.getEmployee.mockResolvedValue(employee({ ...leaving, departure_reason: 'RESIGNATION' }))
    renderAs(RH, '/personnel/dossiers/e1')
    expect(await screen.findByRole('button', { name: 'Annuler le départ' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retour' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Corriger la date d’embauche' }))
    const form = screen.getByRole('form', { name: 'Corriger la date d’embauche' })
    const date = within(form).getByLabelText('Date d’embauche')
    await userEvent.clear(date)
    await userEvent.type(date, '2015-05-04')
    await userEvent.type(within(form).getByLabelText('Pourquoi'), 'Mal saisie')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.correctHireDate).toHaveBeenCalledWith({ id: 'e1', date: '2015-05-04', reason: 'Mal saisie', updatedAt: STAMP.updated_at }, expect.anything()))
  })

  it('note un départ avec la version lue', async () => {
    renderAs(RH, '/personnel/dossiers/e1')
    await userEvent.click(await screen.findByRole('button', { name: 'Noter un départ' }))
    const form = screen.getByRole('form', { name: 'Noter un départ' })
    await userEvent.type(within(form).getByLabelText('Dernier jour de travail'), '2026-12-31')
    await userEvent.selectOptions(within(form).getByLabelText('Raison'), 'RESIGNATION')
    await userEvent.click(within(form).getByRole('button', { name: 'Noter le départ' }))
    await waitFor(() => expect(service.recordDeparture).toHaveBeenCalledWith({ id: 'e1', date: '2026-12-31', reason: 'RESIGNATION', note: '', updatedAt: STAMP.updated_at }, expect.anything()))
  })

  it('le directeur financier voit les contrats, pas l’identité', async () => {
    renderAs(FINANCES, '/personnel/dossiers/e1')
    expect(await screen.findByText(/CDI depuis le/)).toBeInTheDocument()
    expect(screen.queryByText('Identité et coordonnées')).not.toBeInTheDocument()
    expect(service.getEmployee).not.toHaveBeenCalled()
    expect(service.listHistory).not.toHaveBeenCalled()
  })
})

describe('contrats à valider', () => {
  it('la directrice accepte, ou refuse avec un motif', async () => {
    service.listProposals.mockResolvedValue([proposal()])
    renderAs(DIRECTRICE, '/personnel/contrats')
    expect(await screen.findByText(/moins que le minimum légal/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Refuser la proposition/ }))
    const form = screen.getByRole('form', { name: 'Refuser la proposition' })
    await userEvent.type(within(form).getByLabelText('Motif du refus'), 'Trop bas')
    await userEvent.click(within(form).getByRole('button', { name: 'Refuser' }))
    await waitFor(() => expect(service.decideTerm).toHaveBeenCalledWith({ termId: 't2', accept: false, reason: 'Trop bas' }, expect.anything()))
  })

  it('garde le message quand un collègue a déjà répondu', async () => {
    service.listProposals.mockResolvedValueOnce([proposal()]).mockResolvedValue([])
    service.decideTerm.mockRejectedValue(new ServiceError('Cette proposition a déjà sa réponse.', '22023'))
    renderAs(FINANCES, '/personnel/contrats')
    await userEvent.click(await screen.findByRole('button', { name: /Accepter la proposition/ }))
    expect(await screen.findByText('Aucune proposition n’attend de réponse.')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Cette proposition a déjà sa réponse.')
  })

  it('la directrice annule un contrat accepté par erreur', async () => {
    renderAs(DIRECTRICE, '/personnel/dossiers/e1')
    await userEvent.click(await screen.findByRole('button', { name: /annuler ce contrat/ }))
    const form = screen.getByRole('form', { name: 'Annuler ce qui a été accepté' })
    await userEvent.type(within(form).getByLabelText('Pourquoi'), 'Un zéro de trop')
    await userEvent.click(within(form).getByRole('button', { name: 'Annuler' }))
    await waitFor(() => expect(service.cancelTerm).toHaveBeenCalledWith({ termId: 't1', reason: 'Un zéro de trop' }, expect.anything()))
  })

  it('un contrat qui s’arrêtera plus tard est encore en cours', async () => {
    service.listContracts.mockResolvedValue([contract({ status: 'ENDED', ended_on: '2026-12-31', end_reason: 'Départ de l’agent' })])
    renderAs(RH, '/personnel/dossiers/e1')
    expect(await screen.findByText('En cours')).toBeInTheDocument()
    expect(screen.getByText(/S’arrêtera le 31\/12\/2026/)).toBeInTheDocument()
  })

  it('personne ne répond pour son propre contrat', async () => {
    service.listProposals.mockResolvedValue([proposal({ is_mine: true })])
    renderAs(DIRECTRICE, '/personnel/contrats')
    expect(await screen.findByText(/votre propre contrat/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Accepter/ })).not.toBeInTheDocument()
  })
})

describe('à faire et réglages', () => {
  it('met le plus pressé en tête', async () => {
    const base = { employee_id: 'e1', employee_number: 'MAT-1', detail: null, due_date: null }
    service.listAlerts.mockResolvedValue([{ ...base, code: 'CNSS_MISSING', employee_name: 'Awa' }, { ...base, code: 'NO_CONTRACT', employee_name: 'Prosper' }])
    renderAs(RH, '/personnel/alertes')
    const items = within(await screen.findByRole('list', { name: 'À faire' })).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Prosper')
    expect(items[1]).toHaveTextContent('Pas de numéro CNSS')
  })

  it('ajoute un poste', async () => {
    renderAs(RH, '/personnel/reglages')
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un poste' }))
    await userEvent.type(screen.getByLabelText('Nom du poste'), 'Kinésithérapeute')
    await userEvent.selectOptions(screen.getByLabelText('Catégorie'), 'SUPERVISOR')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.savePosition).toHaveBeenCalledWith({ id: null, name: 'Kinésithérapeute', category: 'SUPERVISOR', requiresLicense: false, isActive: true, updatedAt: null }, expect.anything()))
  })
})
