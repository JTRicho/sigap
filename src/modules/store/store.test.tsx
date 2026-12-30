import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as purchasingService from '@/modules/purchasing/services/purchasingService'
import { checkLevels, checkRule, checkServe, checkTransfer, deliveryLineIssue, receiptLineIssue, requestLineIssue, type DeliveryLineDraft, type ReceiptLineDraft, type RequestLineDraft } from './components/storeChecks'
import { orderLevel, restockText } from './components/storeDisplay'
import * as storeService from './services/storeService'
import * as settingsService from './services/storeSettingsService'
import type { AvailabilityRow, Handover, HandoverLine, RequestDetail, StockRow, StoreDelivery, StoreRequest, StoreRequestItemRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/storeService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/storeService')>()
  return { ...original, ...Object.fromEntries(Object.keys(original).filter((k) => k !== 'LIST_LIMIT').map((k) => [k, vi.fn()])) }
})
vi.mock('./services/storeSettingsService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/storeSettingsService')>()
  return { ...original, ...Object.fromEntries(Object.keys(original).filter((k) => k !== 'HISTORY_PAGE').map((k) => [k, vi.fn()])) }
})
vi.mock('@/modules/purchasing/services/purchasingService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/purchasing/services/purchasingService')>()
  return { ...original, listRequests: vi.fn(), listStoreNeeds: vi.fn() }
})

const auth = vi.mocked(authService)
const service = vi.mocked(storeService)
const settings = vi.mocked(settingsService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const MAGASINIER: UserContext = {
  ...BASE, userId: 'u-mag', displayName: 'Firmin', permissions: ['store.view', 'store.manage_catalog', 'store.receive', 'store.issue', 'store.manage_stock'],
}
const ACCUEIL: UserContext = { ...BASE, userId: 'u-acc', displayName: 'Awa', permissions: ['store.request'] }
const PHARMACIEN: UserContext = { ...BASE, userId: 'u-ph', displayName: 'Dr Agossou', permissions: ['store.request', 'pharmacy.view', 'pharmacy.manage_stock', 'pharmacy.receive'] }

function stock(over: Partial<StockRow> = {}): StockRow {
  return {
    item_id: 'i-pap', kind: 'GENERAL', category_id: 'c-bur', category: 'Fournitures de bureau', subcategory: null, code: '', name: 'Papier A4', unit_label: 'ramette', purchase_unit: 'carton', units_per_purchase_unit: 5, issue_unit: null, consumption_unit: null, units: [{ unit: 'carton', units: 5, smaller: false }],
    status: 'ACTIVE', location_code: 'MAG01-R001', stock_places: null, quantity_to_put_away: 0, home_location_id: 'l2', storage_instructions: null,
    is_watched: true, critical_level: 10, safety_level: null, minimum_level: null, maximum_level: 40, lead_days: null, reorder_quantity: null, own_lot_tracking: null, lot_tracking: 'NONE', rule_updated_at: 'r1',
    quantity_physical: 8, quantity_usable: 8, quantity_reserved: 0, quantity_available: 8, quantity_blocked: 0, quantity_expired: 0, quantity_awaited: 0, quantity_expected: 0, quantity_in_progress: 0, quantity_issued: 0,
    next_expiry: null, expiry_days: null, alerts: ['CRITICAL'], suggested_quantity: 35, stock_value: 20000, updated_at: 'v1', ...over,
  }
}
const SAVON = stock({ item_id: 'i-sav', name: 'Savon liquide', category: 'Produits d’entretien', unit_label: 'bidon', units_per_purchase_unit: 1, units: [], quantity_physical: 30, quantity_usable: 30, quantity_available: 30, alerts: [], suggested_quantity: 0 })
const GANTS = stock({ item_id: 'i-gan', name: 'Gants', kind: 'MEDICAL', category: 'Consommables', unit_label: 'paire', lot_tracking: 'REQUIRED', alerts: [], suggested_quantity: 0, units_per_purchase_unit: 50, units: [{ unit: 'carton', units: 50, smaller: false }] })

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
    quantity_requested: 12, quantity_served: 0, asked_unit: null, asked_factor: null, note: null, created_at: '', created_by: null, updated_at: '', updated_by: null, ...over,
  }
}
const line = (over: Partial<HandoverLine> = {}): HandoverLine => ({
  movement_id: 'm1', item_id: 'i-gan', product_id: 'p1', name: 'Gants', unit_label: 'paire', batch_number: 'G1', expiry_date: '2028-03-31',
  quantity: 100, quantity_returned: 0, quantity_refused: 0, refusal_reason: '', usable: true, ...over,
})
const handover = (over: Partial<Handover> = {}): Handover => ({
  id: 'h1', organization_id: 'o1', facility_id: 'f1', handover_number: 'BSM-2026-000001', store_request_id: 'r1', handed_by: 'u-mag', handed_at: '2026-12-28T10:00:00Z',
  status: 'IN_TRANSIT', received_by: null, received_at: null, cancelled_at: null, cancelled_by: null, cancel_reason: null, client_request_id: null, created_at: '', created_by: null, handed_by_name: 'Firmin', received_by_name: null,
  lines: [line()], ...over,
})
const detail = (over: Partial<RequestDetail> = {}): RequestDetail => ({ request: request(), items: [item()], handovers: [], ...over })
const AVAILABLE: AvailabilityRow[] = [
  { item_id: 'i-pap', category: 'Fournitures de bureau', subcategory: null, issue_unit: null, units_per_issue_unit: 1, name: 'Papier A4', unit_label: 'ramette', quantity_available: 8, quantity_awaited: 0 },
  { item_id: 'i-sav', category: 'Produits d’entretien', subcategory: null, issue_unit: null, units_per_issue_unit: 1, name: 'Savon liquide', unit_label: 'bidon', quantity_available: 30, quantity_awaited: 0 },
]

