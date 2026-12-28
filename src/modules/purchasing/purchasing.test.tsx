import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as pharmacyService from '@/modules/pharmacy/services/pharmacyService'
import { checkLines, checkPrices, checkSupplier, lineTotal, orderAwaitingText, parseWhole, progressText, type LineDraft } from './components/purchasingChecks'
import * as storeService from '@/modules/store/services/storeService'
import * as invoicesService from './services/invoicesService'
import * as ordersService from './services/ordersService'
import * as purchasingService from './services/purchasingService'
import type { Approval, ApprovalMark, GeneralSupplierInput, PurchaseRequest, RequestDetail, RequestItem, SupplierRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/purchasingService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/purchasingService')>()
  return {
    ...original,
    listRequests: vi.fn(), getRequest: vi.fn(), listRelatedRequests: vi.fn(), submitRequest: vi.fn(), updateRequest: vi.fn(),
    priceRequest: vi.fn(), returnRequest: vi.fn(), cancelRequest: vi.fn(), closeRequest: vi.fn(), decideRequest: vi.fn(), listServices: vi.fn(), listHealthProducts: vi.fn(),
    listPurchaseNeeds: vi.fn(), listStoreNeeds: vi.fn(), listLastPrices: vi.fn(), listMedicalAdvice: vi.fn(), adviseRequest: vi.fn(), getSettings: vi.fn(), saveSettings: vi.fn(), listSuppliers: vi.fn(), saveSupplier: vi.fn(), setPaymentDays: vi.fn(),
  }
})
vi.mock('./services/ordersService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/ordersService')>()
  return { ...original, listQuotes: vi.fn(), listOrders: vi.fn(), listRequestOrders: vi.fn() }
})
vi.mock('@/modules/pharmacy/services/pharmacyService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/pharmacy/services/pharmacyService')>()
  return { ...original, getAvailability: vi.fn(), listCareServices: vi.fn(), listSuppliers: vi.fn(), listPurchasingSuppliers: vi.fn(), addHealthSupplier: vi.fn() }
})
vi.mock('@/modules/store/services/storeService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/store/services/storeService')>()
  return { ...original, getStock: vi.fn() }
})
vi.mock('./services/invoicesService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/invoicesService')>()
  return { ...original, listInvoices: vi.fn(), listOrderInvoices: vi.fn() }
})

const auth = vi.mocked(authService)
const service = vi.mocked(purchasingService)
const pharmacy = vi.mocked(pharmacyService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const ACCUEIL: UserContext = { ...BASE, userId: 'u-acc', displayName: 'Awa', permissions: ['purchasing.request', 'purchasing.receive'] }
const FINANCES: UserContext = { ...BASE, userId: 'u-fin', displayName: 'Paul', permissions: ['purchasing.view', 'purchasing.approve'] }
const DIRECTEUR: UserContext = {
  ...BASE, userId: 'u-dir', displayName: 'Directrice',
  permissions: ['purchasing.view', 'purchasing.approve_high', 'purchasing.request', 'purchasing.manage_settings'],
}
const ACHETEUR: UserContext = {
  ...BASE, userId: 'u-ach', displayName: 'Nadège', permissions: ['purchasing.view', 'purchasing.order', 'purchasing.manage_suppliers'],
}
const PHARMACIEN: UserContext = {
  ...BASE, userId: 'u-ph', displayName: 'Dr Agossou',
  permissions: ['purchasing.request', 'pharmacy.view', 'pharmacy.manage_stock', 'pharmacy.receive', 'pharmacy.manage_catalog'],
}

const MAGASINIER: UserContext = {
  ...BASE, userId: 'u-mag', displayName: 'Koffi', permissions: ['purchasing.request', 'store.view', 'store.issue'],
}
const MEDECIN_CHEF: UserContext = { ...BASE, userId: 'u-mc', displayName: 'Dr Zinsou', permissions: ['purchasing.advise_medical'] }

function mark(over: Partial<ApprovalMark> = {}): ApprovalMark {
  return { capacity: 'FINANCE', decision: 'APPROVED', round: 1, decided_by: 'u-fin', purchase_order_id: null, ...over }
}

function request(over: Partial<PurchaseRequest> = {}): PurchaseRequest {
  return {
    id: 'r1', organization_id: 'o1', facility_id: 'f1', request_number: 'DA-2026-000001', kind: 'GENERAL', service_id: 's1',
    medical: false, content_round: 1, reason: 'Imprimante en panne', priority: 'NORMAL', needed_by: null, estimated_total: 236000, status: 'SUBMITTED', round: 1,
    approval_threshold: 500000, requested_by: 'u-acc', requested_at: '2026-12-24T09:00:00Z', approved_at: null, ended_at: null, priced_by: null, pricers: [], priced_at: null, priced_by_name: null,
    ended_by: null, end_reason: null, submission_id: null, created_at: '', created_by: 'u-acc', updated_at: 'v1', updated_by: null,
    service_name: 'Accueil', requested_by_name: 'Awa', ended_by_name: null, item_count: 1, approvals: [],
    missing: ['FINANCE', 'DIRECTION'], action: null, requested_by_direction: false,
    ...over,
  }
}

function item(over: Partial<RequestItem> = {}): RequestItem {
  return {
    id: 'i1', organization_id: 'o1', facility_id: 'f1', purchase_request_id: 'r1', line_number: 1, product_id: null, store_item_id: null,
    description: 'Imprimante laser', unit_label: 'pièce', units_per_unit: 1, quantity: 1, estimated_unit_price: 236000,
    estimated_total: 236000, notes: null, created_at: '', quantity_ordered: 0, quantity_left: 1,
    ...over,
  }
}

function detail(over: Partial<PurchaseRequest> = {}, items = [item()], approvals: Approval[] = []): RequestDetail {
  return { request: request({ approvals, ...over }), items, approvals }
}

function approval(over: Partial<Approval>): Approval {
  return {
    id: 'a1', organization_id: 'o1', facility_id: 'f1', purchase_request_id: 'r1', purchase_order_id: null, round: 1, capacity: 'FINANCE',
    decision: 'APPROVED', amount: 236000, reason: null, decided_by: 'u-fin', decided_at: '2026-12-24T10:00:00Z', created_at: '',
    decided_by_name: 'Paul', ...over,
  }
}

function supplier(over: Partial<SupplierRow>): SupplierRow {
  return {
    id: 's-pap', name: 'Papeterie Démo', supplier_type: 'OTHER', status: 'APPROVED', status_reason: null, tax_id: null, address: null,
    phone: null, email: null, contact_name: null, contact_phone: null, payment_days: 30, notes: null, supplies_health_products: false,
    authorization_expires_on: null, authorization_reference: null, updated_at: 'v1', ...over,
  } as SupplierRow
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
  service.listRequests.mockResolvedValue([request()])
  service.getRequest.mockResolvedValue(detail())
  service.listRelatedRequests.mockResolvedValue([])
  service.submitRequest.mockResolvedValue(request({ id: 'r-new' }))
  service.updateRequest.mockResolvedValue(request())
  service.decideRequest.mockResolvedValue(request())
  service.listServices.mockResolvedValue([{ id: 's1', name: 'Accueil' }])
  service.listHealthProducts.mockResolvedValue([
    { id: 'p-para', name: 'Paracétamol 500 mg', code: 'PARA-500', dispensing_unit: 'comprimé', purchase_unit: 'boîte', units_per_purchase_unit: 100 },
    { id: 'p-sro', name: 'Sels de réhydratation', code: 'SRO', dispensing_unit: 'sachet', purchase_unit: null, units_per_purchase_unit: 1 },
  ])
  service.listPurchaseNeeds.mockResolvedValue([])
  service.listStoreNeeds.mockResolvedValue([])
  service.listLastPrices.mockResolvedValue([])
  service.adviseRequest.mockResolvedValue()
  vi.mocked(storeService.getStock).mockResolvedValue([])
  service.getSettings.mockResolvedValue({ highValueThreshold: 500000, orderTolerancePercent: 10, quotesRequired: 3 })
  vi.mocked(ordersService.listOrders).mockResolvedValue([])
  vi.mocked(invoicesService.listInvoices).mockResolvedValue([])
  vi.mocked(ordersService.listQuotes).mockResolvedValue([])
  vi.mocked(ordersService.listRequestOrders).mockResolvedValue([])
  service.listSuppliers.mockResolvedValue([supplier({}), supplier({ id: 's-gro', name: 'Grossiste Démo', supplies_health_products: true, payment_days: null })])
  pharmacy.listSuppliers.mockResolvedValue([])
})

