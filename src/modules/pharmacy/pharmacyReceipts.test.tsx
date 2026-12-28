import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { todayIso } from '@/core/format/dates'
import { addDays, checkReceiptLines, parseExpiry, parseManufacturing, type ReceiptLineDraft } from './components/pharmacyChecks'
import * as ordersService from '@/modules/purchasing/services/ordersService'
import type { OrderDetail, OrderItem, PurchaseOrder } from '@/modules/purchasing/types'
import * as pharmacyService from './services/pharmacyService'
import type { BatchRow, ProductRow, Receipt, ReceiptLine, SupplierWithApprovers } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/pharmacyService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/pharmacyService')>()
  return {
    ...original,
    listProducts: vi.fn(), listSuppliers: vi.fn(), listReceipts: vi.fn(), getReceipt: vi.fn(), listFacilityBatches: vi.fn(), recordReceipt: vi.fn(), receiveOrder: vi.fn(), cancelReceipt: vi.fn(),
  }
})

vi.mock('@/modules/purchasing/services/ordersService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/purchasing/services/ordersService')>()
  return { ...original, listOpenOrders: vi.fn(), getOrder: vi.fn() }
})

const auth = vi.mocked(authService)
const orders = vi.mocked(ordersService)
const service = vi.mocked(pharmacyService)

const BASE_USER = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const PHARMACIEN: UserContext = {
  ...BASE_USER, userId: 'u-ph', displayName: 'Pharmacien',
  permissions: ['pharmacy.view', 'pharmacy.manage_stock', 'pharmacy.receive', 'pharmacy.manage_catalog'],
}
const DF: UserContext = { ...BASE_USER, userId: 'u-df', displayName: 'Directeur financier', permissions: ['pharmacy.view', 'pharmacy.reports'] }

const TODAY = todayIso()

function product(over: Partial<ProductRow>): ProductRow {
  return {
    id: 'p-amox', organization_id: 'o1', code: 'AMOX-500', name: 'Amoxicilline 500 mg', category: 'MEDICATION', inn: null,
    brand_name: null, form: 'gélule', strength: '500 mg', dispensing_unit: 'gélule', purchase_unit: 'boîte',
    units_per_purchase_unit: 100, medication_id: null, requires_prescription: true, minimum_stock: 0, maximum_stock: null,
    storage_conditions: null, status: 'ACTIVE', status_reason: null, created_at: '', created_by: null, updated_at: '', updated_by: null,
    ...over,
  } as ProductRow
}
const PRODUCTS = [
  product({}),
  product({ id: 'p-cef', code: 'CEFTRI-1G', name: 'Ceftriaxone 1 g', dispensing_unit: 'flacon', purchase_unit: null, units_per_purchase_unit: 1 }),
  product({ id: 'p-old', code: 'OLD', name: 'Ancien produit', status: 'WITHDRAWN' }),
]

function supplier(over: Partial<SupplierWithApprovers>): SupplierWithApprovers {
  return {
    id: 's1', organization_id: 'o1', name: 'Grossiste Démo', supplier_type: 'WHOLESALER', status: 'APPROVED',
    authorization_reference: 'AGR', authorization_expires_on: '2099-12-31', status_reason: null, tax_id: null, address: null,
    phone: null, email: null, contact_name: null, contact_phone: null, notes: null, approved_at: null, approved_by: null,
    created_at: '', created_by: null, updated_at: '', updated_by: null,
    first_approved_by: null, first_approved_at: null, first_approver_name: null, approver_name: null,
    ...over,
  } as SupplierWithApprovers
}
const SUPPLIERS = [supplier({}), supplier({ id: 's2', name: 'Centrale En Attente', status: 'PENDING', authorization_expires_on: null })]

