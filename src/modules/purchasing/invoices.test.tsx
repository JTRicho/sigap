import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { checkInvoice, invoiceSum, issueText, parsePrice, type InvoiceLineDraft } from './components/invoiceChecks'
import * as invoicesService from './services/invoicesService'
import * as ordersService from './services/ordersService'
import * as purchasingService from './services/purchasingService'
import type { InvoiceDetail, InvoiceItemRow, OrderDetail, SupplierInvoice, SupplierRow } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/purchasingService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/purchasingService')>()
  return { ...original, listSuppliers: vi.fn() }
})
vi.mock('./services/ordersService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/ordersService')>()
  return { ...original, getOrder: vi.fn(), listOrders: vi.fn() }
})
vi.mock('./services/invoicesService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/invoicesService')>()
  return {
    ...original, listInvoices: vi.fn(), listOrderInvoices: vi.fn(), listSupplierInvoices: vi.fn(), getInvoice: vi.fn(), getOrderInvoicing: vi.fn(), listOrdersToInvoice: vi.fn(),
    listBalances: vi.fn(), recordInvoice: vi.fn(), decideInvoice: vi.fn(), cancelInvoice: vi.fn(),
  }
})

const auth = vi.mocked(authService)
const service = vi.mocked(invoicesService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const COMPTABLE: UserContext = { ...BASE, userId: 'u-cpt', displayName: 'Léa', permissions: ['purchasing.view', 'purchasing.record_invoice'] }
const FINANCES: UserContext = { ...BASE, userId: 'u-fin', displayName: 'Paul', permissions: ['purchasing.view', 'purchasing.approve', 'purchasing.approve_invoice'] }
const ACHETEUR: UserContext = { ...BASE, userId: 'u-ach', displayName: 'Nadège', permissions: ['purchasing.view', 'purchasing.order'] }

function supplier(id: string, name: string, over: Partial<SupplierRow> = {}): SupplierRow {
  return {
    id, name, supplier_type: 'OTHER', status: 'APPROVED', status_reason: null, tax_id: null, address: null, phone: null, email: null,
    contact_name: null, contact_phone: null, payment_days: 30, notes: null, supplies_health_products: false,
    authorization_expires_on: null, authorization_reference: null, updated_at: 'v1', ...over,
  } as SupplierRow
}

function invoice(over: Partial<SupplierInvoice> = {}): SupplierInvoice {
  return {
    id: 'fi1', invoice_number: 'FF-2026-000001', facility_id: 'f1', supplier_id: 's1', supplier_name: 'Papeterie Démo', supplier_reference: 'F-88',
    invoice_date: '2026-12-20', due_date: '2099-01-19', purchase_order_id: 'o1', order_number: 'BC-2026-000001', subject: null, notes: null, subtotal: 50000,
    tax_amount: 9000, delivery_fee: 0, aib_amount: 0, rounding: 0, total_amount: 59000, approval_threshold: 500000, status: 'TO_APPROVE',
    recorded_by: 'u-cpt', recorded_at: '2026-12-21T09:00:00Z', recorded_by_name: 'Léa', finance_by_name: null, finance_at: null, finance_note: null,
    direction_by_name: null, direction_at: null, direction_note: null, approved_at: null, decision_issues: null, ended_at: null, ended_by_name: null,
    end_reason: null, updated_at: 'v1', missing: ['FINANCE'], can_decide: false, issues: [], pharmacy_receipt: null, replaces: null, replaced: false, paid_amount: 0, in_progress_amount: 0, deduction: 0, direction_required: false, ...over,
  } as SupplierInvoice
}

function detail(over: Partial<SupplierInvoice> = {}, items: Partial<InvoiceItemRow>[] = [{}]): InvoiceDetail {
  return {
    invoice: invoice(over),
    items: items.map((i, n) => ({
      id: `l${n}`, line_number: n + 1, purchase_order_item_id: 'oi1', description: 'Ramette', unit_label: 'carton', quantity: 4, unit_price: 12500, tax_rate: 18,
      line_subtotal: 50000, line_tax: 9000, ...i,
    }) as InvoiceItemRow),
  }
}

const ORDER = {
  order: {
    id: 'o1', order_number: 'BC-2026-000001', facility_id: 'f1', supplier_id: 's1', supplier_name: 'Papeterie Démo', order_date: '2026-12-18', payment_days: 30,
    status: 'ISSUED',
  },
  items: [
    { id: 'oi1', description: 'Ramette', unit_label: 'carton', units_per_unit: 1, quantity: 6, unit_price: 12500, tax_rate: 18, units_received: 5 },
    { id: 'oi2', description: 'Stylo', unit_label: 'boîte', units_per_unit: 1, quantity: 2, unit_price: 2000, tax_rate: 0, units_received: 0 },
  ],
} as unknown as OrderDetail

const PRICE_GAP = { code: 'PRICE' as const, line: 1, description: 'Ramette', expected: 12980, actual: 14750, detail: null }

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
  vi.mocked(purchasingService.listSuppliers).mockResolvedValue([supplier('s1', 'Papeterie Démo'), supplier('s3', 'Énergie Démo', { status: 'SUSPENDED', payment_days: 10 })])
  vi.mocked(ordersService.listOrders).mockResolvedValue([])
  vi.mocked(ordersService.getOrder).mockResolvedValue(ORDER)
  service.listInvoices.mockImplementation(async ({ view }) => (view === 'REFUSED' ? [] : [invoice()]))
  service.listOrderInvoices.mockResolvedValue([])
  service.listSupplierInvoices.mockResolvedValue([])
  service.getInvoice.mockResolvedValue(detail())
  service.getOrderInvoicing.mockResolvedValue([{ order_item_id: 'oi1', quantity_received: 5, quantity_invoiced: 1 }, { order_item_id: 'oi2', quantity_received: 0, quantity_invoiced: 0 }])
  service.listOrdersToInvoice.mockResolvedValue([
    { order_id: 'o1', order_number: 'BC-2026-000001', supplier_id: 's1', supplier_name: 'Papeterie Démo', order_date: '2026-12-18', amount_to_invoice: 59000, delivered: true },
    { order_id: 'o9', order_number: 'BC-2026-000009', supplier_id: 's1', supplier_name: 'Papeterie Démo', order_date: '2026-12-18', amount_to_invoice: 1000, delivered: false },
  ])
  service.listBalances.mockResolvedValue([
    { supplier_id: 's1', supplier_name: 'Papeterie Démo', approved_count: 2, approved_amount: 90000, overdue_amount: 30000, next_due_date: '2026-12-01', waiting_count: 0, waiting_amount: 0 },
  ])
})

