import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { checkText, openDate, usageLabel, yearBounds } from './components/accountingDisplay'
import { checkEntry, emptyLine, findAccount, invoiceAccounts, linesFromTemplate, missing } from './components/entryChecks'
import * as accountingService from './services/accountingService'
import type { AccountRow, Entry, PeriodRow, SettingsRow, Template, ToPost } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/accountingService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/accountingService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('@/core/format/dates', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/format/dates')>()
  return { ...original, todayIso: () => '2026-12-24' }
})

const service = vi.mocked(accountingService)
const auth = vi.mocked(authService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const COMPTABLE: UserContext = { ...BASE, userId: 'u-cpt', displayName: 'Marc', permissions: ['accounting.view', 'accounting.record', 'accounting.manage_accounts'] }
const FINANCES: UserContext = { ...BASE, userId: 'u-fin', displayName: 'Paul', permissions: ['accounting.view', 'accounting.validate', 'accounting.close'] }
const AUDITEUR: UserContext = { ...BASE, userId: 'u-aud', displayName: 'Aline', permissions: ['accounting.view'] }

function account(number: string, name: string, over: Partial<AccountRow> = {}): AccountRow {
  return { id: `a${number}`, account_number: number, account_name: name, account_class: Number(number[0]), allows_posting: true, is_active: true, auxiliary_type: null, updated_at: 'v1', ...over } as AccountRow
}
const ACCOUNTS = [
  account('41', 'Clients', { allows_posting: false }), account('422', 'Personnel, rémunérations dues', { auxiliary_type: 'STAFF' }), account('5211', 'Banque principale'),
  account('5711', 'Caisse'), account('603', 'Variations de stocks'), account('6051', 'Eau'), account('622', 'Locations'), account('661', 'Rémunérations'),
]
const SETTINGS = { start_date: '2026-01-01', tax_regime: null, recover_vat: false, account_number_length: null, reference_min_length: 1, description_min_length: 1 } as SettingsRow

function month(n: number, over: Partial<PeriodRow> = {}): PeriodRow {
  const mm = String(n).padStart(2, '0')
  return { id: `p${n}`, fiscal_year_id: 'y26', start_date: `2026-${mm}-01`, end_date: `2026-${mm}-${new Date(2026, n, 0).getDate()}`, status: 'OPEN', closed_at: null, reopened_at: null, reopen_reason: null, ...over } as PeriodRow
}
const PERIODS = [month(10, { status: 'CLOSED', closed_at: '2026-11-05T09:00:00Z' }), month(11), month(12)]
const JOURNALS = [
  { id: 'jb', code: 'BQ', name: 'Banque', accepts_manual: true }, { id: 'jo', code: 'OD', name: 'Opérations diverses', accepts_manual: true }, { id: 'jv', code: 'VE', name: 'Ventes', accepts_manual: false },
]
const LOYER = {
  id: 't1', name: 'Loyer', journal_code: 'BQ', description: 'Loyer du mois', is_active: true, updated_at: 'v1',
  lines: [{ line_number: 1, account_id: 'a622', side: 'DEBIT', amount: 150000, description: null }, { line_number: 2, account_id: 'a5211', side: 'CREDIT', amount: null, description: null }],
} as unknown as Template

function toPost(over: Partial<ToPost> = {}): ToPost {
  return {
    source_type: 'SUPPLIER_INVOICE', source_id: 'ff1', source_event: 'POST', operation_date: '2026-12-20', reference: 'FF-1', party: 'Papeterie Démo', amount: 45000, cost_amount: 45000,
    reason: 'CHOOSE_ACCOUNT', message: null, suggested_account_id: null, detail: 'Papier', ...over,
  }
}

function entry(over: Partial<Entry> = {}): Entry {
  return {
    id: '00000000-0000-4000-8000-00000000000a', status: 'TO_VALIDATE', origin: 'MANUAL', entry_number: null, entry_date: '2026-12-20', document_date: '2026-12-20', document_reference: 'R-12',
    description: 'Loyer de décembre', journal_code: 'BQ', journal_name: 'Banque', recorded_by: 'u-cpt', recorded_by_name: 'Marc', created_at: '2026-12-20T10:00:00Z', posted_at: null, posted_by_name: null,
    decided_at: null, decided_by_name: null, decision_note: null, reversal_of_entry_id: null, reversed_by_entry_id: null, source_type: null, source_event: null,
    lines: [
      { line_number: 1, account_id: 'a622', account_number: '622', account_name: 'Locations', auxiliary_id: null, auxiliary_name: null, description: null, debit: 150000, credit: 0 },
      { line_number: 2, account_id: 'a5211', account_number: '5211', account_name: 'Banque principale', auxiliary_id: null, auxiliary_name: null, description: null, debit: 0, credit: 150000 },
    ], ...over,
  } as Entry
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
  vi.resetAllMocks()
  service.getSettings.mockResolvedValue(SETTINGS)
  service.listPeriods.mockResolvedValue(PERIODS)
  service.listAccounts.mockResolvedValue(ACCOUNTS)
  service.listJournals.mockResolvedValue(JOURNALS)
  service.listTemplates.mockResolvedValue([LOYER])
  service.listToPost.mockResolvedValue([])
  service.listOpeningDocuments.mockResolvedValue([])
  service.hasAutomaticEntries.mockResolvedValue(true)
  service.countToValidate.mockResolvedValue(0)
  service.listEntries.mockResolvedValue([])
})