function receipt(over: Partial<Receipt>): Receipt {
  return {
    id: 'r1', organization_id: 'o1', facility_id: 'f1', receipt_number: 'REC-2026-000002', supplier_id: 's1', invoice_number: null,
    store_handover_id: null, delivery_note_number: 'BL-1', order_reference: null, received_on: TODAY, notes: null, received_by: 'u-ph', request_id: null,
    cancelled_at: null, cancelled_by: null, cancel_reason: null, created_at: new Date().toISOString(), created_by: null,
    supplier_name: 'Grossiste Démo', received_by_name: 'Dr Agossou', cancelled_by_name: null,
    ...over,
  }
}
function line(over: Partial<ReceiptLine>): ReceiptLine {
  return {
    id: 'm1', quantity: 500, unit_cost: 45, product_id: 'p-amox', product_name: 'Amoxicilline 500 mg', product_code: 'AMOX-500',
    dispensing_unit: 'gélule', batch_id: 'b1', batch_number: 'AMX-2612', expiry_date: '2028-11-30', manufactured_on: null,
    batch_status: 'AVAILABLE', batch_available: 500, batch_moved: false,
    ...over,
  }
}

const BATCHES = [
  { id: 'b1', product_id: 'p-cef', batch_number: 'CEF-77', expiry_date: '2029-06-30', manufactured_on: null, status: 'AVAILABLE', quantity_received: 40, quantity_available: 40 },
  { id: 'b2', product_id: 'p-cef', batch_number: 'CEF-RAP', expiry_date: '2029-06-30', manufactured_on: null, status: 'RECALLED', quantity_received: 10, quantity_available: 10 },
] as BatchRow[]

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
  service.listProducts.mockResolvedValue(PRODUCTS)
  service.listSuppliers.mockResolvedValue(SUPPLIERS)
  service.listReceipts.mockResolvedValue([receipt({}), receipt({ id: 'r0', receipt_number: 'REC-2026-000001', cancelled_at: '2026-12-01T10:00:00Z' })])
  service.getReceipt.mockResolvedValue({ receipt: receipt({}), lines: [line({})] })
  service.recordReceipt.mockResolvedValue(receipt({ id: 'r-new' }))
  service.cancelReceipt.mockResolvedValue(undefined)
  service.listFacilityBatches.mockResolvedValue(BATCHES)
  service.receiveOrder.mockResolvedValue(receipt({ id: 'r-order' }))
  orders.listOpenOrders.mockResolvedValue([])
  orders.getOrder.mockResolvedValue(ORDER)
})

const BC = {
  id: 'bc1', order_number: 'BC-2026-000004', kind: 'HEALTH', status: 'ISSUED', delivery: 'NONE', correctable: false, supplier_id: 's1',
  supplier_name: 'Grossiste Démo', order_date: TODAY, expected_on: null, ordered_by: 'u-ach',
} as PurchaseOrder
const ORDER = {
  order: BC,
  items: [
    { id: 'oi1', product_id: 'p-amox', description: 'Amoxicilline 500 mg', unit_label: 'boîte', units_per_unit: 100, quantity: 10, line_subtotal: 45000, line_tax: 0, units_received: 200, units_left: 800 },
    { id: 'oi2', product_id: 'p-cef', description: 'Ceftriaxone 1 g', unit_label: 'flacon', units_per_unit: 1, quantity: 20, line_subtotal: 20000, line_tax: 0, units_received: 20, units_left: 0 },
  ] as OrderItem[],
  approvals: [], receipts: [], supplier: null, facility: null, quote: null,
} as OrderDetail

const DRAFT: ReceiptLineDraft = {
  key: 'a', productId: 'p-amox', batchNumber: 'L1', expiry: '11/2030', manufactured: '', quantity: '5', inPacks: true, cost: '4500', quarantine: false,
}

