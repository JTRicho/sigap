import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as pharmacyService from '@/modules/pharmacy/services/pharmacyService'
import { awaitingText, canDecide, checkLines, checkPrices, checkSupplier, lineTotal, parseWhole, stillNeededAfter, type LineDraft } from './components/purchasingChecks'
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
    listPurchaseNeeds: vi.fn(), getSettings: vi.fn(), saveSettings: vi.fn(), listSuppliers: vi.fn(), saveSupplier: vi.fn(), setPaymentDays: vi.fn(),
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

function mark(over: Partial<ApprovalMark> = {}): ApprovalMark {
  return { capacity: 'FINANCE', decision: 'APPROVED', round: 1, decided_by: 'u-fin', purchase_order_id: null, ...over }
}

function request(over: Partial<PurchaseRequest> = {}): PurchaseRequest {
  return {
    id: 'r1', organization_id: 'o1', facility_id: 'f1', request_number: 'DA-2026-000001', kind: 'GENERAL', service_id: 's1',
    reason: 'Imprimante en panne', priority: 'NORMAL', needed_by: null, estimated_total: 236000, status: 'SUBMITTED', round: 1,
    approval_threshold: 500000, requested_by: 'u-acc', requested_at: '2026-12-24T09:00:00Z', approved_at: null, ended_at: null, priced_by: null, pricers: [], priced_at: null, priced_by_name: null,
    ended_by: null, end_reason: null, submission_id: null, created_at: '', created_by: 'u-acc', updated_at: 'v1', updated_by: null,
    service_name: 'Accueil', requested_by_name: 'Awa', ended_by_name: null, item_count: 1, approvals: [],
    missing: ['FINANCE', 'DIRECTION'], requested_by_direction: false,
    ...over,
  }
}

function item(over: Partial<RequestItem> = {}): RequestItem {
  return {
    id: 'i1', organization_id: 'o1', facility_id: 'f1', purchase_request_id: 'r1', line_number: 1, product_id: null,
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
  service.getSettings.mockResolvedValue({ highValueThreshold: 500000, orderTolerancePercent: 10, quotesRequired: 3 })
  vi.mocked(ordersService.listOrders).mockResolvedValue([])
  vi.mocked(invoicesService.listInvoices).mockResolvedValue([])
  vi.mocked(ordersService.listQuotes).mockResolvedValue([])
  vi.mocked(ordersService.listRequestOrders).mockResolvedValue([])
  service.listSuppliers.mockResolvedValue([supplier({}), supplier({ id: 's-gro', name: 'Grossiste Démo', supplies_health_products: true, payment_days: null })])
  pharmacy.listSuppliers.mockResolvedValue([])
})

