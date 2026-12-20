import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { checkCountDraft, varianceCategories } from './components/pharmacyChecks'
import * as pharmacyService from './services/pharmacyService'
import type { Inventory, InventoryDetail, InventoryLine, StockRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/pharmacyService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/pharmacyService')>()
  return {
    ...original,
    getStock: vi.fn(), listInventories: vi.fn(), getInventory: vi.fn(), startInventory: vi.fn(), addInventoryBatch: vi.fn(),
    recordInventoryCounts: vi.fn(), submitInventory: vi.fn(), reviewInventory: vi.fn(), cancelInventory: vi.fn(),
    listFacilityBatches: vi.fn(), listProducts: vi.fn(),
  }
})

const auth = vi.mocked(authService)
const service = vi.mocked(pharmacyService)

const BASE_USER = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const PHARMACIEN: UserContext = { ...BASE_USER, userId: 'u-ph', displayName: 'Pharmacien', permissions: ['pharmacy.view', 'pharmacy.inventory'] }
const DF: UserContext = { ...BASE_USER, userId: 'u-df', displayName: 'Paul Finances', permissions: ['pharmacy.view', 'pharmacy.inventory_approve'] }
const MEDECIN: UserContext = { ...BASE_USER, userId: 'u-med', displayName: 'Dr Mensah', permissions: ['pharmacy.request'] }

function inventory(over: Partial<Inventory> = {}): Inventory {
  return {
    id: 'inv1', organization_id: 'o1', facility_id: 'f1', inventory_number: 'INV-2026-000001', scope: 'PARTIAL', counted_on: '2026-12-20',
    note: null, status: 'OPEN', started_by: 'u-ph', started_at: '2026-12-20T20:00:00Z', submitted_by: null, submitted_at: null,
    returned_by: null, returned_at: null, return_note: null, approved_by: null, approved_at: null, approval_note: null,
    cancelled_by: null, cancelled_at: null, cancel_reason: null, participant_ids: ['u-ph'], request_id: null, created_at: '',
    created_by: null, updated_at: '2026-12-20T20:00:00.123Z', updated_by: null, started_by_name: 'Dr Agossou', submitted_by_name: null,
    returned_by_name: null, approved_by_name: null, cancelled_by_name: null,
    ...over,
  }
}

function line(over: Partial<InventoryLine> = {}): InventoryLine {
  return {
    id: 'l1', organization_id: 'o1', facility_id: 'f1', inventory_id: 'inv1', batch_id: 'b1', product_id: 'p-amox',
    theoretical_quantity: null, counted_quantity: null, unit_cost: null, difference: null, difference_value: null, reason: null,
    variance_category: null, counted_by: null, counted_at: null, created_at: '', created_by: null, updated_at: '', updated_by: null,
    product_name: 'Amoxicilline 500 mg', product_code: 'AMOX-500', dispensing_unit: 'gélule', batch_number: 'AMOX-L1',
    expiry_date: '2028-05-03', batch_status: 'AVAILABLE', batch_available: 100, counted_by_name: null,
    ...over,
  }
}

function detail(over: Partial<Inventory> = {}, lines: InventoryLine[] = [line()]): InventoryDetail {
  return { inventory: inventory(over), lines }
}