describe('contrôles de saisie', () => {
  const draft = {
    journalCode: 'OD', documentDate: '2026-12-20', reference: 'R1', description: 'Eau',
    lines: [emptyLine({ account: '6051 Eau', debit: '1 000' }), emptyLine({ account: '5211', credit: '1000' }), emptyLine()],
  }
  it('accepte une écriture équilibrée et ignore une ligne vide', () => {
    expect(checkEntry(draft, ACCOUNTS, SETTINGS, '2026-12-24')).toBeNull()
  })
  it.each([
    [{ journalCode: '' }, /journal/], [{ documentDate: '2026-12-25' }, /au plus tard/], [{ documentDate: '2025-12-31' }, /soldes de départ/], [{ reference: ' ' }, /numéro de la pièce/],
    [{ lines: [draft.lines[0], emptyLine({ account: '5211', credit: '900' })] }, /pas équilibrée/], [{ lines: [draft.lines[0], emptyLine({ account: '422', credit: '1000' })] }, /Ligne 2 : choisissez le tiers/],
    [{ lines: [draft.lines[0], emptyLine({ account: '41', credit: '1000' })] }, /ne reçoit pas/], [{ lines: [draft.lines[0], emptyLine({ account: 'eau', credit: '1000' })] }, /compte de la liste/],
    [{ lines: [emptyLine({ account: '6051', debit: '5,5' }), draft.lines[1]] }, /FCFA entiers/], [{ lines: [emptyLine({ account: '6051', debit: '5', credit: '5' }), draft.lines[1]] }, /pas les deux/],
  ])('refuse %o', (over, expected) => {
    expect(checkEntry({ ...draft, ...over }, ACCOUNTS, SETTINGS, '2026-12-24')).toMatch(expected)
  })
  it('applique les longueurs réglées', () => {
    expect(checkEntry(draft, ACCOUNTS, { ...SETTINGS, reference_min_length: 4 }, '2026-12-24')).toMatch(/au moins 4/)
    expect(checkEntry(draft, ACCOUNTS, { ...SETTINGS, description_min_length: 5 }, '2026-12-24')).toMatch(/au moins 5/)
  })
  it('retrouve un compte par son numéro exact', () => {
    expect(findAccount('6051 Eau', ACCOUNTS)?.id).toBe('a6051')
    expect(findAccount('605', ACCOUNTS)).toBeNull()
  })
  it('dit de quel côté il manque', () => {
    expect(missing([emptyLine({ debit: '500' })])).toEqual({ side: 'credit', amount: 500 })
  })
  it('laisse vide un compte de modèle désactivé depuis', () => {
    const [first, second] = linesFromTemplate(LOYER, ACCOUNTS.map((a) => (a.id === 'a622' ? { ...a, is_active: false } : a)))
    expect([first.account, first.debit, second.account]).toEqual(['', '150000', '5211 Banque principale'])
  })
  it('ne propose pour une facture que les comptes permis', () => {
    expect(invoiceAccounts(ACCOUNTS, false).map((a) => a.account_number)).toEqual(['6051', '622', '661'])
  })
})

describe('mois et textes', () => {
  it('reporte une pièce d’un mois clos au premier jour ouvert', () => {
    expect(openDate(PERIODS, '2026-10-15')).toBe('2026-11-01')
    expect(openDate(PERIODS, '2026-12-15')).toBe('2026-12-15')
    expect(openDate(PERIODS, '2027-01-02')).toBeNull()
  })
  it('donne les bornes de l’exercice', () => {
    expect(yearBounds(PERIODS, '2026-12-24')).toEqual({ from: '2026-10-01', to: '2026-12-31' })
  })
  it('nomme les usages et les contrôles', () => {
    expect(usageLabel({ code: 'REVENUE_LABORATORY', method_name: null })).toBe('Recettes : laboratoire')
    expect(usageLabel({ code: 'PAYMENT_MTN', method_name: 'MTN' })).toBe('Encaissements par MTN')
    expect(checkText({ code: 'TO_POST', is_blocking: true, items: 3, detail: 'FF-1' })).toBe('3 documents attendent d’être comptabilisés, dont FF-1.')
  })
})

