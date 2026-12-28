import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as purchasingService from '@/modules/purchasing/services/purchasingService'
import { checkLevels, checkServe, checkTransfer, receiptLineIssue, requestLineIssue, type ReceiptLineDraft, type RequestLineDraft } from './components/storeChecks'
import { toRestock } from './components/storeDisplay'
import * as storeService from './services/storeService'
import type { AvailabilityRow, Handover, HandoverLine, RequestDetail, StockRow, StoreRequest, StoreRequestItemRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/storeService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/storeService')>()
  return { ...original, ...Object.fromEntries(Object.keys(original).filter((k) => k !== 'LIST_LIMIT').map((k) => [k, vi.fn()])) }
})
vi.mock('@/modules/purchasing/services/purchasingService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/purchasing/services/purchasingService')>()
  return { ...original, listRequests: vi.fn(), listStoreNeeds: vi.fn() }
})

const auth = vi.mocked(authService)
const service = vi.mocked(storeService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const MAGASINIER: UserContext = {
  ...BASE, userId: 'u-mag', displayName: 'Firmin', permissions: ['store.view', 'store.manage_catalog', 'store.receive', 'store.issue', 'store.manage_stock'],
}
const ACCUEIL: UserContext = { ...BASE, userId: 'u-acc', displayName: 'Awa', permissions: ['store.request'] }
const PHARMACIEN: UserContext = { ...BASE, userId: 'u-ph', displayName: 'Dr Agossou', permissions: ['store.request', 'pharmacy.view', 'pharmacy.manage_stock', 'pharmacy.receive'] }

function stock(over: Partial<StockRow> = {}): StockRow {
  return {
    item_id: 'i-pap', kind: 'GENERAL', category: 'OFFICE', code: '', name: 'Papier A4', unit_label: 'ramette', purchase_unit: 'carton', units_per_purchase_unit: 5,
    status: 'ACTIVE', storage_location: 'Étagère B', critical_level: 10, maximum_level: 40, quantity_available: 8, quantity_blocked: 0, quantity_expired: 0,
    quantity_awaited: 0, next_expiry: '', at_critical: true, out_of_stock: false, expiring_soon: false, stock_value: 20000, updated_at: 'v1', ...over,
  }
}
const SAVON = stock({ item_id: 'i-sav', name: 'Savon liquide', category: 'CLEANING', unit_label: 'bidon', units_per_purchase_unit: 1, quantity_available: 30, at_critical: false })
const GANTS = stock({ item_id: 'i-gan', name: 'Gants', kind: 'MEDICAL', category: 'CONSUMABLE', unit_label: 'paire', at_critical: false, units_per_purchase_unit: 50 })

function request(over: Partial<StoreRequest> = {}): StoreRequest {
  return {
    id: 'r1', organization_id: 'o1', facility_id: 'f1', request_number: 'DMG-2026-000001', destination: 'SERVICE', service_id: 's1', requested_by: 'u-acc',
    requested_at: '2026-12-28T09:00:00Z', priority: 'NORMAL', reason: 'Plus de papier', status: 'SUBMITTED', ended_at: null, ended_by: null, end_reason: null,
    request_id: null, created_at: '', created_by: 'u-acc', updated_at: 'v1', updated_by: null, service_name: 'Accueil', requested_by_name: 'Awa',
    ended_by_name: null, item_count: 1, in_transit: false, ...over,
  }
}
function item(over: Partial<StoreRequestItemRow> = {}): StoreRequestItemRow {
  return {
    id: 'ri1', organization_id: 'o1', store_request_id: 'r1', line_no: 1, item_id: 'i-pap', description: 'Papier A4', unit_label: 'ramette',
    quantity_requested: 12, quantity_served: 0, note: null, created_at: '', created_by: null, updated_at: '', updated_by: null, ...over,
  }
}
const line = (over: Partial<HandoverLine> = {}): HandoverLine => ({
  movement_id: 'm1', item_id: 'i-gan', product_id: 'p1', name: 'Gants', unit_label: 'paire', batch_number: 'G1', expiry_date: '2028-03-31',
  quantity: 100, quantity_refused: 0, refusal_reason: '', usable: true, ...over,
})
const handover = (over: Partial<Handover> = {}): Handover => ({
  id: 'h1', organization_id: 'o1', facility_id: 'f1', handover_number: 'BSM-2026-000001', store_request_id: 'r1', handed_by: 'u-mag', handed_at: '2026-12-28T10:00:00Z',
  status: 'IN_TRANSIT', received_by: null, received_at: null, cancelled_at: null, cancelled_by: null, cancel_reason: null, client_request_id: null, created_at: '', created_by: null, handed_by_name: 'Firmin', received_by_name: null,
  lines: [line()], ...over,
})
const detail = (over: Partial<RequestDetail> = {}): RequestDetail => ({ request: request(), items: [item()], handovers: [], ...over })
const AVAILABLE: AvailabilityRow[] = [
  { item_id: 'i-pap', category: 'OFFICE', name: 'Papier A4', unit_label: 'ramette', quantity_available: 8, quantity_awaited: 0 },
  { item_id: 'i-sav', category: 'CLEANING', name: 'Savon liquide', unit_label: 'bidon', quantity_available: 30, quantity_awaited: 0 },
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
  vi.resetAllMocks()
  vi.mocked(purchasingService.listRequests).mockResolvedValue([])
  service.getStock.mockResolvedValue([stock(), SAVON, GANTS])
  service.listSuppliers.mockResolvedValue([
    { id: 'sup-pap', name: 'Papeterie', status: 'PENDING', supplies_health_products: false, authorization_expires_on: null },
    { id: 'sup-gro', name: 'Grossiste', status: 'APPROVED', supplies_health_products: true, authorization_expires_on: '2099-01-01' },
  ])
  service.listRequests.mockResolvedValue([request()])
  service.listTransfers.mockResolvedValue([])
  service.getRequest.mockResolvedValue(detail())
  service.getAvailability.mockResolvedValue(AVAILABLE)
  service.listServices.mockResolvedValue([{ id: 's1', name: 'Accueil' }])
  service.listReceivers.mockResolvedValue([{ user_id: 'u-acc', display_name: 'Awa', roles: 'Accueil' }, { user_id: 'u-inf', display_name: 'Rita', roles: 'Infirmier' }])
})

