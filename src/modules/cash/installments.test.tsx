import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import * as financeService from '@/modules/finance/services/financeService'
import type { SessionSummary } from '@/modules/finance/types'
import * as patientService from '@/modules/patients/services/patientService'
import type { Patient } from '@/modules/patients/types'
import * as cashService from './services/cashService'
import type { CashSession, CatalogItem, DeliveryAdvance, DeliveryToBill, InvoiceDue, PaymentMethod, Receipt, Refund, SessionPayment, SurgeryToBill } from './types'

// Articles de soins à encaisser (registre n°102) : rien à encaisser dans ces essais.
vi.mock('./services/careSuppliesService', () => ({
  listCareSuppliesToBill: vi.fn(async () => []), listCareSupplyLines: vi.fn(async () => []), billCareSupplies: vi.fn(),
}))
vi.mock('@/modules/treasury/services/treasuryService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/treasury/services/treasuryService')>()
  return { ...original, listSessionPayouts: vi.fn(async () => []), listCashPayments: vi.fn(async () => []) }
})
vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
})
vi.mock('@/modules/finance/services/financeService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/finance/services/financeService')>()
  return { ...original, getSession: vi.fn() }
})
vi.mock('./services/normalizationService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/normalizationService')>()
  return {
    ...original,
    getNormalization: vi.fn(async () => ({ enabled: false, environment: 'TEST', tax_id: null, sale: null, credit_note: null })),
    listNormalizationsToDo: vi.fn(async () => []),
  }
})
vi.mock('./services/cashService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/cashService')>()
  const none = () => vi.fn(async () => [])
  return {
    ...original,
    getMyOpenSession: vi.fn(), listRegisters: none(), listSessionPayments: vi.fn(), listCatalog: vi.fn(), listPaymentMethods: vi.fn(),
    createInvoiceAndPay: vi.fn(), getReceipt: vi.fn(), getInvoiceDue: vi.fn(), payInvoiceBalance: vi.fn(), quoteInvoice: vi.fn(),
    listSurgeriesToBill: vi.fn(), listDeliveriesToBill: vi.fn(), listLabOrdersToBill: none(), listImagingOrdersToBill: none(), listDocumentsToBill: none(),
    listVisitsToBill: none(), listDeferredPayments: none(),
    listStaysToBill: none(), listStaysToCheck: none(), listEmergenciesToBill: none(), listEmergenciesToCheck: none(), listVisitComplements: none(), listVisitOverpayments: none(),
    getVisitBilling: vi.fn(async () => ({ visit_type_name: null, service_id: null, complement: null })),
    getForfaitAdvance: vi.fn(), billForfait: vi.fn(), listForfaitsToComplete: vi.fn(), listDeliveryAdvances: vi.fn(), takeDeliveryAdvance: vi.fn(),
    getAdvance: vi.fn(), listRefundsToOrder: vi.fn(async () => []), isMaternalDeath: vi.fn(async () => false), listRefunds: vi.fn(), orderRefund: vi.fn(), cancelRefund: vi.fn(), payRefund: vi.fn(),
  }
})

const auth = vi.mocked(authService)
const service = vi.mocked(cashService)
const finance = vi.mocked(financeService)

const CAISSIER: UserContext = {
  userId: 'u-caisse', displayName: 'Bénédicte Caisse', roleLabels: ['Caissier'], facilityId: 'f1', facilityName: 'Cotonou',
  permissions: ['patient.view', 'billing.view', 'billing.create', 'payment.view', 'payment.create', 'cash.open_session', 'cash.close_session'],
}
const DF: UserContext = {
  ...CAISSIER, userId: 'u-df', roleLabels: ['Directeur financier'],
  permissions: ['patient.view', 'billing.view', 'billing.cancel', 'payment.view', 'payment.cancel', 'cash.validate_session'],
}
const PATIENT = { id: 'p1', patient_number: 'PAT-1', last_name: 'DOSSOU', first_name: 'Jean', middle_name: null, gender: 'M',
                  birth_date: '1985-01-01', birth_date_is_estimated: false, status: 'ACTIVE' } as Patient