const DELIVERY: StoreDelivery = {
  order_id: 'bc1', order_number: 'BC-2026-000004', supplier_name: 'Grossiste', health: true, medical: true, order_date: '2026-12-20', expected_on: '2026-12-21', due_on: '2026-12-21', is_late: true,
  requester_name: 'Firmin', service_name: null, can_receive: true,
  items: [
    { order_item_id: 'oi1', description: 'Gants', unit_label: 'boîte', store_item_id: 'i-gan', stock_unit: 'paire', units_per_unit: 50, quantity_ordered: 10, units_received: 100, units_left: 400, packaging_changed: false, lot_tracking: 'REQUIRED' },
    { order_item_id: 'oi2', description: 'Seringues', unit_label: 'boîte', store_item_id: 'i-ser', stock_unit: 'seringue', units_per_unit: 100, quantity_ordered: 2, units_received: 0, units_left: 200, packaging_changed: false, lot_tracking: 'REQUIRED' },
  ],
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
  vi.mocked(purchasingService.listRequests).mockResolvedValue([])
  service.getStock.mockResolvedValue([stock(), SAVON, GANTS])
  settings.listLocations.mockResolvedValue([
    { id: 'l1', full_code: 'MAG01', code: 'MAG01', name: 'Magasin principal', level: 1, parent_id: null, is_active: true },
    { id: 'l2', full_code: 'MAG01-R001', code: 'R001', name: 'Rayonnage 1', level: 3, parent_id: 'l1', is_active: true },
  ] as never)
  settings.listItemPlaces.mockResolvedValue([])
  settings.listCategories.mockResolvedValue([])
  settings.listUnits.mockResolvedValue([])
  settings.listPlannedPlaces.mockResolvedValue([])
  service.listSuppliers.mockResolvedValue([
    { id: 'sup-pap', name: 'Papeterie', status: 'PENDING', supplies_health_products: false, authorization_expires_on: null },
    { id: 'sup-gro', name: 'Grossiste', status: 'APPROVED', supplies_health_products: true, authorization_expires_on: '2099-01-01' },
  ])
  service.listRequests.mockResolvedValue([request()])
  service.listTransfers.mockResolvedValue([])
  service.listDeliveries.mockResolvedValue([])
  service.listPharmacyNeeds.mockResolvedValue([])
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
  it('les niveaux d’un article vont du plus petit au plus grand', () => {
    const v = { watched: true, critical: '10', safety: '', minimum: '20', maximum: '40', leadDays: '', reorder: '', reason: '' }
    expect(checkRule(v, true)).toBeNull()
    expect(checkRule({ ...v, safety: '5' }, true)).toMatch(/sécurité/)
    expect(checkRule({ ...v, minimum: '9' }, true)).toMatch(/minimum/)
    expect(checkRule({ ...v, maximum: '20' }, true)).toMatch(/maximum/)
    expect(checkRule({ ...v, leadDays: '400' }, true)).toMatch(/365/)
    expect(checkRule({ ...v, watched: false }, true)).toMatch(/pourquoi/)
    expect(checkRule({ ...v, watched: false }, false)).toBeNull()
  })
  it('l’achat se propose au minimum, sinon à la sécurité, sinon au seuil critique', () => {
    expect(orderLevel(stock())).toBe(10)
    expect(orderLevel(stock({ safety_level: 12 }))).toBe(12)
    expect(orderLevel(stock({ safety_level: 12, minimum_level: 20 }))).toBe(20)
    expect(orderLevel(stock({ critical_level: 0 }))).toBeNull()
    expect(orderLevel(stock({ is_watched: false }))).toBeNull()
    expect(restockText(stock())).toBe('7 cartons (35 ramettes)')
  })
  it('un produit médical entre avec son lot et une péremption à venir', () => {
    const l: ReceiptLineDraft = { key: 'a', itemId: 'i-gan', batchNumber: '', expiry: '', quantity: '5', counted: null, cost: '' }
    expect(receiptLineIssue(l, [GANTS], '2026-12-28')).toMatch(/lot/)
    expect(receiptLineIssue({ ...l, batchNumber: 'A', expiry: '11/2026' }, [GANTS], '2026-12-28')).toMatch(/périmé/)
    expect(receiptLineIssue({ ...l, batchNumber: 'A', expiry: '12/2026' }, [GANTS], '2026-12-28')).toBeNull()
    expect(receiptLineIssue({ ...l, itemId: 'i-pap' }, [stock()], '2026-12-28')).toBeNull()
  })
  it('une livraison ne dépasse pas la commande, tous lots ensemble', () => {
    const gants = DELIVERY.items[0]
    const l: DeliveryLineDraft = { key: 'a', orderItemId: 'oi1', batchNumber: 'G1', expiry: '03/2028', quantity: '8', inPacks: true, rejected: '', rejectReason: '' }
    const check = (line: DeliveryLineDraft, others: DeliveryLineDraft[] = [], item = gants) => deliveryLineIssue(line, [line, ...others], item, '2026-12-28')
    expect(check(l)).toBeNull()
    expect(check({ ...l, quantity: '' })).toMatch(/écrivez 0/)
    expect(check({ ...l, quantity: '9' })).toMatch(/^il reste 8 boîtes/)
    expect(check(l, [{ ...l, key: 'b', quantity: '10', inPacks: false }])).toMatch(/^tous lots ensemble/)
    expect(check({ ...l, batchNumber: '' })).toMatch(/lot/)
    expect(check({ ...l, expiry: '' })).toMatch(/péremption/)
    expect(check({ ...l, expiry: '11/2026' })).toMatch(/périmé/)
    expect(check({ ...l, quantity: '0', batchNumber: '', expiry: '' })).toBeNull()
    expect(check({ ...l, rejected: '1' })).toMatch(/pourquoi/)
    expect(check({ ...l, quantity: '', rejected: '1', rejectReason: 'mouillée' })).toBeNull()
    expect(check({ ...l, rejected: '11', rejectReason: 'mouillées' })).toMatch(/vérifiez le nombre/)
    expect(check({ ...l, quantity: '0', rejected: '6', rejectReason: 'x' }, [{ ...l, key: 'b', quantity: '0', rejected: '6', rejectReason: 'x' }])).toMatch(/vérifiez le nombre/)
    expect(check({ ...l, batchNumber: '', expiry: '' }, [], { ...gants, lot_tracking: 'NONE' })).toBeNull()
    expect(check({ ...l, batchNumber: '', expiry: '' }, [], { ...gants, lot_tracking: 'OPTIONAL' })).toBeNull()
    expect(check({ ...l, expiry: '' }, [], { ...gants, lot_tracking: 'OPTIONAL' })).toMatch(/péremption/)
    expect(check({ ...l, batchNumber: '', expiry: '' }, [], { ...gants, store_item_id: null })).toBeNull()
  })
  it('un article se demande une fois, ou se décrit', () => {
    const l: RequestLineDraft = { key: 'a', itemId: 'i-pap', free: false, description: '', unitLabel: '', counted: null, quantity: '2', note: '' }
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

  it('note la livraison d’une commande : deux lots, un refus, un article pas livré', async () => {
    loginAs(MAGASINIER)
    service.listDeliveries.mockResolvedValue([DELIVERY])
    service.receiveDelivery.mockResolvedValue({ entryId: 'e9', entryNumber: 'BEM-9', otherNumber: 'BR-9' })
    const router = renderAt('/magasin/livraisons')
    expect(await screen.findByText(/Gants : reste 8 boîtes sur 10 boîtes/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/FCFA/)
    await userEvent.click(screen.getByRole('link', { name: 'Noter la livraison de BC-2026-000004' }))
    await userEvent.type(await screen.findByLabelText('N° de facture'), 'FA-9')
    const first = screen.getByRole('group', { name: 'Gants' })
    await userEvent.type(within(first).getByLabelText('Reçu en bon état (boîtes)'), '5')
    await userEvent.type(within(first).getByLabelText('N° de lot'), 'G1')
    await userEvent.type(within(first).getByLabelText('Péremption'), '03/2028')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un autre lot, après l’article 1' }))
    const second = screen.getByRole('group', { name: 'Gants' })
    await userEvent.type(within(second).getByLabelText('Reçu en bon état (boîtes)'), '2')
    await userEvent.type(within(second).getByLabelText(/^Refusé et rendu/), '1')
    await userEvent.type(within(second).getByLabelText('Pourquoi refusé'), 'mouillée')
    await userEvent.type(within(second).getByLabelText('N° de lot'), 'G2')
    await userEvent.type(within(second).getByLabelText('Péremption'), '04/2028')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la livraison' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Seringues : comptez ce qui est livré')
    await userEvent.click(screen.getByRole('button', { name: 'Le reste n’est pas livré' }))
    await userEvent.dblClick(screen.getByRole('button', { name: 'Enregistrer la livraison' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/magasin/entrees/e9'))
    expect(service.receiveDelivery).toHaveBeenCalledTimes(1)
    expect(service.receiveDelivery.mock.calls[0][0]).toMatchObject({
      orderId: 'bc1', invoiceNumber: 'FA-9',
      lines: [
        { orderItemId: 'oi1', quantity: 5, inPacks: true, batchNumber: 'G1', expiryDate: '2028-03-31', rejected: 0 },
        { orderItemId: 'oi1', quantity: 2, inPacks: true, batchNumber: 'G2', expiryDate: '2028-04-30', rejected: 1, rejectReason: 'mouillée' },
      ],
    })
  })

  it('tout refusé : le bon est annoncé au retour dans la liste', async () => {
    loginAs(MAGASINIER)
    service.listDeliveries.mockResolvedValue([{ ...DELIVERY, items: [DELIVERY.items[0]] }])
    service.receiveDelivery.mockResolvedValue({ entryId: null, entryNumber: null, otherNumber: 'BR-7' })
    renderAt('/magasin/livraisons/bc1')
    await userEvent.type(await screen.findByLabelText('N° de facture'), 'FA-9')
    await userEvent.type(screen.getByLabelText(/^Refusé et rendu/), '2')
    await userEvent.type(screen.getByLabelText('Pourquoi refusé'), 'mouillées')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la livraison' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Livraison enregistrée : matériel et refus BR-7.')
    expect(service.receiveDelivery.mock.calls[0][0]).toMatchObject({ lines: [{ quantity: 0, rejected: 2, rejectReason: 'mouillées' }] })
  })

  it('réponse perdue : la saisie se bloque et repart à l’identique', async () => {
    loginAs(MAGASINIER)
    service.listDeliveries.mockResolvedValue([{ ...DELIVERY, items: [{ ...DELIVERY.items[0], packaging_changed: true }] }])
    service.receiveDelivery.mockRejectedValueOnce(new ServiceError('Connexion perdue.', null)).mockResolvedValue({ entryId: 'e9', entryNumber: 'BEM-9', otherNumber: null })
    const router = renderAt('/magasin/livraisons/bc1')
    await userEvent.type(await screen.findByLabelText('N° de facture'), 'FA-9')
    expect(screen.getByText(/conditionnement a changé/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Reçu en bon état (paires)'), '40')
    await userEvent.type(screen.getByLabelText('N° de lot'), 'G1')
    await userEvent.type(screen.getByLabelText('Péremption'), '03/2028')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la livraison' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('la saisie est bloquée')
    expect(screen.getByLabelText('N° de facture')).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/magasin/entrees/e9'))
    expect(service.receiveDelivery.mock.calls[1][0]).toEqual(service.receiveDelivery.mock.calls[0][0])
    expect(service.receiveDelivery.mock.calls[0][0]).toMatchObject({ lines: [{ quantity: 40, inPacks: false }] })
  })

  it('celui qui a préparé la commande ne note pas la livraison', async () => {
    loginAs(MAGASINIER)
    service.listDeliveries.mockResolvedValue([{ ...DELIVERY, can_receive: false }])
    renderAt('/magasin/livraisons/bc1')
    expect(await screen.findByRole('alert')).toHaveTextContent('ne note pas la livraison')
  })

  it('une entrée sans commande renvoie vers la commande attendue chez ce fournisseur', async () => {
    loginAs(MAGASINIER)
    service.listDeliveries.mockResolvedValue([DELIVERY])
    renderAt('/magasin/entrees/nouvelle')
    await userEvent.selectOptions(await screen.findByLabelText('Fournisseur'), 'sup-gro')
    expect(await screen.findByRole('link', { name: 'Noter la livraison de BC-2026-000004' })).toHaveAttribute('href', '/magasin/livraisons/bc1')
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

  it('remet dans l’unité de la demande, et envoie la quantité en unités de stock', async () => {
    loginAs(MAGASINIER)
    service.getRequest.mockResolvedValue(detail({ items: [item({ quantity_requested: 15, asked_unit: 'carton', asked_factor: 5 })] }))
    service.getAvailability.mockResolvedValue([{ ...AVAILABLE[0], quantity_available: 40, issue_unit: 'carton', units_per_issue_unit: 5 }])
    service.serveRequest.mockResolvedValue({ id: 'h1' } as never)
    renderAt('/magasin/demandes/r1')
    const form = await screen.findByRole('form', { name: 'Remettre au service' })
    expect(screen.getByText('15 ramettes (3 cartons)')).toBeInTheDocument()
    const quantity = within(form).getByLabelText('Papier A4 (carton)')
    expect(quantity).toHaveValue('3')
    await userEvent.clear(quantity)
    await userEvent.type(quantity, '2')
    expect(within(form).getByText('soit 10 ramettes')).toBeInTheDocument()
    await waitFor(() => expect(within(form).getByLabelText('Personne qui reçoit')).toHaveValue('u-acc'))
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmer la remise' }))
    await waitFor(() => expect(service.serveRequest).toHaveBeenCalled())
    expect(service.serveRequest.mock.calls[0][0].items).toEqual([{ requestItemId: 'ri1', quantity: 10 }])
  })
  it('une boîte qui a changé de contenu depuis la demande se choisit avec son contenu', async () => {
    loginAs(MAGASINIER)
    service.getRequest.mockResolvedValue(detail({ items: [item({ quantity_requested: 15, asked_unit: 'carton', asked_factor: 5 })] }))
    service.getAvailability.mockResolvedValue([{ ...AVAILABLE[0], quantity_available: 40, issue_unit: 'carton', units_per_issue_unit: 3 }])
    renderAt('/magasin/demandes/r1')
    const form = await screen.findByRole('form', { name: 'Remettre au service' })
    expect(within(form).getByLabelText('Papier A4 (ramette)')).toHaveValue('15')
    await userEvent.selectOptions(within(form).getByLabelText('Compté en'), 'cartons (3 ramettes)')
    expect(within(form).getByLabelText('Papier A4 (carton)')).toHaveValue('5')
    expect(within(form).getByRole('option', { name: 'cartons (5 ramettes)' })).toBeInTheDocument()
  })
  it('filtre le stock par catégorie', async () => {
    loginAs(MAGASINIER)
    service.getStock.mockResolvedValue([stock({ subcategory: 'Papeterie' }), SAVON, GANTS])
    renderAt('/magasin')
    expect(await screen.findByText(/^Fournitures de bureau › Papeterie/, { selector: 'td div' })).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Catégorie'), 'Fournitures de bureau')
    expect(screen.queryByText('Savon liquide')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Papier A4' })).toBeInTheDocument()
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
    // Demandé en pièces, tenu en bidons : la quantité se retape.
    expect(screen.getByLabelText('Quantité demandée (bidon)')).toHaveValue('')
    await userEvent.type(screen.getByLabelText('Quantité demandée (bidon)'), '2')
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
    await userEvent.selectOptions(within(form).getByLabelText('Compté en'), 'carton')
    await userEvent.type(within(form).getByLabelText('Quantité (en cartons)'), '4')
    await userEvent.type(within(form).getByLabelText(/Coût pour 1 carton/), '12 500')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer l’entrée' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('facture')
    await userEvent.type(within(form).getByLabelText('N° de facture'), 'F-1')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer l’entrée' }))
    expect(await within(form).findByText('Refusé par la base.')).toBeInTheDocument()
    expect(service.recordReceipt.mock.calls[0][0]).toMatchObject({
      kind: 'DELIVERY', supplierId: 'sup-pap', invoiceNumber: 'F-1',
      lines: [{ itemId: 'i-pap', batchNumber: null, expiryDate: null, quantity: 4, counted: { unit: 'carton', units: 5 }, cost: 12500 }],
    })
  })

  it('un carton changé pendant la saisie bloque l’envoi au lieu de devenir des ramettes', async () => {
    loginAs(MAGASINIER)
    service.recordReceipt.mockRejectedValue(new ServiceError('Le contenu a changé.', '22023'))
    renderAt('/magasin/entrees/nouvelle')
    const form = await screen.findByRole('form', { name: 'Nouvelle entrée' })
    await userEvent.selectOptions(within(form).getByLabelText('Fournisseur'), 'sup-pap')
    await userEvent.type(within(form).getByLabelText('N° de facture'), 'F-1')
    await userEvent.selectOptions(within(form).getByLabelText('Article'), 'i-pap')
    await userEvent.selectOptions(within(form).getByLabelText('Compté en'), 'carton')
    await userEvent.type(within(form).getByLabelText('Quantité (en cartons)'), '3')
    // Après le refus, le stock est relu : le carton contient maintenant 10 ramettes.
    service.getStock.mockResolvedValue([stock({ units: [{ unit: 'carton', units: 10, smaller: false }] }), SAVON, GANTS])
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer l’entrée' }))
    expect((await within(form).findAllByText(/a changé pour cet article/)).length).toBeGreaterThan(0)
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer l’entrée' }))
    expect(service.recordReceipt).toHaveBeenCalledTimes(1)
    await userEvent.selectOptions(within(form).getByLabelText('Compté en'), 'cartons (10 ramettes)')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer l’entrée' }))
    await waitFor(() => expect(service.recordReceipt).toHaveBeenCalledTimes(2))
    expect(service.recordReceipt.mock.calls[1][0].lines[0]).toMatchObject({ quantity: 3, counted: { unit: 'carton', units: 10 } })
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

  it('un article se demande dans son unité de distribution', async () => {
    loginAs(ACCUEIL)
    service.getAvailability.mockResolvedValue([{ ...AVAILABLE[0], issue_unit: 'carton', units_per_issue_unit: 5 }])
    service.submitRequest.mockResolvedValue({ id: 'r9' } as never)
    renderAt('/demandes/nouvelle?type=fournitures')
    const form = await screen.findByRole('form', { name: 'Nouvelle demande au magasin' })
    await userEvent.selectOptions(within(form).getByLabelText('Service qui demande'), 's1')
    await userEvent.type(within(form).getByLabelText('Pourquoi cette demande'), 'Mois')
    await userEvent.selectOptions(within(form).getByLabelText('Article'), 'i-pap')
    await userEvent.type(within(form).getByLabelText('Quantité (carton)'), '2')
    expect(within(form).getByText(/vous demandez 10 ramettes/)).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(service.submitRequest).toHaveBeenCalled())
    expect(service.submitRequest.mock.calls[0][0].lines).toMatchObject([{ itemId: 'i-pap', quantity: 2, counted: { unit: 'carton', units: 5 } }])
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
    await userEvent.type(within(form).getByLabelText(/^Quantité acceptée/), '90')
    await userEvent.selectOptions(within(form).getByLabelText('Le reste est'), 'DAMAGED')
    await userEvent.type(within(form).getByLabelText('Explication'), 'Boîte écrasée')
    await userEvent.dblClick(within(form).getByRole('button', { name: 'Confirmer la réception' }))
    await waitFor(() => expect(service.receiveTransfer).toHaveBeenCalledTimes(1))
    expect(service.receiveTransfer.mock.calls[0][0]).toEqual({
      handoverId: 'h1', lines: [{ movementId: 'm1', accepted: 90, outcome: 'DAMAGED', reason: 'Boîte écrasée', quarantine: false }],
    })
  })
})

describe('réassort de la pharmacie', () => {
  it('part des produits sous leur stock minimum', async () => {
    loginAs(PHARMACIEN)
    service.getAvailability.mockResolvedValue([{ item_id: 'i-gan', category: 'Consommables', subcategory: null, issue_unit: null, units_per_issue_unit: 1, name: 'Gants', unit_label: 'paire', quantity_available: 300, quantity_awaited: 0 }])
    service.listPharmacyNeeds.mockResolvedValue([
      { item_id: 'i-gan', name: 'Gants', unit_label: 'paire', minimum_stock: 200, quantity_available: 40, quantity_awaited: 0, suggested_quantity: 160 },
      { item_id: 'i-ser', name: 'Seringues', unit_label: 'seringue', minimum_stock: 100, quantity_available: 0, quantity_awaited: 100, suggested_quantity: 0 },
    ])
    service.submitRequest.mockResolvedValue(request({ id: 'r9' }))
    renderAt('/demandes/nouvelle?type=reassort')
    expect(await screen.findByText(/Gants : 40 paires à la pharmacie pour un minimum de 200/)).toBeInTheDocument()
    expect(screen.queryByText(/Seringues/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter ce produit' }))
    await userEvent.type(screen.getByLabelText('Pourquoi cette demande'), 'Stock bas')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(service.submitRequest.mock.calls[0][0]).toMatchObject({ destination: 'PHARMACY', lines: [{ itemId: 'i-gan', quantity: 160 }] }))
  })
})