describe('dates et contrôles de réception', () => {
  it('lit les dates comme la base', () => {
    expect(parseExpiry('03/2028')).toBe('2028-03-31')
    expect(parseExpiry('02/2028')).toBe('2028-02-29')
    expect(parseExpiry('31/03/2028')).toBe('2028-03-31')
    expect(parseExpiry('2028-03')).toBe('2028-03-31')
    expect(parseExpiry('31/02/2028')).toBeNull()
    expect(parseExpiry('13/2028')).toBeNull()
    expect(parseManufacturing('03/2026')).toBe('2026-03-01')
  })

  it('refuse ce que la base refuserait', () => {
    expect(checkReceiptLines([DRAFT], PRODUCTS, TODAY, TODAY)).toBeNull()
    expect(checkReceiptLines([], PRODUCTS, TODAY, TODAY)).toMatch(/au moins un produit/)
    expect(checkReceiptLines([{ ...DRAFT, productId: 'p-old' }], PRODUCTS, TODAY, TODAY)).toMatch(/plus actif/)
    expect(checkReceiptLines([{ ...DRAFT, batchNumber: ' ' }], PRODUCTS, TODAY, TODAY)).toMatch(/numéro de lot/)
    expect(checkReceiptLines([{ ...DRAFT, expiry: '2020-01' }], PRODUCTS, TODAY, TODAY)).toMatch(/périmé/)
    expect(checkReceiptLines([{ ...DRAFT, expiry: '2099-01' }], PRODUCTS, TODAY, TODAY)).toMatch(/invraisemblable/)
    expect(checkReceiptLines([{ ...DRAFT, manufactured: addDays(TODAY, 1) }], PRODUCTS, TODAY, TODAY)).toMatch(/fabrication/)
    expect(checkReceiptLines([{ ...DRAFT, quantity: '20000' }], PRODUCTS, TODAY, TODAY)).toMatch(/1 000 000/)
    expect(checkReceiptLines([DRAFT, { ...DRAFT, key: 'b', batchNumber: 'l1' }], PRODUCTS, TODAY, TODAY)).toMatch(/deux fois/)
    const cef = { ...DRAFT, productId: 'p-cef', inPacks: false, batchNumber: 'cef-77', expiry: '30/06/2029', cost: '' }
    expect(checkReceiptLines([cef], PRODUCTS, TODAY, TODAY, BATCHES)).toBeNull()
    expect(checkReceiptLines([{ ...cef, expiry: '06/2030' }], PRODUCTS, TODAY, TODAY, BATCHES)).toMatch(/déjà en stock avec la péremption du 30\/06\/2029/)
    expect(checkReceiptLines([{ ...cef, quarantine: true }], PRODUCTS, TODAY, TODAY, BATCHES)).toMatch(/mettez d’abord tout le lot en quarantaine/)
    expect(checkReceiptLines([{ ...cef, batchNumber: 'CEF-RAP' }], PRODUCTS, TODAY, TODAY, BATCHES)).toMatch(/rappelé/)
  })
})