describe('règles de validation', () => {
  it('dit qui doit se prononcer : l’avis selon la catégorie, puis le directeur', () => {
    expect(progressText(request())).toBe('attend l’avis du directeur financier')
    expect(progressText(request({ medical: true, missing: ['MEDICAL', 'DIRECTION'] }))).toBe('attend l’avis du médecin-chef')
    expect(progressText(request({ missing: ['DIRECTION'] }))).toBe('attend l’accord du directeur')
    expect(progressText(request({ status: 'TO_PRICE' }))).toBe('attend les prix du responsable des achats')
    expect(progressText(request({ status: 'TO_PRICE', missing: ['MEDICAL', 'DIRECTION'] }))).toMatch(/prix .* et l’avis du médecin-chef/)
    expect(progressText(request({ status: 'APPROVED', missing: [] }))).toBeNull()
  })
  it('une commande qui dépasse attend deux accords, puis celui qui manque', () => {
    expect(orderAwaitingText({ missing: ['FINANCE', 'DIRECTION'] })).toBe('l’accord du directeur financier et celui du directeur')
    expect(orderAwaitingText({ missing: ['FINANCE'] })).toBe('l’accord du directeur financier')
  })
  it('refuse les décimales au lieu de les multiplier', () => {
    expect(parseWhole('1500,50')).toBeNull()
    expect(parseWhole('2.5')).toBeNull()
  })
  it('contrôle les articles', () => {
    const l: LineDraft = { key: 'a', productId: '', storeItemId: '', description: 'Papier', unitLabel: '', quantity: '1 000', notes: '' }
    expect(lineTotal({ quantity: '1 000', price: '14 000' })).toBe(14_000_000)
    expect(checkLines('GENERAL', [l], [])).toBeNull()
    expect(checkLines('GENERAL', [{ ...l, description: ' ' }], [])).toMatch(/écrivez l’article/)
    expect(checkLines('GENERAL', [{ ...l, quantity: '0' }], [])).toMatch(/quantité/)
    const stored = { ...l, storeItemId: 's1', description: '' }
    expect(checkLines('GENERAL', [stored], [])).toBeNull()
    expect(checkLines('GENERAL', [stored, { ...stored, key: 'b' }], [])).toMatch(/deux fois/)
    expect(checkPrices([{ description: 'Lit' }, { description: 'Potence' }], ['1 000', '10,5'])).toMatch(/Article 2 \(Potence\)/)
    expect(checkPrices([{ description: 'Lit' }], ['1 000'])).toBeNull()
    const p = { ...l, productId: 'p' }
    expect(checkLines('HEALTH', [p, { ...p, key: 'b' }], [{ id: 'p', name: 'X' }])).toMatch(/deux fois/)
    expect(checkLines('HEALTH', [p], [])).toMatch(/suspendu ou retiré/)
  })
  it('contrôle la fiche fournisseur', () => {
    const v: GeneralSupplierInput = {
      id: null, name: 'A', supplierType: 'OTHER', suspended: false, statusReason: '', taxId: '', address: '', phone: '', email: '',
      contactName: '', contactPhone: '', paymentDays: '', notes: '', expectedUpdatedAt: null,
    }
    expect(checkSupplier(v)).toBeNull()
    expect(checkSupplier({ ...v, suspended: true })).toMatch(/suspendu/)
    expect(checkSupplier({ ...v, paymentDays: '366' })).toMatch(/0 à 365/)
    expect(checkSupplier({ ...v, email: 'x' })).toMatch(/courriel/)
  })
})