describe('à comptabiliser', () => {
  it('laisse réessayer quand tout est en erreur', async () => {
    service.hasAutomaticEntries.mockResolvedValue(false)
    service.listToPost.mockResolvedValue([toPost({ reason: 'ERROR', message: 'Compte désactivé.' })])
    loginAs(COMPTABLE)
    renderAt('/comptabilite/a-comptabiliser')
    expect(await screen.findByRole('button', { name: 'Réessayer les documents en erreur' })).toBeInTheDocument()
  })

  it('explique le premier passage, puis dit ce qui est passé', async () => {
    service.hasAutomaticEntries.mockResolvedValue(false)
    service.listToPost.mockResolvedValue([toPost({ reason: 'READY', source_type: 'INVOICE', reference: 'FAC-1' })])
    service.postPending.mockResolvedValue({ posted: 4, errors: 1 })
    loginAs(COMPTABLE)
    renderAt('/comptabilite')
    await userEvent.click(await screen.findByRole('button', { name: 'Lancer le premier passage' }))
    expect(service.postPending).toHaveBeenCalledWith('f1', expect.anything())
    expect(await screen.findByRole('status')).toHaveTextContent('4 écritures passées. 1 en erreur')
  })

  it('partage une facture entre deux comptes et refuse un reste', async () => {
    service.listToPost.mockResolvedValue([toPost({ suggested_account_id: 'a6051' })])
    service.postSupplierInvoice.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt('/comptabilite/a-comptabiliser')
    const form = await screen.findByRole('form', { name: 'Comptes de FF-1' })
    expect(within(form).getByLabelText('Compte, ligne 1')).toHaveValue('6051 Eau')
    await userEvent.clear(within(form).getByLabelText('Montant, ligne 1'))
    await userEvent.type(within(form).getByLabelText('Montant, ligne 1'), '30000')
    await userEvent.click(within(form).getByRole('button', { name: 'Comptabiliser FF-1' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(/Il reste 15\s000 FCFA/)
    await userEvent.click(within(form).getByRole('button', { name: 'Partager sur un autre compte' }))
    expect(within(form).getByLabelText('Montant, ligne 2')).toHaveValue('15000')
    await userEvent.type(within(form).getByLabelText('Compte, ligne 2'), '622')
    await userEvent.click(within(form).getByRole('button', { name: 'Comptabiliser FF-1' }))
    expect(service.postSupplierInvoice.mock.calls[0][0]).toMatchObject({ invoiceId: 'ff1', lines: [{ accountId: 'a6051', amount: 30000 }, { accountId: 'a622', amount: 15000 }] })
  })

  it('laisse la décision sur un manque au directeur financier', async () => {
    const shortage = toPost({ source_type: 'CASH_SESSION', source_id: 's1', reference: 'Clôture du 20/12/2026', party: 'Bella', amount: 500, cost_amount: null, reason: 'DECIDE_SHORTAGE', detail: null })
    service.listToPost.mockResolvedValue([shortage])
    service.decideShortage.mockResolvedValue()
    loginAs(FINANCES)
    renderAt('/comptabilite/a-comptabiliser')
    const form = await screen.findByRole('form', { name: /Décision sur/ })
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer la décision' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Dites qui supporte ce manque.')
    await userEvent.click(within(form).getByLabelText(/^Bella/))
    await userEvent.type(within(form).getByLabelText('Raison'), 'Reconnu')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer la décision' }))
    expect(service.decideShortage.mock.calls[0][0]).toEqual({ sessionId: 's1', chargedToCashier: true, reason: 'Reconnu' })
  })

  it('montre sans formulaire à qui lit seulement', async () => {
    service.listToPost.mockResolvedValue([toPost()])
    loginAs(AUDITEUR)
    renderAt('/comptabilite/a-comptabiliser')
    expect(await screen.findByText('FF-1')).toBeInTheDocument()
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
  })
})

describe('écritures', () => {
  it('ne perd pas les montants tapés en choisissant un modèle', async () => {
    loginAs(COMPTABLE)
    renderAt('/comptabilite/ecritures/nouvelle')
    await userEvent.type(await screen.findByLabelText('Débit, ligne 1'), '500')
    await userEvent.selectOptions(screen.getByLabelText('Partir d’un modèle'), 'Loyer')
    expect(screen.getByRole('alert')).toHaveTextContent(/déjà saisi des montants/)
    expect(screen.getByLabelText('Débit, ligne 1')).toHaveValue('500')
  })

  it('après une contre-passation, montre l’écriture qui attend la validation', async () => {
    const other = '00000000-0000-4000-8000-00000000000b'
    service.getEntry.mockImplementation(async (id) => (id === other
      ? entry({ id: other, reversal_of_entry_id: entry().id, entry_date: '2026-12-24' }) : entry({ status: 'POSTED', entry_number: 'BQ-1', posted_at: '2026-12-21T10:00:00Z' })))
    service.reverseEntry.mockResolvedValue(entry({ id: other }))
    loginAs(COMPTABLE)
    const router = renderAt(`/comptabilite/ecritures/${entry().id}`)
    await userEvent.click(await screen.findByRole('button', { name: /Contre-passer/ }))
    await userEvent.type(screen.getByLabelText('Pourquoi ?'), 'Doublon')
    await userEvent.click(screen.getByRole('button', { name: 'Contre-passer' }))
    await waitFor(() => expect(router.state.location.pathname).toContain(other))
    expect(await screen.findByText(/^Contre-passe/)).toBeInTheDocument()
    expect(screen.queryByText(/était clos/)).not.toBeInTheDocument()
  })

  it('remplit depuis un modèle, équilibre et envoie', async () => {
    service.recordEntry.mockResolvedValue(entry())
    service.getEntry.mockResolvedValue(entry())
    loginAs(COMPTABLE)
    const router = renderAt('/comptabilite/ecritures/nouvelle?modele=t1')
    expect(await screen.findByLabelText('Débit, ligne 1')).toHaveValue('150000')
    await userEvent.click(screen.getByRole('button', { name: 'Équilibrer' }))
    expect(screen.getByLabelText('Crédit, ligne 2')).toHaveValue('150000')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer à la validation' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/numéro de la pièce/)
    await userEvent.type(screen.getByLabelText('Numéro de pièce'), 'R-12')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer à la validation' }))
    await waitFor(() => expect(router.state.location.pathname).toMatch(/ecritures\/0000/))
    expect(service.recordEntry.mock.calls[0][0]).toMatchObject({
      facilityId: 'f1', journalCode: 'BQ', reference: 'R-12', lines: [{ accountId: 'a622', debit: 150000, credit: 0 }, { accountId: 'a5211', debit: 0, credit: 150000 }],
    })
  })

  it('demande le tiers et le cherche', async () => {
    service.searchParties.mockResolvedValue([{ id: 'pers1', name: 'Bella' }])
    loginAs(COMPTABLE)
    renderAt('/comptabilite/ecritures/nouvelle')
    await userEvent.type(await screen.findByLabelText('Compte, ligne 1'), '422')
    await userEvent.click(screen.getByLabelText('Membre du personnel, ligne 1'))
    await userEvent.click(await screen.findByRole('button', { name: 'Bella' }))
    expect(screen.getByRole('button', { name: /^Changer/ })).toBeInTheDocument()
  })

  it('garde la saisie si la base refuse', async () => {
    service.recordEntry.mockRejectedValue(new ServiceError('La pièce R-12 est déjà saisie.', '23505'))
    loginAs(COMPTABLE)
    renderAt('/comptabilite/ecritures/nouvelle?modele=t1')
    await userEvent.type(await screen.findByLabelText('Numéro de pièce'), 'R-12')
    await userEvent.click(screen.getByRole('button', { name: 'Équilibrer' }))
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer à la validation' }))
    expect(await screen.findByText(/R-12 est déjà saisie/)).toBeInTheDocument()
    expect(screen.getByLabelText('Numéro de pièce')).toHaveValue('R-12')
  })

  it('laisse le directeur financier valider depuis la liste, lignes visibles', async () => {
    service.listEntries.mockResolvedValue([entry()])
    service.countToValidate.mockResolvedValue(1)
    service.decideEntry.mockResolvedValue(entry())
    loginAs(FINANCES)
    renderAt('/comptabilite/ecritures')
    await userEvent.click(await screen.findByRole('button', { name: 'Valider Pièce R-12' }))
    expect(service.decideEntry.mock.calls[0][0]).toEqual({ id: entry().id, decision: 'POSTED', reason: '' })
    await userEvent.click(screen.getByLabelText('Montrer les lignes'))
    expect(screen.queryByRole('button', { name: /^Valider/ })).not.toBeInTheDocument()
  })

  it('le comptable retire sa saisie mais ne la valide pas', async () => {
    service.getEntry.mockResolvedValue(entry())
    service.cancelEntry.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt(`/comptabilite/ecritures/${entry().id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Retirer cette écriture' }))
    expect(screen.queryByRole('button', { name: /Valider/ })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Pourquoi la retirer ?'), 'Erreur')
    await userEvent.click(screen.getByRole('button', { name: 'Retirer' }))
    expect(service.cancelEntry.mock.calls[0][0]).toEqual({ id: entry().id, reason: 'Erreur' })
  })

  it('ne contre-passe pas une écriture automatique', async () => {
    service.getEntry.mockResolvedValue(entry({ origin: 'AUTO', status: 'POSTED', entry_number: 'VE-1', posted_at: '2026-12-20T10:00:00Z', source_type: 'INVOICE', source_event: 'POST' }))
    loginAs(COMPTABLE)
    renderAt(`/comptabilite/ecritures/${entry().id}`)
    expect(await screen.findByRole('heading', { name: 'VE-1' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Contre-passer/ })).not.toBeInTheDocument()
  })
})

describe('mois', () => {
  it('montre ce qui bloque et ne propose pas la clôture', async () => {
    service.checkPeriod.mockResolvedValue([{ code: 'TO_VALIDATE', is_blocking: true, items: 2, detail: 'R-12' }, { code: 'NEGATIVE_CASH', is_blocking: false, items: 1, detail: '5711' }])
    loginAs(FINANCES)
    renderAt('/comptabilite/mois')
    await userEvent.click(await screen.findByRole('button', { name: 'Clôturer…' }))
    expect(await screen.findByText(/2 écritures attendent d’être validées/)).toBeInTheDocument()
    expect(screen.getByText(/moins que rien/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clôturer novembre 2026' })).not.toBeInTheDocument()
  })

  it('après la clôture, n’ouvre pas d’elle-même la réouverture', async () => {
    service.checkPeriod.mockResolvedValue([])
    service.closePeriod.mockImplementation(async () => { service.listPeriods.mockResolvedValue([PERIODS[0], month(11, { status: 'CLOSED', closed_at: '2026-12-24T09:00:00Z' }), PERIODS[2]]) })
    loginAs(FINANCES)
    renderAt('/comptabilite/mois')
    await userEvent.click(await screen.findByRole('button', { name: 'Clôturer…' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Clôturer novembre 2026' }))
    await waitFor(() => expect(screen.getAllByText('Clos')).toHaveLength(2))
    expect(screen.queryByLabelText(/Pourquoi le rouvrir/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rouvrir…' })).toBeInTheDocument()
  })

  it('propose d’ouvrir l’exercice suivant, et le démarrage tant que rien n’existe', async () => {
    loginAs(FINANCES)
    renderAt('/comptabilite/mois')
    expect(await screen.findByRole('button', { name: 'Ouvrir l’exercice 2027' })).toBeInTheDocument()
  })

  it('avant le démarrage, le directeur financier choisit le premier mois', async () => {
    service.getSettings.mockResolvedValue(null)
    service.startAccounting.mockResolvedValue()
    loginAs(FINANCES)
    renderAt('/comptabilite/mois')
    await userEvent.selectOptions(await screen.findByLabelText('Premier mois'), 'octobre 2026')
    await userEvent.click(screen.getByRole('button', { name: 'Démarrer la comptabilité' }))
    expect(service.startAccounting.mock.calls[0][0]).toBe('2026-10-01')
  })
})

describe('balance', () => {
  it('vérifie l’égalité et mène au grand livre', async () => {
    const zero = { opening_debit: 0, opening_credit: 0 }
    service.getBalance.mockResolvedValue([
      { account_id: 'a5211', account_number: '5211', account_name: 'Banque principale', ...zero, debit: 0, credit: 900, closing_debit: 0, closing_credit: 900 },
      { account_id: 'a622', account_number: '622', account_name: 'Locations', ...zero, debit: 900, credit: 0, closing_debit: 900, closing_credit: 0 },
    ])
    loginAs(AUDITEUR)
    renderAt('/comptabilite/balance')
    expect(await screen.findByText(/La balance est équilibrée/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '622' })).toHaveAttribute('href', '/comptabilite/grand-livre?compte=622&du=2026-10-01&au=2026-12-24')
  })
})