const METHODS = [
  { id: 'm1', code: 'CASH', name: 'Espèces', method_type: 'CASH', requires_reference: false },
  { id: 'm2', code: 'MTN', name: 'MTN Mobile Money', method_type: 'MOBILE_MONEY', requires_reference: true },
] as PaymentMethod[]
const FORFAIT = { id: 'c9', code: 'CHIR', name: 'Forfait appendicectomie', category: 'SURGERY', unit_price: 200000, insured_price: 200000, tax_rate: 0, forfait: true } as CatalogItem
const SURGERY = { surgery_id: 'sg1', surgery_number: 'INT-1', status: 'SCHEDULED', planned_start_at: '2026-12-15T07:00:00Z', patient_id: 'p1',
                  patient_number: 'PAT-1', patient_name: 'DOSSOU Jean', service_id: 'c9', service_name: 'Forfait appendicectomie', unit_price: 200000, tax_rate: 0, service_active: true } as SurgeryToBill
const SESSION = { id: 's1', facility_id: 'f1', cash_register_id: 'r1', cashier_id: 'u-caisse', status: 'OPEN', opened_at: '2026-12-13T07:30:00Z', opening_float: 10000 } as CashSession
const LABOR: DeliveryAdvance = { delivery_id: 'ac1', delivery_number: 'ACC-1', status: 'IN_LABOR', patient_id: 'p2', patient_name: 'HOUNKPÈ Aïcha',
  patient_number: 'PAT-2', admitted_at: '2026-12-13T07:00:00Z', advance_paid: 5000, advance_limit: 35000, payments: [] }
const REFUND = { id: 'rb1', refund_number: 'RMB-1', status: 'ORDERED', amount: 5000, reason: 'Facturé deux fois', patient_id: 'p1', patient_name: 'DOSSOU Jean',
  patient_number: 'PAT-1', invoice_id: 'i4', invoice_number: 'FAC-4', payment_number: null, paid_with: 'Espèces', ordered_by: 'u-df',
  ordered_by_name: 'Directeur Finances', ordered_at: '2026-12-13T09:00:00Z' } as Refund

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
/** Texte de l'écran, espaces insécables compris comme des espaces. */
const flat = (el: Element | null) => (el?.textContent ?? '').replace(/\s/g, ' ')

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(patientService).getPatient.mockResolvedValue({ patient: PATIENT, contact: null })
  service.getMyOpenSession.mockResolvedValue(SESSION)
  service.listSessionPayments.mockResolvedValue([])
  service.listCatalog.mockResolvedValue([FORFAIT])
  service.listPaymentMethods.mockResolvedValue(METHODS)
  service.quoteInvoice.mockResolvedValue({
    insurance: null, total_amount: 200000, insurer_amount: 0, patient_amount: 200000, insured_without_valid_card: false,
    lines: [{ service_id: 'c9', quantity: 1, price_type: 'UNINSURED', unit_price: 200000, tax_rate: 0, line_total: 200000, coverage_rate: 0, insurer_amount: 0, patient_amount: 200000 }],
  })
  service.listSurgeriesToBill.mockResolvedValue([SURGERY])
  service.listDeliveriesToBill.mockResolvedValue([])
  service.getForfaitAdvance.mockResolvedValue(0)
  service.listForfaitsToComplete.mockResolvedValue([])
  service.listDeliveryAdvances.mockResolvedValue([])
  service.listRefunds.mockResolvedValue([])
  service.listRefundsToOrder.mockResolvedValue([])
  service.isMaternalDeath.mockResolvedValue(false)
  service.getReceipt.mockResolvedValue(null)
})