describe('règles de validation', () => {
  const me = { userId: 'u-fin', finance: true, direction: false }
  const director = { userId: 'u-dir', finance: false, direction: true }
  it('sous le seuil, un seul accord suffit', () => {
    expect(awaitingText(request())).toBe('l’accord du directeur financier ou du directeur')
    expect(stillNeededAfter(request(), me)).toBeNull()
  })
  it('au seuil exact, il en faut deux', () => {
    const both = request({ estimated_total: 500000 })
    expect(awaitingText(both)).toBe('l’accord du directeur financier et celui du directeur')
    expect(stillNeededAfter(both, me)).toBe('l’accord du directeur')
    const r = request({ estimated_total: 500000, approvals: [mark()], missing: ['DIRECTION'] })
    expect(awaitingText(r)).toBe('l’accord du directeur')
    expect(canDecide(r, me)).toBe(false)
    expect(canDecide(r, director)).toBe(true)
    expect(stillNeededAfter(r, director)).toBeNull()
  })
  it('demande du directeur : seul le directeur financier la valide', () => {
    const r = request({ estimated_total: 900000, requested_by: 'u-dir2', created_by: 'u-dir2', missing: ['FINANCE'], requested_by_direction: true })
    expect(canDecide(r, director)).toBe(false)
    expect(canDecide(r, me)).toBe(true)
    expect(stillNeededAfter(r, me)).toBeNull()
  })
  it('personne ne valide sa demande, même reprise par un collègue', () => {
    expect(canDecide(request(), me)).toBe(true)
    expect(canDecide(request({ requested_by: 'u-fin' }), me)).toBe(false)
    expect(canDecide(request({ created_by: 'u-fin' }), me)).toBe(false)
    expect(canDecide(request({ status: 'APPROVED' }), me)).toBe(false)
  })
  it('refuse les décimales au lieu de les multiplier', () => {
    expect(parseWhole('1500,50')).toBeNull()
    expect(parseWhole('2.5')).toBeNull()
  })
  it('contrôle les articles', () => {
    const l: LineDraft = { key: 'a', productId: '', description: 'Papier', unitLabel: '', quantity: '1 000', price: '14 000', notes: '' }
    expect(lineTotal(l)).toBe(14_000_000)
    expect(checkLines('GENERAL', [l], [])).toBeNull()
    expect(checkLines('GENERAL', [{ ...l, description: ' ' }], [])).toMatch(/écrivez le matériel/)
    expect(checkLines('GENERAL', [{ ...l, quantity: '0' }], [])).toMatch(/quantité/)
    expect(checkLines('GENERAL', [{ ...l, price: '' }], [])).toBeNull()
    expect(checkLines('HEALTH', [{ ...l, productId: 'p', price: '0' }], [{ id: 'p', name: 'X' }])).toMatch(/prix estimé/)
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

  it('le responsable des achats indique les prix, puis la demande part à la validation', async () => {
    loginAs(ACHETEUR)
    const bare = { status: 'TO_PRICE', estimated_total: 0, missing: [] }
    service.getRequest.mockResolvedValue(detail(bare, [item({ quantity: 2, estimated_unit_price: null, estimated_total: null })]))
    service.priceRequest.mockResolvedValue(request())
    renderAt('/achats/demandes/r1')
    const form = await screen.findByRole('form', { name: 'Prix de la demande' })
    expect(screen.queryByRole('columnheader', { name: /Prix estimé/ })).not.toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer à la validation' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Article 1 (Imprimante laser)')
    await userEvent.type(within(form).getByLabelText(/Prix pour 1 pièce/), '250 000')
    expect(form).toHaveTextContent(/500\s000 FCFA/)
    await userEvent.dblClick(within(form).getByRole('button', { name: 'Envoyer à la validation' }))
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
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer à la validation' }))
    expect(await screen.findByText(/vos prix n’ont pas été enregistrés/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Prix pour 1 pièce/)).toHaveValue('')
  })

  it('le directeur accepte le montant de sa propre demande, sans pouvoir la refuser', async () => {
    loginAs(DIRECTEUR)
    service.getRequest.mockResolvedValue(detail({
      requested_by: 'u-dir', created_by: 'u-dir', priced_by: 'u-ach', pricers: ['u-ach'], priced_at: '2026-12-24T10:00:00Z', estimated_total: 900000, requested_by_direction: true,
    }))
    renderAt('/achats/demandes/r1')
    const form = await screen.findByRole('form', { name: 'Décision sur la demande' })
    expect(within(form).getAllByRole('radio')).toHaveLength(1)
    expect(form).toHaveTextContent('Il faudra encore l’accord du directeur financier')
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
    expect(await screen.findByText(/doit indiquer les prix/)).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Prix de la demande' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Modifier la demande' })).toBeInTheDocument()
    expect(screen.queryByText(/FCFA/)).not.toBeInTheDocument()
  })

  it('le directeur financier arrive sur ce qui attend sa décision', async () => {
    loginAs(FINANCES)
    service.listRequests.mockResolvedValue([
      request(), request({ id: 'r2', request_number: 'DA-2026-000002', estimated_total: 900000, approvals: [mark()], missing: ['DIRECTION'] }),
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
    await userEvent.type(within(form).getByLabelText('Matériel ou équipement'), 'Imprimante')
    await userEvent.type(within(form).getByLabelText('Quantité'), '2')
    expect(form).not.toHaveTextContent(/FCFA/)
    expect(within(form).queryByLabelText(/Prix/)).not.toBeInTheDocument()
    await userEvent.dblClick(within(form).getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/achats/demandes/r-new'))
    expect(service.submitRequest).toHaveBeenCalledTimes(1)
    expect(service.submitRequest.mock.calls[0][0]).toMatchObject({
      facilityId: 'f1', kind: 'GENERAL', serviceId: null, neededBy: null, priority: 'NORMAL',
      lines: [{ productId: null, description: 'Imprimante', quantity: 2, estimatedUnitPrice: null }],
    })
  })

  it('chaque article ajouté se replie sur un résumé', async () => {
    loginAs(ACCUEIL)
    renderAt('/demandes/nouvelle?type=equipements')
    const form = await screen.findByRole('form', { name: 'Nouvelle demande d’achat' })
    await userEvent.type(within(form).getByLabelText('Pourquoi cette demande'), 'Salle 2')
    await userEvent.type(within(form).getByLabelText('Matériel ou équipement'), 'Tensiomètre')
    await userEvent.type(within(form).getByLabelText('Unité'), 'pièce')
    await userEvent.type(within(form).getByLabelText('Quantité'), '3')
    await userEvent.type(within(form).getByLabelText(/^Précisions/), 'brassard adulte')
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter à la demande' }))
    expect(form).toHaveTextContent('1. Tensiomètre : 3 × pièce, brassard adulte')
    expect(within(form).queryByLabelText('Matériel ou équipement')).not.toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Ajouter un article' }))
    // Un article encore ouvert part avec la demande.
    await userEvent.type(within(form).getByLabelText('Matériel ou équipement'), 'Chaise')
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
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter ce produit' }))
    // Le produit proposé arrive replié, avec sa quantité et son total.
    expect(screen.queryByRole('group', { name: 'Article 1' })).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Articles demandés' })).toHaveTextContent(/10 × boîte, soit 1 000 × comprimé, total 15 000 FCFA/)
    await userEvent.type(screen.getByLabelText('Pourquoi cette demande'), 'Stock bas')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }))
    await waitFor(() => expect(service.submitRequest).toHaveBeenCalled())
    expect(service.submitRequest.mock.calls[0][0]).toMatchObject({ kind: 'HEALTH', lines: [{ productId: 'p-para', quantity: 10, estimatedUnitPrice: 1500 }] })
  })

  it('un produit proposé sans prix connu dit qu’il manque le prix', async () => {
    loginAs(PHARMACIEN)
    service.listPurchaseNeeds.mockResolvedValue([
      { product_id: 'p-para', name: 'Paracétamol 500 mg', unit_label: 'boîte', quantity_available: 20, minimum_stock: 500, quantity_expected: 0,
        suggested_quantity: 10, last_unit_cost: null },
    ])
    renderAt('/demandes/nouvelle?type=sante')
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter ce produit' }))
    expect(screen.getByText(/^Donnez un prix estimé/)).toBeInTheDocument()
  })

  it('les produits de santé sont réservés au pharmacien', async () => {
    loginAs(ACCUEIL)
    renderAt('/demandes/nouvelle?type=sante')
    const type = await screen.findByLabelText('Type de demande')
    expect(within(type).queryByRole('option', { name: /Produits de santé/ })).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Matériel ou équipement')).toBeInTheDocument()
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

  it('changer de produit efface la quantité et le prix de l’ancien', async () => {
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
  it('refuse avec un motif et signale un achat découpé', async () => {
    loginAs(FINANCES)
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
    loginAs(FINANCES)
    service.decideRequest.mockRejectedValueOnce(new ServiceError('Modifiée entre-temps', '40001'))
    renderAt('/achats/demandes/r1')
    await userEvent.click(await screen.findByRole('radio', { name: /^Valider/ }))
    service.getRequest.mockResolvedValue(detail({ updated_at: 'v2', estimated_total: 400000 }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer ma décision' }))
    await userEvent.click(await screen.findByRole('button', { name: 'J’ai relu la demande' }))
    await userEvent.click(screen.getByRole('radio', { name: /^Valider/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer ma décision' }))
    await waitFor(() => expect(service.decideRequest).toHaveBeenCalledTimes(2))
    expect(service.decideRequest.mock.calls[1][0]).toMatchObject({ expectedUpdatedAt: 'v2' })
  })

  it('après son propre renvoi, l’écran repart à neuf, sans dire que la demande a changé', async () => {
    loginAs(FINANCES)
    service.decideRequest.mockImplementation(async () => {
      service.getRequest.mockResolvedValue(detail({ status: 'CHANGES_REQUESTED', updated_at: 'v2', missing: [] }))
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
    loginAs(FINANCES)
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

  it('le directeur ne valide pas sa propre demande', async () => {
    loginAs(DIRECTEUR)
    service.getRequest.mockResolvedValue(detail({ requested_by: 'u-dir', created_by: 'u-dir', missing: ['FINANCE'], requested_by_direction: true }))
    renderAt('/achats/demandes/r1')
    expect(await screen.findByText(/vous ne validez pas votre propre demande/)).toBeInTheDocument()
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
    const field = screen.getByLabelText(/Deux accords/)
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