describe('contrôles', () => {
  it('le stock maximum dépasse le seuil', () => {
    expect(checkLevels('10', '')).toBeNull()
    expect(checkLevels('0', '5')).toBeNull()
    expect(checkLevels('10', '10')).toMatch(/dépasser/)
    expect(checkLevels('', '')).toMatch(/seuil critique/)
  })
  it('propose de remonter au maximum, sinon au double du seuil', () => {
    expect(toRestock(stock())).toBe(32)
    expect(toRestock(stock({ maximum_level: null as never }))).toBe(12)
    expect(toRestock(stock({ quantity_available: 50 }))).toBe(0)
  })
  it('un produit médical entre avec son lot et une péremption à venir', () => {
    const l: ReceiptLineDraft = { key: 'a', itemId: 'i-gan', batchNumber: '', expiry: '', quantity: '5', inPacks: false, cost: '' }
    expect(receiptLineIssue(l, [GANTS], '2026-12-28')).toMatch(/lot/)
    expect(receiptLineIssue({ ...l, batchNumber: 'A', expiry: '11/2026' }, [GANTS], '2026-12-28')).toMatch(/périmé/)
    expect(receiptLineIssue({ ...l, batchNumber: 'A', expiry: '12/2026' }, [GANTS], '2026-12-28')).toBeNull()
    expect(receiptLineIssue({ ...l, itemId: 'i-pap' }, [stock()], '2026-12-28')).toBeNull()
  })
  it('un article se demande une fois, ou se décrit', () => {
    const l: RequestLineDraft = { key: 'a', itemId: 'i-pap', free: false, description: '', unitLabel: '', quantity: '2', note: '' }
    expect(requestLineIssue(l, [], AVAILABLE)).toBeNull()
    expect(requestLineIssue(l, [{ ...l, key: 'b' }], AVAILABLE)).toMatch(/déjà/)
    expect(requestLineIssue({ ...l, free: true }, [], AVAILABLE)).toMatch(/écrivez/)
    expect(requestLineIssue({ ...l, free: true, description: 'Multiprise', quantity: '0' }, [], AVAILABLE)).toMatch(/quantité/)
  })
  it('on ne remet ni plus que demandé ni plus que le stock', () => {
    const have = new Map([['i-pap', 8]])
    expect(checkServe([item()], { ri1: '8' }, have)).toBeNull()
    expect(checkServe([item()], { ri1: '9' }, have)).toMatch(/8 ramettes au magasin/)
    expect(checkServe([item({ quantity_served: 6 })], { ri1: '7' }, have)).toMatch(/6 ramettes à remettre/)
    expect(checkServe([item()], { ri1: '' }, have)).toMatch(/au moins une/)
  })
  it('un refus de la pharmacie se motive', () => {
    expect(checkTransfer([line()], {})).toMatch(/acceptée/)
    expect(checkTransfer([line()], { m1: { accepted: '90', outcome: '', reason: '', quarantine: false } })).toMatch(/abîmé, manquant/)
    expect(checkTransfer([line()], { m1: { accepted: '90', outcome: 'MISSING', reason: '', quarantine: false } })).toMatch(/pourquoi/)
    expect(checkTransfer([line({ usable: false })], { m1: { accepted: '100', outcome: '', reason: '', quarantine: false } })).toMatch(/bloqué/)
    expect(checkTransfer([line()], { m1: { accepted: '0', outcome: 'DAMAGED', reason: 'Écrasé', quarantine: false } })).toBeNull()
  })
})