describe('contrôles d’une facture', () => {
  const line: InvoiceLineDraft = { key: 'a', orderItemId: '', description: 'Dépannage', unitLabel: '', quantity: '1', price: '10000', rate: '18' }
  const valid = {
    supplierId: 's1', reference: 'F-1', invoiceDate: '2026-12-20', dueDate: '2026-12-30', withOrder: false, subject: 'Dépannage', lines: [line], includesTax: false, extras: { fee: '', aib: '', deduction: '' },
    total: '11800', today: '2026-12-24',
  }

  it('additionne lignes, TVA, livraison et AIB, et déduit la remise', () => {
    expect(invoiceSum([line], false, { fee: '500', aib: '118', deduction: '1000' })).toEqual({ subtotal: 10000, tax: 1800, sum: 11418 })
  })

  it('extrait la TVA d’un prix taxes comprises, accepte deux décimales', () => {
    expect(invoiceSum([{ ...line, quantity: '100', price: '1000' }], true, { fee: '', aib: '', deduction: '' })).toEqual({ subtotal: 84746, tax: 15254, sum: 100000 })
    expect(invoiceSum([{ ...line, quantity: '100', price: '847,46' }], false, { fee: '', aib: '', deduction: '' }).sum).toBe(100000)
    expect(parsePrice('12.500')).toBeNull()
  })

  it('tolère 10 FCFA d’arrondi, pas 11', () => {
    expect(checkInvoice({ ...valid, total: '11810' })).toBeNull()
    expect(checkInvoice({ ...valid, total: '11811' })).toMatch(/Cherchez l’erreur/)
  })

  it.each([
    [{ reference: ' - ' }, /numéro écrit/], [{ invoiceDate: '2026-12-25' }, /au plus tard aujourd’hui/], [{ dueDate: '2026-12-19' }, /ne peut pas précéder/],
    [{ subject: ' ' }, /ce que paie/], [{ total: '' }, /Recopiez le total/], [{ lines: [{ ...line, rate: '' }] }, /TVA/], [{ extras: { fee: '', aib: '1,5', deduction: '' } }, /AIB/], [{ dueDate: '' }, /date limite/],
  ])('refuse %o', (over, expected) => {
    expect(checkInvoice({ ...valid, ...over })).toMatch(expected)
  })

  it('dit un écart en clair', () => {
    expect(issueText(PRICE_GAP).replace(/\s/g, ' ')).toBe('Ramette : 14 750 FCFA l’unité taxes comprises, au lieu de 12 980 FCFA sur le bon de commande.')
  })
})

