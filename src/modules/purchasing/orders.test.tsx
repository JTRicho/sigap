import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { todayIso } from '@/core/format/dates'
import {
  awaitsDelivery, checkOrderLines, checkReceivedLines, isLate, orderTotals, parseRate, taxOf, usableSupplier, whyReasonNeeded, type OrderLineDraft,
} from './components/orderChecks'
import * as invoicesService from './services/invoicesService'
import * as ordersService from './services/ordersService'
import * as purchasingService from './services/purchasingService'
import type { Delivery, OrderDetail, OrderItem, PurchaseOrder, PurchaseRequest, Quote, RecentReceipt, RequestItem, SupplierRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/purchasingService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/purchasingService')>()
  return { ...original, getRequest: vi.fn(), getSettings: vi.fn(), listSuppliers: vi.fn(), listRequests: vi.fn(), listRelatedRequests: vi.fn() }
})
vi.mock('./services/ordersService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/ordersService')>()
  return {
    ...original,
    listQuotes: vi.fn(), recordQuote: vi.fn(), withdrawQuote: vi.fn(), listOpenOrders: vi.fn(), listOrders: vi.fn(), listRequestOrders: vi.fn(),
    getOrder: vi.fn(), getBudget: vi.fn(), createOrder: vi.fn(), decideOrder: vi.fn(), endOrder: vi.fn(), reopenOrder: vi.fn(),
    listDeliveries: vi.fn(), listRecentReceipts: vi.fn(), receiveOrder: vi.fn(), cancelReceipt: vi.fn(),
  }
})
vi.mock('./services/invoicesService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/invoicesService')>()
  return { ...original, listInvoices: vi.fn(), listOrderInvoices: vi.fn() }
})