describe('forfait payé en plusieurs fois', () => {
  it('premier versement : le reste s’affiche, seul le versement est encaissé', async () => {
    loginAs(CAISSIER)
    service.billForfait.mockResolvedValue({ invoice_id: 'i6', invoice_number: 'FAC-6', status: 'ISSUED', balance_due: 150000 })
    const router = renderAt('/caisse/facturer?patient=p1&intervention=sg1')
    await userEvent.click(await screen.findByLabelText('En plusieurs fois'))
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '60000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    expect(flat(await screen.findByRole('alert'))).toContain('entre 1 et 199 999 FCFA')
    await userEvent.type(screen.getByLabelText('Versement d’aujourd’hui (FCFA)'), '50000')
    expect(flat(screen.getByText(/Restera à payer/))).toBe('Restera à payer : 150 000 FCFA')
    expect(flat(screen.getByText(/Monnaie à rendre/))).toBe('Monnaie à rendre : 10 000 FCFA')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i6'))
    expect(service.billForfait.mock.calls[0][0]).toMatchObject({ kind: 'surgery', id: 'sg1', expectedTotal: 200000, expectedPatientAmount: 200000,
      expectedAdvance: 0, installment: 50000, amountReceived: 60000, paymentMethodId: 'm1' })
    expect(service.createInvoiceAndPay).not.toHaveBeenCalled()
  })

  it('l’avance déjà versée est déduite', async () => {
    loginAs(CAISSIER)
    service.getForfaitAdvance.mockResolvedValue(30000)
    service.billForfait.mockResolvedValue({ invoice_id: 'i6', invoice_number: 'FAC-6', status: 'PAID', balance_due: 0 })
    renderAt('/caisse/facturer?patient=p1&intervention=sg1')
    expect(flat((await screen.findByText('Reste à payer')).nextElementSibling)).toBe('170 000 FCFA')
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '170000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(service.billForfait).toHaveBeenCalled())
    expect(service.billForfait.mock.calls[0][0]).toMatchObject({ expectedAdvance: 30000, expectedPatientAmount: 200000, installment: 170000 })
  })

  it('un nouveau versement sur la facture déjà commencée', async () => {
    loginAs(CAISSIER)
    service.getInvoiceDue.mockResolvedValue({
      insurer: null, items: [], amountPaid: 50000, amountWaived: 0, balanceDue: 150000, waivers: [],
      patient: { last_name: 'DOSSOU', first_name: 'Jean', middle_name: null, patient_number: 'PAT-1', status: 'DECEASED' },
      invoice: { id: 'i6', invoice_number: 'FAC-6', issued_at: '2026-12-13T09:00:00Z', status: 'ISSUED', total_amount: 200000, tax_amount: 0, surgery_id: 'sg1', delivery_id: null },
    } as unknown as InvoiceDue)
    service.payInvoiceBalance.mockResolvedValue({ invoice_id: 'i6', invoice_number: 'FAC-6', status: 'ISSUED', payment_id: 'y', amount: 20000 })
    renderAt('/caisse/factures/i6')
    // Patient décédé : un rappel, sans blocage.
    expect(await screen.findByText(/à régler par la famille avant le retrait du corps/)).toBeInTheDocument()
    await userEvent.click(await screen.findByLabelText('En plusieurs fois'))
    await userEvent.type(screen.getByLabelText('Versement d’aujourd’hui (FCFA)'), '20000')
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '20000')
    await userEvent.click(screen.getByRole('button', { name: /^Encaisser/ }))
    await waitFor(() => expect(service.payInvoiceBalance).toHaveBeenCalled())
    expect(service.payInvoiceBalance.mock.calls[0][0]).toMatchObject({ invoiceId: 'i6', amountReceived: 20000, installment: 20000, expectedBalance: 150000 })
  })

  it('le reçu montre chaque versement et le bon reste à payer', async () => {
    loginAs(CAISSIER)
    const p = (id: string, amount: number, isAdvance: boolean) => ({ id, number: `PAY-${id}`, methodName: 'Espèces', reference: null, paidAt: '2026-12-13T09:00:00Z', amount, isAdvance })
    service.getReceipt.mockResolvedValue({
      insurer: null, items: [], patient: null, issuedByName: null, waivedAmount: 0, nights: [],
      invoice: { id: 'i6', invoice_number: 'FAC-6', issued_at: '2026-12-13T09:00:00Z', status: 'ISSUED', total_amount: 200000, patient_amount: 200000, tax_amount: 0 },
      payment: { payment_number: 'PAY-a', amount: 30000, status: 'COMPLETED', method_name: 'Espèces', amount_received: null },
      payments: [p('a', 30000, true), p('b', 50000, false)],
    } as unknown as Receipt)
    renderAt('/caisse/recu/i6')
    expect(flat((await screen.findByText('Reste à payer')).nextElementSibling)).toBe('120 000 FCFA')
    expect(screen.getByText(/^Avance versée le/)).toBeInTheDocument()
    expect(screen.getByText(/^Versement le/)).toBeInTheDocument()
  })
})

