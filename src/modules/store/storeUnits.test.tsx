import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { changedUnits, checkUnits, countable, countedText, draftUnits, leftBehind, unitIssue, unitText, withoutDraft, type UnitDraft } from './components/units'
import * as storeService from './services/storeService'
import * as settingsService from './services/storeSettingsService'
import type { CategoryRow, ItemSheet, StockRow, UnitRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/storeService', async (importOriginal) => ({ ...(await importOriginal<typeof import('./services/storeService')>()), getStock: vi.fn() }))
vi.mock('./services/storeSettingsService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/storeSettingsService')>()
  return { ...original, ...Object.fromEntries(Object.keys(original).filter((k) => k !== 'HISTORY_PAGE').map((k) => [k, vi.fn()])) }
})

const auth = vi.mocked(authService)
const service = vi.mocked(settingsService)
const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const MAGASINIER: UserContext = { ...BASE, userId: 'u-mag', displayName: 'Firmin', permissions: ['store.view', 'store.manage_settings'] }
const PHARMACIEN: UserContext = { ...BASE, userId: 'u-ph', displayName: 'Dr Agossou', permissions: ['pharmacy.view', 'pharmacy.manage_catalog'] }
const ACCUEIL: UserContext = { ...BASE, userId: 'u-acc', displayName: 'Awa', permissions: ['store.request'] }

const unit = (name: string, is_active = true) => ({ id: `u-${name}`, name, description: null, is_active, updated_at: `v-${name}` }) as UnitRow
const UNITS = [unit('boîte'), unit('carton'), unit('millilitre'), unit('pièce'), unit('sac', false)]
const category = (over: Partial<CategoryRow>) => ({ parent_id: null, product_category: null, description: null, is_active: true, updated_at: 'v1', ...over }) as CategoryRow
const CATEGORIES = [
  category({ id: 'bur', kind: 'GENERAL', code: 'BUR', name: 'Bureau' }),
  category({ id: 'pap', kind: 'GENERAL', code: 'BUR-01', name: 'Papeterie', parent_id: 'bur' }),
  category({ id: 'med', kind: 'MEDICAL', code: 'MED', name: 'Médicaments', product_category: 'MEDICATION' }),
]
const SHEET: ItemSheet = {
  item_id: 'i1', product_id: null, kind: 'GENERAL', name: 'Gants ménagers', status: 'ACTIVE', updated_at: 'v1', unit_label: 'pièce', purchase_unit: 'carton', issue_unit: null,
  consumption_unit: null, category_id: 'pap', can_edit: true, unit_locked: true, units: [{ unit: 'boîte', units: 100, smaller: false }, { unit: 'carton', units: 1000, smaller: false }], past: [],
}
const STOCK = [{
  item_id: 'i1', kind: 'GENERAL', category_id: 'pap', category: 'Bureau', subcategory: 'Papeterie', name: 'Gants ménagers', status: 'ACTIVE', unit_label: 'pièce', purchase_unit: 'carton',
  issue_unit: null, consumption_unit: null, units: SHEET.units, stock_value: 5000,
}] as unknown as StockRow[]

function open(user: UserContext, path: string) {
  auth.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: user.userId } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue(user)
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(storeService).getStock.mockResolvedValue(STOCK)
  service.listUnits.mockResolvedValue(UNITS)
  service.listCategories.mockResolvedValue(CATEGORIES)
  service.getItemSheet.mockResolvedValue(SHEET)
  service.saveItemUnits.mockResolvedValue(undefined)
  service.saveCategory.mockResolvedValue(undefined)
  service.setUnitActive.mockResolvedValue(undefined)
})

const draft = (key: string, unitName: string, quantity: string, inside = '', smaller = false): UnitDraft => ({ key, unit: unitName, quantity, inside, smaller })