describe('réceptions', () => {
  it('liste avec les réceptions annulées ; le DF ne peut pas en saisir', async () => {
    loginAs(DF)
    renderAt('/pharmacie/receptions')
    expect(await screen.findByRole('link', { name: 'REC-2026-000002' })).toBeInTheDocument()
    expect(screen.getByText('Annulée')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nouvelle réception' })).not.toBeInTheDocument()
    expect(service.listReceipts.mock.calls[0]).toEqual(['f1', addDays(TODAY, -30)])
  })

  it('le DF n’ouvre pas la saisie d’une réception', async () => {
    loginAs(DF)
    renderAt('/pharmacie/receptions/nouvelle')
    expect(await screen.findByText(/ne donne pas accès à l’enregistrement des réceptions/)).toBeInTheDocument()
  })

  it('le pharmacien enregistre une livraison en boîtes, après confirmation', async () => {
    loginAs(PHARMACIEN)
    const router = renderAt('/pharmacie/receptions/nouvelle')
    const form = await screen.findByRole('form', { name: 'Nouvelle réception' })
    const supplierSelect = within(form).getByLabelText('Fournisseur (agréé)')
    expect(within(supplierSelect).queryByRole('option', { name: 'Centrale En Attente' })).not.toBeInTheDocument()
    await userEvent.selectOptions(supplierSelect, 's1')
    const l1 = within(form).getByRole('group', { name: 'Ligne 1' })
    expect(within(within(l1).getByLabelText('Produit')).queryByRole('option', { name: /Ancien produit/ })).not.toBeInTheDocument()
    await userEvent.selectOptions(within(l1).getByLabelText('Produit'), 'p-amox')
    await userEvent.type(within(l1).getByLabelText('N° de lot'), 'amx-1')
    await userEvent.type(within(l1).getByLabelText('Péremption'), '11/2030')
    await userEvent.selectOptions(within(l1).getByLabelText('Compté en'), 'packs')
    await userEvent.type(within(l1).getByLabelText(/^Quantité/), '5')
    await userEvent.type(within(l1).getByLabelText(/^Coût par/), '4500')
    expect(l1).toHaveTextContent('Entre en stock : 500 gélules')

    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer la réception' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(/facture ou de bon de livraison/)
    await userEvent.type(within(form).getByLabelText('N° de bon de livraison'), 'BL-77')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer la réception' }))
    const confirm = within(form).getByRole('alertdialog', { name: 'Confirmer la réception' })
    expect(service.recordReceipt).not.toHaveBeenCalled()
    await userEvent.click(within(confirm).getByRole('button', { name: 'Oui, enregistrer la réception' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/pharmacie/receptions/r-new'))
    expect(service.recordReceipt.mock.calls[0][0]).toMatchObject({
      facilityId: 'f1', supplierId: 's1', deliveryNoteNumber: 'BL-77', receivedOn: TODAY,
      lines: [{ productId: 'p-amox', batchNumber: 'amx-1', expiryDate: '2030-11-30', manufacturedOn: null, quantity: 5, inPacks: true, cost: 4500, quarantine: false }],
    })
  })

  it('un refus de la base reste affiché et la saisie est gardée', async () => {
    loginAs(PHARMACIEN)
    service.recordReceipt.mockRejectedValue(new ServiceError('Ligne 1 (Ceftriaxone 1 g) : le lot X est déjà en stock avec la péremption du 30/06/2027.', '22023'))
    renderAt('/pharmacie/receptions/nouvelle')
    const form = await screen.findByRole('form', { name: 'Nouvelle réception' })
    await userEvent.selectOptions(within(form).getByLabelText('Fournisseur (agréé)'), 's1')
    await userEvent.type(within(form).getByLabelText('N° de facture'), 'F-1')
    const l1 = within(form).getByRole('group', { name: 'Ligne 1' })
    await userEvent.type(within(l1).getByLabelText('Chercher le produit'), 'ceftri')
    expect(within(within(l1).getByLabelText('Produit')).queryByRole('option', { name: /Amoxicilline/ })).not.toBeInTheDocument()
    await userEvent.selectOptions(within(l1).getByLabelText('Produit'), 'p-cef')
    expect(within(l1).queryByLabelText('Compté en')).not.toBeInTheDocument()
    await userEvent.type(within(l1).getByLabelText('N° de lot'), 'X')
    await userEvent.type(within(l1).getByLabelText('Péremption'), '30/06/2029')
    await userEvent.type(within(l1).getByLabelText(/^Quantité/), '40')
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer la réception' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Oui, enregistrer la réception' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('déjà en stock')
    expect(within(l1).getByLabelText('N° de lot')).toHaveValue('X')
    expect(within(l1).getByLabelText('N° de lot')).toBeEnabled()
  })

  it('plusieurs lignes repliées partent toutes, et se figent pendant la confirmation', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/receptions/nouvelle')
    await userEvent.selectOptions(await screen.findByLabelText('Fournisseur (agréé)'), 's1')
    await userEvent.type(screen.getByLabelText('N° de facture'), 'F-1')
    for (const [n, id, lot] of [[1, 'p-amox', 'A'], [2, 'p-cef', 'cef-77']] as const) {
      if (n > 1) await userEvent.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
      const line = screen.getByRole('group', { name: `Ligne ${n}` })
      await userEvent.selectOptions(within(line).getByLabelText('Produit'), id)
      await userEvent.type(within(line).getByLabelText('N° de lot'), lot)
      if (n === 1) await userEvent.type(within(line).getByLabelText('Péremption'), '11/2030')
      await userEvent.type(within(line).getByLabelText(/^Quantité/), '20')
      await userEvent.click(screen.getByRole('button', { name: 'Ajouter à la réception' }))
    }
    const items = screen.getByRole('group', { name: 'Produits reçus' })
    expect(items).toHaveTextContent('Lot déjà en stock (Disponible, péremption 30/06/2029)')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la réception' }))
    expect(within(items).getByRole('button', { name: 'Modifier la ligne 1' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Oui, enregistrer la réception' }))
    await waitFor(() => expect(service.recordReceipt.mock.calls[0]?.[0].lines).toMatchObject([
      { productId: 'p-amox', batchNumber: 'A', quantity: 20 }, { productId: 'p-cef', batchNumber: 'cef-77', quantity: 20 },
    ]))
  })

  it('un lot déjà en stock est reconnu et sa péremption reprise', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/receptions/nouvelle')
    const form = await screen.findByRole('form', { name: 'Nouvelle réception' })
    const l1 = within(form).getByRole('group', { name: 'Ligne 1' })
    await userEvent.selectOptions(within(l1).getByLabelText('Produit'), 'p-cef')
    await userEvent.type(within(l1).getByLabelText('N° de lot'), 'cef-77')
    expect(within(l1).getByLabelText('Péremption')).toHaveValue('30/06/2029')
    expect(l1).toHaveTextContent('Lot déjà en stock (Disponible, péremption 30/06/2029)')
  })

  it('détail et annulation avec motif, confirmée', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/receptions/r1')
    expect(await screen.findByText('AMX-2612')).toBeInTheDocument()
    expect(screen.getByText(/22\s500\sFCFA/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Annuler cette réception…' }))
    const form = screen.getByRole('form', { name: 'Annuler la réception' })
    await userEvent.click(within(form).getByRole('button', { name: 'Annuler la réception' }))
    expect(within(form).getByRole('alert')).toHaveTextContent(/pourquoi/)
    await userEvent.type(within(form).getByLabelText('Motif de l’annulation'), 'Mauvaise quantité')
    await userEvent.click(within(form).getByRole('button', { name: 'Annuler la réception' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Oui, annuler la réception' }))
    await waitFor(() => expect(service.cancelReceipt).toHaveBeenCalled())
    expect(service.cancelReceipt.mock.calls[0][0]).toEqual({ receiptId: 'r1', reason: 'Mauvaise quantité' })
  })

  it('plus d’annulation si un lot a déjà servi, ni après 7 jours, ni pour le DF', async () => {
    loginAs(PHARMACIEN)
    service.getReceipt.mockResolvedValue({ receipt: receipt({}), lines: [line({ batch_available: 300, batch_moved: true })] })
    const { unmount } = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/pharmacie/receptions/r1'] })} />)
    expect(await screen.findByText(/ne s’annule plus/)).toBeInTheDocument()
    unmount()

    service.getReceipt.mockResolvedValue({ receipt: receipt({ created_at: '2020-01-01T00:00:00Z' }), lines: [line({})] })
    const second = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/pharmacie/receptions/r1'] })} />)
    expect(await screen.findByText(/que dans les 7 jours/)).toBeInTheDocument()
    second.unmount()

    loginAs(DF)
    service.getReceipt.mockResolvedValue({ receipt: receipt({}), lines: [line({})] })
    renderAt('/pharmacie/receptions/r1')
    expect(await screen.findByText('AMX-2612')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Annuler cette réception/ })).not.toBeInTheDocument()
  })
})

describe('réception d’une commande des achats', () => {
  it('prévient qu’une commande est attendue chez ce fournisseur', async () => {
    loginAs(PHARMACIEN)
    orders.listOpenOrders.mockResolvedValue([BC])
    renderAt('/pharmacie/receptions/nouvelle')
    expect(await screen.findByLabelText('Fournisseur (agréé)')).toBeInTheDocument()
    expect(screen.queryByText(/commande est attendue/)).not.toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Fournisseur (agréé)'), 's1')
    await userEvent.click(await screen.findByRole('link', { name: 'Recevoir la commande BC-2026-000004' }))
    expect(await screen.findByText(/Livraison de la commande/)).toBeInTheDocument()
  })

  it('part de ce qui reste, montre le prix repris et refuse plus que la commande', async () => {
    loginAs(PHARMACIEN)
    const router = renderAt('/pharmacie/receptions/nouvelle?commande=bc1')
    const l1 = await screen.findByRole('group', { name: 'Ligne 1' })
    expect(screen.queryByRole('group', { name: 'Ligne 2' })).not.toBeInTheDocument()
    expect(l1).toHaveTextContent('Reste à recevoir : 8 × boîte')
    expect(l1).toHaveTextContent(/4\s500 FCFA pour 1 boîte/)
    await userEvent.type(screen.getByLabelText('N° de facture'), 'FA-9')
    await userEvent.type(within(l1).getByLabelText('N° de lot'), 'AMX-9')
    await userEvent.type(within(l1).getByLabelText('Péremption'), '11/2030')
    await userEvent.type(within(l1).getByLabelText('Quantité (boîte)'), '9')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la réception' }))
    expect(screen.getByRole('alert')).toHaveTextContent('unités gratuites')
    await userEvent.clear(within(l1).getByLabelText('Quantité (boîte)'))
    await userEvent.type(within(l1).getByLabelText('Quantité (boîte)'), '8')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la réception' }))
    await userEvent.click(screen.getByRole('button', { name: 'Oui, enregistrer la réception' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/pharmacie/receptions/r-order'))
    expect(service.receiveOrder.mock.calls[0][0]).toBe('bc1')
    expect(service.receiveOrder.mock.calls[0][1]).toMatchObject({ invoiceNumber: 'FA-9', lines: [{ productId: 'p-amox', quantity: 8, inPacks: true, cost: null }] })
    expect(service.recordReceipt).not.toHaveBeenCalled()
  })

  it('une ligne validée se replie et ouvre la suivante à compléter ; un lot de trop est dit sur la ligne', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/receptions/nouvelle?commande=bc1')
    await screen.findByRole('group', { name: 'Ligne 1' })
    await userEvent.click(screen.getByRole('button', { name: /^Ajouter un autre lot/ }))
    const l1 = screen.getByRole('group', { name: 'Ligne 1' })
    await userEvent.type(within(l1).getByLabelText('N° de lot'), 'A1')
    await userEvent.type(within(l1).getByLabelText('Péremption'), '11/2030')
    await userEvent.type(within(l1).getByLabelText('Quantité (boîte)'), '6{Enter}')
    expect(screen.queryByRole('group', { name: 'Ligne 1' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Produits reçus' })).toHaveTextContent('lot A1, périme le 30/11/2030, 600 gélules')
    const l2 = screen.getByRole('group', { name: 'Ligne 2' })
    expect(within(l2).getByLabelText('N° de lot')).toHaveFocus()
    await userEvent.type(within(l2).getByLabelText('N° de lot'), 'A2')
    await userEvent.type(within(l2).getByLabelText('Péremption'), '11/2030')
    await userEvent.type(within(l2).getByLabelText('Quantité (boîte)'), '3')
    await userEvent.click(screen.getByRole('button', { name: 'Valider la ligne' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Tous lots ensemble, il reste 8 × boîte à recevoir')
    await userEvent.click(screen.getByRole('button', { name: 'Retirer la ligne 2' }))
    // La ligne 1 redevient bonne : elle reste repliée.
    expect(screen.queryByRole('group', { name: 'Ligne 1' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Retirer/ })).not.toBeInTheDocument()
  })

  it('conditionnement changé depuis la commande : on compte en unités', async () => {
    loginAs(PHARMACIEN)
    service.listProducts.mockResolvedValue([product({ units_per_purchase_unit: 50 })])
    renderAt('/pharmacie/receptions/nouvelle?commande=bc1')
    const l1 = await screen.findByRole('group', { name: 'Ligne 1' })
    expect(l1).toHaveTextContent('Le conditionnement a changé')
    expect(within(l1).queryByLabelText('Compté en')).not.toBeInTheDocument()
    await userEvent.type(within(l1).getByLabelText('Quantité (gélule)'), '150')
    expect(l1).toHaveTextContent('Entre en stock : 150 gélules')
  })

  it('un second lot du même produit se compte aussi en boîtes', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/receptions/nouvelle?commande=bc1')
    await userEvent.click(await screen.findByRole('button', { name: /^Ajouter un autre lot/ }))
    const l2 = screen.getByRole('group', { name: 'Ligne 2' })
    expect(within(l2).getByLabelText('Produit')).toHaveValue('p-amox')
    expect(within(l2).getByLabelText('Compté en')).toHaveValue('packs')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
    const l3 = screen.getByRole('group', { name: 'Ligne 3' })
    await userEvent.selectOptions(within(l3).getByLabelText('Produit'), 'p-amox')
    expect(within(l3).getByLabelText('Compté en')).toHaveValue('packs')
  })

  it('une panne pendant l’envoi garde la saisie, même si les relectures échouent', async () => {
    loginAs(PHARMACIEN)
    renderAt('/pharmacie/receptions/nouvelle?commande=bc1')
    const l1 = await screen.findByRole('group', { name: 'Ligne 1' })
    await userEvent.type(screen.getByLabelText('N° de facture'), 'FA-9')
    await userEvent.type(within(l1).getByLabelText('N° de lot'), 'AMX-9')
    await userEvent.type(within(l1).getByLabelText('Péremption'), '11/2030')
    await userEvent.type(within(l1).getByLabelText('Quantité (boîte)'), '8')
    const down = new ServiceError('Panne')
    service.receiveOrder.mockRejectedValue(down)
    service.listProducts.mockRejectedValue(down)
    service.listFacilityBatches.mockRejectedValue(down)
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la réception' }))
    await userEvent.click(screen.getByRole('button', { name: 'Oui, enregistrer la réception' }))
    // Les relectures sont retentées une fois après 1 s : c'est aussi l'attente par défaut, trop juste.
    expect(await screen.findByText(/L’envoi est peut-être passé/, {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByLabelText('N° de facture')).toHaveValue('FA-9')
  })

  it('un produit commandé puis suspendu est nommé sur sa ligne', async () => {
    loginAs(PHARMACIEN)
    service.listProducts.mockResolvedValue([product({ status: 'SUSPENDED' })])
    renderAt('/pharmacie/receptions/nouvelle?commande=bc1')
    expect(await screen.findByRole('group', { name: 'Ligne 1' })).toHaveTextContent('ne peut pas être reçu')
  })

  it('celui qui a commandé ne reçoit pas', async () => {
    loginAs({ ...PHARMACIEN, userId: 'u-ach' })
    renderAt('/pharmacie/receptions/nouvelle?commande=bc1')
    expect(await screen.findByRole('alert')).toHaveTextContent('une autre personne enregistre la livraison')
  })

  it('les commandes attendues figurent au-dessus des réceptions', async () => {
    loginAs(PHARMACIEN)
    orders.listOpenOrders.mockResolvedValue([BC, { ...BC, id: 'bc2', order_number: 'BC-2026-000005', status: 'TO_APPROVE' }])
    renderAt('/pharmacie/receptions')
    expect(await screen.findByRole('link', { name: 'Recevoir la commande BC-2026-000004' })).toHaveAttribute('href', '/pharmacie/receptions/nouvelle?commande=bc1')
    expect(screen.queryByText(/BC-2026-000005/)).not.toBeInTheDocument()
  })
})