describe('liste des factures', () => {
  it('montre au comptable les livraisons à facturer', async () => {
    loginAs(COMPTABLE)
    renderAt('/achats/factures')
    expect(await screen.findByRole('link', { name: 'Saisir la facture de BC-2026-000001' })).toHaveAttribute('href', '/achats/factures/nouvelle?commande=o1')
    expect(screen.queryByRole('link', { name: /BC-2026-000009/ })).not.toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'FF-2026-000001' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'À valider par moi' })).not.toBeInTheDocument()
  })

  it('rappelle au comptable les refus pas encore corrigés', async () => {
    const refused = { status: 'REFUSED', end_reason: 'Prix trop haut' }
    service.listInvoices.mockImplementation(async ({ view }) => (view !== 'REFUSED' ? []
      : [invoice({ ...refused, id: 'r1', invoice_number: 'FF-1' }), invoice({ ...refused, id: 'r2', invoice_number: 'FF-2', replaced: true })]))
    loginAs(COMPTABLE)
    renderAt('/achats/factures')
    expect(await screen.findByRole('link', { name: 'FF-1' })).toBeInTheDocument()
    expect(screen.getByText(/Prix trop haut/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'FF-2' })).not.toBeInTheDocument()
  })

  it('compte ce qui attend le directeur financier et n’affiche que cela', async () => {
    service.listInvoices.mockResolvedValue([invoice({ can_decide: true }), invoice({ id: 'fi2', invoice_number: 'FF-2026-000002' })])
    loginAs(FINANCES)
    renderAt('/achats/factures')
    expect(await screen.findByRole('link', { name: 'FF-2026-000001' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'FF-2026-000002' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Factures.*1 à valider/ })).toBeInTheDocument()
  })

  it('donne les sommes dues par fournisseur', async () => {
    loginAs(COMPTABLE)
    renderAt('/achats/factures')
    await userEvent.click(await screen.findByRole('button', { name: 'À payer' }))
    expect(await screen.findByRole('heading', { name: /Sommes à payer par fournisseur : 90\s000/ })).toBeInTheDocument()
    expect(screen.getByText(/déjà payé est déduit/)).toBeInTheDocument()
  })

  it('dit ce qui est payé, et ne retire pas le bon à payer d’une facture qui a un paiement', async () => {
    service.getInvoice.mockResolvedValue(detail({ status: 'APPROVED', missing: [], paid_amount: 9000, in_progress_amount: 20000 }))
    loginAs(FINANCES)
    renderAt('/achats/factures/fi1')
    const section = (await screen.findByRole('heading', { name: 'Paiement' })).closest('section')!
    expect(section).toHaveTextContent(/Déjà payé9\s000 FCFAPaiement en cours20\s000 FCFAReste à payer30\s000 FCFA/)
    expect(screen.queryByRole('button', { name: /Retirer le bon à payer/ })).not.toBeInTheDocument()
  })
})

/** Les lignes venues de la commande sont repliées : ouvre l'une d'elles. */
async function openLine(rank: number, name: string): Promise<HTMLElement> {
  await userEvent.click(await screen.findByRole('button', { name: `Modifier la ligne ${rank}` }))
  return screen.getByRole('group', { name })
}