describe('unités : calculs', () => {
  it('1 carton = 10 boîtes de 100 : 1000 pièces', () => {
    const all = [draft('a', 'carton', '10', 'b'), draft('b', 'boîte', '100')]
    expect(draftUnits(all[0], all)).toBe(1000)
    expect(checkUnits(all, 'pièce')).toBeNull()
  })
  it('refuse ce qui tourne en rond, se répète ou reprend l’unité de stock', () => {
    const loop = [draft('a', 'carton', '10', 'b'), draft('b', 'boîte', '2', 'a')]
    expect(checkUnits(loop, 'pièce')).toMatch(/nombre entier/)
    expect(checkUnits([draft('a', 'boite', '10'), draft('b', 'Boîte', '5')], 'pièce')).toMatch(/deux fois/)
    expect(checkUnits([draft('a', 'Pièce', '10')], 'pièce')).toMatch(/déjà l’unité de stock/)
    expect(checkUnits([draft('a', 'carton', '100001')], 'pièce')).toMatch(/au plus/)
    expect(checkUnits([draft('a', 'carton', '2,5')], 'pièce')).toMatch(/nombre entier/)
  })
  it('retirer la boîte fige le contenu du carton compté en boîtes', () => {
    const all = [draft('a', 'carton', '10', 'b'), draft('b', 'boîte', '100')]
    expect(withoutDraft(all, 'b')).toEqual([draft('a', 'carton', '1000')])
  })
  it('signale les emballages restés tels quels quand l’intérieur change', () => {
    const next = [{ unit: 'boîte', units: 50, smaller: false }, { unit: 'carton', units: 1000, smaller: false }]
    expect(leftBehind(changedUnits(SHEET.units, next), next).map((u) => u.unit)).toEqual(['carton'])
  })
  it('une unité changée depuis son choix ne passe pas', () => {
    expect(unitIssue({ unit: 'carton', units: 5 }, [{ unit: 'Carton', units: 5 }])).toBeNull()
    expect(unitIssue({ unit: 'carton', units: 5 }, [{ unit: 'carton', units: 10 }])).toMatch(/a changé/)
    expect(unitIssue({ unit: 'carton', units: 5 }, [])).toMatch(/a changé/)
    expect(unitIssue(null, [])).toBeNull()
  })
  it('affiche les quantités comptées, et seulement les comptes ronds', () => {
    expect(countedText(15, 'ramette', 'carton', 5)).toBe('15 ramettes (3 cartons)')
    expect(countedText(8, 'ramette', 'carton', 5)).toBe('8 ramettes')
    expect(countedText(8, 'ramette', null, null)).toBe('8 ramettes')
    expect(unitText({ unit: 'millilitre', units: 500, smaller: true }, 'flacon')).toBe('1 flacon = 500 millilitres')
    expect(countable([{ unit: 'millilitre', units: 500, smaller: true }, { unit: 'carton', units: 5, smaller: false }])).toHaveLength(1)
  })
  it('repère ce qui change ou disparaît, pas ce qui s’ajoute', () => {
    const next = [{ unit: 'carton', units: 1200, smaller: false }, { unit: 'sachet', units: 5, smaller: false }]
    expect(changedUnits(SHEET.units, next).map((c) => [c.before.unit, c.after?.units])).toEqual([['boîte', undefined], ['carton', 1200]])
  })
})