const auth = vi.mocked(authService)
const requests = vi.mocked(purchasingService)
const service = vi.mocked(ordersService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const ACCUEIL: UserContext = { ...BASE, userId: 'u-acc', displayName: 'Awa', permissions: ['purchasing.request', 'purchasing.receive'] }
const FINANCES: UserContext = { ...BASE, userId: 'u-fin', displayName: 'Paul', permissions: ['purchasing.view', 'purchasing.approve'] }
const ACHETEUR: UserContext = {
  ...BASE, userId: 'u-ach', displayName: 'Nadège', permissions: ['purchasing.view', 'purchasing.order', 'purchasing.manage_suppliers'],
}

function supplier(id: string, name: string, over: Partial<SupplierRow> = {}): SupplierRow {
  return {
    id, name, supplier_type: 'OTHER', status: 'APPROVED', status_reason: null, tax_id: null, address: null, phone: null, email: null,
    contact_name: null, contact_phone: null, payment_days: 30, notes: null, supplies_health_products: false,
    authorization_expires_on: null, authorization_reference: null, updated_at: 'v1', ...over,
  } as SupplierRow
}

function quote(over: Partial<Quote> = {}): Quote {
  return {
    id: 'q1', supplier_id: 's1', supplier_name: 'Papeterie Démo', total_amount: 200000, quoted_on: '2026-12-20', valid_until: null, status: 'ACTIVE',
    delivery_days: 5, quote_reference: null, notes: null, withdraw_reason: null, recorded_by_name: 'Nadège', ...over,
  } as Quote
}

function order(over: Partial<PurchaseOrder> = {}): PurchaseOrder {
  return {
    id: 'o1', order_number: 'BC-2026-000001', facility_id: 'f1', purchase_request_id: 'r1', kind: 'GENERAL', requested_by: 'u-acc', supplier_id: 's1',
    supplier_name: 'Papeterie Démo', quote_id: null, selection_reason: null, order_date: '2026-12-20', expected_on: null, payment_days: 30, notes: null,
    subtotal: 200000, tax_amount: 36000, delivery_fee: 0, total_amount: 236000, status: 'ISSUED', approval_amount: null, ordered_by: 'u-ach',
    ordered_at: '2026-12-20T09:00:00Z', issued_at: '2026-12-20T09:00:00Z', ended_at: null, end_reason: null, reopened_at: null, reopen_reason: null, updated_at: 'v1',
    ordered_by_name: 'Nadège', requested_by_name: 'Awa', ended_by_name: null, reopened_by_name: null, request_number: 'DA-2026-000001',
    request_reason: 'Imprimante en panne', request_total: 236000, approval_threshold: 500000, medical: false, missing: [], can_decide: false, delivery: 'NONE',
    correctable: false, ...over,
  } as PurchaseOrder
}

function orderItem(over: Partial<OrderItem> = {}): OrderItem {
  return {
    id: 'oi1', description: 'Imprimante laser', unit_label: 'pièce', units_per_unit: 1, quantity: 1, unit_price: 200000, tax_rate: 18,
    line_subtotal: 200000, line_tax: 36000, estimated_unit_price: 200000, units_received: 0, units_left: 1, product_id: null, asked_notes: null, ...over,
  } as OrderItem
}

function orderDetail(over: Partial<PurchaseOrder> = {}, rest: Partial<OrderDetail> = {}): OrderDetail {
  return {
    order: order(over), items: [orderItem()], approvals: [], receipts: [], supplier: supplier('s1', 'Papeterie Démo', { phone: '01 02 03', tax_id: '3201' }),
    facility: { name: 'Clinique Sainte Léonie', address: 'Cotonou', phone: null, email: null, legal_name: 'Sainte Léonie SARL', tax_id: '3202', registration_number: 'RB/COT/1' },
    quote: null, ...rest,
  }
}

function requestDetail(over: Partial<PurchaseRequest> = {}, items: Partial<RequestItem>[] = [{}]) {
  return {
    request: {
      id: 'r1', facility_id: 'f1', request_number: 'DA-2026-000001', kind: 'GENERAL', reason: 'Imprimante en panne', priority: 'NORMAL', needed_by: null,
      estimated_total: 236000, status: 'APPROVED', round: 1, pricers: [], approval_threshold: 500000, requested_by: 'u-acc', created_by: 'u-acc',
      requested_at: '2026-12-19T09:00:00Z', ended_at: null, updated_at: 'v1', service_name: null, requested_by_name: 'Awa', approvals: [], missing: [],
      requested_by_direction: false, ...over,
    } as unknown as PurchaseRequest,
    items: items.map((i, n) => ({
      id: `i${n + 1}`, description: 'Imprimante laser', unit_label: 'pièce', units_per_unit: 1, quantity: 1, estimated_unit_price: 236000,
      estimated_total: 236000, notes: null, quantity_ordered: 0, quantity_left: 1, ...i,
    }) as RequestItem),
    approvals: [],
  }
}

const DELIVERY: Delivery = {
  order_id: 'o1', order_number: 'BC-2026-000001', supplier_name: 'Papeterie Démo', order_date: '2026-12-20', expected_on: '2026-12-21',
  requester_name: 'Awa', can_receive: true,
  lines: [
    { order_item_id: 'oi1', description: 'Ramette', unit_label: 'carton', quantity_ordered: 5, quantity_received: 2, quantity_left: 3 },
    { order_item_id: 'oi2', description: 'Stylo', unit_label: 'boîte', quantity_ordered: 2, quantity_received: 2, quantity_left: 0 },
  ],
}
const RECEIPT: RecentReceipt = {
  receipt_id: 'br1', receipt_number: 'BR-2026-000001', order_id: 'o1', order_number: 'BC-2026-000001', supplier_name: 'Papeterie Démo',
  received_on: '2026-12-22', delivery_note_number: 'BL-9', notes: null, received_by_name: 'Awa', created_at: '2026-12-22T09:00:00Z',
  cancelled_at: null, cancel_reason: null, can_cancel: true,
  lines: [{ description: 'Ramette', unit_label: 'carton', quantity_received: 2, quantity_rejected: 1, reject_reason: 'mouillé' }],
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
  requests.getRequest.mockResolvedValue(requestDetail())
  requests.getSettings.mockResolvedValue({ highValueThreshold: 500000, orderTolerancePercent: 10, quotesRequired: 3 })
  requests.listSuppliers.mockResolvedValue([
    supplier('s1', 'Papeterie Démo'), supplier('s2', 'Bureau Démo'), supplier('s3', 'Fermé Démo', { status: 'SUSPENDED' }),
  ])
  requests.listRelatedRequests.mockResolvedValue([])
  vi.mocked(invoicesService.listInvoices).mockResolvedValue([])
  vi.mocked(invoicesService.listOrderInvoices).mockResolvedValue([])
  service.listQuotes.mockResolvedValue([])
  service.listRequestOrders.mockResolvedValue([])
  service.listOrders.mockResolvedValue([order()])
  service.getOrder.mockResolvedValue(orderDetail())
  service.getBudget.mockResolvedValue({ committed: 0, authorized: 259600 })
  service.createOrder.mockResolvedValue(order({ id: 'o-new' }))
  service.decideOrder.mockResolvedValue(order())
  service.recordQuote.mockResolvedValue()
  service.withdrawQuote.mockResolvedValue()
  service.endOrder.mockResolvedValue()
  service.reopenOrder.mockResolvedValue()
  service.receiveOrder.mockResolvedValue()
  service.cancelReceipt.mockResolvedValue()
  service.listDeliveries.mockResolvedValue([DELIVERY])
  service.listRecentReceipts.mockResolvedValue([RECEIPT])
})

