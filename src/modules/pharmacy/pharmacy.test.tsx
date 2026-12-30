import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { batchStatusChoices, daysUntil, exitChoices, formatSigned, pluralUnit } from './components/pharmacyDisplay'
import * as pharmacyService from './services/pharmacyService'
import type { BatchRow, ProductRow, StockRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/store/services/storeSettingsService', async (importOriginal) => ({ ...(await importOriginal<object>()), listUnits: vi.fn(async () => []), listCategories: vi.fn(async () => []), getItemSheet: vi.fn(() => new Promise(() => undefined)) }))
vi.mock('./services/pharmacyService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/pharmacyService')>()
  return {
    ...original,
    getStock: vi.fn(), getProductStock: vi.fn(), listBatchMovements: vi.fn(), setBatchStatus: vi.fn(), recordStockExit: vi.fn(),
  }
})

const auth = vi.mocked(authService)
const service = vi.mocked(pharmacyService)

const BASE_USER = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const PHARMACIEN: UserContext = {
  ...BASE_USER, userId: 'u-ph', displayName: 'Pharmacien',
  permissions: ['pharmacy.view', 'pharmacy.manage_stock', 'pharmacy.receive', 'pharmacy.dispense'],
}
const DF: UserContext = { ...BASE_USER, userId: 'u-df', displayName: 'Directeur financier', permissions: ['pharmacy.view', 'pharmacy.reports'] }
const MEDECIN: UserContext = { ...BASE_USER, userId: 'u-med', displayName: 'Dr Mensah', permissions: ['patient.view', 'pharmacy.request'] }

function stockRow(over: Partial<StockRow>): StockRow {
  return {
    product_id: 'p-para', code: 'PARA-500', name: 'Paracétamol 500 mg', category: 'MEDICATION', inn: 'paracétamol',
    form: 'comprimé', strength: '500 mg', dispensing_unit: 'comprimé', requires_prescription: false, status: 'ACTIVE',
    minimum_stock: 500, maximum_stock: null, quantity_available: 3400, quantity_blocked: 0, quantity_expired: 0,
    usable_batch_count: 2, next_expiry: '2027-02-03', out_of_stock: false, below_minimum: false, above_maximum: false,
    expiring_soon: true, has_expired_stock: false, has_quarantine: false, has_recalled: false, stock_value: 34000,
    ...over,
  }
}

const STOCK: StockRow[] = [
  stockRow({}),
  stockRow({
    product_id: 'p-sro', code: 'SRO', name: 'Sels de réhydratation orale', inn: null, form: 'sachet', strength: null,
    dispensing_unit: 'sachet', minimum_stock: 100, quantity_available: 60, below_minimum: true, expiring_soon: false,
    next_expiry: '2028-11-20', stock_value: 6000,
  }),
  stockRow({
    product_id: 'p-genta', code: 'GENTA-80', name: 'Gentamicine 80 mg', inn: 'gentamicine', form: 'ampoule', dispensing_unit: 'ampoule',
    minimum_stock: 0, quantity_available: 200, quantity_expired: 20, has_expired_stock: true, expiring_soon: false, stock_value: 30000,
  }),
]

const PRODUCT = {
  id: 'p-genta', organization_id: 'o1', code: 'GENTA-80', name: 'Gentamicine 80 mg', category: 'MEDICATION', inn: 'gentamicine',
  brand_name: null, form: 'ampoule', strength: '80 mg', dispensing_unit: 'ampoule', purchase_unit: null, units_per_purchase_unit: 1,
  medication_id: null, requires_prescription: true, minimum_stock: 0, maximum_stock: null, storage_conditions: null,
  status: 'ACTIVE', status_reason: null, created_at: '', created_by: null, updated_at: '', updated_by: null,
} as unknown as ProductRow

function batch(over: Partial<BatchRow>): BatchRow {
  return {
    id: 'b2', organization_id: 'o1', facility_id: 'f1', product_id: 'p-genta', batch_number: 'GENTA-L2',
    manufactured_on: null, expiry_date: '2028-01-05', receipt_id: 'r1', supplier_id: 's1', unit_cost: 150,
    quantity_received: 200, quantity_available: 200, status: 'AVAILABLE', status_reason: null, status_changed_at: null,
    status_changed_by: null, created_at: '', created_by: null, updated_at: '2026-12-20T10:00:00Z', updated_by: null,
    ...over,
  } as BatchRow
}