const COUNTED = [
  line({ theoretical_quantity: 100, counted_quantity: 90, difference: -10, difference_value: -3000, unit_cost: 300, reason: 'Boîte cassée',
    variance_category: 'BREAKAGE', counted_by: 'u-ph', counted_at: '2026-12-20T20:10:00Z', counted_by_name: 'Dr Agossou' }),
  line({ id: 'l2', batch_id: 'b2', product_name: 'Paracétamol 500 mg', batch_number: 'PARA-L1', theoretical_quantity: 50, counted_quantity: 50,
    difference: 0, difference_value: 0, counted_by: 'u-ph', counted_at: '2026-12-20T20:11:00Z' }),
]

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
  vi.clearAllMocks()
  service.getStock.mockResolvedValue([
    { product_id: 'p-amox', code: 'AMOX-500', name: 'Amoxicilline 500 mg', quantity_available: 100, quantity_blocked: 0, quantity_expired: 0 },
    { product_id: 'p-para', code: 'PARA-500', name: 'Paracétamol 500 mg', quantity_available: 0, quantity_blocked: 0, quantity_expired: 0 },
  ] as unknown as StockRow[])
  service.listInventories.mockResolvedValue([inventory({ status: 'APPROVED', id: 'inv0', inventory_number: 'INV-2026-000000', approved_at: '2026-12-01T10:00:00Z', approved_by_name: 'Paul Finances' })])
  service.getInventory.mockResolvedValue(detail())
  service.startInventory.mockResolvedValue(inventory() as never)
  service.recordInventoryCounts.mockResolvedValue(undefined)
  service.submitInventory.mockResolvedValue(undefined)
  service.reviewInventory.mockResolvedValue(undefined)
  service.cancelInventory.mockResolvedValue(undefined)
  service.addInventoryBatch.mockResolvedValue(undefined)
  service.listFacilityBatches.mockResolvedValue([])
  service.listProducts.mockResolvedValue([])
})

describe('contrôles du comptage', () => {
  it('écart = nature adaptée au sens + explication', () => {
    expect(checkCountDraft('A', { quantity: '100', category: '', reason: '' }, 100)).toBeNull()
    expect(checkCountDraft('A', { quantity: 'x', category: '', reason: '' }, 100)).toMatch(/en chiffres/)
    expect(checkCountDraft('A', { quantity: '90', category: '', reason: '' }, 100)).toMatch(/nature de l’écart/)
    expect(checkCountDraft('A', { quantity: '90', category: 'SURPLUS', reason: 'x' }, 100)).toMatch(/nature de l’écart/)
    expect(checkCountDraft('A', { quantity: '90', category: 'LOSS', reason: ' ' }, 100)).toMatch(/expliquez/)
    expect(checkCountDraft('A', { quantity: '110', category: 'SURPLUS', reason: 'trouvé' }, 100)).toBeNull()
    expect(varianceCategories(5)).not.toContain('LOSS')
    expect(varianceCategories(-5)).not.toContain('SURPLUS')
  })
})

