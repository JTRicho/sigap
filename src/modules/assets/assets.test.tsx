import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import {
  canDecideAsset, catchUp, checkDraft, draftOf, draftValues, isSmallEquipment, lifeMonths, newDraft, openingGap, previousMonthEnd, remainingMonths, share, suggestedOpening, theoretical, type AssetDraft, type DraftContext,
} from './components/assetChecks'
import { lifeText, outcomeText, placeText, planTitle, rateText } from './components/assetDisplay'
import { barcodeBars, code128, fromAzerty } from './components/barcode'
import { accumulatedEnd, byAccount, costEnd, ledgerGaps } from './components/periodReport'
import * as accountingService from '@/modules/accounting/services/accountingService'
import * as assetService from './services/assetService'
import type { Asset, AssetPlan, Category, Disposal, Inventory, InventoryLine, InventoryRow, PeriodAsset, PeriodReport, PurchaseLine, RegisterRow, ScheduleRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/accounting/services/accountingService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/accounting/services/accountingService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('./services/assetService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/assetService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('@/core/format/dates', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/format/dates')>()
  return { ...original, todayIso: () => '2026-12-24' }
})

const auth = vi.mocked(authService)
const service = vi.mocked(assetService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const COMPTABLE: UserContext = { ...BASE, userId: 'u-cpt', displayName: 'Léa', permissions: ['asset.view', 'asset.record'] }
const FINANCES: UserContext = { ...BASE, userId: 'u-fin', displayName: 'Paul', permissions: ['asset.view', 'asset.validate'] }
const AUDITEUR: UserContext = { ...BASE, userId: 'u-aud', displayName: 'Aline', permissions: ['asset.view'] }

const STAMP = { organization_id: 'o1', created_at: '2026-12-01T09:00:00Z', created_by: null, updated_at: '2026-12-01T09:00:00Z', updated_by: null }
const category = (over: Partial<Category> = {}): Category => ({
  ...STAMP, id: 'c-med', code: 'MEDICAL', name: 'Matériel médical', asset_account_id: 'a2411', depreciation_account_id: 'a2841', default_method: 'LINEAR', default_life_months: 60, is_active: true,
  asset_account_number: '2411', asset_account_name: 'Matériel médical', depreciation_account_number: '2841', depreciation_account_name: 'Amortissements', ...over,
})
const purchase = (over: Partial<PurchaseLine> = {}): PurchaseLine => ({
  entry_line_id: 'l1', entry_id: 'e1', entry_number: 'HA-1', document_date: '2026-03-10', document_reference: 'F-10', description: 'Échographe', account_id: 'a2411', account_number: '2411',
  account_name: 'Matériel médical', supplier_id: 's1', supplier_name: 'Médical Démo', is_opening: false, amount: 12000000, registered_amount: 0, remaining_amount: 12000000, ignored_reason: null,
  items: [{ description: 'Échographe portable', quantity: 1 }], ...over,
})
const TRANSPORT = purchase({ entry_line_id: 'l2', entry_id: 'e2', document_reference: 'F-11', description: 'Transport', amount: 600000, remaining_amount: 600000, items: null })
const asset = (over: Partial<Asset> = {}): Asset => ({
  ...STAMP, id: 'b1', facility_id: 'f1', asset_number: 'IMM-1', category_id: 'c-med', parent_asset_id: null, name: 'Échographe', tag: 'CSL-1', brand: null, model: null, serial_number: null, supplier_id: 's1',
  source_line_id: 'l1', asset_account_id: 'a2411', depreciation_account_id: 'a2841', acquisition_date: '2026-03-10', cost: 12600000, in_service_date: '2026-03-15', opening_date: null, opening_accumulated: 0,
  residual_value: 0, method: 'LINEAR', life_months: 60, funding: 'OWN', service_id: null, location: null, custodian: null, condition: 'WORKING', warranty_end: null, notes: null, status: 'TO_VALIDATE',
  recorded_by: 'u-cpt', recorded_at: '2026-12-01T09:00:00Z', decided_by: null, decided_at: null, decision_note: null, editors: ['u-cpt'], cancelled_by: null, cancelled_at: null, cancel_reason: null,
  submission_id: null, submission_hash: null, submission_position: null, category_name: 'Matériel médical', account_number: '2411', account_name: 'Matériel médical', supplier_name: 'Médical Démo',
  service_name: null, recorded_by_name: 'Léa', decided_by_name: null, cancelled_by_name: null,
  sources: [
    { entry_line_id: 'l1', amount: 12000000, line_amount: 12000000, account_id: 'a2411', entry_id: 'e1', entry_number: 'HA-1', document_reference: 'F-10', document_date: '2026-03-10', description: 'Échographe', is_opening: false },
    { entry_line_id: 'l2', amount: 600000, line_amount: 600000, account_id: 'a2411', entry_id: 'e2', entry_number: 'HA-2', document_reference: 'F-11', document_date: '2026-03-12', description: 'Transport', is_opening: false },
  ], ...over,
})
const row = (over: Partial<RegisterRow> = {}): RegisterRow => ({
  asset_id: 'b1', asset_number: 'IMM-1', name: 'Échographe', tag: 'CSL-1', category_name: 'Matériel médical', account_number: '2411', service_name: 'Accueil', location: null, condition: 'WORKING',
  acquisition_date: '2026-03-10', in_service_date: '2026-03-15', cost: 12600000, accumulated: 1792000, net_value: 10808000, booked_to: '2026-11-30', method: 'LINEAR', life_months: 60, status: 'ACTIVE',
  has_pending_plan: false, has_pending_disposal: false, parent_asset_number: null, supplier_name: null, recorded_by_name: 'Léa', decided_by_name: 'Paul', updated_at: STAMP.updated_at, ...over,
})
const plan = (over: Partial<AssetPlan> = {}): AssetPlan => ({
  ...STAMP, id: 'p1', facility_id: 'f1', asset_id: 'b1', plan_number: 1, method: 'LINEAR', life_months: 60, residual_value: 0, from_date: '2026-03-15', opening_accumulated: 0, depreciable_amount: 12600000,
  duration_days: 1800, reason: null, status: 'ACTIVE', recorded_by: 'u-cpt', decided_by: 'u-fin', decided_at: '2026-12-02T09:00:00Z', decision_note: null, asset_number: 'IMM-1', asset_name: 'Échographe',
  asset_in_service_date: '2026-03-15', asset_opening_date: null, asset_opening_accumulated: 0, recorded_by_name: 'Léa', decided_by_name: 'Paul', ...over,
})
const REVISION = plan({ id: 'p2', plan_number: 2, life_months: 72, from_date: null, depreciable_amount: null, reason: 'Sonde neuve', status: 'TO_VALIDATE', decided_by: null, decided_at: null, decided_by_name: null })
const YEAR: ScheduleRow = { start_date: '2026-01-01', end_date: '2026-12-31', opening_net: 12600000, depreciation: 2002000, accumulated: 2002000, closing_net: 10598000, booked: 1792000 }
const disposal = (over: Partial<Disposal> = {}): Disposal => ({
  ...STAMP, id: 'd1', facility_id: 'f1', asset_id: 'b1', disposal_number: 'SIM-1', disposal_type: 'SALE', disposal_date: '2026-12-20', price: 11000000, buyer: 'Clinique du Nord', reason: 'Remplacé', status: 'TO_VALIDATE',
  cost: null, accumulated: null, recorded_by: 'u-cpt', recorded_at: STAMP.created_at, confirmed_by: null, confirmed_at: null, ended_by: null, ended_at: null, end_reason: null,
  asset_number: 'IMM-1', asset_name: 'Échographe', recorded_by_name: 'Léa', confirmed_by_name: null, ended_by_name: null, ...over,
} as Disposal)
const line = (over: Partial<InventoryLine> = {}): InventoryLine => ({
  asset_id: 'b1', asset_number: 'IMM-1', name: 'Échographe', tag: 'CSL-1', serial_number: null, category_name: 'Matériel médical', asset_status: 'ACTIVE', cost: 12600000, net_value: 10808000, has_disposal: false,
  expected_service_id: 'v1', expected_service_name: 'Accueil', expected_location: 'Salle 1', expected_condition: 'WORKING', added: false, skipped: false, result: null, found_service_id: null, found_service_name: null, found_location: null,
  found_condition: null, note: null, counted_by_name: null, counted_at: null, ...over,
})
const LIT = line({ asset_id: 'b2', asset_number: 'IMM-2', name: 'Lit', tag: null })
const FOUND = { result: 'FOUND', found_service_id: 'v1', found_service_name: 'Accueil', found_location: 'Salle 1', found_condition: 'WORKING', counted_by_name: 'Léa' } as const
const inventory = (over: Partial<Inventory> = {}): Inventory => ({
  id: 'i1', inventory_number: 'IPH-1', count_date: '2026-12-24', status: 'OPEN', updated_at: STAMP.updated_at, service_id: null, service_name: null, opened_by_name: 'Léa', submitted_by_name: null, submitted_at: null, decided_by_name: null,
  decided_at: null, return_reason: null, cancel_reason: null, has_counted: false, counters: ['Léa'], lines: [line(), LIT], extras: [], ...over,
})
const INVENTORY_ROW: InventoryRow = { inventory_id: 'i1', inventory_number: 'IPH-1', count_date: '2026-12-24', service_name: null, status: 'OPEN', opened_by_name: 'Léa', decided_by_name: null, decided_at: null, total: 2, counted: 1, missing: 1, changed: 0, extras: 0 }
const periodAsset = (over: Partial<PeriodAsset> = {}): PeriodAsset => ({
  asset_id: 'b1', asset_number: 'IMM-1', name: 'Échographe', category_name: 'Matériel médical', account_number: '2411', account_name: 'Matériel médical', depreciation_account_number: '2841', acquisition_date: '2026-03-10',
  in_service_date: '2026-03-15', cost_start: 0, cost_in: 12600000, cost_out: 0, accumulated_start: 0, accumulated_in: 1792000, accumulated_out: 0, ...over,
})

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
  service.listPurchases.mockResolvedValue([purchase(), TRANSPORT])
  service.listCategories.mockResolvedValue([category(), category({ id: 'c-mob', code: 'FURNITURE', name: 'Mobilier', asset_account_id: 'a2444' })])
  service.listServices.mockResolvedValue([{ id: 'v1', name: 'Accueil' }])
  vi.mocked(accountingService).hasAutomaticEntries.mockResolvedValue(true)
  service.listSuppliers.mockResolvedValue([{ id: 's1', name: 'Médical Démo' }])
  service.listRegister.mockResolvedValue([row()])
  service.getRegisterRow.mockResolvedValue(row())
  service.getAsset.mockResolvedValue(asset())
  service.listAssetsByStatus.mockResolvedValue([])
  service.listRevisions.mockResolvedValue([])
  service.listPlansToValidate.mockResolvedValue([])
  service.listPlans.mockResolvedValue([])
  service.listMovements.mockResolvedValue([])
  service.getSchedule.mockResolvedValue([YEAR])
  service.listDisposals.mockResolvedValue([])
  service.listAssetDisposals.mockResolvedValue([])
  service.previewDisposal.mockResolvedValue({ cost: 12600000, accumulated: 1932000, net_value: 10668000 })
  service.getSaleReceivable.mockResolvedValue(0)
  service.listCancelledPurchases.mockResolvedValue([])
  service.listInventories.mockResolvedValue([])
  service.getLastCounts.mockResolvedValue({})
  service.getInventory.mockResolvedValue(inventory())
  vi.mocked(accountingService).listYears.mockResolvedValue([])
})