describe('calculs et contrôles des commandes', () => {
  const line: OrderLineDraft = { requestItemId: 'i1', description: 'Papier', unitLabel: 'carton', left: 5, quantity: '3', price: '12 500', rate: '18' }
  it('lit un taux et arrondit la taxe comme la base', () => {
    expect(parseRate('5,5')).toBe(5.5)
    expect(parseRate('')).toBeNull()
    expect(parseRate('101')).toBeNull()
    expect(parseRate('1.234')).toBeNull()
    expect(taxOf(25, 18)).toBe(5) // 4,5 vers le haut
    expect(taxOf(24, 18)).toBe(4)
    expect(taxOf(99_999_999_999, 18)).toBe(18_000_000_000)
    expect(taxOf(1000, 5.55)).toBe(56)
  })
  it('additionne les lignes complètes et la livraison', () => {
    expect(orderTotals([line, { ...line, quantity: '' }, { ...line, price: '' }], '2000')).toEqual({ subtotal: 37500, tax: 6750, total: 46250 })
  })
  it('dit ce que la base refuserait', () => {
    expect(checkOrderLines([line], '')).toBeNull()
    expect(checkOrderLines([{ ...line, quantity: '' }], '')).toMatch(/au moins un article/)
    expect(checkOrderLines([{ ...line, quantity: '0' }], '')).toMatch(/au moins un article/)
    expect(checkOrderLines([{ ...line, quantity: '6' }], '')).toMatch(/il reste 5 × carton/)
    expect(checkOrderLines([{ ...line, quantity: '2,5' }], '')).toMatch(/nombre entier/)
    expect(checkOrderLines([{ ...line, price: '' }], '')).toMatch(/prix hors taxes/)
    expect(checkOrderLines([{ ...line, rate: '' }], '')).toMatch(/indiquez la TVA/)
    expect(checkOrderLines([line], '12,5')).toMatch(/frais de livraison/)
  })
  it('dit quand une raison est nécessaire', () => {
    const base = { supplierId: 's1', total: 200000, requestTotal: 200000, committed: 0, threshold: 500000, quotesRequired: 3, quotes: [] as Quote[], today: '2026-12-24' }
    expect(whyReasonNeeded(base)).toBeNull()
    expect(whyReasonNeeded({ ...base, committed: 300000 })).toMatch(/3 devis valables/)
    expect(whyReasonNeeded({ ...base, quotes: [quote({ supplier_id: 's2' })] })).toMatch(/Aucun devis valable/)
    expect(whyReasonNeeded({ ...base, quotes: [quote(), quote({ id: 'q2', supplier_id: 's2', total_amount: 190000 })] })).toMatch(/moins chère/)
    expect(whyReasonNeeded({ ...base, quotes: [quote(), quote({ id: 'q2', supplier_id: 's2', total_amount: 190000, valid_until: '2026-12-23' })] })).toBeNull()
    expect(whyReasonNeeded({ ...base, total: 200001, quotes: [quote()] })).toMatch(/dépasse son devis/)
  })
  it('fournisseurs utilisables, retards et livraisons attendues', () => {
    expect(usableSupplier(supplier('a', 'A'), 'HEALTH', '2026-12-24')).toBe(false)
    expect(usableSupplier(supplier('a', 'A', { supplies_health_products: true, authorization_expires_on: '2026-12-23' }), 'HEALTH', '2026-12-24')).toBe(false)
    expect(usableSupplier(supplier('a', 'A', { supplies_health_products: true, authorization_expires_on: '2026-12-24' }), 'HEALTH', '2026-12-24')).toBe(true)
    expect(isLate(order({ expected_on: '2026-12-23' }), '2026-12-24')).toBe(true)
    expect(isLate(order({ expected_on: '2026-12-23', delivery: 'COMPLETE' }), '2026-12-24')).toBe(false)
    expect(awaitsDelivery(order({ status: 'CLOSED' }))).toBe(false)
    expect(awaitsDelivery(order({ status: 'CLOSED', correctable: true }))).toBe(true)
    expect(awaitsDelivery(order({ status: 'TO_APPROVE' }))).toBe(false)
  })
  it('contrôle ce qui est livré', () => {
    const items = DELIVERY.lines
    expect(checkReceivedLines(items, {})).toMatch(/ce qui a été livré/)
    expect(checkReceivedLines(items, { oi1: { received: '4', rejected: '', rejectReason: '' } })).toMatch(/il reste 3 × carton/)
    expect(checkReceivedLines(items, { oi1: { received: '2', rejected: '1', rejectReason: '' } })).toMatch(/pourquoi/)
    expect(checkReceivedLines(items, { oi1: { received: '3', rejected: '', rejectReason: '' } })).toBeNull()
  })
})