const BATCHES: BatchRow[] = [
  batch({ id: 'b1', batch_number: 'GENTA-L1', expiry_date: '2020-01-01', quantity_received: 20, quantity_available: 20 }),
  batch({}),
  batch({ id: 'b0', batch_number: 'GENTA-L0', quantity_available: 0, quantity_received: 10 }),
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
  service.getStock.mockResolvedValue(STOCK)
  service.getProductStock.mockResolvedValue({ product: PRODUCT, batches: BATCHES, expiryAlertDays: 90 })
  service.listBatchMovements.mockResolvedValue([])
  service.setBatchStatus.mockResolvedValue(undefined)
  service.recordStockExit.mockResolvedValue(undefined)
})

describe('affichage', () => {
  it('jours avant péremption, quantités signées', () => {
    expect(daysUntil('2026-12-30', '2026-12-20')).toBe(10)
    expect(daysUntil('2026-12-10', '2026-12-20')).toBe(-10)
    expect(formatSigned(200)).toBe('+200')
    expect(formatSigned(-1500).replace(/\s/g, ' ')).toBe('−1 500')
  })

  it('statuts et sorties proposés selon le lot', () => {
    expect(batchStatusChoices('AVAILABLE')).toEqual(['QUARANTINE', 'SUSPENDED', 'RECALLED', 'DAMAGED'])
    expect(batchStatusChoices('RECALLED')).toEqual([])
    expect(exitChoices({ status: 'AVAILABLE', expiry_date: '2030-01-01' }, 'ACTIVE', '2026-12-20')).toEqual(['LOSS', 'DAMAGE'])
    expect(exitChoices({ status: 'RECALLED', expiry_date: '2020-01-01' }, 'ACTIVE', '2026-12-20'))
      .toEqual(['LOSS', 'DAMAGE', 'EXPIRY', 'RECALL'])
    expect(exitChoices({ status: 'AVAILABLE', expiry_date: '2030-01-01' }, 'WITHDRAWN', '2026-12-20')).toContain('RECALL')
  })
})

describe('formats', () => {
  it('unités au pluriel', () => {
    expect(pluralUnit('ampoule', 1)).toBe('ampoule')
    expect(pluralUnit('ampoule', 2)).toBe('ampoules')
    expect(pluralUnit('plaquette de 24', 3)).toBe('plaquettes de 24')
    expect(pluralUnit('flacons', 3)).toBe('flacons')
  })

  it('un lot périmé ne redevient pas disponible', () => {
    expect(batchStatusChoices('QUARANTINE', true)).toEqual(['SUSPENDED', 'RECALLED', 'DAMAGED'])
  })
})

describe('menu et accès', () => {
  it('le menu montre la pharmacie à qui voit le stock', async () => {
    loginAs(DF)
    renderAt('/')
    const nav = await screen.findByRole('navigation', { name: 'Menu principal' })
    expect(await within(nav).findByRole('link', { name: /pharmacie/i })).toHaveAttribute('href', '/pharmacie')
  })

  it('le médecin n’a pas accès au stock', async () => {
    loginAs(MEDECIN)
    renderAt('/pharmacie/catalogue')
    expect(await screen.findByText(/ne donne pas accès au stock de la pharmacie/i)).toBeInTheDocument()
    expect(service.getStock).not.toHaveBeenCalled()
  })
})