describe('demandes d’achat', () => {
  it('le demandeur voit ses demandes et leurs livraisons, sans les autres onglets', async () => {
    loginAs(ACCUEIL)
    const router = renderAt('/achats')
    expect(await screen.findByRole('link', { name: 'DA-2026-000001' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/demandes')
    expect(within(screen.getByRole('navigation', { name: 'Demandes' })).getAllByRole('link').map((l) => l.textContent)).toEqual(['Mes demandes', 'Livraisons'])
    expect(screen.queryByRole('heading', { name: 'Demandes à la pharmacie' })).not.toBeInTheDocument()
    expect(service.listRequests.mock.calls[0][0]).toMatchObject({ view: 'OPEN', mineOnly: 'u-acc' })
  })

  it('le type choisi décide du formulaire et de qui reçoit la demande', async () => {
    loginAs({ ...ACCUEIL, permissions: ['purchasing.request', 'pharmacy.request'] })
    pharmacy.getAvailability.mockResolvedValue([])
    pharmacy.listCareServices.mockResolvedValue([])
    renderAt('/demandes/nouvelle')
    const type = await screen.findByLabelText('Type de demande')
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    await userEvent.selectOptions(type, 'equipements')
    expect(await screen.findByRole('form', { name: 'Nouvelle demande d’achat' })).toBeInTheDocument()
    expect(screen.getByText(/le responsable des achats donnera le prix/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Pourquoi cette demande'), 'En panne')
    await userEvent.selectOptions(type, 'consommables')
    expect(await screen.findByRole('form', { name: 'Nouvelle demande' })).toHaveTextContent('Demande générale du service')
    expect(screen.getByText(/Transmise à la pharmacie/)).toBeInTheDocument()
    // Revenir au premier type ne perd pas la saisie.
    await userEvent.selectOptions(type, 'equipements')
    expect(screen.getByLabelText('Pourquoi cette demande')).toHaveValue('En panne')
  })

  it('le responsable des achats indique les prix, puis la demande poursuit son circuit', async () => {
    loginAs(ACHETEUR)
    const bare = { status: 'TO_PRICE', estimated_total: 0, missing: [] }
    service.getRequest.mockResolvedValue(detail(bare, [item({ quantity: 2, estimated_unit_price: null, estimated_total: null })]))
    service.priceRequest.mockResolvedValue(request())
    renderAt('/achats/demandes/r1')
    const form = await screen.findByRole('form', { name: 'Prix de la demande' })
    expect(screen.queryByRole('columnheader', { name: /Prix estimé/ })).not.toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer les prix' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Article 1 (Imprimante laser)')
    await userEvent.type(within(form).getByLabelText(/Prix pour 1 pièce/), '250 000')
    expect(form).toHaveTextContent(/500\s000 FCFA/)
    await userEvent.dblClick(within(form).getByRole('button', { name: 'Enregistrer les prix' }))
    await waitFor(() => expect(service.priceRequest).toHaveBeenCalledTimes(1))
    expect(service.priceRequest.mock.calls[0][0]).toEqual({ id: 'r1', expectedUpdatedAt: 'v1', prices: [{ itemId: 'i1', unitPrice: 250000 }] })
  })

  it('articles changés pendant la saisie des prix : la saisie repart de zéro, et on le dit', async () => {
    loginAs(ACHETEUR)
    const bare = { status: 'TO_PRICE', estimated_total: 0 }
    service.getRequest.mockResolvedValue(detail(bare, [item({ estimated_unit_price: null })]))
    service.priceRequest.mockRejectedValue(new ServiceError('Cette demande a été modifiée entre-temps. Rechargez-la.', '40001'))
    renderAt('/achats/demandes/r1')
    await userEvent.type(await screen.findByLabelText(/Prix pour 1 pièce/), '5000')
    service.getRequest.mockResolvedValue(detail({ ...bare, updated_at: 'v2' }, [item({ id: 'i2', quantity: 3, estimated_unit_price: null })]))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer les prix' }))
    expect(await screen.findByText(/vos prix n’ont pas été enregistrés/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Prix pour 1 pièce/)).toHaveValue('')
  })

  it('le dernier prix payé se reprend d’un clic', async () => {
    loginAs(ACHETEUR)
    service.getRequest.mockResolvedValue(detail({ status: 'TO_PRICE', estimated_total: 0, kind: 'HEALTH', medical: true }, [item({ estimated_unit_price: null })]))
    service.listLastPrices.mockResolvedValue([{ request_item_id: 'i1', unit_price: 1500, order_date: '2026-11-02', supplier_name: 'Grossiste Démo' }])
    renderAt('/achats/demandes/r1')
    await userEvent.click(await screen.findByRole('button', { name: /Reprendre le dernier prix/ }))
    expect(screen.getByLabelText(/Prix pour 1 pièce/)).toHaveValue('1500')
    await userEvent.type(screen.getByLabelText(/Prix pour 1 pièce/), '0')
    expect(screen.getByText(/dépasse trois fois le dernier/)).toBeInTheDocument()
  })

  it('le directeur accepte le montant de sa propre demande, sans pouvoir la refuser', async () => {
    loginAs(DIRECTEUR)
    service.getRequest.mockResolvedValue(detail(
      { requested_by: 'u-dir', created_by: 'u-dir', requested_by_direction: true, missing: ['DIRECTION'], action: 'DECIDE' }, [item()], [approval({})]))
    renderAt('/achats/demandes/r1')
    const form = await screen.findByRole('form', { name: 'Décision sur la demande' })
    expect(within(form).getAllByRole('radio')).toHaveLength(1)
    expect(screen.getByText('Avis favorable')).toBeInTheDocument()
  })

  it('l’accueil signale une demande renvoyée et un refus récent', async () => {
    loginAs(ACCUEIL)
    service.listRequests.mockImplementation(async ({ view }) => (view === 'OPEN'
      ? [request({ status: 'CHANGES_REQUESTED' }), request({ id: 'r2', request_number: 'DA-2026-000002' })]
      : [request({ id: 'r3', request_number: 'DA-2026-000003', status: 'REFUSED' })]))
    renderAt('/')
    const news = await screen.findByRole('region', { name: 'Vos demandes' })
    await waitFor(() => expect(within(news).getAllByRole('link').map((l) => l.textContent)).toEqual(['DA-2026-000001', 'DA-2026-000003']))
  })

  it('le responsable des achats renvoie une demande peu claire', async () => {
    loginAs(ACHETEUR)
    service.getRequest.mockResolvedValue(detail({ status: 'TO_PRICE', estimated_total: 0 }, [item({ estimated_unit_price: null })]))
    service.returnRequest.mockResolvedValue()
    renderAt('/achats/demandes/r1')
    await userEvent.click(await screen.findByRole('button', { name: 'Renvoyer au demandeur…' }))
    await userEvent.type(screen.getByLabelText('Ce que le demandeur doit préciser'), 'Quel modèle ?')
    await userEvent.click(screen.getByRole('button', { name: 'Renvoyer au demandeur' }))
    await waitFor(() => expect(service.returnRequest.mock.calls[0][0]).toEqual({ id: 'r1', reason: 'Quel modèle ?', expectedUpdatedAt: 'v1' }))
  })

  it('le demandeur suit sa demande à chiffrer sans pouvoir donner de prix', async () => {
    loginAs(ACCUEIL)
    service.getRequest.mockResolvedValue(detail({ status: 'TO_PRICE', estimated_total: 0 }, [item({ estimated_unit_price: null })]))
    renderAt('/achats/demandes/r1')
    expect(await screen.findByText(/attend les prix du responsable des achats/)).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Prix de la demande' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Modifier la demande' })).toBeInTheDocument()
    expect(screen.queryByText(/FCFA/)).not.toBeInTheDocument()
  })

  it('le directeur financier arrive sur ce qui attend son avis', async () => {
    loginAs(FINANCES)
    service.listRequests.mockResolvedValue([
      request({ action: 'ADVISE' }), request({ id: 'r2', request_number: 'DA-2026-000002', estimated_total: 900000, approvals: [mark()], missing: ['DIRECTION'] }),
    ])
    renderAt('/achats')
    expect(await screen.findByRole('link', { name: 'DA-2026-000001' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'DA-2026-000002' })).not.toBeInTheDocument()
  })

  it('envoie une demande, une seule fois', async () => {
    loginAs(ACCUEIL)
    const router = renderAt('/achats/demandes/nouvelle')
    const form = await screen.findByRole('form', { name: 'Nouvelle demande d’achat' })
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Expliquez pourquoi')
    await userEvent.type(within(form).getByLabelText('Pourquoi cette demande'), 'Imprimante en panne')
    await userEvent.type(within(form).getByLabelText('Article demandé'), 'Imprimante')
    await userEvent.type(within(form).getByLabelText('Quantité'), '2')
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('médicaux ou non')
    await userEvent.click(within(form).getByRole('radio', { name: /^Non médicaux/ }))
    expect(form).toHaveTextContent('Le directeur financier donnera ensuite son avis')
    expect(form).not.toHaveTextContent(/FCFA/)
    expect(within(form).queryByLabelText(/Prix/)).not.toBeInTheDocument()
    await userEvent.dblClick(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/achats/demandes/r-new'))
    expect(service.submitRequest).toHaveBeenCalledTimes(1)
    expect(service.submitRequest.mock.calls[0][0]).toMatchObject({
      facilityId: 'f1', kind: 'GENERAL', serviceId: null, neededBy: null, priority: 'NORMAL', medical: false,
      lines: [{ productId: null, storeItemId: null, description: 'Imprimante', quantity: 2 }],
    })
  })

  it('chaque article ajouté se replie sur un résumé', async () => {
    loginAs(ACCUEIL)
    renderAt('/demandes/nouvelle?type=equipements')
    const form = await screen.findByRole('form', { name: 'Nouvelle demande d’achat' })
    await userEvent.type(within(form).getByLabelText('Pourquoi cette demande'), 'Salle 2')
    await userEvent.click(within(form).getByRole('radio', { name: /^Médicaux/ }))
    await userEvent.type(within(form).getByLabelText('Article demandé'), 'Tensiomètre')
    await userEvent.type(within(form).getByLabelText('Unité'), 'pièce')
    await userEvent.type(within(form).getByLabelText('Quantité'), '3')
    await userEvent.type(within(form).getByLabelText(/^Précisions/), 'brassard adulte')
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter à la demande' }))
    expect(form).toHaveTextContent('1. Tensiomètre : 3 × pièce, brassard adulte')
    expect(within(form).queryByLabelText('Article demandé')).not.toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter un article' }))
    // Un article encore ouvert part avec la demande.
    await userEvent.type(within(form).getByLabelText('Article demandé'), 'Chaise')
    await userEvent.type(within(form).getByLabelText('Quantité'), '2')
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(service.submitRequest).toHaveBeenCalledTimes(1))
    expect(service.submitRequest.mock.calls[0][0].lines).toMatchObject([
      { description: 'Tensiomètre', unitLabel: 'pièce', quantity: 3, notes: 'brassard adulte' }, { description: 'Chaise', quantity: 2 },
    ])
  })

  it('le pharmacien reprend les produits sous le minimum', async () => {
    loginAs(PHARMACIEN)
    service.listPurchaseNeeds.mockResolvedValue([
      { product_id: 'p-para', name: 'Paracétamol 500 mg', unit_label: 'boîte', quantity_available: 20, minimum_stock: 500, quantity_expected: 0,
        suggested_quantity: 10, last_unit_cost: 1500 },
    ])
    renderAt('/achats/demandes/nouvelle?type=sante')
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter cet article' }))
    // Le produit proposé arrive replié, avec sa quantité, sans prix.
    expect(screen.queryByRole('group', { name: 'Article 1' })).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Articles demandés' })).toHaveTextContent(/10 × boîte, soit 1 000 × comprimé/)
    expect(screen.queryByText(/FCFA/)).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Pourquoi cette demande'), 'Stock bas')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(service.submitRequest).toHaveBeenCalled())
    expect(service.submitRequest.mock.calls[0][0]).toMatchObject({ kind: 'HEALTH', medical: true, lines: [{ productId: 'p-para', quantity: 10 }] })
  })

  it('le magasinier part des articles au seuil critique, catégorie par catégorie', async () => {
    loginAs(MAGASINIER)
    const need = { stock_unit: 'ramette', units_per_unit: 5, maximum_level: null, quantity_expected: 0 }
    service.listStoreNeeds.mockResolvedValue([
      { ...need, item_id: 'm-gants', product_id: 'p-para', kind: 'MEDICAL', name: 'Paracétamol 500 mg', unit_label: 'boîte', critical_level: 500, quantity_available: 100, suggested_quantity: 9 },
      { ...need, item_id: 'm-pap', product_id: null, kind: 'GENERAL', name: 'Papier A4', unit_label: 'carton', critical_level: 20, quantity_available: 5, suggested_quantity: 7 },
    ])
    vi.mocked(storeService.getStock).mockResolvedValue([{
      item_id: 'm-pap', kind: 'GENERAL', name: 'Papier A4', unit_label: 'ramette', purchase_unit: 'carton', units_per_purchase_unit: 5, status: 'ACTIVE',
    } as never])
    renderAt('/demandes/nouvelle?type=achat-non-medical')
    expect(await screen.findByText(/Papier A4 : 5 ramettes en stock pour un seuil critique de 20/)).toBeInTheDocument()
    expect(screen.queryByText(/Paracétamol/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter cet article' }))
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Articles demandés' })).toHaveTextContent(/Papier A4.*7 × carton, soit 35 × ramette/)
    await userEvent.type(screen.getByLabelText('Pourquoi cette demande'), 'Seuil atteint')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(service.submitRequest).toHaveBeenCalled())
    expect(service.submitRequest.mock.calls[0][0]).toMatchObject({ kind: 'GENERAL', medical: false, lines: [{ storeItemId: 'm-pap', quantity: 7 }] })
  })

  it('le magasinier demande aussi les articles médicaux', async () => {
    loginAs(MAGASINIER)
    renderAt('/demandes/nouvelle?type=achat-medical')
    const type = await screen.findByLabelText('Type de demande')
    expect(within(type).getAllByRole('option').map((o) => o.textContent)).toEqual([
      '— choisir —', expect.stringMatching(/^Achat d’articles médicaux/), expect.stringMatching(/^Achat d’équipements médicaux/), expect.stringMatching(/^Achat d’articles non médicaux/)])
    expect(await screen.findByLabelText('Produit')).toBeInTheDocument()
    expect(screen.getByText(/Le médecin-chef donnera ensuite son avis/)).toBeInTheDocument()
  })

  it('les produits de santé sont réservés au pharmacien', async () => {
    loginAs(ACCUEIL)
    renderAt('/demandes/nouvelle?type=sante')
    const type = await screen.findByLabelText('Type de demande')
    expect(within(type).queryByRole('option', { name: /Produits de santé/ })).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Article demandé')).toBeInTheDocument()
  })

  it('modifie sur la version lue et garde la saisie après un conflit', async () => {
    loginAs(ACCUEIL)
    service.getRequest.mockResolvedValue(detail({ status: 'CHANGES_REQUESTED' }, [item()], [approval({ decision: 'CHANGES_REQUESTED', reason: 'Quel modèle ?' })]))
    service.updateRequest.mockRejectedValue(new ServiceError('Cette demande a été modifiée entre-temps. Rechargez-la.', '40001'))
    renderAt('/achats/demandes/r1/modifier')
    const form = await screen.findByRole('form', { name: 'Modifier la demande d’achat' })
    expect(form).toHaveTextContent('Quel modèle ?')
    await userEvent.click(within(form).getByRole('button', { name: 'Modifier l’article 1' }))
    await userEvent.type(within(form).getByLabelText(/Précision/), 'M110we')
    service.getRequest.mockResolvedValue(detail({ status: 'REFUSED', updated_at: 'v2' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Renvoyer la demande' }))
    expect(await screen.findByText(/Votre saisie est gardée/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Précision/)).toHaveValue('M110we')
    expect(service.updateRequest.mock.calls[0][0]).toMatchObject({ id: 'r1', expectedUpdatedAt: 'v1' })
  })

  it('changer de produit efface la quantité de l’ancien', async () => {
    loginAs(PHARMACIEN)
    renderAt('/achats/demandes/nouvelle?type=sante')
    const line = await screen.findByRole('group', { name: 'Article 1' })
    await userEvent.selectOptions(within(line).getByLabelText('Produit'), 'p-para')
    await userEvent.type(within(line).getByLabelText('Quantité (boîte)'), '10')
    await userEvent.selectOptions(within(line).getByLabelText('Produit'), 'p-sro')
    expect(within(line).getByLabelText('Quantité (sachet)')).toHaveValue('')
  })

  it('la modification part de la version relue, pas de la copie en mémoire', async () => {
    loginAs(ACCUEIL)
    renderAt('/achats/demandes/r1')
    const link = await screen.findByRole('link', { name: 'Modifier la demande' })
    service.getRequest.mockResolvedValue(detail({ status: 'CHANGES_REQUESTED', updated_at: 'v2' }, [item()], [approval({ decision: 'CHANGES_REQUESTED', reason: 'Quel modèle ?' })]))
    await userEvent.click(link)
    const form = await screen.findByRole('form', { name: 'Modifier la demande d’achat' })
    expect(form).toHaveTextContent('Quel modèle ?')
    await userEvent.click(within(form).getByRole('button', { name: 'Renvoyer la demande' }))
    await waitFor(() => expect(service.updateRequest.mock.calls[0][0]).toMatchObject({ expectedUpdatedAt: 'v2' }))
  })

  it('relecture impossible : la modification ne part pas d’une copie ancienne', async () => {
    loginAs(ACCUEIL)
    renderAt('/achats/demandes/r1')
    const link = await screen.findByRole('link', { name: 'Modifier la demande' })
    service.getRequest.mockRejectedValue(new ServiceError('Une erreur est survenue.', '22023'))
    await userEvent.click(link)
    expect(await screen.findByRole('alert', {}, { timeout: 8000 })).toHaveTextContent('Une erreur est survenue.')
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
  }, 10000)

  it('un autre ne modifie pas la demande', async () => {
    loginAs(DIRECTEUR)
    renderAt('/achats/demandes/r1/modifier')
    expect(await screen.findByRole('alert')).toHaveTextContent('Seule la personne qui a fait la demande')
  })
})

describe('décision', () => {
  const DECIDE = { action: 'DECIDE' as const, missing: ['DIRECTION' as const] }

  it('le directeur financier donne un avis motivé, sans approuver', async () => {
    loginAs(FINANCES)
    service.getRequest.mockResolvedValue(detail({ action: 'ADVISE', round: 3 }))
    renderAt('/achats/demandes/r1')
    const form = await screen.findByRole('form', { name: /^Avis sur la demande/ })
    expect(screen.queryByRole('radio', { name: /^Approuver/ })).not.toBeInTheDocument()
    await userEvent.click(within(form).getByRole('radio', { name: /^Avis favorable/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer mon avis' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Un avis est motivé')
    await userEvent.type(within(form).getByLabelText(/^Motif/), 'Prévu au budget')
    await userEvent.dblClick(within(form).getByRole('button', { name: 'Enregistrer mon avis' }))
    await waitFor(() => expect(service.adviseRequest).toHaveBeenCalledTimes(1))
    expect(service.adviseRequest.mock.calls[0][0]).toEqual({ id: 'r1', opinion: 'FAVORABLE', reason: 'Prévu au budget', expectedRound: 3 })
  })

  it('le directeur motive un accord donné contre l’avis', async () => {
    loginAs(DIRECTEUR)
    service.getRequest.mockResolvedValue(detail(DECIDE, [item()], [approval({ decision: 'UNFAVORABLE', reason: 'Trop cher' })]))
    renderAt('/achats/demandes/r1')
    expect(await screen.findByText('Avis défavorable')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: /^Approuver/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer ma décision' }))
    expect(screen.getByRole('alert')).toHaveTextContent('L’avis est défavorable')
    expect(service.decideRequest).not.toHaveBeenCalled()
  })

  it('avant l’avis, le directeur ne peut que refuser', async () => {
    loginAs(DIRECTEUR)
    service.getRequest.mockResolvedValue(detail({ action: 'REFUSE' }))
    renderAt('/achats/demandes/r1')
    expect(await screen.findByText(/attend encore l’avis du directeur financier/)).toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(1)
  })

  it('le médecin-chef donne son avis sur les besoins, sans voir de montant', async () => {
    loginAs(MEDECIN_CHEF)
    service.listMedicalAdvice.mockResolvedValue([{
      request_id: 'r1', request_number: 'DA-2026-000001', content_round: 2, service_name: null, reason: 'Seuil critique', priority: 'URGENT', needed_by: null,
      requested_at: '2026-12-24T09:00:00Z', requested_by_name: 'Koffi', status: 'TO_PRICE', can_advise: true,
      opinion: null, opinion_reason: null, advised_at: null, advised_by_name: null,
      items: [{ description: 'Gants', quantity: 5, unit_label: 'boîte', units_per_unit: 100, notes: null, stock_unit: 'paire', store_available: 40, critical_level: 100, pharmacy_available: 12, pharmacy_minimum: 0 }],
    }])
    const router = renderAt('/achats')
    const request1 = await screen.findByRole('article', { name: 'Demande DA-2026-000001' })
    expect(router.state.location.pathname).toBe('/achats/avis')
    expect(request1).toHaveTextContent('40 paires (seuil critique : 100)')
    expect(request1).not.toHaveTextContent('FCFA')
    await userEvent.click(within(request1).getByRole('radio', { name: /^Avis défavorable/ }))
    await userEvent.type(within(request1).getByLabelText(/^Motif/), 'Stock suffisant')
    await userEvent.click(within(request1).getByRole('button', { name: 'Enregistrer mon avis' }))
    await waitFor(() => expect(service.adviseRequest.mock.calls[0][0]).toEqual({ id: 'r1', opinion: 'UNFAVORABLE', reason: 'Stock suffisant', expectedRound: 2 }))
  })

  it('une coupure pendant l’envoi garde l’avis du médecin-chef', async () => {
    loginAs(MEDECIN_CHEF)
    service.listMedicalAdvice.mockResolvedValueOnce([{
      request_id: 'r1', request_number: 'DA-2026-000001', content_round: 1, service_name: null, reason: 'x', priority: 'NORMAL', needed_by: null,
      requested_at: '2026-12-24T09:00:00Z', requested_by_name: 'Koffi', status: 'SUBMITTED', can_advise: true,
      opinion: null, opinion_reason: null, advised_at: null, advised_by_name: null, items: [],
    }]).mockRejectedValue(new ServiceError('Réseau coupé', '22023'))
    service.adviseRequest.mockRejectedValue(new ServiceError('Réseau coupé', null))
    renderAt('/achats/avis')
    await userEvent.click(await screen.findByRole('radio', { name: /^Avis favorable/ }))
    await userEvent.type(screen.getByLabelText(/^Motif/), 'Utile')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer mon avis' }))
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(1), { timeout: 8000 })
    expect(screen.getByLabelText(/^Motif/)).toHaveValue('Utile')
  }, 10000)

  it('un article retiré du magasin se dit avant l’envoi', async () => {
    loginAs(MAGASINIER)
    service.getRequest.mockResolvedValue(detail({ requested_by: 'u-mag', status: 'CHANGES_REQUESTED' }, [item({ store_item_id: 'vieux', description: 'Papier A3' })]))
    renderAt('/achats/demandes/r1/modifier')
    await userEvent.click(await screen.findByRole('button', { name: 'Renvoyer la demande' }))
    expect(screen.getByRole('alert')).toHaveTextContent('n’est plus tenu au magasin')
    expect(service.updateRequest).not.toHaveBeenCalled()
  })

  it('refuse avec un motif et signale un achat découpé', async () => {
    loginAs(DIRECTEUR)
    service.getRequest.mockResolvedValue(detail(DECIDE))
    service.listRelatedRequests.mockResolvedValue([request({ id: 'r9', request_number: 'DA-2026-000009', estimated_total: 300000 })])
    renderAt('/achats/demandes/r1')
    expect(await screen.findByText(/Vérifiez qu’il ne s’agit pas d’un même achat découpé/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: /^Refuser/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer ma décision' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez le motif')
    await userEvent.type(screen.getByLabelText(/^Motif/), 'Trop cher')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer ma décision' }))
    await waitFor(() => expect(service.decideRequest.mock.calls[0][0]).toEqual({ id: 'r1', decision: 'REFUSED', reason: 'Trop cher', expectedUpdatedAt: 'v1' }))
  })

  it('la demande change pendant la lecture : il faut la relire', async () => {
    loginAs(DIRECTEUR)
    service.getRequest.mockResolvedValue(detail(DECIDE))
    service.decideRequest.mockRejectedValueOnce(new ServiceError('Modifiée entre-temps', '40001'))
    renderAt('/achats/demandes/r1')
    await userEvent.click(await screen.findByRole('radio', { name: /^Approuver/ }))
    service.getRequest.mockResolvedValue(detail({ ...DECIDE, updated_at: 'v2', estimated_total: 400000 }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer ma décision' }))
    await userEvent.click(await screen.findByRole('button', { name: 'J’ai relu la demande' }))
    await userEvent.click(screen.getByRole('radio', { name: /^Approuver/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer ma décision' }))
    await waitFor(() => expect(service.decideRequest).toHaveBeenCalledTimes(2))
    expect(service.decideRequest.mock.calls[1][0]).toMatchObject({ expectedUpdatedAt: 'v2' })
  })

  it('après son propre renvoi, l’écran repart à neuf, sans dire que la demande a changé', async () => {
    loginAs(DIRECTEUR)
    service.getRequest.mockResolvedValue(detail(DECIDE))
    service.decideRequest.mockImplementation(async () => {
      service.getRequest.mockResolvedValue(detail({ status: 'CHANGES_REQUESTED', updated_at: 'v2', missing: [], action: 'REFUSE' }))
      return request({ status: 'CHANGES_REQUESTED', updated_at: 'v2' })
    })
    renderAt('/achats/demandes/r1')
    await userEvent.click(await screen.findByRole('radio', { name: /^Renvoyer/ }))
    await userEvent.type(screen.getByLabelText(/^Motif/), 'Quel modèle ?')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer ma décision' }))
    expect(await screen.findByText(/vous pouvez encore la refuser/)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText(/a changé depuis/)).not.toBeInTheDocument())
    expect(screen.getByLabelText(/^Remarque/)).toHaveValue('')
  })

  it('montre une demande proche déjà refusée, sans la compter', async () => {
    loginAs(DIRECTEUR)
    service.getRequest.mockResolvedValue(detail(DECIDE))
    service.listRelatedRequests.mockResolvedValue([request({ id: 'r9', estimated_total: 400000, status: 'REFUSED' })])
    renderAt('/achats/demandes/r1')
    expect(await screen.findByText(/proche a été refusée récemment/)).toBeInTheDocument()
    expect(screen.queryByText(/même achat découpé/)).not.toBeInTheDocument()
  })

  it('le demandeur n’a pas la décision ; il peut retirer sa demande', async () => {
    loginAs(ACCUEIL)
    renderAt('/achats/demandes/r1')
    await userEvent.click(await screen.findByRole('button', { name: 'Retirer la demande…' }))
    expect(screen.queryByText('Votre décision')).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Pourquoi la retirer'), 'Doublon')
    await userEvent.click(screen.getByRole('button', { name: 'Retirer la demande' }))
    await waitFor(() => expect(service.cancelRequest.mock.calls[0][0]).toEqual({ id: 'r1', reason: 'Doublon' }))
  })

  it('le directeur ne décide pas de sa propre demande avant l’avis', async () => {
    loginAs(DIRECTEUR)
    service.getRequest.mockResolvedValue(detail({ requested_by: 'u-dir', created_by: 'u-dir', requested_by_direction: true }))
    renderAt('/achats/demandes/r1')
    expect(await screen.findByText(/attend l’avis du directeur financier/)).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it('rappelle aux achats de clore une demande toute commandée', async () => {
    loginAs(ACHETEUR)
    service.getRequest.mockResolvedValue(detail({ status: 'APPROVED' }, [item({ quantity_ordered: 1, quantity_left: 0 })]))
    renderAt('/achats/demandes/r1')
    expect(await screen.findByText(/Pensez à clore/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clore la demande…' }))
    await userEvent.type(screen.getByLabelText('Motif de la clôture'), 'Tout reçu')
    await userEvent.click(screen.getByRole('button', { name: 'Clore la demande' }))
    await waitFor(() => expect(service.closeRequest.mock.calls[0][0]).toEqual({ id: 'r1', reason: 'Tout reçu' }))
  })
})

describe('fournisseurs et règles', () => {
  it('fiche complète pour les achats, délai seul pour un fournisseur de la pharmacie', async () => {
    loginAs(ACHETEUR)
    renderAt('/achats/fournisseurs')
    await userEvent.click(await screen.findByRole('button', { name: 'Délai de paiement de Grossiste Démo' }))
    const days = screen.getByRole('form', { name: 'Délai de paiement de Grossiste Démo' })
    expect(within(days).queryByLabelText('Nom du fournisseur')).not.toBeInTheDocument()
    await userEvent.type(within(days).getByLabelText(/Délai/), '45')
    await userEvent.click(within(days).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.setPaymentDays.mock.calls[0][0]).toEqual({ supplierId: 's-gro', paymentDays: '45', expectedUpdatedAt: 'v1' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier Papeterie Démo' }))
    await userEvent.click(screen.getByLabelText(/Suspendre/))
    await userEvent.type(screen.getByLabelText('Motif de la suspension'), 'Livraisons en retard')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveSupplier.mock.calls[0][0]).toMatchObject({ id: 's-pap', suspended: true, statusReason: 'Livraisons en retard', expectedUpdatedAt: 'v1' }))
  })

  it('seul le directeur change les règles', async () => {
    loginAs(FINANCES)
    renderAt('/achats/regles')
    expect(await screen.findByText('Seul le directeur change ces règles.')).toBeInTheDocument()
  })

  it('le directeur règle le seuil', async () => {
    loginAs(DIRECTEUR)
    renderAt('/achats/regles')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier les règles' }))
    const field = screen.getByLabelText(/^Montant à partir duquel/)
    await userEvent.clear(field)
    await userEvent.type(field, '400 000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveSettings.mock.calls[0][0]).toEqual({ highValueThreshold: 400000, orderTolerancePercent: 10, quotesRequired: 3 }))
    expect(await screen.findByText('Règles enregistrées.')).toBeInTheDocument()
  })

  it('un simple demandeur n’a pas les fournisseurs', async () => {
    loginAs(ACCUEIL)
    renderAt('/achats/fournisseurs')
    expect(await screen.findByText(/ne donne pas accès/)).toBeInTheDocument()
    expect(service.listSuppliers).not.toHaveBeenCalled()
  })

  it('le pharmacien reprend un fournisseur des achats, puis ouvre sa fiche', async () => {
    loginAs(PHARMACIEN)
    pharmacy.listPurchasingSuppliers.mockResolvedValue([{ id: 's-pap', name: 'Papeterie Démo' }])
    pharmacy.addHealthSupplier.mockResolvedValue(supplier({ status: 'PENDING', supplies_health_products: true }))
    renderAt('/pharmacie/fournisseurs')
    await userEvent.click(await screen.findByRole('button', { name: 'Reprendre un fournisseur des achats' }))
    await userEvent.selectOptions(await screen.findByLabelText('Fournisseur connu des achats'), 's-pap')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter à mes fournisseurs' }))
    expect(await screen.findByRole('form', { name: 'Fiche du fournisseur Papeterie Démo' })).toBeInTheDocument()
    expect(pharmacy.addHealthSupplier.mock.calls[0][0]).toBe('s-pap')
  })
})