describe('magasinier', () => {
  it('voit les articles au seuil critique et quoi commander', async () => {
    loginAs(MAGASINIER)
    renderAt('/magasin?filtre=critical')
    const row = await screen.findByRole('row', { name: /Papier A4/ })
    expect(row).toHaveTextContent('Seuil critique atteint')
    expect(row).toHaveTextContent('à commander : 7 cartons (35 ramettes)')
    expect(screen.queryByRole('link', { name: 'Savon liquide' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Tous les articles/ }))
    expect(screen.getByRole('link', { name: 'Savon liquide' })).toBeInTheDocument()
  })

  it('remet ce qu’il a au demandeur, une seule fois', async () => {
    loginAs(MAGASINIER)
    service.serveRequest.mockResolvedValue(handover())
    renderAt('/magasin/demandes/r1')
    const form = await screen.findByRole('form', { name: 'Remettre au service' })
    expect(within(form).getByLabelText('Papier A4 (ramette)')).toHaveValue('8')
    await waitFor(() => expect(within(form).getByLabelText('Personne qui reçoit')).toHaveValue('u-acc'))
    await userEvent.dblClick(within(form).getByRole('button', { name: 'Confirmer la remise' }))
    await waitFor(() => expect(service.serveRequest).toHaveBeenCalledTimes(1))
    expect(service.serveRequest.mock.calls[0][0]).toMatchObject({ id: 'r1', receivedBy: 'u-acc', items: [{ requestItemId: 'ri1', quantity: 8 }] })
  })

  it('après un refus de la base, garde le motif, la personne et la quantité saisies', async () => {
    loginAs(MAGASINIER)
    service.serveRequest.mockRejectedValue(new ServiceError('Il n’en reste que 3.', '22023'))
    renderAt('/magasin/demandes/r1')
    const form = await screen.findByRole('form', { name: 'Remettre au service' })
    await screen.findByRole('option', { name: /Rita/ })
    await userEvent.selectOptions(within(form).getByLabelText('Personne qui reçoit'), 'u-inf')
    await userEvent.clear(within(form).getByLabelText('Papier A4 (ramette)'))
    await userEvent.type(within(form).getByLabelText('Papier A4 (ramette)'), '5')
    service.getAvailability.mockResolvedValue([{ ...AVAILABLE[0], quantity_available: 3 }])
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmer la remise' }))
    expect(await screen.findByText('Il n’en reste que 3.')).toBeInTheDocument()
    expect(await screen.findByText(/au magasin : 3 ramettes/)).toBeInTheDocument()
    expect(screen.getByLabelText('Personne qui reçoit')).toHaveValue('u-inf')
    expect(screen.getByLabelText('Papier A4 (ramette)')).toHaveValue('5')
  })

  it('annule une remise mal notée', async () => {
    loginAs(MAGASINIER)
    service.getRequest.mockResolvedValue(detail({
      request: request({ status: 'SERVED' }), items: [item({ quantity_served: 12 })],
      handovers: [handover({ status: 'RECEIVED', handed_at: new Date().toISOString(), received_at: new Date().toISOString(), received_by: 'u-acc', received_by_name: 'Awa' })],
    }))
    service.cancelHandover.mockResolvedValue()
    renderAt('/magasin/demandes/r1')
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler la remise…' }))
    await userEvent.type(screen.getByLabelText('Motif'), 'Mauvaise quantité')
    await userEvent.click(screen.getByRole('button', { name: 'Annuler la remise' }))
    await waitFor(() => expect(service.cancelHandover.mock.calls[0][0]).toEqual({ id: 'h1', reason: 'Mauvaise quantité' }))
  })

  it('rattache à une fiche un article demandé en toutes lettres', async () => {
    loginAs(MAGASINIER)
    service.getRequest.mockResolvedValue(detail({ items: [item({ item_id: null, description: 'Savon mains', unit_label: 'pièce', quantity_requested: 2 })] }))
    service.linkRequestItem.mockResolvedValue()
    renderAt('/magasin/demandes/r1')
    await userEvent.click(await screen.findByRole('button', { name: 'Rattacher à une fiche…' }))
    await userEvent.selectOptions(screen.getByLabelText('Fiche de l’article'), 'i-sav')
    await userEvent.click(screen.getByRole('button', { name: 'Rattacher' }))
    await waitFor(() => expect(service.linkRequestItem.mock.calls[0][0]).toEqual({ requestItemId: 'ri1', itemId: 'i-sav', quantity: 2 }))
  })

  it('au seuil critique, demande l’achat par catégorie', async () => {
    loginAs({ ...MAGASINIER, permissions: [...MAGASINIER.permissions, 'purchasing.request'] })
    vi.mocked(purchasingService.listStoreNeeds).mockResolvedValue([
      { kind: 'GENERAL', suggested_quantity: 7 }, { kind: 'MEDICAL', suggested_quantity: 0 },
    ] as never)
    const router = renderAt('/magasin')
    await userEvent.click(await screen.findByRole('button', { name: /Acheter des articles non médicaux \(1\)/ }))
    expect(screen.queryByRole('button', { name: /articles médicaux/ })).not.toBeInTheDocument()
    expect(router.state.location.search).toBe('?type=achat-non-medical')
  })

  it('un article pas tenu au magasin arrive tout préparé dans la demande d’achat', async () => {
    loginAs({ ...MAGASINIER, permissions: [...MAGASINIER.permissions, 'purchasing.request'] })
    service.getRequest.mockResolvedValue(detail({ items: [item({ item_id: null, description: 'Multiprise', unit_label: 'pièce', quantity_requested: 2 })] }))
    const router = renderAt('/magasin/demandes/r1')
    const link = await screen.findByRole('link', { name: 'article non médical' })
    await userEvent.click(link)
    expect(router.state.location.state).toMatchObject({ prefill: { lines: [{ description: 'Multiprise', unitLabel: 'pièce', quantity: '2' }] } })
  })

  it('dit pourquoi il ne sert pas une demande', async () => {
    loginAs(MAGASINIER)
    service.endRequest.mockResolvedValue()
    renderAt('/magasin/demandes/r1')
    await userEvent.click(await screen.findByRole('button', { name: 'Ne pas servir la demande…' }))
    await userEvent.click(screen.getByRole('button', { name: 'Ne pas servir la demande' }))
    expect(screen.getByRole('alert')).toHaveTextContent('motif')
    await userEvent.type(screen.getByLabelText('Motif'), 'Rupture')
    await userEvent.click(screen.getByRole('button', { name: 'Ne pas servir la demande' }))
    await waitFor(() => expect(service.endRequest.mock.calls[0][0]).toEqual({ id: 'r1', reason: 'Rupture' }))
  })

  it('un fournisseur non agréé ne livre que des fournitures', async () => {
    loginAs(MAGASINIER)
    service.recordReceipt.mockRejectedValue(new ServiceError('Refusé par la base.', '22023'))
    renderAt('/magasin/entrees/nouvelle')
    const form = await screen.findByRole('form', { name: 'Nouvelle entrée' })
    const article = within(form).getByLabelText('Article')
    await userEvent.selectOptions(within(form).getByLabelText('Fournisseur'), 'sup-gro')
    expect(within(article).getByRole('option', { name: 'Gants' })).toBeInTheDocument()
    await userEvent.selectOptions(within(form).getByLabelText('Fournisseur'), 'sup-pap')
    expect(within(article).queryByRole('option', { name: 'Gants' })).not.toBeInTheDocument()
    await userEvent.selectOptions(article, 'i-pap')
    await userEvent.selectOptions(within(form).getByLabelText('Compté en'), 'packs')
    await userEvent.type(within(form).getByLabelText('Quantité (en cartons)'), '4')
    await userEvent.type(within(form).getByLabelText(/Coût pour 1 carton/), '12 500')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer l’entrée' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('facture')
    await userEvent.type(within(form).getByLabelText('N° de facture'), 'F-1')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer l’entrée' }))
    expect(await within(form).findByText('Refusé par la base.')).toBeInTheDocument()
    expect(service.recordReceipt.mock.calls[0][0]).toMatchObject({
      kind: 'DELIVERY', supplierId: 'sup-pap', invoiceNumber: 'F-1',
      lines: [{ itemId: 'i-pap', batchNumber: null, expiryDate: null, quantity: 4, inPacks: true, cost: 12500 }],
    })
  })
})