describe('unités d’un article', () => {
  it('changer une équivalence montre l’avant et l’après, et demande pourquoi', async () => {
    open(MAGASINIER, '/magasin/parametres/unites/i1')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier les unités' }))
    const form = screen.getByRole('form', { name: 'Unités de l’article' })
    expect(within(form).getByLabelText(/Unité de stock/)).toBeDisabled()
    const carton = within(form).getByRole('group', { name: 'Équivalence carton' })
    await userEvent.selectOptions(within(carton).getByLabelText('de'), 'boîte')
    await userEvent.clear(within(carton).getByLabelText('contient'))
    await userEvent.type(within(carton).getByLabelText('contient'), '12')
    expect(within(carton).getByText('1 carton = 1 200 pièces')).toBeInTheDocument()
    await userEvent.selectOptions(within(form).getByLabelText('On le distribue par'), 'boîte')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(service.saveItemUnits).not.toHaveBeenCalled()
    expect(within(form).getByRole('group', { name: 'Confirmer le changement' })).toHaveTextContent('1 carton = 1 000 pièces → 1 carton = 1 200 pièces')
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmer le changement' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('pourquoi')
    await userEvent.type(within(form).getByLabelText('Pourquoi ce changement'), 'Nouveau fournisseur')
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmer le changement' }))
    await waitFor(() => expect(service.saveItemUnits).toHaveBeenCalled())
    expect(service.saveItemUnits.mock.calls[0][0]).toEqual({
      itemId: 'i1', unitLabel: 'pièce', purchaseUnit: 'carton', issueUnit: 'boîte', consumptionUnit: '', reason: 'Nouveau fournisseur', expectedUpdatedAt: 'v1',
      units: [{ unit: 'boîte', units: 100, smaller: false }, { unit: 'carton', units: 1200, smaller: false }],
    })
  })
  it('ajouter une unité ne demande pas de motif, et une unité désactivée n’est pas proposée', async () => {
    service.getItemSheet.mockResolvedValue({ ...SHEET, purchase_unit: null, units: [] })
    open(MAGASINIER, '/magasin/parametres/unites/i1')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier les unités' }))
    const form = screen.getByRole('form', { name: 'Unités de l’article' })
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter un conditionnement' }))
    expect(within(form).queryByRole('option', { name: 'sac' })).not.toBeInTheDocument()
    await userEvent.selectOptions(within(form).getByLabelText('Un…'), 'carton')
    await userEvent.type(within(form).getByLabelText('contient'), '6')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveItemUnits).toHaveBeenCalled())
    expect(service.saveItemUnits.mock.calls[0][0]).toMatchObject({ units: [{ unit: 'carton', units: 6, smaller: false }], reason: '' })
  })
  it('qui n’a pas le droit regarde seulement', async () => {
    service.getItemSheet.mockResolvedValue({ ...SHEET, kind: 'MEDICAL', product_id: 'p1', can_edit: false })
    open(MAGASINIER, '/magasin/parametres/unites/i1')
    expect(await screen.findByText(/tenues par le pharmacien/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Modifier les unités' })).not.toBeInTheDocument()
  })
})

describe('listes', () => {
  it('une unité se désactive avec un motif, et dit combien d’articles l’utilisent', async () => {
    open(MAGASINIER, '/magasin/parametres/unites')
    const row = (await screen.findByRole('button', { name: 'Désactiver carton' })).closest('tr')!
    await waitFor(() => expect(within(row).getByText('1')).toBeInTheDocument())
    await userEvent.click(within(row).getByRole('button', { name: 'Désactiver carton' }))
    await userEvent.type(within(row).getByLabelText('Pourquoi la désactiver'), 'Plus utilisé')
    await userEvent.click(within(row).getByRole('button', { name: 'Désactiver' }))
    await waitFor(() => expect(service.setUnitActive).toHaveBeenCalled())
    expect(service.setUnitActive.mock.calls[0][0]).toEqual({ id: 'u-carton', active: false, reason: 'Plus utilisé', expectedUpdatedAt: 'v-carton' })
  })
  it('le magasinier ajoute une sous-catégorie de fournitures, et ne touche pas au médical', async () => {
    open(MAGASINIER, '/magasin/parametres/categories')
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter une sous-catégorie à Bureau' }))
    expect(within(screen.getByRole('region', { name: 'Articles médicaux' })).queryByRole('button')).not.toBeInTheDocument()
    const form = screen.getByRole('form', { name: 'Nouvelle catégorie' })
    await userEvent.type(within(form).getByLabelText('Nom'), 'Cartouches')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCategory).toHaveBeenCalled())
    expect(service.saveCategory.mock.calls[0][0]).toMatchObject({ id: null, kind: 'GENERAL', parentId: 'bur', code: '', name: 'Cartouches' })
  })
  it('le pharmacien tient les sous-catégories médicales, sans voir le stock du magasin', async () => {
    open(PHARMACIEN, '/magasin/parametres/categories')
    expect(await screen.findByRole('button', { name: 'Ajouter une sous-catégorie à Médicaments' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Modifier Bureau' })).not.toBeInTheDocument()
    expect(screen.queryByText('Valeur du stock')).not.toBeInTheDocument()
    expect(vi.mocked(storeService).getStock).not.toHaveBeenCalled()
  })
  it('les réglages restent fermés à qui demande des articles', async () => {
    open(ACCUEIL, '/magasin/parametres/unites')
    expect(await screen.findByText(/unités et les catégories/)).toBeInTheDocument()
    expect(service.listUnits).not.toHaveBeenCalled()
  })
})