describe('saisie d’une facture', () => {
  it('propose le reçu pas encore facturé, au prix du bon, et exige le total', async () => {
    service.recordInvoice.mockResolvedValue(invoice())
    loginAs(COMPTABLE)
    const router = renderAt('/achats/factures/nouvelle?commande=o1')
    const items = await screen.findByRole('group', { name: 'Lignes de la facture' })
    expect(items).toHaveTextContent(/1\. Ramette : 4 × carton à 12\s500 FCFA hors taxes, TVA 18 %, 59\s000 FCFA en tout/)
    expect(items).toHaveTextContent('2. Stylo : pas sur cette facture')
    expect(items).toHaveTextContent(/Prix du bon : 12\s500 FCFA hors taxes/)
    // Ce qui est commandé ne se retire pas : on vide la quantité.
    expect(within(items).queryByRole('button', { name: /^Retirer/ })).not.toBeInTheDocument()
    const ramette = await openLine(1, 'Ramette')
    expect(within(ramette).getByLabelText(/^Quantité/)).toHaveValue('4')
    await userEvent.type(screen.getByLabelText('Numéro écrit sur la facture'), 'F-88')
    await userEvent.type(screen.getByLabelText('Date de la facture'), '2026-12-20')
    expect(screen.getByLabelText('À payer au plus tard le')).toHaveValue('2027-01-19')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la facture' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Recopiez le total/)
    await userEvent.type(screen.getByLabelText(/^Total à payer écrit/), '59000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la facture' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/achats/factures/fi1'))
    expect(service.recordInvoice.mock.calls[0][0]).toMatchObject({
      supplierId: 's1', orderId: 'o1', reference: 'F-88', dueDate: '2027-01-19', total: 59000,
      lines: [{ orderItemId: 'oi1', quantity: 4, unitPrice: 12500, taxRate: 18 }],
    })
  })

  it('sans commande : prévient si ce fournisseur a une livraison à facturer', async () => {
    loginAs(COMPTABLE)
    renderAt('/achats/factures/nouvelle')
    await userEvent.selectOptions(await screen.findByLabelText('Fournisseur'), 's1')
    expect(await screen.findByRole('link', { name: 'Facture de la commande BC-2026-000001' })).toBeInTheDocument()
    expect(screen.getByText(/pas encore livrée/)).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Fournisseur'), 's3')
    expect(screen.queryByRole('link', { name: /Facture de la commande/ })).not.toBeInTheDocument()
  })

  it('sans commande : chaque ligne validée se replie, une ligne ouverte compte aussi', async () => {
    service.recordInvoice.mockResolvedValue(invoice())
    loginAs(COMPTABLE)
    renderAt('/achats/factures/nouvelle')
    await userEvent.selectOptions(await screen.findByLabelText('Fournisseur'), 's3')
    const first = screen.getByRole('group', { name: 'Ligne 1' })
    await userEvent.type(within(first).getByLabelText('Ce qui est facturé'), 'Eau{Enter}')
    expect(service.recordInvoice).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Donnez le prix en FCFA')
    await userEvent.type(within(first).getByLabelText(/^Montant/), '10000')
    await userEvent.type(within(first).getByLabelText('TVA (%)'), '0')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter à la facture' }))
    expect(screen.queryByRole('group', { name: 'Ligne 1' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
    const second = screen.getByRole('group', { name: 'Ligne 2' })
    await userEvent.type(within(second).getByLabelText('Ce qui est facturé'), 'Entretien')
    await userEvent.type(within(second).getByLabelText(/^Montant/), '5000')
    await userEvent.type(within(second).getByLabelText('TVA (%)'), '0')
    await userEvent.type(screen.getByLabelText('Numéro écrit sur la facture'), 'E-1')
    await userEvent.type(screen.getByLabelText('Date de la facture'), '2026-12-20')
    const due = screen.getByLabelText('À payer au plus tard le')
    await userEvent.clear(due)
    await userEvent.type(due, '2027-01-05')
    await userEvent.type(screen.getByLabelText('Pour quoi'), 'Eau')
    await userEvent.type(screen.getByLabelText(/^Total à payer écrit/), '15000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la facture' }))
    await waitFor(() => expect(service.recordInvoice.mock.calls[0]?.[0]).toMatchObject({
      total: 15000, lines: [{ description: 'Eau', unitPrice: 10000 }, { description: 'Entretien', unitPrice: 5000 }],
    }))
  })

  it('garde l’identifiant d’envoi après une coupure, le change après un refus corrigé', async () => {
    service.getInvoice.mockResolvedValue(detail({ status: 'REFUSED', purchase_order_id: null, order_number: null, subject: 'Électricité' }, [{ purchase_order_item_id: null, quantity: 1, unit_price: 50000 }]))
    service.recordInvoice.mockRejectedValueOnce(new ServiceError('Connexion impossible.', null)).mockRejectedValueOnce(new ServiceError('Déjà saisie.', '23505'))
      .mockResolvedValue(invoice())
    loginAs(COMPTABLE)
    renderAt('/achats/factures/nouvelle?copie=fi1')
    await userEvent.type(await screen.findByLabelText(/^Total à payer écrit/), '59000')
    const send = () => userEvent.click(screen.getByRole('button', { name: 'Enregistrer la facture' }))
    await send()
    expect(await screen.findByRole('alert')).toHaveTextContent(/L’envoi est peut-être passé/)
    await send()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Déjà saisie.'))
    await userEvent.type(screen.getByLabelText('Numéro écrit sur la facture'), 'B')
    await send()
    await waitFor(() => expect(service.recordInvoice).toHaveBeenCalledTimes(3))
    const [a, b, c] = service.recordInvoice.mock.calls.map((x) => x[0].submissionId)
    expect(b).toBe(a)
    expect(c).not.toBe(a)
  })

  it('passe les prix du bon en taxes comprises, sans toucher un prix tapé', async () => {
    loginAs(COMPTABLE)
    renderAt('/achats/factures/nouvelle?commande=o1')
    const ramette = await openLine(1, 'Ramette')
    await userEvent.click(screen.getByRole('radio', { name: 'taxes comprises' }))
    const price = within(ramette).getByLabelText('Prix taxes comprises pour 1 carton')
    expect(price).toHaveValue('14750')
    await userEvent.clear(price)
    await userEvent.type(price, '15000')
    await userEvent.click(screen.getByRole('radio', { name: 'hors taxes' }))
    expect(price).toHaveValue('15000')
  })

  it('rouvre une facture refusée dont la commande est déjà en mémoire, et garde son délai', async () => {
    service.getInvoice.mockResolvedValue(detail({ status: 'REFUSED', invoice_date: '2026-12-10', due_date: '2026-12-20', ended_at: '2026-12-22T09:00:00Z', end_reason: 'x' }))
    loginAs(COMPTABLE)
    const router = renderAt('/achats/factures/nouvelle?commande=o1')
    await screen.findByRole('button', { name: 'Modifier la ligne 1' })
    await router.navigate('/achats/factures/nouvelle?copie=fi1')
    await waitFor(() => expect(screen.getByLabelText('Date de la facture')).toHaveValue('2026-12-10'))
    await userEvent.clear(screen.getByLabelText('Date de la facture'))
    await userEvent.type(screen.getByLabelText('Date de la facture'), '2026-12-12')
    expect(screen.getByLabelText('À payer au plus tard le')).toHaveValue('2026-12-22')
  })

  it('rattache une facture refusée à sa commande sans perdre le lien', async () => {
    service.getInvoice.mockResolvedValue(detail({ status: 'REFUSED', purchase_order_id: null, order_number: null, subject: 'Papier' }, [{ purchase_order_item_id: null, description: 'Papier' }]))
    service.recordInvoice.mockResolvedValue(invoice())
    loginAs(COMPTABLE)
    renderAt('/achats/factures/nouvelle?copie=fi1')
    await userEvent.click(await screen.findByRole('link', { name: 'Facture de la commande BC-2026-000001' }))
    const items = await screen.findByRole('group', { name: 'Lignes de la facture' })
    expect(items).toHaveTextContent('1. Ramette')
    expect(within(items).getAllByRole('listitem')).toHaveLength(2)
    await userEvent.type(screen.getByLabelText(/^Total à payer écrit/), '59000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la facture' }))
    await waitFor(() => expect(service.recordInvoice.mock.calls[0][0]).toMatchObject({ orderId: 'o1', replacesId: 'fi1', reference: 'F-88' }))
  })

  it('demande la date limite quand aucun délai n’est convenu', async () => {
    vi.mocked(purchasingService.listSuppliers).mockResolvedValue([supplier('s4', 'Sans délai', { payment_days: null })])
    loginAs(COMPTABLE)
    renderAt('/achats/factures/nouvelle')
    await userEvent.selectOptions(await screen.findByLabelText('Fournisseur'), 's4')
    await userEvent.type(screen.getByLabelText('Date de la facture'), '2026-12-20')
    expect(screen.getByLabelText('À payer au plus tard le')).toHaveValue('')
    expect(screen.getByText(/Aucun délai de paiement/)).toBeInTheDocument()
  })

  it('est fermée à qui ne saisit pas de facture', async () => {
    loginAs(FINANCES)
    renderAt('/achats/factures/nouvelle')
    await screen.findByText(/la saisie des factures/)
    expect(screen.queryByRole('form', { name: 'Saisir une facture' })).not.toBeInTheDocument()
  })
})