describe('état du stock', () => {
  it('liste les produits avec leurs alertes et la valeur totale', async () => {
    loginAs(DF)
    renderAt('/pharmacie')
    expect(await screen.findByRole('link', { name: 'Paracétamol 500 mg' })).toHaveAttribute('href', '/pharmacie/produits/p-para')
    expect(service.getStock).toHaveBeenCalledWith('f1')
    const sro = screen.getByRole('link', { name: 'Sels de réhydratation orale' }).closest('tr')!
    expect(within(sro).getByText('Sous le minimum')).toBeInTheDocument()
    expect(screen.getByText(/70\s000 FCFA/)).toBeInTheDocument()
  })

  it('un produit suspendu ne compte pas comme utilisable', async () => {
    loginAs(DF)
    service.getStock.mockResolvedValue([stockRow({ status: 'SUSPENDED', stock_value: 34000 }), STOCK[1]])
    renderAt('/pharmacie')
    const row = (await screen.findByRole('link', { name: 'Paracétamol 500 mg' })).closest('tr')!
    expect(within(row).getByText(/ne sortent plus/)).toBeInTheDocument()
    expect(within(row).getByText('Produit suspendu')).toBeInTheDocument()
    expect(screen.getByText(/6\s000 FCFA/, { selector: 'strong' })).toBeInTheDocument()
  })

  it('filtre et recherche', async () => {
    loginAs(DF)
    renderAt('/pharmacie')
    await screen.findByRole('link', { name: 'Paracétamol 500 mg' })
    await userEvent.click(screen.getByRole('button', { name: 'Lots périmés à sortir (1)' }))
    expect(screen.getByRole('link', { name: 'Gentamicine 80 mg' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Paracétamol 500 mg' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Tous les produits (3)' }))
    await userEvent.type(screen.getByLabelText('Rechercher un produit'), 'paracetamol')
    expect(screen.getByRole('link', { name: 'Paracétamol 500 mg' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Gentamicine 80 mg' })).not.toBeInTheDocument()
  })
})

describe('lots d’un produit', () => {
  it('lecture seule pour le directeur financier, lots vides masqués', async () => {
    loginAs(DF)
    renderAt('/pharmacie/produits/p-genta')
    expect(await screen.findByText('GENTA-L1')).toBeInTheDocument()
    expect(screen.getByText('Périmé')).toBeInTheDocument()
    expect(screen.queryByText('GENTA-L0')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Sortir du stock/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByLabelText(/afficher les lots vides/i))
    expect(screen.getByText('GENTA-L0')).toBeInTheDocument()
  })

  it('historique d’un lot', async () => {
    loginAs(DF)
    service.listBatchMovements.mockResolvedValue([{
      id: 'm1', movement_type: 'RECEIPT', quantity: 200, reason: null, document_reference: null,
      performed_at: '2026-11-20T09:00:00Z', performed_by_name: 'Pharmacien',
    } as never])
    renderAt('/pharmacie/produits/p-genta')
    await screen.findByText('GENTA-L2')
    await userEvent.click(within(screen.getByText('GENTA-L2').closest('tr')!).getByRole('button', { name: 'Historique du lot GENTA-L2' }))
    expect(await screen.findByText('Réception')).toBeInTheDocument()
    expect(screen.getByText('+200')).toBeInTheDocument()
    expect(service.listBatchMovements).toHaveBeenCalledWith('b2')
  })

  it('le pharmacien sort un lot périmé après confirmation', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/produits/p-genta')
    await screen.findByText('GENTA-L1')
    await userEvent.click(screen.getByRole('button', { name: 'Sortir du stock : lot GENTA-L1' }))
    const form = screen.getByRole('form', { name: 'Sortie du lot GENTA-L1' })
    await userEvent.click(within(form).getByRole('button', { name: 'Sortir du stock' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Choisissez le type de sortie.')
    await userEvent.selectOptions(within(form).getByLabelText('Type de sortie'), 'EXPIRY')
    await userEvent.click(within(form).getByRole('button', { name: 'Sortir du stock' }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Sortir 20 ampoules du lot GENTA-L1 pour « péremption »')
    await userEvent.click(screen.getByRole('button', { name: 'Oui, sortir du stock' }))
    await waitFor(() => expect(service.recordStockExit).toHaveBeenCalled())
    expect(service.recordStockExit.mock.calls[0][0]).toMatchObject({ batchId: 'b1', type: 'EXPIRY', quantity: null })
  })

  it('une perte exige un motif et pas plus que le lot', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/produits/p-genta')
    await screen.findByText('GENTA-L2')
    await userEvent.click(screen.getByRole('button', { name: 'Sortir du stock : lot GENTA-L2' }))
    const form = screen.getByRole('form', { name: 'Sortie du lot GENTA-L2' })
    await userEvent.selectOptions(within(form).getByLabelText('Type de sortie'), 'LOSS')
    expect(within(form).queryByRole('option', { name: 'Péremption' })).not.toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText(/Quantité/), '250')
    await userEvent.click(within(form).getByRole('button', { name: 'Sortir du stock' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Il ne reste que 200 ampoules dans ce lot.')
    await userEvent.clear(within(form).getByLabelText(/Quantité/))
    await userEvent.type(within(form).getByLabelText(/Quantité/), '5')
    await userEvent.click(within(form).getByRole('button', { name: 'Sortir du stock' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Indiquez le motif')
    await userEvent.type(within(form).getByLabelText('Motif'), 'Ampoules cassées')
    await userEvent.click(within(form).getByRole('button', { name: 'Sortir du stock' }))
    await userEvent.click(screen.getByRole('button', { name: 'Oui, sortir du stock' }))
    await waitFor(() => expect(service.recordStockExit).toHaveBeenCalled())
    expect(service.recordStockExit.mock.calls[0][0]).toMatchObject({ batchId: 'b2', type: 'LOSS', quantity: 5, reason: 'Ampoules cassées' })
  })

  it('un nouvel envoi après une erreur réseau garde la même opération', async () => {
    loginAs(PHARMACIEN)
    service.recordStockExit.mockRejectedValueOnce(new ServiceError('Une erreur est survenue. Vérifiez le réseau puis réessayez.'))
    renderAt('/pharmacie/produits/p-genta')
    await screen.findByText('GENTA-L2')
    await userEvent.click(screen.getByRole('button', { name: 'Sortir du stock : lot GENTA-L2' }))
    const form = screen.getByRole('form', { name: 'Sortie du lot GENTA-L2' })
    await userEvent.selectOptions(within(form).getByLabelText('Type de sortie'), 'DAMAGE')
    await userEvent.type(within(form).getByLabelText(/Quantité/), '3')
    await userEvent.type(within(form).getByLabelText('Motif'), 'Ampoules fêlées')
    await userEvent.click(within(form).getByRole('button', { name: 'Sortir du stock' }))
    await userEvent.click(screen.getByRole('button', { name: 'Oui, sortir du stock' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Vérifiez le réseau')
    await userEvent.click(within(form).getByRole('button', { name: 'Sortir du stock' }))
    await userEvent.click(screen.getByRole('button', { name: 'Oui, sortir du stock' }))
    await waitFor(() => expect(service.recordStockExit).toHaveBeenCalledTimes(2))
    expect(service.recordStockExit.mock.calls[1][0].requestId).toBe(service.recordStockExit.mock.calls[0][0].requestId)
    expect(service.getProductStock.mock.calls.length).toBeGreaterThan(1)
  })

  it('un lot périmé n’est jamais proposé « disponible »', async () => {
    loginAs(PHARMACIEN)
    service.getProductStock.mockResolvedValue({
      product: PRODUCT, expiryAlertDays: 90,
      batches: [batch({ id: 'b1', batch_number: 'GENTA-L1', expiry_date: '2020-01-01', status: 'QUARANTINE' })],
    })
    renderAt('/pharmacie/produits/p-genta')
    await screen.findByText('GENTA-L1')
    await userEvent.click(screen.getByRole('button', { name: 'Changer le statut du lot GENTA-L1' }))
    const select = within(screen.getByRole('form', { name: 'Statut du lot GENTA-L1' })).getByLabelText('Nouveau statut')
    expect(within(select).queryByRole('option', { name: 'Disponible' })).not.toBeInTheDocument()
  })

  it('un statut définitif est confirmé ; l’erreur de la base s’affiche', async () => {
    loginAs(PHARMACIEN)
    service.setBatchStatus.mockRejectedValue(new ServiceError('Ce lot a été modifié entre-temps. Rechargez-le.', '40001'))
    renderAt('/pharmacie/produits/p-genta')
    await screen.findByText('GENTA-L2')
    await userEvent.click(screen.getByRole('button', { name: 'Changer le statut du lot GENTA-L2' }))
    const form = screen.getByRole('form', { name: 'Statut du lot GENTA-L2' })
    await userEvent.selectOptions(within(form).getByLabelText('Nouveau statut'), 'RECALLED')
    await userEvent.type(within(form).getByLabelText('Motif'), 'Avis de rappel ABMed n° 12')
    await userEvent.click(within(form).getByRole('button', { name: 'Changer le statut' }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('C’est définitif')
    await userEvent.click(screen.getByRole('button', { name: 'Oui, confirmer' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Ce lot a été modifié entre-temps')
    expect(service.setBatchStatus.mock.calls[0][0]).toEqual({
      batchId: 'b2', status: 'RECALLED', reason: 'Avis de rappel ABMed n° 12', expectedUpdatedAt: '2026-12-20T10:00:00Z',
    })
  })
})