describe('demandeurs', () => {
  it('un service demande un article du magasin et un autre qui n’y est pas', async () => {
    loginAs(ACCUEIL)
    service.submitRequest.mockResolvedValue(request({ id: 'r-new' }))
    const router = renderAt('/demandes/nouvelle')
    const form = await screen.findByRole('form', { name: 'Nouvelle demande au magasin' })
    await userEvent.selectOptions(within(form).getByLabelText('Service qui demande'), 's1')
    await userEvent.type(within(form).getByLabelText('Pourquoi cette demande'), 'Fin du mois')
    await userEvent.selectOptions(within(form).getByLabelText('Article'), 'i-pap')
    await userEvent.type(within(form).getByLabelText('Quantité (ramette)'), '12')
    expect(form).toHaveTextContent('le reste viendra plus tard')
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter à la demande' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter un article' }))
    await userEvent.click(within(form).getByLabelText('L’article n’est pas dans la liste'))
    await userEvent.type(within(form).getByLabelText('Article dont vous avez besoin'), 'Multiprise')
    await userEvent.type(within(form).getByLabelText('Quantité'), '2')
    await userEvent.dblClick(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/magasin/demandes/r-new'))
    expect(service.submitRequest).toHaveBeenCalledTimes(1)
    expect(service.submitRequest.mock.calls[0][0]).toMatchObject({
      destination: 'SERVICE', serviceId: 's1', priority: 'NORMAL',
      lines: [{ itemId: 'i-pap', quantity: 12 }, { itemId: null, description: 'Multiprise', quantity: 2 }],
    })
  })

  it('le demandeur suit sa demande sans pouvoir la servir ni voir le stock', async () => {
    loginAs(ACCUEIL)
    renderAt('/magasin/demandes/r1')
    expect(await screen.findByRole('button', { name: 'Annuler la demande…' })).toBeInTheDocument()
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Magasin' })).not.toBeInTheDocument()
    expect(service.getAvailability).not.toHaveBeenCalled()
  })

  it('le stock du magasin reste fermé à qui n’en a pas le droit', async () => {
    loginAs(ACCUEIL)
    renderAt('/magasin')
    expect(await screen.findByRole('heading', { name: 'Accès non autorisé' })).toBeInTheDocument()
    expect(service.getStock).not.toHaveBeenCalled()
  })

  it('le pharmacien contrôle chaque lot d’un envoi', async () => {
    loginAs(PHARMACIEN)
    service.getRequest.mockResolvedValue(detail({
      request: request({ destination: 'PHARMACY', service_id: null, service_name: null, requested_by: 'u-ph', status: 'SERVED' }), handovers: [handover()],
    }))
    service.receiveTransfer.mockResolvedValue()
    renderAt('/magasin/demandes/r1')
    const form = await screen.findByRole('form', { name: 'Contrôler l’envoi BSM-2026-000001' })
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmer la réception' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('quantité acceptée')
    await userEvent.type(within(form).getByLabelText('Quantité acceptée'), '90')
    await userEvent.selectOptions(within(form).getByLabelText('Le reste est'), 'DAMAGED')
    await userEvent.type(within(form).getByLabelText('Explication'), 'Boîte écrasée')
    await userEvent.dblClick(within(form).getByRole('button', { name: 'Confirmer la réception' }))
    await waitFor(() => expect(service.receiveTransfer).toHaveBeenCalledTimes(1))
    expect(service.receiveTransfer.mock.calls[0][0]).toEqual({
      handoverId: 'h1', lines: [{ movementId: 'm1', accepted: 90, outcome: 'DAMAGED', reason: 'Boîte écrasée', quarantine: false }],
    })
  })
})