describe('devis', () => {
  it('l’acheteur note un devis, avec un avertissement s’il en remplace un moins cher', async () => {
    loginAs(ACHETEUR)
    service.listQuotes.mockResolvedValue([quote(), quote({ id: 'q2', supplier_id: 's2', supplier_name: 'Bureau Démo', total_amount: 250000 })])
    renderAt('/achats/demandes/r1')
    const table = (await screen.findByText('Le moins cher')).closest('tr') as HTMLElement
    expect(within(table).getByText('Papeterie Démo')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Noter un devis' }))
    const form = screen.getByRole('form', { name: 'Noter un devis' })
    await userEvent.selectOptions(await within(form).findByLabelText('Fournisseur'), 's1')
    expect(within(form).queryByRole('option', { name: 'Fermé Démo' })).not.toBeInTheDocument()
    expect(within(form).getByText(/remplacera celui de/)).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText(/^Montant total/), '210000')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer le devis' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('plus cher que le précédent')
    await userEvent.type(within(form).getByLabelText(/^Remarques/), 'Prix du papier en hausse')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer le devis' }))
    await waitFor(() => expect(service.recordQuote.mock.calls[0][0]).toMatchObject({
      requestId: 'r1', supplierId: 's1', totalAmount: 210000, validUntil: null, deliveryDays: null, notes: 'Prix du papier en hausse',
    }))
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Noter un devis' })).not.toBeInTheDocument())
  })

  it('un devis se retire avec un motif, sauf si une commande est passée', async () => {
    loginAs(ACHETEUR)
    service.listQuotes.mockResolvedValue([quote()])
    renderAt('/achats/demandes/r1')
    await userEvent.click(await screen.findByRole('button', { name: 'Retirer le devis de Papeterie Démo' }))
    await userEvent.type(screen.getByLabelText('Pourquoi le retirer'), 'Erreur')
    await userEvent.click(screen.getByRole('button', { name: 'Retirer le devis' }))
    await waitFor(() => expect(service.withdrawQuote.mock.calls[0][0]).toEqual({ id: 'q1', reason: 'Erreur' }))
  })

  it('le demandeur ne voit pas les devis, mais voit les commandes', async () => {
    loginAs(ACCUEIL)
    service.listRequestOrders.mockResolvedValue([order()])
    renderAt('/achats/demandes/r1')
    expect(await screen.findByRole('link', { name: 'BC-2026-000001' })).toHaveAttribute('href', '/achats/commandes/o1')
    expect(service.listQuotes).not.toHaveBeenCalled()
    expect(screen.queryByRole('link', { name: 'Passer une commande' })).not.toBeInTheDocument()
  })
})