describe('accueil de la caisse', () => {
  it('encaisse une avance pendant l’accouchement, dans la limite du forfait', async () => {
    loginAs(CAISSIER)
    service.listDeliveryAdvances.mockResolvedValue([LABOR])
    service.takeDeliveryAdvance.mockResolvedValue({ id: 'y9', payment_number: 'PAY-9' })
    renderAt('/caisse')
    await userEvent.click(await screen.findByRole('button', { name: 'Encaisser une avance pour HOUNKPÈ Aïcha' }))
    const form = screen.getByRole('form', { name: 'Avance de HOUNKPÈ Aïcha' })
    const amount = within(form).getByLabelText(/^Avance versée aujourd’hui/)
    await userEvent.type(amount, '40000')
    await userEvent.click(within(form).getByRole('button', { name: 'Encaisser l’avance' }))
    expect(flat(within(form).getByRole('alert'))).toContain('entre 1 et 30 000 FCFA')
    await userEvent.clear(amount)
    await userEvent.type(amount, '10000')
    await userEvent.type(within(form).getByLabelText('Montant remis (FCFA)'), '10000')
    await userEvent.click(within(form).getByRole('button', { name: 'Encaisser l’avance' }))
    expect(await screen.findByText(/enregistrée pour HOUNKPÈ Aïcha \(PAY-9\)/)).toBeInTheDocument()
    expect(service.takeDeliveryAdvance.mock.calls[0][0]).toMatchObject({ deliveryId: 'ac1', amount: 10000, expectedPaid: 5000, amountReceived: 10000 })
  })

  it('rembourse ce que le directeur financier a ordonné', async () => {
    loginAs(CAISSIER)
    service.listRefunds.mockResolvedValue([REFUND])
    service.payRefund.mockResolvedValue()
    renderAt('/caisse')
    await userEvent.click(await screen.findByRole('button', { name: 'Rembourser DOSSOU Jean' }))
    const receiver = screen.getByLabelText('Personne qui reçoit l’argent')
    await userEvent.clear(receiver)
    await userEvent.type(receiver, 'DOSSOU Marie')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le remboursement' }))
    expect(await screen.findByRole('link', { name: 'Imprimer le bon RMB-1' })).toHaveAttribute('href', '/caisse/sorties/s1/rb1')
    expect(service.payRefund.mock.calls[0][0]).toMatchObject({ refundId: 'rb1', paymentMethodId: 'm1', receivedBy: 'DOSSOU Marie' })
  })
})

