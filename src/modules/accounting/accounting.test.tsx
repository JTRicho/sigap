import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as assetService from '@/modules/assets/services/assetService'
import { checkText, endedQuarters, openDate, shownRows, usageLabel, yearBounds } from './components/accountingDisplay'
import { checkEntry, emptyLine, findAccount, invoiceAccounts, linesFromTemplate, missing } from './components/entryChecks'
import { buildFullLedger } from './services/fullLedger'
import * as accountingService from './services/accountingService'
import type { AccountRow, BalanceRow, Entry, IncomeRow, JournalLine, PeriodRow, SettingsRow, SheetRow, YearRow, Template, ToPost } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/accountingService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/accountingService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('@/modules/assets/services/assetService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/assets/services/assetService')>()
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
  service.listReopenings.mockResolvedValue([])
  service.listYears.mockResolvedValue([])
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

  it('propose le premier passage quand seuls des amortissements sont à passer', async () => {
    service.hasAutomaticEntries.mockResolvedValue(false)
    vi.mocked(assetService).listRegister.mockResolvedValue([{ status: 'ACTIVE', method: 'LINEAR', in_service_date: '2026-03-15', net_value: 100 }] as never)
    loginAs({ ...COMPTABLE, permissions: [...COMPTABLE.permissions, 'asset.view'] })
    renderAt('/comptabilite/a-comptabiliser')
    expect(await screen.findByRole('button', { name: 'Lancer le premier passage' })).toBeInTheDocument()
    expect(screen.queryByText(/Rien n’attend/)).not.toBeInTheDocument()
  })

  it('partage une facture entre deux comptes et refuse un reste', async () => {
    service.listToPost.mockResolvedValue([toPost({ suggested_account_id: 'a6051' })])
    service.postSupplierInvoice.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt('/comptabilite/a-comptabiliser')
    const form = await screen.findByRole('form', { name: 'Comptes de FF-1' })
    // Le compte de la dernière fois est proposé : la ligne est complète, donc repliée.
    expect(within(form).getByRole('listitem')).toHaveTextContent(/1\. 6051 Eau : 45\s000 FCFA/)
    await userEvent.click(within(form).getByRole('button', { name: 'Modifier la ligne 1' }))
    expect(within(form).getByLabelText('Compte')).toHaveValue('6051 Eau')
    await userEvent.clear(within(form).getByLabelText('Montant'))
    await userEvent.type(within(form).getByLabelText('Montant'), '30000{Enter}')
    expect(service.postSupplierInvoice).not.toHaveBeenCalled()
    await userEvent.click(within(form).getByRole('button', { name: 'Comptabiliser FF-1' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(/Il reste 15\s000 FCFA/)
    await userEvent.click(within(form).getByRole('button', { name: 'Partager sur un autre compte' }))
    expect(within(form).getByLabelText('Montant')).toHaveValue('15000')
    await userEvent.type(within(form).getByLabelText('Compte'), '622')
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
    await userEvent.type(await screen.findByLabelText('Débit'), '500')
    await userEvent.selectOptions(screen.getByLabelText('Partir d’un modèle'), 'Loyer')
    expect(screen.getByRole('alert')).toHaveTextContent(/déjà saisi des montants/)
    expect(screen.getByLabelText('Débit')).toHaveValue('500')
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
    const lines = await screen.findByRole('group', { name: 'Lignes à saisir' })
    expect(within(lines).getAllByRole('listitem')[0]).toHaveTextContent(/débit 150\s000 FCFA/)
    await userEvent.click(screen.getByRole('button', { name: 'Équilibrer' }))
    expect(screen.getByLabelText('Crédit')).toHaveValue('150000')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer à la validation' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/numéro de la pièce/)
    await userEvent.type(screen.getByLabelText('Numéro de pièce'), 'R-12')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer à la validation' }))
    await waitFor(() => expect(router.state.location.pathname).toMatch(/ecritures\/0000/))
    expect(service.recordEntry.mock.calls[0][0]).toMatchObject({
      facilityId: 'f1', journalCode: 'BQ', reference: 'R-12', lines: [{ accountId: 'a622', debit: 150000, credit: 0 }, { accountId: 'a5211', debit: 0, credit: 150000 }],
    })
  })

  it('« Équilibrer » ouvre la ligne qu’il ajoute, et un modèle remplace les lignes', async () => {
    loginAs(COMPTABLE)
    renderAt('/comptabilite/ecritures/nouvelle')
    await userEvent.selectOptions(await screen.findByLabelText('Partir d’un modèle'), 'Loyer')
    const items = screen.getByRole('group', { name: 'Lignes à saisir' })
    // La première ligne du modèle a son montant : la seconde s'ouvre.
    await userEvent.type(within(within(items).getByRole('group', { name: 'Ligne 2' })).getByLabelText('Crédit'), '100000{Enter}')
    expect(within(items).queryByRole('group')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Équilibrer' }))
    expect(within(within(items).getByRole('group', { name: 'Ligne 3' })).getByLabelText('Crédit')).toHaveValue('50000')
    expect(screen.getByText(/Écriture équilibrée/)).toBeInTheDocument()
  })

  it('modifie un modèle : ajoute une ligne repliée puis enregistre', async () => {
    loginAs(COMPTABLE)
    service.saveTemplate.mockResolvedValue(undefined as never)
    renderAt('/comptabilite/modeles')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier « Loyer »' }))
    const items = screen.getByRole('group', { name: 'Lignes du modèle' })
    expect(within(items).getAllByRole('listitem')[1]).toHaveTextContent(/crédit, montant à saisir chaque fois/)
    // Deux lignes au moins : aucune ne se retire.
    expect(within(items).queryByRole('button', { name: /Retirer/ })).not.toBeInTheDocument()
    await userEvent.click(within(items).getByRole('button', { name: 'Ajouter une ligne' }))
    const third = within(within(items).getByRole('group', { name: 'Ligne 3' }))
    await userEvent.type(third.getByLabelText('Montant habituel'), '2000{Enter}')
    expect(within(items).getByRole('alert')).toHaveTextContent('Choisissez un compte de la liste.')
    // Entrée dans le compte sert à choisir dans la liste : elle ne valide pas la ligne.
    await userEvent.type(third.getByLabelText('Compte'), '622{Enter}')
    expect(within(items).getByRole('group', { name: 'Ligne 3' })).toBeInTheDocument()
    await userEvent.type(third.getByLabelText('Montant habituel'), '{Enter}')
    expect(within(items).queryByRole('group', { name: 'Ligne 3' })).not.toBeInTheDocument()
    expect(service.saveTemplate).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le modèle' }))
    expect(service.saveTemplate.mock.calls[0][0]).toMatchObject({ id: 't1', name: 'Loyer', lines: [
      { accountId: 'a622', side: 'DEBIT', amount: 150000 }, { accountId: 'a5211', side: 'CREDIT', amount: null }, { accountId: 'a622', side: 'DEBIT', amount: 2000 },
    ] })
  })

  it('demande le tiers et le cherche', async () => {
    service.searchParties.mockResolvedValue([{ id: 'pers1', name: 'Bella' }])
    loginAs(COMPTABLE)
    renderAt('/comptabilite/ecritures/nouvelle')
    await userEvent.type(await screen.findByLabelText('Compte'), '422')
    await userEvent.click(screen.getByLabelText('Membre du personnel'))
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

function sheetRow(side: SheetRow['side'], code: string, label: string, net: number, over: Partial<SheetRow> = {}): SheetRow {
  return { side, code, label, is_total: false, gross: net, reduction: 0, net, previous_net: null, ...over }
}
function income(code: string, amount: number, over: Partial<IncomeRow> = {}): IncomeRow {
  return { code, label: `Poste ${code}`, is_total: code.startsWith('X'), amount, previous_amount: null, ...over }
}
/** L'année 2025, terminée, avec ses douze mois. */
const PAST = Array.from({ length: 12 }, (_, i): PeriodRow => {
  const mm = String(i + 1).padStart(2, '0')
  return { ...month(i + 1), id: `q${i + 1}`, fiscal_year_id: 'y25', start_date: `2025-${mm}-01`, end_date: `2025-${mm}-${new Date(2025, i + 1, 0).getDate()}`, status: 'CLOSED', closed_at: '2026-02-01T09:00:00Z', locked_at: null } as PeriodRow
})
const YEAR_2025 = { id: 'y25', code: '2025', start_date: '2025-01-01', end_date: '2025-12-31', status: 'OPEN', closed_at: null } as YearRow

describe('états', () => {
  it('le bilan cache les lignes vides, montre les totaux et dit le résultat', async () => {
    service.getBalanceSheet.mockResolvedValue([
      sheetRow('ASSETS', 'AJ', 'Terrains', 0), sheetRow('ASSETS', 'BS', 'Banques', 700), sheetRow('ASSETS', 'BZ', 'Total général', 700, { is_total: true }),
      sheetRow('LIABILITIES', 'PRIOR', 'Résultat des années précédentes', 0), sheetRow('LIABILITIES', 'CJ', 'Résultat net', 700), sheetRow('LIABILITIES', 'DZ', 'Total général', 700, { is_total: true }),
    ])
    loginAs(AUDITEUR)
    renderAt('/comptabilite/etats')
    const assets = await screen.findByRole('table', { name: /^Actif/ })
    expect(within(assets).queryByText('Terrains')).not.toBeInTheDocument()
    expect(within(assets).getByText('Total général')).toBeInTheDocument()
    expect(screen.getByText('de bénéfice', { exact: false })).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Montrer aussi les lignes vides'))
    expect(screen.getByText('Terrains')).toBeInTheDocument()
    expect(screen.queryByText('Résultat des années précédentes')).not.toBeInTheDocument()
    expect(screen.queryByText(/ne sont pas égaux/)).not.toBeInTheDocument()
  })

  it('un bilan déséquilibré se signale', async () => {
    service.getBalanceSheet.mockResolvedValue([sheetRow('ASSETS', 'BZ', 'Total général', 700, { is_total: true }), sheetRow('LIABILITIES', 'DZ', 'Total général', 600, { is_total: true })])
    loginAs(AUDITEUR)
    renderAt('/comptabilite/etats/bilan')
    expect(await screen.findByText(/ne sont pas égaux/)).toBeInTheDocument()
  })

  it('le compte de résultat part du début de l’année et annonce une perte', async () => {
    service.getIncomeStatement.mockResolvedValue([income('TC', 500), income('RE', -800), income('XI', -300)])
    loginAs(AUDITEUR)
    renderAt('/comptabilite/etats/resultat')
    expect(await screen.findByText(/^Perte/)).toHaveTextContent('300 FCFA')
    expect(service.getIncomeStatement).toHaveBeenCalledWith({ from: '2026-01-01', to: '2026-12-24' })
    expect(screen.queryByText('Même période, un an plus tôt')).not.toBeInTheDocument()
  })

  it('créances et dettes se séparent, chacune en positif', async () => {
    const row = { account_number: '4011', up_to_60: 0, up_to_90: 0, oldest_date: '2026-09-01', from_opening: false }
    service.getAging.mockResolvedValue([
      { ...row, auxiliary_id: 's1', auxiliary_name: 'Papeterie Démo', balance: -900, up_to_30: -200, over_90: -700 }, { ...row, auxiliary_id: 's2', auxiliary_name: 'Équipement Démo', balance: 50, up_to_30: 50, over_90: 0 },
    ])
    loginAs(AUDITEUR)
    renderAt('/comptabilite/etats/creances-dettes')
    const debts = await screen.findByRole('table', { name: 'La clinique leur doit' })
    expect(within(debts).getByRole('row', { name: /Papeterie Démo/ })).toHaveTextContent('200700900')
    expect(within(screen.getByRole('table', { name: 'Ils doivent à la clinique' })).getByText('Équipement Démo')).toBeInTheDocument()
  })

  it('le livre-journal donne les deux dates et les totaux des journaux', async () => {
    const line = { entry_id: 'e1', entry_date: '2026-12-02', posted_at: '2026-12-05T10:00:00Z', journal_code: 'BQ', entry_number: 'BQ-2026-000001', document_date: '2026-12-02', document_reference: 'R-1', description: 'Loyer', auxiliary_name: null, is_closing: false }
    service.getJournalLines.mockResolvedValue([
      { ...line, line_number: 1, account_number: '622', account_name: 'Locations', debit: 900, credit: 0 }, { ...line, line_number: 2, account_number: '5211', account_name: 'Banque', debit: 0, credit: 900 },
    ])
    service.getJournalTotals.mockResolvedValue([{ month: '2026-12-01', journal_code: 'BQ', journal_name: 'Banque', entries: 1, debit: 900, credit: 900 }])
    loginAs(AUDITEUR)
    renderAt('/comptabilite/etats/journal')
    expect(await screen.findAllByRole('link', { name: 'BQ-2026-000001' })).toHaveLength(1)
    expect(screen.getByText(/validée le/)).toBeInTheDocument()
    expect(within(await screen.findByRole('table', { name: 'Totaux des journaux' })).getByText('décembre 2026')).toBeInTheDocument()
  })

  it('grand livre complet : ouverture, solde suivi, sans l’écriture de clôture ni les soldes de départ', () => {
    const line = (over: Partial<JournalLine>) => ({ account_number: '5211', journal_code: 'BQ', debit: 0, credit: 0, is_closing: false, ...over }) as JournalLine
    const balance = [{ account_id: 'a1', account_number: '5211', account_name: 'Banque', opening_debit: 100, opening_credit: 0 }] as BalanceRow[]
    const rows = buildFullLedger(balance, [line({ journal_code: 'AN', debit: 100 }), line({ credit: 30 }), line({ debit: 5 }), line({ is_closing: true, credit: 75 })], '2026-01-01')
    expect(rows.map((r) => r.balance)).toEqual([100, 70, 75])
    // Un compte dont la seule écriture est annulée n'est pas dans la balance, mais reste dans le grand livre.
    const cancelled = buildFullLedger(balance, [line({ account_number: '622', debit: 9 }), line({ account_number: '622', debit: -9 })], '2026-01-01')
    expect(cancelled.map((r) => [r.account_number, r.balance])).toEqual([['5211', 100], ['622', 0], ['622', 9], ['622', 0]])
  })

  it('un poste vide se cache, un total reste', () => {
    const rows = [income('TA', 0), income('XB', 0), income('TC', 5)]
    expect(shownRows(rows, (r) => [r.amount], false).map((r) => r.code)).toEqual(['XB', 'TC'])
  })
})

describe('trimestres et années', () => {
  it('donne l’état et la date limite de chaque trimestre terminé', () => {
    const locked = PAST.map((p, i) => (i < 3 ? { ...p, locked_at: '2025-05-01T09:00:00Z' } : i > 8 ? { ...p, status: 'OPEN' } : p)) as PeriodRow[]
    expect(endedQuarters(locked, 'y25', '2026-12-24').map((q) => [q.state, q.deadline])).toEqual([
      ['LOCKED', '2025-06-30'], ['READY', '2025-09-30'], ['READY', '2025-12-31'], ['WITH_YEAR', '2026-03-31'],
    ])
    expect(endedQuarters(PAST, 'y25', '2026-12-24', true)[0].state).toBe('PREVIOUS_YEAR')
    expect(endedQuarters(PAST, 'y25', '2025-06-30').map((q) => q.number)).toEqual([1])
  })

  it('arrêter un trimestre demande une confirmation', async () => {
    service.listPeriods.mockResolvedValue(PAST)
    service.listYears.mockResolvedValue([YEAR_2025])
    service.lockQuarter.mockResolvedValue()
    loginAs(FINANCES)
    renderAt('/comptabilite/mois')
    await userEvent.click(await screen.findByRole('button', { name: 'Arrêter le 1er trimestre 2025' }))
    expect(service.lockQuarter).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Arrêter définitivement' }))
    expect(service.lockQuarter.mock.calls[0][0]).toEqual({ yearId: 'y25', quarter: 1 })
  })

  it('la clôture de l’année envoie le résultat affiché, après confirmation', async () => {
    // Départ en juillet : le résultat se lit quand même depuis le 1er janvier.
    service.listPeriods.mockResolvedValue(PAST.slice(6))
    service.listYears.mockResolvedValue([YEAR_2025])
    service.checkYear.mockResolvedValue([{ code: 'NO_INCOME_TAX', is_blocking: false, items: 1, detail: null }])
    service.getIncomeStatement.mockResolvedValue([income('XI', -4000)])
    service.closeYear.mockResolvedValue()
    loginAs(FINANCES)
    renderAt('/comptabilite/mois')
    await userEvent.click(await screen.findByRole('button', { name: 'Clôturer l’année 2025…' }))
    const button = await screen.findByRole('button', { name: 'Clôturer l’année 2025' })
    expect(screen.getByText(/Aucun impôt sur le résultat/)).toBeInTheDocument()
    expect(button).toBeDisabled()
    await userEvent.click(screen.getByLabelText(/L’expert-comptable a relu/))
    await userEvent.click(button)
    expect(service.closeYear.mock.calls[0][0]).toEqual({ yearId: 'y25', expectedResult: -4000 })
    expect(service.getIncomeStatement).toHaveBeenCalledWith({ from: '2025-01-01', to: '2025-12-31' })
  })

  it('un mois ouvert bloque la clôture de l’année', async () => {
    service.listPeriods.mockResolvedValue(PAST)
    service.listYears.mockResolvedValue([YEAR_2025])
    service.checkYear.mockResolvedValue([{ code: 'MONTHS_OPEN', is_blocking: true, items: 2, detail: null }])
    service.getIncomeStatement.mockResolvedValue([income('XI', 10)])
    loginAs(FINANCES)
    renderAt('/comptabilite/mois')
    await userEvent.click(await screen.findByRole('button', { name: 'Clôturer l’année 2025…' }))
    expect(await screen.findByText(/2 mois de cet exercice sont encore ouverts/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clôturer l’année 2025' })).not.toBeInTheDocument()
  })

  it('sans le droit de clôturer, aucun bouton ; les réouvertures se lisent toutes', async () => {
    service.listPeriods.mockResolvedValue(PAST)
    service.listYears.mockResolvedValue([YEAR_2025])
    service.listReopenings.mockResolvedValue(['Facture oubliée', 'Erreur de date'].map((reason, i) => ({
      id: `r${i}`, accounting_period_id: 'q3', reason, reopened_at: '2025-05-02T09:00:00Z', reopened_by_name: 'Paul',
    })) as never)
    loginAs(COMPTABLE)
    renderAt('/comptabilite/mois')
    expect(await screen.findByText(/Facture oubliée/)).toBeInTheDocument()
    expect(screen.getByText(/Erreur de date/)).toBeInTheDocument()
    expect(await screen.findByText('1er trimestre 2025')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Arrêter|Clôturer|Rouvrir/ })).not.toBeInTheDocument()
  })
})