describe('inventaires', () => {
  it('le pharmacien ouvre un inventaire de quelques produits', async () => {
    loginAs(PHARMACIEN)
    const router = renderAt('/pharmacie/inventaires')
    expect(await screen.findByRole('link', { name: 'INV-2026-000000' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir un inventaire' }))
    const form = await screen.findByRole('form', { name: 'Ouvrir un inventaire' })
    // Le paracétamol n'a plus de stock : rien à compter.
    expect(within(form).getByText(/Tout le magasin \(1 produits en stock\)/)).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('radio', { name: /quelques produits/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Ouvrir l’inventaire' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('au moins un produit')
    await userEvent.click(within(form).getByRole('checkbox', { name: /Amoxicilline/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Ouvrir l’inventaire' }))
    await waitFor(() => expect(service.startInventory).toHaveBeenCalled())
    expect(service.startInventory.mock.calls[0][0]).toMatchObject({ facilityId: 'f1', productIds: ['p-amox'] })
    await waitFor(() => expect(router.state.location.pathname).toBe('/pharmacie/inventaires/inv1'))
  })

  it('un inventaire en cours empêche d’en ouvrir un autre', async () => {
    loginAs(PHARMACIEN)
    service.listInventories.mockResolvedValue([inventory()])
    renderAt('/pharmacie/inventaires')
    expect(await screen.findByText(/en cours de comptage/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ouvrir un inventaire' })).not.toBeInTheDocument()
  })

  it('comptage : l’écart apparaît une fois la quantité tapée et doit être justifié', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/inventaires/inv1')
    const sheet = await screen.findByRole('region', { name: 'Feuille de comptage' })
    // Avant la saisie, le stock enregistré n'est pas montré (comptage sans influence).
    expect(within(sheet).queryByText('100 gélules')).not.toBeInTheDocument()
    await userEvent.type(within(sheet).getByLabelText(/^Compté : Amoxicilline/), '97')
    expect(within(sheet).getByText('−3')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Enregistrer les comptages/ }))
    expect(screen.getByRole('alert')).toHaveTextContent('nature de l’écart')
    const nature = within(sheet).getByLabelText(/^Nature de l’écart/)
    expect(within(nature).queryByRole('option', { name: /Excédent/ })).not.toBeInTheDocument()
    await userEvent.selectOptions(nature, 'LOSS')
    await userEvent.type(within(sheet).getByLabelText(/^Explication/), 'Boîte entamée jetée')
    await userEvent.click(screen.getByRole('button', { name: /Enregistrer les comptages/ }))
    await waitFor(() => expect(service.recordInventoryCounts).toHaveBeenCalled())
    expect(service.recordInventoryCounts.mock.calls[0][0]).toEqual({
      inventoryId: 'inv1', counts: [{ lineId: 'l1', quantity: 97, category: 'LOSS', reason: 'Boîte entamée jetée', countedAt: expect.any(String) }],
    })
    expect(await screen.findByText('1 comptage enregistré.')).toBeInTheDocument()
    expect(screen.getByText(/Encore 1 lot à compter/)).toBeInTheDocument()
  })

  it('sans écart, ni nature ni motif ne sont envoyés', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/inventaires/inv1')
    const sheet = await screen.findByRole('region', { name: 'Feuille de comptage' })
    await userEvent.type(within(sheet).getByLabelText(/^Compté : Amoxicilline/), '100')
    expect(within(sheet).queryByLabelText(/^Nature de l’écart/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Enregistrer les comptages/ }))
    await waitFor(() => expect(service.recordInventoryCounts).toHaveBeenCalled())
    expect(service.recordInventoryCounts.mock.calls[0][0].counts[0]).toEqual({ lineId: 'l1', quantity: 100, category: '', reason: '', countedAt: expect.any(String) })
  })

  it('tout est compté : le pharmacien soumet avec la version lue', async () => {
    loginAs(PHARMACIEN)
    service.getInventory.mockResolvedValue(detail({}, COUNTED))
    renderAt('/pharmacie/inventaires/inv1')
    await userEvent.click(await screen.findByRole('button', { name: 'Soumettre à la validation…' }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('1 écart : manquants −3 000 FCFA')
    await userEvent.click(screen.getByRole('button', { name: 'Oui, soumettre à la validation' }))
    await waitFor(() => expect(service.submitInventory).toHaveBeenCalled())
    expect(service.submitInventory.mock.calls[0][0]).toEqual({ id: 'inv1', expectedUpdatedAt: '2026-12-20T20:00:00.123Z' })
  })

  it('un recomptage non enregistré bloque la soumission', async () => {
    loginAs(PHARMACIEN)
    service.getInventory.mockResolvedValue(detail({}, COUNTED))
    renderAt('/pharmacie/inventaires/inv1')
    const sheet = await screen.findByRole('region', { name: 'Feuille de comptage' })
    await userEvent.selectOptions(within(sheet).getByLabelText('Afficher'), 'all')
    const input = within(sheet).getByLabelText(/^Compté : Paracétamol/)
    await userEvent.clear(input)
    await userEvent.type(input, '49')
    expect(screen.getByText(/Enregistrez d’abord vos? comptage/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Soumettre à la validation…' })).not.toBeInTheDocument()
  })

  it('conflit à la soumission : message clair', async () => {
    loginAs(PHARMACIEN)
    service.getInventory.mockResolvedValue(detail({}, COUNTED))
    service.submitInventory.mockRejectedValue(new ServiceError('Cet inventaire a été modifié entre-temps. Rechargez-le.', '40001'))
    renderAt('/pharmacie/inventaires/inv1')
    await userEvent.click(await screen.findByRole('button', { name: 'Soumettre à la validation…' }))
    await userEvent.click(screen.getByRole('button', { name: 'Oui, soumettre à la validation' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('vient d’être rechargé')
  })

  it('abandon : motif obligatoire', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/inventaires/inv1')
    await userEvent.click(await screen.findByRole('button', { name: 'Abandonner l’inventaire…' }))
    const form = screen.getByRole('form', { name: 'Abandonner l’inventaire' })
    await userEvent.click(within(form).getByRole('button', { name: 'Abandonner l’inventaire' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('pourquoi')
    await userEvent.type(within(form).getByLabelText('Motif de l’abandon'), 'Ouvert par erreur')
    await userEvent.click(within(form).getByRole('button', { name: 'Abandonner l’inventaire' }))
    await waitFor(() => expect(service.cancelInventory).toHaveBeenCalled())
    expect(service.cancelInventory.mock.calls[0][0]).toEqual({ id: 'inv1', reason: 'Ouvert par erreur', expectedUpdatedAt: '2026-12-20T20:00:00.123Z' })
  })

  it('le directeur financier valide un inventaire soumis', async () => {
    loginAs(DF)
    service.getInventory.mockResolvedValue(detail({ status: 'SUBMITTED', submitted_by: 'u-ph', submitted_at: '2026-12-20T20:20:00Z' }, COUNTED))
    renderAt('/pharmacie/inventaires/inv1')
    const panel = await screen.findByRole('region', { name: 'Validation de l’inventaire' })
    expect(panel).toHaveTextContent('1 écart : manquants −3 000 FCFA')
    // Par défaut, seuls les écarts sont listés.
    expect(screen.getByText('Boîte cassée')).toBeInTheDocument()
    expect(screen.queryByText('Paracétamol 500 mg')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Feuille de comptage' })).not.toBeInTheDocument()
    await userEvent.click(within(panel).getByRole('button', { name: 'Renvoyer au comptage…' }))
    await userEvent.click(within(panel).getByRole('button', { name: 'Renvoyer au comptage' }))
    expect(within(panel).getByRole('alert')).toHaveTextContent('recompter')
    await userEvent.click(within(panel).getByRole('button', { name: 'Revenir' }))
    await userEvent.click(within(panel).getByRole('button', { name: 'Valider l’inventaire…' }))
    expect(panel).toHaveTextContent('1 ajustement')
    await userEvent.click(within(panel).getByRole('button', { name: 'Oui, valider et corriger le stock' }))
    await waitFor(() => expect(service.reviewInventory).toHaveBeenCalled())
    expect(service.reviewInventory.mock.calls[0][0]).toEqual({
      id: 'inv1', decision: 'APPROVE', note: '', expectedUpdatedAt: '2026-12-20T20:00:00.123Z',
    })
  })

  it('un valideur qui a participé ne peut pas valider', async () => {
    loginAs({ ...DF, userId: 'u-ph' })
    service.getInventory.mockResolvedValue(detail({ status: 'SUBMITTED', submitted_by: 'u-ph', submitted_at: '2026-12-20T20:20:00Z' }, COUNTED))
    renderAt('/pharmacie/inventaires/inv1')
    expect(await screen.findByText(/Vous avez participé à cet inventaire/)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Validation de l’inventaire' })).not.toBeInTheDocument()
  })

  it('le médecin n’a pas accès aux inventaires', async () => {
    loginAs(MEDECIN)
    renderAt('/pharmacie/inventaires')
    expect(await screen.findByText(/accès/)).toBeInTheDocument()
    expect(service.listInventories).not.toHaveBeenCalled()
  })
})