describe('après une coupure du réseau', () => {
  it('renvoie la même saisie : l’avance n’est pas encaissée deux fois', async () => {
    loginAs(CAISSIER)
    service.listDeliveryAdvances.mockResolvedValueOnce([LABOR]).mockResolvedValue([{ ...LABOR, advance_paid: 15000 }])
    service.takeDeliveryAdvance.mockRejectedValueOnce(new Error('Connexion perdue')).mockResolvedValueOnce({ id: 'y9', payment_number: 'PAY-9' })
    renderAt('/caisse')
    await userEvent.click(await screen.findByRole('button', { name: 'Encaisser une avance pour HOUNKPÈ Aïcha' }))
    const form = screen.getByRole('form', { name: 'Avance de HOUNKPÈ Aïcha' })
    await userEvent.type(within(form).getByLabelText(/^Avance versée aujourd’hui/), '10000')
    await userEvent.type(within(form).getByLabelText('Montant remis (FCFA)'), '10000')
    await userEvent.click(within(form).getByRole('button', { name: 'Encaisser l’avance' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Connexion perdue')
    await userEvent.click(within(form).getByRole('button', { name: 'Encaisser l’avance' }))
    expect(await screen.findByRole('link', { name: 'Imprimer le reçu PAY-9' })).toHaveAttribute('href', '/caisse/avances/y9')
    const [first, second] = service.takeDeliveryAdvance.mock.calls.map(([input]) => input)
    expect(second).toEqual(first)
  })
})

describe('intervention annulée', () => {
  it('la caisse n’encaisse pas le reste du forfait', async () => {
    loginAs(CAISSIER)
    service.listForfaitsToComplete.mockResolvedValue([{ invoice_id: 'i6', invoice_number: 'FAC-6', invoice_date: '2026-12-13', patient_id: 'p1', patient_name: 'DOSSOU Jean', patient_number: 'PAT-1',
      service_name: 'Forfait appendicectomie', patient_amount: 200000, balance_due: 150000, surgery_cancelled: true }])
    renderAt('/caisse')
    expect(await screen.findByText(/Intervention annulée : n’encaissez rien/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Encaisser le reste/ })).not.toBeInTheDocument()
  })

  it('le directeur financier la trouve dans les remboursements', async () => {
    loginAs(DF)
    service.listRefundsToOrder.mockResolvedValue([{ invoice_id: 'i6', invoice_number: 'FAC-6', surgery_number: 'INT-1', document_number: null as unknown as string, is_grouped: false, patient_name: 'DOSSOU Jean', patient_number: 'PAT-1', paid: 50000 }])
    renderAt('/finances/remboursements')
    expect(await screen.findByRole('link', { name: /Ouvrir la facture.*FAC-6/ })).toHaveAttribute('href', '/caisse/recu/i6?retour=/finances/remboursements')
  })
})

describe('reçu d’avance', () => {
  it('montre la somme à déduire du forfait', async () => {
    loginAs(CAISSIER)
    service.getAdvance.mockResolvedValue({ number: 'PAY-9', status: 'COMPLETED', amount: 10000, amountReceived: 10000, changeGiven: 0, methodName: 'Espèces', reference: null,
      paidAt: '2026-12-13T09:00:00Z', patient: { last_name: 'HOUNKPÈ', first_name: 'Aïcha', middle_name: null, patient_number: 'PAT-2' }, receivedByName: 'Bénédicte' })
    renderAt('/caisse/avances/y9')
    expect(await screen.findByText('À déduire du forfait d’accouchement')).toBeInTheDocument()
    expect(flat(screen.getByText('Montant versé').nextElementSibling)).toBe('10 000 FCFA')
  })
})

describe('accouchement : mère décédée', () => {
  it('garde la consigne de voir avec la direction', async () => {
    loginAs(CAISSIER)
    service.isMaternalDeath.mockResolvedValue(true)
    vi.mocked(patientService).getPatient.mockResolvedValue({ patient: { ...PATIENT, status: 'DECEASED' }, contact: null })
    service.listDeliveriesToBill.mockResolvedValue([{ delivery_id: 'ac1', delivery_number: 'ACC-1', patient_id: 'p1', service_id: 'c9', service_active: true, baby_count: 1 } as unknown as DeliveryToBill])
    renderAt('/caisse/facturer?patient=p1&accouchement=ac1')
    expect(await screen.findByText(/Mère décédée : voir avec la direction/)).toBeInTheDocument()
    expect(screen.queryByText(/retrait du corps/)).not.toBeInTheDocument()
  })
})

describe('directeur financier', () => {
  it('fait rembourser une facture depuis une caisse clôturée', async () => {
    loginAs(DF)
    finance.getSession.mockResolvedValue({ ...SESSION, status: 'CLOSED', cashier_name: 'Bénédicte', register_name: 'Caisse', expected_cash: 15000, counted_cash: 15000, cash_difference: 0 } as SessionSummary)
    service.listSessionPayments.mockResolvedValue([{ id: 'y1', payment_number: 'PAY-4', amount: 5000, status: 'COMPLETED', paid_at: '2026-12-13T08:00:00Z', received_by: 'u-caisse',
      method_name: 'Espèces', method_type: 'CASH', patient_name: 'DOSSOU Jean', invoice_id: 'i4', invoice_number: 'FAC-4' } as SessionPayment])
    service.orderRefund.mockResolvedValue({ refund_number: 'RMB-1', amount: 5000 })
    renderAt('/finances/sessions/s1')
    await userEvent.click(await screen.findByRole('button', { name: 'Faire rembourser la facture FAC-4' }))
    await userEvent.click(screen.getByRole('button', { name: 'Ordonner le remboursement' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez le motif')
    await userEvent.type(screen.getByLabelText('Motif du remboursement'), 'Facturé deux fois')
    await userEvent.click(screen.getByRole('button', { name: 'Ordonner le remboursement' }))
    expect(await screen.findByText(/Remboursement RMB-1 de .* ordonné/)).toBeInTheDocument()
    expect(service.orderRefund).toHaveBeenCalledWith({ invoiceId: 'i4' }, 'Facturé deux fois')
  })

  it('retire un ordre et fait rendre une avance qui n’a pas servi', async () => {
    loginAs(DF)
    service.listRefunds.mockResolvedValue([REFUND])
    service.listDeliveryAdvances.mockResolvedValue([{ ...LABOR, status: 'CANCELLED', payments: [{ id: 'y9', payment_number: 'PAY-9', available: 5000, paid_at: '', received_by: 'u-caisse' }] }])
    service.cancelRefund.mockResolvedValue()
    service.orderRefund.mockResolvedValue({ refund_number: 'RMB-2', amount: 5000 })
    renderAt('/finances/remboursements')
    await userEvent.click(await screen.findByRole('button', { name: 'Retirer RMB-1' }))
    await userEvent.type(screen.getByLabelText('Pourquoi retirer RMB-1 ?'), 'Erreur')
    await userEvent.click(screen.getByRole('button', { name: 'Retirer l’ordre' }))
    await waitFor(() => expect(service.cancelRefund).toHaveBeenCalledWith('rb1', 'Erreur'))
    await userEvent.click(await screen.findByRole('button', { name: 'Faire rembourser PAY-9' }))
    await userEvent.type(screen.getByLabelText('Motif du remboursement'), 'Transférée')
    await userEvent.click(screen.getByRole('button', { name: 'Ordonner le remboursement' }))
    await waitFor(() => expect(service.orderRefund).toHaveBeenCalledWith({ advanceId: 'y9' }, 'Transférée'))
  })

  it('le caissier n’ouvre pas la page des remboursements', async () => {
    loginAs(CAISSIER)
    renderAt('/finances/remboursements')
    await waitFor(() => expect(auth.loadUserContext).toHaveBeenCalled())
    expect(screen.queryByText('En attente d’un caissier')).not.toBeInTheDocument()
    expect(service.listRefunds).not.toHaveBeenCalled()
  })
})