describe('contrôles', () => {
  const draft: AssetDraft = { ...newDraft(purchase(), [category()]), inServiceDate: '2026-03-15' }
  const ctx: DraftContext = { categories: [category()], available: 12000000, others: [{ id: 'l2', reference: 'F-11', available: 600000 }], today: '2026-12-24' }

  it('propose ce que dit la facture : nom, nombre, famille du compte, durée', () => {
    expect(draft).toMatchObject({ name: 'Échographe portable', categoryId: 'c-med', method: 'LINEAR', years: '5', months: '', cost: '12000000', acquisitionDate: '2026-03-10', hasOpening: false })
    expect(newDraft(purchase({ items: [{ description: 'Lit', quantity: 4 }] }), []).units).toHaveLength(4)
    // Il reste une partie de l'achat : le nombre de la facture ne vaut plus.
    expect(newDraft(purchase({ registered_amount: 1, items: [{ description: 'Lit', quantity: 4 }] }), []).units).toHaveLength(1)
    expect(newDraft(purchase({ items: [{ description: 'Câble', quantity: 2.5 }] }), []).units).toHaveLength(1)
    expect(newDraft(purchase({ is_opening: true, document_date: '2026-01-01' }), [])).toMatchObject({ acquisitionDate: '', hasOpening: true, openingDate: '2025-12-31' })
  })
  it('refuse avant l’envoi ce que la base refuserait', () => {
    const problem = (over: Partial<AssetDraft>) => checkDraft({ ...draft, ...over }, ctx)
    expect(problem({})).toBeNull()
    expect(problem({ name: ' ' })).toMatch(/nom/)
    expect(problem({ cost: '2,5' })).toMatch(/entiers/)
    expect(problem({ cost: '12600000' })).toMatch(/dépasse ce qui reste/)
    expect(problem({ cost: '12600000', others: { l2: '600000' } })).toBeNull()
    expect(problem({ cost: '12600001', others: { l2: '600001' } })).toMatch(/Il ne reste que/)
    expect(problem({ cost: '600000', others: { l2: '600000' } })).toMatch(/somme des autres achats/)
    expect(problem({ inServiceDate: '2026-03-09' })).toMatch(/mise en service/)
    expect(problem({ inServiceDate: '' })).toBeNull()
    expect(problem({ years: '' })).toMatch(/durée/)
    expect(problem({ method: 'DECLINING', years: '2' })).toMatch(/3 ans/)
    expect(problem({ method: 'NONE', years: '' })).toBeNull()
    expect(problem({ units: [{ tag: 'a1', serial: '' }, { tag: 'A1 ', serial: '' }] })).toMatch(/deux fois/)
    expect(problem({ hasOpening: true, openingAccumulated: '1000', openingDate: '2026-11-29' })).toMatch(/fin de mois/)
    expect(problem({ hasOpening: true, openingAccumulated: '1000', openingDate: '2026-02-28' })).toMatch(/au plus tard le 28\/02\/2026/)
    expect(problem({ hasOpening: true, openingAccumulated: '12000001', openingDate: '2026-11-30' })).toMatch(/dépassent/)
  })
  it('partage les montants entre des biens identiques, au franc près', () => {
    expect(share(10, 3)).toEqual([4, 3, 3])
    const values = draftValues({ ...draft, cost: '1001', residual: '500', hasOpening: true, openingAccumulated: '501', openingDate: '2026-11-30', others: { l2: '100' }, units: Array.from({ length: 3 }, () => ({ tag: '', serial: '' })) })
    const sum = (key: string) => values.reduce((total, v) => total + (v[key] as number), 0)
    expect([sum('cost'), sum('residual_value'), sum('opening_accumulated')]).toEqual([1001, 500, 501])
    expect(values.every((v) => (v.residual_value as number) + (v.opening_accumulated as number) <= (v.cost as number))).toBe(true)
    expect(values.map((v) => (v.other_sources as { amount: number }[])[0].amount)).toEqual([34, 33, 33])
  })
  it('un bien qui ne s’amortit pas n’envoie ni durée ni reprise', () => {
    expect(draftValues({ ...draft, method: 'NONE', residual: '5', hasOpening: true, openingAccumulated: '5', openingDate: '2026-11-30' })[0])
      .toMatchObject({ method: 'NONE', life_months: null, residual_value: 0, opening_accumulated: 0, opening_date: null })
  })
  it('calcule l’amortissement comme la base : mois de 30 jours, dégressif depuis le premier du mois', () => {
    // 8 mois et 16 jours sur 60 mois.
    expect(theoretical({ base: 12600000, method: 'LINEAR', lifeMonths: 60, from: '2026-03-15', to: '2026-11-30' })).toBe(1792000)
    expect(theoretical({ base: 1000, method: 'LINEAR', lifeMonths: 12, from: '2024-01-01', to: '2025-12-31' })).toBe(1000)
    expect(theoretical({ base: 1000, method: 'LINEAR', lifeMonths: 12, from: '2026-01-01', to: '2025-12-31' })).toBe(0)
    // 5 ans : 40 % de ce qui reste chaque année.
    expect(theoretical({ base: 1000000, method: 'DECLINING', lifeMonths: 60, from: '2024-01-20', to: '2025-12-31' })).toBe(640000)
    expect(suggestedOpening({ ...draft, hasOpening: true, openingDate: '2025-12-31', inServiceDate: '2024-01-01', cost: '30000000' })).toBe(12000000)
  })
  it('durée, taux, seuil et droits', () => {
    expect(lifeMonths({ years: '2', months: '6' })).toBe(30)
    expect(lifeMonths({ years: '', months: '' })).toBeNull()
    expect(lifeText(30)).toBe('2 ans et 6 mois')
    expect(rateText('LINEAR', 60)).toBe('20 %')
    expect(rateText('DECLINING', 60)).toBe('40 %')
    expect(previousMonthEnd('2026-03-10')).toBe('2026-02-28')
    expect(isSmallEquipment('2442', 249999)).toBe(true)
    expect(isSmallEquipment('2442', 250000)).toBe(false)
    expect(isSmallEquipment('231', 1000)).toBe(false)
    expect(canDecideAsset(asset(), 'u-fin')).toBe(true)
    expect(canDecideAsset(asset({ editors: ['u-cpt', 'u-fin'] }), 'u-fin')).toBe(false)
    expect(planTitle(REVISION)).toBe('Révision')
    expect(planTitle(plan({ plan_number: 1, reason: 'Mise en service', asset_in_service_date: null }))).toBe('Mise en service')
  })
  it('annonce ce que la validation fait passer, et une reprise qui ne va pas avec la durée', () => {
    expect(catchUp(asset(), '2026-12-24')).toEqual({ to: '2026-11-30', amount: 1792000, monthly: 210000 })
    expect(catchUp(asset({ in_service_date: '2026-12-10' }), '2026-12-24')).toMatchObject({ amount: 0, monthly: 210000 })
    expect(catchUp(asset({ cost: 900000, life_months: 36, in_service_date: '2022-01-01' }), '2026-12-24')).toMatchObject({ amount: 900000, monthly: null })
    expect(catchUp(asset({ in_service_date: null }), '2026-12-24')).toBeNull()
    const opening = asset({ cost: 30000000, in_service_date: '2024-01-01', opening_date: '2025-12-31', opening_accumulated: 12000000 })
    expect(catchUp(opening, '2026-12-24')).toEqual({ to: '2026-11-30', amount: 5500000, monthly: 500000 })
    expect(openingGap(opening)).toBeNull()
    expect(openingGap({ ...opening, opening_accumulated: 1200000 })).toBe(12000000)
    expect(remainingMonths({ from_date: '2026-03-15', duration_days: 1800 }, '2026-11-30')).toBe(51)
  })
  it('un bien des soldes de départ redemande toujours son amortissement déjà passé', () => {
    const a = asset({ method: 'NONE', opening_date: null })
    a.sources = [{ ...a.sources[0], is_opening: true, document_date: '2026-01-01' }]
    expect(draftOf(a)).toMatchObject({ hasOpening: true, openingDate: '2025-12-31' })
    expect(newDraft(purchase({ is_opening: true }), []).cost).toBe('')
  })
  it('une fiche relue redonne la même saisie', () => {
    expect(draftValues(draftOf(asset()))[0]).toMatchObject({ cost: 12600000, life_months: 60, tag: 'CSL-1', other_sources: [{ entry_line_id: 'l2', amount: 600000 }] })
  })
})