describe('passer une commande', () => {
  async function fill(price: string) {
    await userEvent.selectOptions(await screen.findByLabelText('Fournisseur'), 's1')
    const line = screen.getByRole('group', { name: 'Imprimante laser' })
    await userEvent.type(within(line).getByLabelText(/^Prix hors taxes/), price)
    return line
  }

  it('affiche le total taxes comprises et l’envoie tel quel', async () => {
    loginAs(ACHETEUR)
    const router = renderAt('/achats/demandes/r1/commander')
    const line = await fill('200000')
    await userEvent.click(screen.getByRole('button', { name: 'Passer la commande' }))
    expect(screen.getByRole('alert')).toHaveTextContent('indiquez la TVA')
    await userEvent.type(within(line).getByLabelText('TVA (%)'), '18')
    await userEvent.type(screen.getByLabelText(/^Frais de livraison/), '5000')
    await userEvent.click(screen.getByRole('button', { name: 'Passer la commande' }))
    await waitFor(() => expect(service.createOrder.mock.calls[0][0]).toMatchObject({
      requestId: 'r1', supplierId: 's1', deliveryFee: 5000, expectedTotal: 241000,
      lines: [{ requestItemId: 'i1', quantity: 1, unitPrice: 200000, taxRate: 18 }],
    }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/achats/commandes/o-new'))
  })

  it('un article validé se replie sur son résumé, sans pouvoir être retiré', async () => {
    loginAs(ACHETEUR)
    renderAt('/achats/demandes/r1/commander')
    const line = await fill('200000')
    await userEvent.click(screen.getByRole('button', { name: 'Valider l’article' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez la TVA')
    await userEvent.type(within(line).getByLabelText('TVA (%)'), '18{Enter}')
    expect(service.createOrder).not.toHaveBeenCalled()
    expect(screen.queryByRole('group', { name: 'Imprimante laser' })).not.toBeInTheDocument()
    const items = screen.getByRole('group', { name: 'Articles à commander' })
    expect(items).toHaveTextContent(/1\. Imprimante laser : 1 × \S+, 236\s000 FCFA taxes comprises/)
    expect(within(items).queryByRole('button', { name: /^(Retirer|Ajouter)/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Modifier l’article 1' }))
    await userEvent.clear(within(screen.getByRole('group', { name: 'Imprimante laser' })).getByLabelText(/^Quantité/))
    await userEvent.click(screen.getByRole('button', { name: 'Valider l’article' }))
    expect(items).toHaveTextContent('pas commandé cette fois')
  })

  it('prévient quand la commande devra être validée, et exige une raison faute de devis', async () => {
    loginAs(ACHETEUR)
    renderAt('/achats/demandes/r1/commander')
    const line = await fill('600000')
    await userEvent.type(within(line).getByLabelText('TVA (%)'), '0')
    expect(screen.getByText(/devra être validée avant de partir/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la commande à valider' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Écrivez pourquoi vous choisissez ce fournisseur')
    await userEvent.type(screen.getByLabelText('Pourquoi ce fournisseur'), 'Seul modèle compatible')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la commande à valider' }))
    await waitFor(() => expect(service.createOrder.mock.calls[0][0]).toMatchObject({ selectionReason: 'Seul modèle compatible', expectedTotal: 600000 }))
  })

  it('après un refus, une saisie modifiée repart avec un nouvel identifiant ; après une panne, le même', async () => {
    loginAs(ACHETEUR)
    service.createOrder.mockRejectedValueOnce(new ServiceError('Panne')).mockRejectedValueOnce(new ServiceError('Refus', '22023'))
    renderAt('/achats/demandes/r1/commander')
    const line = await fill('200000')
    await userEvent.type(within(line).getByLabelText('TVA (%)'), '0')
    const button = screen.getByRole('button', { name: 'Passer la commande' })
    await userEvent.click(button)
    await screen.findByText(/^Panne/)
    await userEvent.click(button)
    await screen.findByText('Refus')
    await userEvent.type(screen.getByLabelText(/^Message au fournisseur/), 'Merci')
    await userEvent.click(screen.getByRole('button', { name: 'Passer la commande' }))
    await waitFor(() => expect(service.createOrder).toHaveBeenCalledTimes(3))
    const ids = service.createOrder.mock.calls.map((c) => c[0].submissionId)
    expect(ids[1]).toBe(ids[0])
    expect(ids[2]).not.toBe(ids[0])
  })

  it('celui qui a validé la demande ne la commande pas', async () => {
    loginAs(ACHETEUR)
    const d = requestDetail()
    requests.getRequest.mockResolvedValue({ ...d, approvals: [{ purchase_order_id: null, decision: 'APPROVED', decided_by: 'u-ach' } as never] })
    renderAt('/achats/demandes/r1/commander')
    expect(await screen.findByRole('alert')).toHaveTextContent('une autre personne doit passer la commande')
  })
})

describe('commandes', () => {
  it('le directeur financier arrive sur ce qu’il doit valider', async () => {
    loginAs(FINANCES)
    service.listOrders.mockResolvedValue([
      order({ id: 'o1', status: 'TO_APPROVE', approval_amount: 300000, missing: ['FINANCE', 'DIRECTION'], can_decide: true }),
      order({ id: 'o2', order_number: 'BC-2026-000002', status: 'TO_APPROVE', approval_amount: 600000, missing: ['DIRECTION'] }),
    ])
    renderAt('/achats/commandes')
    expect(await screen.findByRole('link', { name: 'BC-2026-000001' })).toBeInTheDocument()
    expect(screen.getByText('attend l’accord du directeur financier et celui du directeur')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'BC-2026-000002' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Toutes' }))
    expect(await screen.findByRole('link', { name: 'BC-2026-000002' })).toBeInTheDocument()
  })

  it('il voit l’écart au prix estimé et décide', async () => {
    loginAs(FINANCES)
    service.getOrder.mockResolvedValue(orderDetail({ status: 'TO_APPROVE', approval_amount: 600000, missing: ['FINANCE', 'DIRECTION'], can_decide: true, request_total: 400000 }))
    renderAt('/achats/commandes/o1')
    expect(await screen.findByText(/estimé 200\s000 FCFA \(\+18 %\)/)).toBeInTheDocument()
    expect(screen.getByText(/\(\+50 %\)/)).toBeInTheDocument()
    expect(screen.getByText('Il faudra encore l’accord du directeur.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Bon de commande à imprimer' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: /^Refuser/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer ma décision' }))
    expect(screen.getByRole('alert')).toHaveTextContent('motif du refus')
    await userEvent.type(screen.getByLabelText('Motif du refus'), 'Trop cher')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer ma décision' }))
    await waitFor(() => expect(service.decideOrder.mock.calls[0][0]).toEqual({ id: 'o1', decision: 'REFUSED', reason: 'Trop cher', expectedUpdatedAt: 'v1' }))
  })

  it('l’acheteur arrête une commande reçue en partie, sans pouvoir la recevoir', async () => {
    loginAs(ACHETEUR)
    service.getOrder.mockResolvedValue(orderDetail({ delivery: 'PARTIAL' }, { items: [orderItem({ quantity: 3, units_received: 1, units_left: 2 })] }))
    renderAt('/achats/commandes/o1')
    expect(await screen.findByText(/une autre personne notera la livraison/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Noter la livraison' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Arrêter la commande…' }))
    await userEvent.type(screen.getByLabelText('Motif'), 'Rupture')
    await userEvent.click(screen.getByRole('button', { name: 'Arrêter la commande' }))
    await waitFor(() => expect(service.endOrder.mock.calls[0][0]).toEqual({ id: 'o1', reason: 'Rupture' }))
  })

  it('une commande arrêtée se rouvre ; une commande entièrement reçue ne s’arrête pas', async () => {
    loginAs(ACHETEUR)
    service.getOrder.mockResolvedValue(orderDetail({ status: 'CLOSED', delivery: 'PARTIAL', ended_at: '2026-12-22T09:00:00Z', end_reason: 'Rupture' }))
    renderAt('/achats/commandes/o1')
    await userEvent.click(await screen.findByRole('button', { name: 'Rouvrir la commande…' }))
    await userEvent.type(screen.getByLabelText('Pourquoi la rouvrir'), 'Livré')
    service.getOrder.mockResolvedValue(orderDetail({ delivery: 'COMPLETE' }))
    await userEvent.click(screen.getByRole('button', { name: 'Rouvrir la commande' }))
    await waitFor(() => expect(service.reopenOrder.mock.calls[0][0]).toEqual({ id: 'o1', reason: 'Livré' }))
    expect(await screen.findByText('Reçue')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Arrêter|Annuler la commande/ })).not.toBeInTheDocument()
  })

  it('le bon imprimé porte le fournisseur, les prix et le numéro', async () => {
    loginAs(ACHETEUR)
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    renderAt('/achats/commandes/o1/bon')
    expect(await screen.findByText('IFU : 3201')).toBeInTheDocument()
    expect(screen.getByText('IFU : 3202 · RCCM : RB/COT/1')).toBeInTheDocument()
    expect(screen.getByText('Accueil, Cotonou')).toBeInTheDocument()
    expect(screen.getByText(/écrire le numéro BC-2026-000001/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Imprimer' }))
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  })

  it('une commande arrêtée ou annulée après remise du bon s’imprime comme telle', async () => {
    loginAs(ACHETEUR)
    service.getOrder.mockResolvedValue(orderDetail({ status: 'CANCELLED', ended_at: '2026-12-22T09:00:00Z', end_reason: 'Rupture' }))
    renderAt('/achats/commandes/o1/bon')
    expect(await screen.findByText('Annulation du bon de commande')).toBeInTheDocument()
    expect(screen.getByText(/Commande annulée le 22\/12\/2026 : ne livrez rien/)).toBeInTheDocument()
    expect(screen.queryByText('Total à payer')).not.toBeInTheDocument()
  })

  it('une commande qui n’est jamais partie ne s’imprime pas', async () => {
    loginAs(ACHETEUR)
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    renderAt('/achats/commandes/o1/bon')
    await screen.findByText('IFU : 3201')
    service.getOrder.mockResolvedValue(orderDetail({ status: 'CANCELLED', issued_at: null }))
    await userEvent.click(screen.getByRole('button', { name: 'Imprimer' }))
    expect(await screen.findByText(/rien à imprimer/)).toBeInTheDocument()
    expect(print).not.toHaveBeenCalled()
  })
})

describe('après les relectures', () => {
  it('la date de livraison suit le délai du devis, tant qu’on n’y touche pas', async () => {
    loginAs(ACHETEUR)
    service.listQuotes.mockResolvedValue([quote({ delivery_days: 0 })])
    renderAt('/achats/demandes/r1/commander')
    const date = await screen.findByLabelText('Livraison prévue le')
    expect(date).toHaveValue('')
    await userEvent.selectOptions(screen.getByLabelText('Fournisseur'), 's1')
    expect(date).toHaveValue(todayIso())
    await userEvent.selectOptions(screen.getByLabelText('Fournisseur'), 's2')
    expect(date).toHaveValue('')
  })

  it('une panne pendant l’envoi garde la saisie, même si les relectures échouent', async () => {
    loginAs(ACHETEUR)
    renderAt('/achats/demandes/r1/commander')
    await userEvent.selectOptions(await screen.findByLabelText('Fournisseur'), 's1')
    await userEvent.type(screen.getByLabelText(/^Prix hors taxes/), '200000')
    await userEvent.type(screen.getByLabelText('TVA (%)'), '0')
    const down = new ServiceError('Panne')
    service.createOrder.mockRejectedValue(down)
    service.listQuotes.mockRejectedValue(down)
    service.getBudget.mockRejectedValue(down)
    requests.listSuppliers.mockRejectedValue(down)
    await userEvent.click(screen.getByRole('button', { name: 'Passer la commande' }))
    // Le message attend la fin des relectures, réessayées une fois après une seconde : le délai par défaut (1 s) est trop juste.
    expect(await screen.findByText(/L’envoi est peut-être passé/, {}, { timeout: 4000 })).toBeInTheDocument()
    await waitFor(() => expect(service.listQuotes.mock.calls.length).toBeGreaterThan(1))
    expect(screen.getByLabelText(/^Prix hors taxes/)).toHaveValue('200000')
  })

  it('après une panne, la même commande peut repartir même si le budget relu la compte déjà', async () => {
    loginAs(ACHETEUR)
    service.getBudget.mockResolvedValue({ authorized: 200000, committed: 0 })
    renderAt('/achats/demandes/r1/commander')
    await userEvent.selectOptions(await screen.findByLabelText('Fournisseur'), 's1')
    await userEvent.type(screen.getByLabelText(/^Prix hors taxes/), '200000')
    await userEvent.type(screen.getByLabelText('TVA (%)'), '0')
    service.createOrder.mockRejectedValue(new ServiceError('Panne'))
    service.getBudget.mockResolvedValue({ authorized: 200000, committed: 200000 })
    await userEvent.click(screen.getByRole('button', { name: 'Passer la commande' }))
    await screen.findByText(/L’envoi est peut-être passé/)
    expect(screen.queryByText(/devra être validée/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Passer la commande' }))
    await waitFor(() => expect(service.createOrder).toHaveBeenCalledTimes(2))
    expect(service.createOrder.mock.calls[1][0].submissionId).toBe(service.createOrder.mock.calls[0][0].submissionId)
  })

  it('pas de bon tant qu’une réception annulée est à ressaisir', async () => {
    loginAs(ACHETEUR)
    service.getOrder.mockResolvedValue(orderDetail({ status: 'CLOSED', correctable: true }))
    renderAt('/achats/commandes/o1/bon')
    expect(await screen.findByText(/est à ressaisir/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Imprimer' })).not.toBeInTheDocument()
  })

  it('l’onglet signale les commandes à valider, et l’écran dit qu’il n’y a pas de devis', async () => {
    loginAs(FINANCES)
    const o = { status: 'TO_APPROVE', approval_amount: 600000, missing: ['FINANCE', 'DIRECTION'] as const, can_decide: true }
    service.listOrders.mockResolvedValue([order({ ...o, missing: [...o.missing] })])
    service.getOrder.mockResolvedValue(orderDetail({ ...o, missing: [...o.missing] }))
    service.listRequestOrders.mockResolvedValue([order(), order({ id: 'o9', order_number: 'BC-2026-000009' })])
    renderAt('/achats/commandes/o1')
    expect(await screen.findByText('1 à valider')).toBeInTheDocument()
    expect(await screen.findByText('Aucun devis en cours.')).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'BC-2026-000009' })).toBeInTheDocument()
  })

  it('les articles refusés et leurs précisions se voient sur la commande', async () => {
    loginAs(ACHETEUR)
    service.getOrder.mockResolvedValue(orderDetail({}, {
      items: [orderItem({ asked_notes: 'Recto verso' })],
      receipts: [{
        id: 'br1', number: 'BR-1', received_on: '2026-12-22', received_by_name: 'Awa', created_at: '', cancelled_at: null, cancel_reason: null,
        lines: [{ description: 'Imprimante laser', unit_label: 'pièce', quantity_received: 0, quantity_rejected: 1, reject_reason: 'cassée' }],
      }],
    }))
    renderAt('/achats/commandes/o1')
    expect(await screen.findByText('Recto verso')).toBeInTheDocument()
    expect(screen.getByText(/1 refusé \(cassée\)/)).toBeInTheDocument()
    expect(screen.getByText(/le fournisseur doit les remplacer/)).toBeInTheDocument()
  })
})

describe('livraisons', () => {
  it('l’accueil voit ce qui est attendu, sans prix, et note la livraison', async () => {
    loginAs(ACCUEIL)
    const router = renderAt('/achats/livraisons')
    const link = await screen.findByRole('link', { name: 'Noter la livraison de BC-2026-000001' })
    expect(screen.getByText(/Ramette : reste 3 × carton sur 5/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/FCFA/)
    await userEvent.click(link)
    const line = await screen.findByRole('group', { name: 'Ramette' })
    expect(screen.queryByRole('group', { name: 'Stylo' })).not.toBeInTheDocument()
    await userEvent.type(within(line).getByLabelText('Reçu en bon état'), '2')
    await userEvent.type(within(line).getByLabelText('Refusé et rendu'), '1')
    await userEvent.type(within(line).getByLabelText('Pourquoi refusé'), 'mouillé')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la livraison' }))
    await waitFor(() => expect(service.receiveOrder.mock.calls[0][0]).toMatchObject({
      orderId: 'o1', lines: [{ orderItemId: 'oi1', received: 2, rejected: 1, rejectReason: 'mouillé' }],
    }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/achats/livraisons'))
  })

  it('une réception mal saisie s’annule avec un motif', async () => {
    loginAs(ACCUEIL)
    renderAt('/achats/livraisons')
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler la réception BR-2026-000001' }))
    await userEvent.type(screen.getByLabelText('Pourquoi l’annuler'), 'Erreur')
    await userEvent.click(screen.getByRole('button', { name: 'Annuler la réception' }))
    await waitFor(() => expect(service.cancelReceipt.mock.calls[0][0]).toEqual({ id: 'br1', reason: 'Erreur' }))
  })

  it('une commande qui n’attend plus rien le dit', async () => {
    loginAs(ACCUEIL)
    service.listDeliveries.mockResolvedValue([])
    renderAt('/achats/livraisons/o1')
    expect(await screen.findByRole('alert')).toHaveTextContent('n’attend plus de livraison')
  })
})