describe('service', () => {
  it('garde le message de la base pour une facture déjà saisie', async () => {
    const original = await vi.importActual<typeof import('./services/purchasingService')>('./services/purchasingService')
    expect(original.toError({ code: '23505', message: 'La facture F-88 est déjà enregistrée (FF-1).' } as never)).toMatchObject({ code: '23505', message: 'La facture F-88 est déjà enregistrée (FF-1).' })
  })
})

describe('fiche d’une facture', () => {
  it('exige une explication pour payer malgré un écart', async () => {
    service.getInvoice.mockResolvedValue(detail({ can_decide: true, issues: [PRICE_GAP] }))
    service.decideInvoice.mockResolvedValue(invoice())
    service.listSupplierInvoices.mockResolvedValue([invoice({ id: 'fi9', invoice_number: 'FF-2026-000009' })])
    loginAs(FINANCES)
    renderAt('/achats/factures/fi1')
    expect(await screen.findByRole('heading', { name: 'Écarts à vérifier' })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'FF-2026-000009' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: /^Bon à payer/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer ma décision' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/écrivez pourquoi/)
    expect(service.decideInvoice).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('Pourquoi payer malgré les écarts'), 'Hausse annoncée')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer ma décision' }))
    await waitFor(() => expect(service.decideInvoice.mock.calls[0][0]).toEqual({ id: 'fi1', decision: 'APPROVED', reason: 'Hausse annoncée', expectedUpdatedAt: 'v1', expectedIssues: [PRICE_GAP] }))
  })

  it('laisse le comptable annuler sa saisie, pas l’acheteur', async () => {
    service.cancelInvoice.mockResolvedValue()
    loginAs(COMPTABLE)
    renderAt('/achats/factures/fi1')
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler cette saisie…' }))
    await userEvent.type(screen.getByLabelText('Motif'), 'Mauvais montant')
    await userEvent.click(screen.getByRole('button', { name: 'Annuler la facture' }))
    await waitFor(() => expect(service.cancelInvoice.mock.calls[0][0]).toEqual({ id: 'fi1', reason: 'Mauvais montant' }))
  })

  it('n’offre aucune action à l’acheteur', async () => {
    loginAs(ACHETEUR)
    renderAt('/achats/factures/fi1')
    expect(await screen.findByText(/Attend l’accord du directeur financier/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Annuler|décision/ })).not.toBeInTheDocument()
  })

  it('propose de ressaisir une facture refusée et montre les écarts d’alors', async () => {
    service.getInvoice.mockResolvedValue(detail({ status: 'REFUSED', ended_at: '2026-12-22T09:00:00Z', ended_by_name: 'Paul', end_reason: 'Prix trop haut', decision_issues: [PRICE_GAP] as never }))
    loginAs(COMPTABLE)
    renderAt('/achats/factures/fi1')
    expect(await screen.findByRole('heading', { name: 'Écarts au moment de la décision' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Saisir de nouveau, corrigée' })).toHaveAttribute('href', '/achats/factures/nouvelle?copie=fi1')
  })
})