describe('achats à inscrire', () => {
  it('le comptable remplit la fiche et y ajoute le transport', async () => {
    service.registerAssets.mockResolvedValue(['b1'])
    loginAs(COMPTABLE)
    const router = renderAt('/immobilisations/a-inscrire')
    const line = (await screen.findByText('F-10')).closest('li') as HTMLElement
    await userEvent.click(within(line).getByRole('link', { name: 'Remplir la fiche' }))
    expect(await screen.findByLabelText('Nom du bien')).toHaveValue('Échographe portable')
    expect(screen.getByText('20 % par an')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: /F-11/ }))
    expect(screen.getByLabelText('Valeur du bien (FCFA)')).toHaveValue('12600000')
    await userEvent.type(screen.getByLabelText('Mise en service'), '2026-03-15')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer au directeur financier' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/immobilisations/biens/b1'))
    expect(service.registerAssets.mock.calls[0][0]).toMatchObject({
      lineId: 'l1', assets: [{ name: 'Échographe portable', cost: 12600000, category_id: 'c-med', in_service_date: '2026-03-15', life_months: 60, other_sources: [{ entry_line_id: 'l2', amount: 600000 }] }],
    })
  })
  it('un refus de la base s’affiche, la saisie reste, et un nouvel essai garde le même numéro d’envoi', async () => {
    service.registerAssets.mockRejectedValue(new ServiceError('Ce code est déjà pris.'))
    loginAs(COMPTABLE)
    renderAt('/immobilisations/a-inscrire/l1')
    const send = await screen.findByRole('button', { name: 'Envoyer au directeur financier' })
    await userEvent.click(send)
    expect(await screen.findByText('Ce code est déjà pris.')).toBeInTheDocument()
    await userEvent.click(send)
    await waitFor(() => expect(service.registerAssets).toHaveBeenCalledTimes(2))
    expect(service.registerAssets.mock.calls[1][0].submissionId).toBe(service.registerAssets.mock.calls[0][0].submissionId)
    expect(screen.getByLabelText('Nom du bien')).toHaveValue('Échographe portable')
  })
  it('crée plusieurs fiches ; un nombre refusé ne reste pas affiché', async () => {
    service.registerAssets.mockResolvedValue(['b1', 'b2', 'b3'])
    loginAs(COMPTABLE)
    const router = renderAt('/immobilisations/a-inscrire/l1')
    const count = await screen.findByLabelText('Combien de biens identiques ?')
    await userEvent.clear(count)
    await userEvent.type(count, '3')
    await userEvent.type(screen.getByLabelText('Code du bien 2'), 'LIT-2')
    await userEvent.type(count, '000')
    await userEvent.tab()
    expect(count).not.toHaveValue('3000')
    await userEvent.clear(count)
    await userEvent.type(count, '3')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer au directeur financier' }))
    await waitFor(() => expect(router.state.location.search).toBe('?etat=TO_VALIDATE'))
    expect(service.registerAssets.mock.calls[0][0].assets.map((a) => a.cost)).toEqual([4000000, 4000000, 4000000])
  })
  it('garde les codes déjà saisis quand le nombre change', async () => {
    loginAs(COMPTABLE)
    renderAt('/immobilisations/a-inscrire/l1')
    const count = await screen.findByLabelText('Combien de biens identiques ?')
    await userEvent.clear(count)
    await userEvent.type(count, '3')
    await userEvent.type(screen.getByLabelText('Code du bien 3'), 'LIT-3')
    await userEvent.clear(count)
    await userEvent.type(count, '12')
    expect(screen.getByLabelText('Code du bien 3')).toHaveValue('LIT-3')
  })
  it('montre une fiche refusée et son motif, et n’invite pas à la refaire', async () => {
    service.listAssetsByStatus.mockImplementation(async ({ status }) => (status === 'REFUSED' ? [asset({ status: 'REFUSED', decision_note: 'Durée de 5 ans' })] : []))
    loginAs(COMPTABLE)
    renderAt('/immobilisations/a-inscrire')
    expect(await screen.findByText(/« Durée de 5 ans »/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Corriger la fiche' })).toHaveAttribute('href', '/immobilisations/biens/b1/modifier')
    expect(screen.getAllByText(/corrigez-la plutôt/)).toHaveLength(2)
  })
  it('laisse un petit matériel hors du registre, avec un motif', async () => {
    service.listPurchases.mockResolvedValue([purchase({ amount: 90000, remaining_amount: 90000 })])
    service.ignorePurchase.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt('/immobilisations/a-inscrire')
    expect(await screen.findByText(/petit matériel va peut-être/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Laisser hors du registre' }))
    const form = screen.getByRole('form')
    await userEvent.type(within(form).getByLabelText('Pourquoi ?'), 'Reclassé')
    await userEvent.click(within(form).getByRole('button', { name: 'Laisser hors du registre' }))
    expect(service.ignorePurchase.mock.calls[0][0]).toEqual({ lineId: 'l1', reason: 'Reclassé' })
  })
  it('l’auditeur lit sans pouvoir remplir', async () => {
    loginAs(AUDITEUR)
    renderAt('/immobilisations/a-inscrire')
    expect(await screen.findByText('F-10')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Remplir la fiche' })).not.toBeInTheDocument()
  })
})

describe('validation', () => {
  it('le directeur financier valide les fiches choisies, jamais les siennes', async () => {
    service.listAssetsByStatus.mockImplementation(async ({ status }) => (status === 'REFUSED' ? [] : [asset(), asset({ id: 'b2', asset_number: 'IMM-2', name: 'Lit', editors: ['u-cpt', 'u-fin'] })]))
    service.decideAssets.mockResolvedValue()
    loginAs(FINANCES)
    renderAt('/immobilisations/a-valider')
    await userEvent.click(await screen.findByLabelText('Tout choisir'))
    expect(screen.queryByLabelText('Choisir IMM-2 Lit')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Valider la fiche choisie' }))
    expect(service.decideAssets.mock.calls[0][0]).toMatchObject({ decision: 'ACTIVE', assets: [{ id: 'b1', updated_at: STAMP.updated_at }] })
    expect(service.decideAssets.mock.calls[0][0].assets).toHaveLength(1)
  })
  it('il décide une révision ; celui qui l’a demandée la retire', async () => {
    service.listPlansToValidate.mockResolvedValue([REVISION])
    service.decidePlan.mockResolvedValue()
    loginAs(FINANCES)
    renderAt('/immobilisations/a-valider')
    await userEvent.click(await screen.findByRole('button', { name: 'Valider : Révision de Échographe' }))
    expect(service.decidePlan.mock.calls[0][0]).toEqual({ id: 'p2', decision: 'ACTIVE', reason: '' })
    expect(screen.queryByRole('button', { name: /^Retirer/ })).not.toBeInTheDocument()
  })
  it('une fiche corrigée entre-temps : le refus de la base se lit', async () => {
    service.decideAssets.mockImplementation(async () => {
      service.getAsset.mockResolvedValue(asset({ updated_at: '2026-12-20T09:00:00Z' }))
      throw new ServiceError('Cette fiche a changé depuis que vous l’avez lue.', '40001')
    })
    loginAs(FINANCES)
    renderAt('/immobilisations/biens/b1')
    await userEvent.click(await screen.findByRole('button', { name: 'Valider la fiche' }))
    expect(await screen.findByText('Cette fiche a changé depuis que vous l’avez lue.')).toBeInTheDocument()
  })
  it('un refus demande un motif', async () => {
    service.decideAssets.mockResolvedValue()
    loginAs(FINANCES)
    renderAt('/immobilisations/biens/b1')
    await userEvent.click(await screen.findByRole('button', { name: 'Refuser' }))
    await userEvent.click(screen.getByRole('button', { name: 'Refuser' }))
    expect(await screen.findByText('Indiquez le motif du refus.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Motif du refus'), 'Durée')
    await userEvent.click(screen.getByRole('button', { name: 'Refuser' }))
    expect(service.decideAssets.mock.calls[0][0]).toMatchObject({ decision: 'REFUSED', reason: 'Durée' })
  })
})

describe('fiche et registre', () => {
  it('le comptable demande une révision ; le tableau s’ouvre par mois', async () => {
    service.getAsset.mockResolvedValue(asset({ status: 'ACTIVE' }))
    service.listPlans.mockResolvedValue([plan()])
    service.requestRevision.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt('/immobilisations/biens/b1')
    await userEvent.click(await screen.findByRole('button', { name: '2026' }))
    await waitFor(() => expect(service.getSchedule).toHaveBeenCalledWith({ id: 'b1', year: 2026 }))
    await userEvent.click(screen.getByRole('button', { name: 'Changer la durée ou le mode' }))
    await userEvent.type(screen.getByLabelText('Il reste (ans)'), '6')
    await userEvent.type(screen.getByLabelText('Pourquoi ?'), 'Sonde neuve')
    await userEvent.click(screen.getByRole('button', { name: 'Demander la révision' }))
    expect(service.requestRevision.mock.calls[0][0]).toEqual({ id: 'b1', method: 'LINEAR', remainingMonths: 72, residualValue: 0, reason: 'Sonde neuve' })
  })
  it('une révision part de l’amortissement en vigueur', async () => {
    service.getAsset.mockResolvedValue(asset({ status: 'ACTIVE' }))
    service.listPlans.mockResolvedValue([plan({ method: 'DECLINING', residual_value: 2000000 })])
    loginAs(COMPTABLE)
    renderAt('/immobilisations/biens/b1')
    await userEvent.click(await screen.findByRole('button', { name: 'Changer la durée ou le mode' }))
    expect(screen.getByLabelText('Mode')).toHaveValue('DECLINING')
    expect(screen.getByLabelText('Valeur en fin de vie (FCFA)')).toHaveValue('2000000')
  })
  it('une famille changée par un collègue n’est pas écrasée au second essai', async () => {
    vi.mocked(accountingService).listAccounts.mockResolvedValue([
      { id: 'a2411', account_number: '2411', account_name: 'Matériel médical', is_active: true, allows_posting: true },
      { id: 'a2841', account_number: '2841', account_name: 'Amortissements', is_active: true, allows_posting: true },
    ] as never)
    service.saveCategory.mockImplementation(async () => {
      service.listCategories.mockResolvedValue([category({ default_life_months: 84, updated_at: '2026-12-20T09:00:00Z' })])
      throw new ServiceError('Cette famille a changé.', '40001')
    })
    loginAs(COMPTABLE)
    renderAt('/immobilisations/familles')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier Matériel médical' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Cette famille a changé.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCategory).toHaveBeenCalledTimes(2))
    expect(service.saveCategory.mock.calls[1][0].updatedAt).toBe(STAMP.updated_at)
  })
  it('un bien validé sans mise en service : le comptable la demande', async () => {
    service.getAsset.mockResolvedValue(asset({ status: 'ACTIVE', in_service_date: null }))
    service.requestInService.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt('/immobilisations/biens/b1')
    await userEvent.click(await screen.findByRole('button', { name: 'Demander la mise en service' }))
    expect(screen.queryByRole('button', { name: 'Changer la durée ou le mode' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Demander la mise en service' }))
    expect(service.requestInService.mock.calls[0][0]).toEqual({ id: 'b1', date: '2026-12-24' })
  })
  it('une fiche validée : seule la description se corrige, sur la version lue', async () => {
    service.getAsset.mockResolvedValue(asset({ status: 'ACTIVE' }))
    service.updateAsset.mockRejectedValue(new ServiceError('Cette fiche a changé entre-temps.', '40001'))
    loginAs(COMPTABLE)
    renderAt('/immobilisations/biens/b1/modifier')
    const name = await screen.findByLabelText('Nom du bien')
    expect(screen.queryByLabelText('Valeur du bien (FCFA)')).not.toBeInTheDocument()
    await userEvent.type(name, ' 2')
    service.getAsset.mockResolvedValue(asset({ status: 'ACTIVE', updated_at: '2026-12-20T09:00:00Z' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Cette fiche a changé entre-temps.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.updateAsset).toHaveBeenCalledTimes(2))
    // Le second essai n'écrase pas la correction du collègue.
    expect(service.updateAsset.mock.calls[1][0]).toMatchObject({ updatedAt: STAMP.updated_at })
    expect(service.updateAsset.mock.calls[1][0].values).not.toHaveProperty('cost')
  })
  it('corriger une fiche refusée : ses achats redeviennent disponibles', async () => {
    service.getAsset.mockResolvedValue(asset({ status: 'REFUSED', decision_note: 'Durée de 5 ans' }))
    service.updateAsset.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt('/immobilisations/biens/b1/modifier')
    expect(await screen.findByText(/Durée de 5 ans/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /F-11/ })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer au directeur financier' }))
    expect(service.updateAsset.mock.calls[0][0].values).toMatchObject({ cost: 12600000, other_sources: [{ entry_line_id: 'l2', amount: 600000 }] })
  })
  it('le registre cherche sans accents et ne totalise que les biens présents', async () => {
    service.listRegister.mockResolvedValue([row(), row({ asset_id: 'b2', asset_number: 'IMM-2', name: 'Lit', cost: 100, accumulated: 0, net_value: 100, status: 'TO_VALIDATE' })])
    loginAs(AUDITEUR)
    renderAt('/immobilisations')
    expect(await screen.findByRole('link', { name: 'Échographe' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Lit' })).not.toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Fiches'), '')
    expect(await screen.findByRole('link', { name: 'Lit' })).toBeInTheDocument()
    expect(screen.getByText('Total des biens au registre (1)')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Chercher'), 'echo')
    expect(screen.queryByRole('link', { name: 'Lit' })).not.toBeInTheDocument()
  })
  it('le contrôle montre les écarts avec la comptabilité', async () => {
    service.checkAccounts.mockResolvedValue([{ account_id: 'a1', account_number: '2442', account_name: 'Matériel informatique', ledger_balance: 90000, register_balance: 0, difference: 90000 }])
    loginAs(FINANCES)
    renderAt('/immobilisations/controle')
    expect(await screen.findByText('Écart à expliquer')).toBeInTheDocument()
  })
})

describe('sorties', () => {
  it('le comptable demande une vente : prix et acheteur obligatoires, résultat annoncé', async () => {
    service.getAsset.mockResolvedValue(asset({ status: 'ACTIVE' }))
    service.requestDisposal.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt('/immobilisations/biens/b1')
    await userEvent.click(await screen.findByRole('button', { name: 'Sortir du registre' }))
    await userEvent.selectOptions(screen.getByLabelText('Comment sort-il ?'), 'SALE')
    await userEvent.click(screen.getByRole('button', { name: 'Demander la sortie' }))
    expect(await screen.findByText(/Indiquez le prix de vente/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Prix de vente (FCFA)'), '11000000')
    expect(await screen.findByText(/gain de 332/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Acheteur'), 'Clinique du Nord')
    await userEvent.type(screen.getByLabelText('Pourquoi ?'), 'Remplacé')
    await userEvent.click(screen.getByRole('button', { name: 'Demander la sortie' }))
    expect(service.requestDisposal.mock.calls[0][0]).toEqual({ id: 'b1', type: 'SALE', date: '2026-12-24', reason: 'Remplacé', price: 11000000, buyer: 'Clinique du Nord' })
  })
  it('le prix saisi avant de changer d’avis ne part pas avec une mise au rebut', async () => {
    service.getAsset.mockResolvedValue(asset({ status: 'ACTIVE' }))
    service.requestDisposal.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt('/immobilisations/biens/b1?sortie=SALE&motif=Usé')
    await userEvent.type(await screen.findByLabelText('Prix de vente (FCFA)'), '500')
    await userEvent.selectOptions(screen.getByLabelText('Comment sort-il ?'), 'SCRAP')
    await userEvent.click(screen.getByRole('button', { name: 'Demander la sortie' }))
    expect(service.requestDisposal.mock.calls[0][0]).toMatchObject({ type: 'SCRAP', price: 0, buyer: '', reason: 'Usé' })
  })
  it('un bien qui a des parties au registre ne se sort pas encore', async () => {
    service.getAsset.mockResolvedValue(asset({ status: 'ACTIVE' }))
    service.listRegister.mockResolvedValue([row(), row({ asset_id: 'b2', asset_number: 'IMM-2', name: 'Sonde', parent_asset_number: 'IMM-1' })])
    loginAs(COMPTABLE)
    renderAt('/immobilisations/biens/b1')
    expect(await screen.findByText(/sortez-les d’abord/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sortir du registre' })).not.toBeInTheDocument()
  })
  it('le directeur financier valide une sortie, jamais la sienne', async () => {
    service.listDisposals.mockResolvedValue([disposal(), disposal({ id: 'd2', asset_id: 'b2', asset_name: 'Lit', recorded_by: 'u-fin' })])
    service.decideDisposal.mockResolvedValue()
    loginAs(FINANCES)
    renderAt('/immobilisations/sorties')
    await userEvent.click(await screen.findByRole('button', { name: 'Valider : Sortie de Échographe' }))
    expect(service.decideDisposal.mock.calls[0][0]).toEqual({ id: 'd1', decision: 'CONFIRMED', reason: '' })
    expect(screen.queryByRole('button', { name: 'Valider : Sortie de Lit' })).not.toBeInTheDocument()
    expect(screen.getByText(/Un autre responsable doit la valider/)).toBeInTheDocument()
  })
  it('une sortie validée s’annule avec un motif', async () => {
    service.getAsset.mockResolvedValue(asset({ status: 'DISPOSED' }))
    service.listAssetDisposals.mockResolvedValue([disposal({ status: 'CONFIRMED', cost: 12600000, accumulated: 1932000, confirmed_by_name: 'Paul', confirmed_at: STAMP.updated_at })])
    service.decideDisposal.mockResolvedValue()
    loginAs(FINANCES)
    renderAt('/immobilisations/biens/b1')
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler la sortie' }))
    await userEvent.type(screen.getByLabelText('Pourquoi l’annuler ?'), 'Vente non faite')
    await userEvent.click(screen.getByRole('button', { name: 'Annuler la sortie' }))
    expect(service.decideDisposal.mock.calls[0][0]).toEqual({ id: 'd1', decision: 'CANCELLED', reason: 'Vente non faite' })
  })
  it('rappelle l’argent des ventes à encaisser, et l’auditeur ne décide rien', async () => {
    service.getSaleReceivable.mockResolvedValue(10000000)
    service.listDisposals.mockResolvedValue([disposal()])
    loginAs(AUDITEUR)
    renderAt('/immobilisations/sorties')
    expect(await screen.findByText(/à encaisser sur des ventes de biens/)).toBeInTheDocument()
    expect(await screen.findByRole('group', { name: 'Sortie de Échographe' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^(Valider|Refuser|Retirer)/ })).not.toBeInTheDocument()
  })
  it('plusieurs demandes se valident ensemble', async () => {
    service.listPlansToValidate.mockResolvedValue([REVISION])
    service.listDisposals.mockResolvedValue([disposal({ asset_id: 'b2', asset_number: 'IMM-2', asset_name: 'Lit' })])
    service.decideRequests.mockResolvedValue()
    loginAs(FINANCES)
    renderAt('/immobilisations/a-valider')
    await userEvent.click(await screen.findByLabelText('Choisir toutes les demandes'))
    await userEvent.click(screen.getByRole('button', { name: 'Valider les demandes choisies (2)' }))
    expect(service.decideRequests.mock.calls[0][0]).toEqual({ planIds: ['p2'], disposalIds: ['d1'], accept: true, reason: '' })
  })
  it('une facture annulée se voit sur la fiche et à la validation', async () => {
    service.listCancelledPurchases.mockResolvedValue([{ asset_id: 'b1', asset_number: 'IMM-1', asset_name: 'Échographe', asset_status: 'ACTIVE', document_reference: 'F-10' }])
    loginAs(FINANCES)
    renderAt('/immobilisations/a-valider')
    expect(await screen.findByText(/La facture F-10 de/)).toHaveTextContent('Annulez aussi sa fiche (le directeur financier)')
  })
})

describe('déplacements et registre', () => {
  it('déplacer un bien exige un changement', async () => {
    service.getAsset.mockResolvedValue(asset({ status: 'ACTIVE' }))
    service.moveAssets.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt('/immobilisations/biens/b1')
    await userEvent.click(await screen.findByRole('button', { name: 'Déplacer ou changer l’état' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Changez au moins une information.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Emplacement'), 'Salle 2')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(service.moveAssets.mock.calls[0][0]).toMatchObject({ assets: [{ id: 'b1', updated_at: STAMP.updated_at }], changes: { location: 'Salle 2' }, date: '2026-12-24' })
    expect(service.moveAssets.mock.calls[0][0].changes).toEqual({ location: 'Salle 2' })
  })
  it('plusieurs biens : seuls les champs remplis changent, et un bien filtré ne suit pas', async () => {
    service.listRegister.mockResolvedValue([row(), row({ asset_id: 'b2', asset_number: 'IMM-2', name: 'Lit' }), row({ asset_id: 'b3', asset_number: 'IMM-3', name: 'Lit' })])
    service.moveAssets.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt('/immobilisations/registre')
    await userEvent.click(await screen.findByLabelText('Choisir tous les biens affichés'))
    await userEvent.type(screen.getByLabelText('Chercher'), 'lit')
    await userEvent.click(screen.getByRole('button', { name: 'Déplacer' }))
    const form = screen.getByRole('form', { name: 'Déplacer 2 biens' })
    await userEvent.type(within(form).getByLabelText('Responsable'), 'Rita')
    await userEvent.click(within(form).getByRole('button', { name: 'Déplacer les 2 biens' }))
    expect(service.moveAssets.mock.calls[0][0].changes).toEqual({ custodian: 'Rita' })
    expect(service.moveAssets.mock.calls[0][0].assets.map((a) => a.id)).toEqual(['b2', 'b3'])
  })
  it('des biens pas encore en service se mettent en service ensemble, et leurs étiquettes s’impriment', async () => {
    service.listRegister.mockResolvedValue([row({ in_service_date: null }), row({ asset_id: 'b2', asset_number: 'IMM-2', name: 'Lit', in_service_date: null }), row({ asset_id: 'b3', asset_number: 'IMM-3', name: 'Table' })])
    service.requestAllInService.mockResolvedValue()
    loginAs(COMPTABLE)
    const router = renderAt('/immobilisations/registre')
    await userEvent.click(await screen.findByLabelText('Choisir IMM-3 Table'))
    expect(screen.queryByRole('button', { name: 'Mettre en service' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Choisir IMM-3 Table'))
    await userEvent.click(screen.getByLabelText('Choisir IMM-1 Échographe'))
    await userEvent.click(screen.getByLabelText('Choisir IMM-2 Lit'))
    await userEvent.click(screen.getByRole('button', { name: 'Mettre en service' }))
    await userEvent.click(screen.getByRole('button', { name: 'Demander la mise en service' }))
    expect(service.requestAllInService.mock.calls[0][0]).toEqual({ ids: ['b1', 'b2'], date: '2026-12-24' })
    await userEvent.click(await screen.findByLabelText('Choisir IMM-2 Lit'))
    await userEvent.click(screen.getByRole('button', { name: 'Imprimer les étiquettes' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/immobilisations/etiquettes'))
    expect(await screen.findByRole('img', { name: 'Code-barres IMM-2' })).toBeInTheDocument()
    expect(screen.getAllByRole('img', { name: /Code-barres/ })).toHaveLength(1)
  })
  it('les étiquettes d’une planche entamée passent à la suivante ; un logiciel n’en a pas', async () => {
    service.listRegister.mockResolvedValue([row(), row({ asset_id: 'b2', asset_number: 'IMM-2' }), row({ asset_id: 'b3', asset_number: 'IMM-3', account_number: '2131' })])
    loginAs(COMPTABLE)
    renderAt('/immobilisations/etiquettes')
    const first = await screen.findByLabelText('Commencer à l’étiquette n°')
    expect(screen.getAllByRole('img', { name: /Code-barres/ })).toHaveLength(2)
    expect(document.querySelectorAll('.sigap-label-sheet')).toHaveLength(1)
    await userEvent.clear(first)
    await userEvent.type(first, '24')
    expect(document.querySelectorAll('.sigap-label-sheet')).toHaveLength(2)
  })
  it('le registre montre les biens pas comptés et les biens pas trouvés', async () => {
    service.listRegister.mockResolvedValue([row(), row({ asset_id: 'b2', asset_number: 'IMM-2', name: 'Lit' }), row({ asset_id: 'b3', asset_number: 'IMM-3', name: 'Table' })])
    service.getLastCounts.mockResolvedValue({ b1: { count_date: '2026-12-20', result: 'FOUND' }, b2: { count_date: '2026-12-20', result: 'MISSING' }, b3: { count_date: '2025-12-01', result: 'FOUND' } })
    loginAs(COMPTABLE)
    renderAt('/immobilisations/registre')
    await userEvent.selectOptions(await screen.findByLabelText('Inventaire'), 'missing')
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Table' })).not.toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'Lit' })).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Inventaire'), 'late')
    expect(screen.getByRole('link', { name: 'Table' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Lit' })).not.toBeInTheDocument()
  })
  it('code-barres : départ, clé et largeurs du Code 128', () => {
    // Exemple connu : « PJJ123C » a pour clé 55 avec le jeu A ; avec le jeu B, le départ vaut un de plus.
    expect(code128('PJJ123C')).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55])
    expect(barcodeBars('IMM-2026-000001')!.width).toBe((15 + 2) * 11 + 13)
    expect(fromAzerty('I??)éàéè')).toBe('IMM-2027')
    expect(code128('É')).toBeNull()
    expect(code128('')).toBeNull()
    // Chaque signe fait 11 modules et ne ressemble à aucun autre.
    const signs = Array.from({ length: 95 }, (_, n) => JSON.stringify(barcodeBars(String.fromCharCode(32 + n))!.bars.filter((b) => b.x >= 11 && b.x < 22)))
    expect(new Set(signs).size).toBe(95)
  })
})

describe('inventaire physique', () => {
  const ID = '/immobilisations/inventaires/i1'
  it('le comptable commence un inventaire, un seul à la fois', async () => {
    service.startInventory.mockImplementation(async () => {
      service.listInventories.mockResolvedValue([INVENTORY_ROW])
      return 'i1'
    })
    loginAs(COMPTABLE)
    const router = renderAt('/immobilisations/inventaires')
    await userEvent.click(await screen.findByRole('button', { name: 'Commencer un inventaire' }))
    // L'adresse change avant l'écran : l'ancienne liste montre encore un instant le lien « IPH-1 ».
    expect(await screen.findByRole('heading', { name: 'IPH-1' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(ID)
    expect(service.startInventory.mock.calls[0][0]).toEqual({ facilityId: 'f1', date: '2026-12-24', serviceId: '', unassigned: false })
    await router.navigate('/immobilisations/inventaires')
    expect(await screen.findByRole('link', { name: 'IPH-1' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Commencer un inventaire' })).not.toBeInTheDocument()
  })
  it('compter au lecteur : le numéro ou le code interne, à sa place ou ailleurs', async () => {
    service.listServices.mockResolvedValue([{ id: 'v1', name: 'Accueil' }, { id: 'v2', name: 'Bloc' }])
    service.countAssets.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt(ID)
    const code = await screen.findByLabelText('Scannez l’étiquette, ou tapez le numéro')
    await userEvent.type(code, 'csl-1{Enter}')
    expect(await screen.findByText('IMM-1 Échographe : vu à sa place.')).toBeInTheDocument()
    expect(service.countAssets.mock.calls[0][0]).toEqual({ inventoryId: 'i1', lines: [{ asset_id: 'b1', result: 'FOUND' }] })
    await userEvent.selectOptions(screen.getByLabelText('Je suis dans'), 'v2')
    await userEvent.type(code, 'IMM-2{Enter}')
    expect(await screen.findByText(/ailleurs que prévu \(Accueil, Salle 1\)/)).toBeInTheDocument()
    // Seul le lieu dit part : la base laisse l'ancienne salle quand le service change.
    expect(service.countAssets.mock.calls[1][0].lines[0]).toEqual({ asset_id: 'b2', result: 'FOUND', service_id: 'v2' })
    await userEvent.type(code, 'IMM-99{Enter}')
    expect(await screen.findByText(/Aucun bien du registre ne porte « IMM-99 »/)).toBeInTheDocument()
    expect(service.countAssets).toHaveBeenCalledTimes(2)
  })
  it('un bien d’un autre service s’ajoute ; un second passage n’efface pas ce qui est noté', async () => {
    service.getInventory.mockResolvedValue(inventory({ service_id: 'v1', service_name: 'Accueil', lines: [line({ ...FOUND, found_condition: 'BROKEN', note: 'écran noir' })] }))
    service.listRegister.mockResolvedValue([row(), row({ asset_id: 'b7', asset_number: 'IMM-7', name: 'Lit', tag: null, service_name: 'Bloc' })])
    service.countAssets.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt(ID)
    const code = await screen.findByLabelText('Scannez l’étiquette, ou tapez le numéro')
    // Lecteur réglé sur un clavier américain, ordinateur au clavier français.
    await userEvent.type(code, 'I??)è{Enter}')
    expect(await screen.findByText(/IMM-7 Lit : vu. Il n’était pas sur cette liste \(sa fiche dit : Bloc\)/)).toBeInTheDocument()
    expect(service.countAssets.mock.calls[0][0].lines).toEqual([{ asset_id: 'b7', result: 'FOUND', service_id: 'v1' }])
    await userEvent.type(code, 'IMM-1{Enter}')
    expect(await screen.findByText(/déjà noté vu \(Accueil, Salle 1, en panne\)/)).toBeInTheDocument()
    expect(service.countAssets).toHaveBeenCalledTimes(1)
  })
  it('un numéro repris d’un bien vendu désigne celui qui est au registre', async () => {
    service.listRegister.mockResolvedValue([row({ asset_id: 'b8', asset_number: 'IMM-8', tag: 'A12', status: 'DISPOSED' }), row({ asset_id: 'b9', asset_number: 'IMM-9', tag: 'A12' }), row({ asset_id: 'b10', asset_number: 'IMM-10', tag: 'Q12' })])
    service.countAssets.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt(ID)
    await userEvent.type(await screen.findByLabelText('Scannez l’étiquette, ou tapez le numéro'), 'a12{Enter}')
    expect(await screen.findByText(/IMM-9 Échographe : vu/)).toBeInTheDocument()
    expect(service.countAssets.mock.calls[0][0].lines[0].asset_id).toBe('b9')
  })
  it('un bien ajouté se précise (panne, remarque) ou se retire ; un écart pas reporté se dit', async () => {
    service.getInventory.mockResolvedValue(inventory({ lines: [line({ ...FOUND, added: true, found_location: 'Salle 9', skipped: true })] }))
    service.countAssets.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt(ID)
    await userEvent.click(await screen.findByRole('button', { name: 'Tous (1)' }))
    expect(screen.getByText(/elle reste comme elle est/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retirer IMM-1 Échographe' })).toHaveTextContent('Retirer de la liste')
    await userEvent.click(screen.getByRole('button', { name: 'Préciser IMM-1 Échographe' }))
    await userEvent.selectOptions(screen.getByLabelText('État'), 'BROKEN')
    await userEvent.click(screen.getByRole('button', { name: 'Noter' }))
    expect(service.countAssets.mock.calls[0][0].lines[0]).toMatchObject({ asset_id: 'b1', location: 'Salle 9', condition: 'BROKEN' })
  })
  it('compter à la main, et noter un bien sans fiche', async () => {
    service.countAssets.mockResolvedValue()
    service.addExtra.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt(ID)
    await userEvent.click(await screen.findByRole('button', { name: 'Pas trouvé : IMM-2 Lit' }))
    expect(service.countAssets.mock.calls[0][0].lines).toEqual([{ asset_id: 'b2', result: 'MISSING' }])
    expect(screen.getByRole('button', { name: 'Terminer le comptage' })).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Quel bien ?'), 'Ventilateur')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter' }))
    expect(service.addExtra.mock.calls[0][0]).toEqual({ inventoryId: 'i1', description: 'Ventilateur', location: '' })
  })
  it('un bien sorti pendant le comptage ne bloque pas la fin', async () => {
    service.getInventory.mockResolvedValue(inventory({ lines: [line(FOUND), { ...LIT, asset_status: 'DISPOSED' }] }))
    service.submitInventory.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt(ID)
    await userEvent.click(await screen.findByRole('button', { name: 'Terminer le comptage' }))
    expect(service.submitInventory.mock.calls[0][0]).toBe('i1')
  })
  it('le directeur financier valide la version lue ; celui qui a compté ne valide pas', async () => {
    const counted = inventory({ status: 'SUBMITTED', lines: [line(FOUND), { ...LIT, result: 'MISSING' }] })
    service.getInventory.mockResolvedValue(counted)
    service.decideInventory.mockResolvedValue()
    loginAs(FINANCES)
    const first = renderAt(ID)
    await userEvent.click(await screen.findByRole('button', { name: 'Valider l’inventaire' }))
    expect(service.decideInventory.mock.calls[0][0]).toEqual({ id: 'i1', decision: 'CLOSED', updatedAt: STAMP.updated_at, reason: '' })
    service.getInventory.mockResolvedValue({ ...counted, id: 'i2', has_counted: true })
    await first.navigate('/immobilisations/inventaires/i2')
    expect(await screen.findByText(/un autre responsable doit valider/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Valider l’inventaire' })).not.toBeInTheDocument()
  })
  it('après validation, le bien pas trouvé mène à sa demande de sortie', async () => {
    service.getInventory.mockResolvedValue(inventory({ status: 'CLOSED', count_date: '2026-12-20', decided_by_name: 'Paul', decided_at: STAMP.updated_at, lines: [line(FOUND), { ...LIT, result: 'MISSING' }] }))
    service.getAsset.mockResolvedValue(asset({ status: 'ACTIVE' }))
    loginAs(COMPTABLE)
    renderAt(ID)
    await userEvent.click(await screen.findByRole('link', { name: 'Demander sa sortie' }))
    expect(await screen.findByLabelText('Comment sort-il ?')).toHaveValue('LOSS')
    expect(screen.getByLabelText('Pourquoi ?')).toHaveValue('Pas trouvé à l’inventaire IPH-1')
    expect(screen.getByLabelText('Sorti le')).toHaveValue('2026-12-20')
  })
})

describe('tableaux de l’année', () => {
  const report: PeriodReport = {
    assets: [periodAsset(), periodAsset({ asset_id: 'b2', asset_number: 'IMM-2', cost_start: 1000, cost_in: 0, cost_out: 1000, accumulated_start: 400, accumulated_in: 100, accumulated_out: 500 })],
    disposals: [{ disposal_id: 'd1', disposal_number: 'SIM-1', asset_id: 'b2', asset_number: 'IMM-2', name: 'Lit', disposal_type: 'SALE', disposal_date: '2026-06-30', cost: 1000, accumulated: 500, price: 200, is_reversal: false }],
    ledger: [{ account_number: '2411', account_name: 'Matériel médical', balance: 12600000 }, { account_number: '2841', account_name: 'Amortissements', balance: -1792000 }],
    excluded: [{ account_number: '239', account_name: 'Bâtiments en cours', balance: 10000000 }],
  }
  it('réunit par compte et compare avec la comptabilité', () => {
    const [group] = byAccount(report.assets)
    expect([costEnd(group.total), accumulatedEnd(group.total)]).toEqual([12600000, 1792000])
    expect(ledgerGaps(report)).toEqual([])
    expect(ledgerGaps({ ...report, ledger: [...report.ledger, { account_number: '2442', account_name: 'Informatique', balance: 90000 }] })).toEqual([{ number: '2442', name: 'Informatique', ledger: 90000, register: 0 }])
    expect(outcomeText(5, 5)).toBe('ni gain ni perte')
    expect(placeText(null, null)).toBe('lieu non précisé')
    expect(placeText('Bloc', null, 'BROKEN' as never)).toMatch(/^Bloc, /)
  })
  it('montre l’année, chaque bien sur demande, et les biens sortis', async () => {
    service.getPeriodReport.mockResolvedValue(report)
    loginAs(AUDITEUR)
    renderAt('/immobilisations/tableaux')
    expect(await screen.findByRole('table', { name: 'Valeurs d’achat' })).toBeInTheDocument()
    expect(service.getPeriodReport).toHaveBeenCalledWith({ facilityId: 'f1', from: '2026-01-01', to: '2026-12-31' })
    expect(screen.queryByText('IMM-1')).not.toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Montrer chaque bien'))
    expect(screen.getAllByText('IMM-1')).toHaveLength(2)
    expect(screen.getByRole('table', { name: 'Biens sortis dans l’année' })).toHaveTextContent('-300')
    expect(screen.getByText(/pas dans ce tableau : 239 Bâtiments en cours/)).toBeInTheDocument()
  })
})
