import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as patientService from '@/modules/patients/services/patientService'
import type { Patient } from '@/modules/patients/types'
import * as queueService from '@/modules/queue/services/queueService'
import * as treasuryService from '@/modules/treasury/services/treasuryService'
import { nightsText } from './components/nights'
import { payableParts } from './components/stayBilling'
import * as careSuppliesService from './services/careSuppliesService'
import type { CareSuppliesToBill, CareSupplyLine } from './services/careSuppliesService'
import * as cashService from './services/cashService'
import type { CashSession, CatalogItem, DeliveryToBill, InvoiceDue, ImagingOrderToBill, LabOrderToBill, PaymentMethod, Receipt, StayToBill, SurgeryToBill, Waiver } from './types'

vi.mock('@/modules/treasury/services/treasuryService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/treasury/services/treasuryService')>()
  return { ...original, listSessionPayouts: vi.fn(async () => []), listCashPayments: vi.fn(async () => []), payOutCash: vi.fn() }
})
vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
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
  return {
    ...original,
    getMyOpenSession: vi.fn(),
    listRegisters: vi.fn(),
    openSession: vi.fn(),
    closeSession: vi.fn(),
    listSessionPayments: vi.fn(),
    listCatalog: vi.fn(),
    listPaymentMethods: vi.fn(),
    createInvoiceAndPay: vi.fn(),
    getReceipt: vi.fn(),
    listPatientInvoices: vi.fn(),
    getEncounterOpenInvoice: vi.fn(),
    requestWaiver: vi.fn(),
    getInvoiceDue: vi.fn(),
    payInvoiceBalance: vi.fn(),
    setPriorAuthorization: vi.fn(),
    withdrawWaiver: vi.fn(),
    requestWaiverForInvoice: vi.fn(),
    listSurgeriesToBill: vi.fn(),
    listDeliveriesToBill: vi.fn(),
    listLabOrdersToBill: vi.fn(),
    listImagingOrdersToBill: vi.fn(),
    listDocumentsToBill: vi.fn(),
    listStaysToBill: vi.fn(),
    listStaysToCheck: vi.fn(),
    listEmergenciesToBill: vi.fn(),
    listEmergenciesToCheck: vi.fn(),
    listVisitComplements: vi.fn(),
    listVisitsToBill: vi.fn(),
    listDeferredPayments: vi.fn(),
    deferVisitPayment: vi.fn(),
    deferItemPayment: vi.fn(),
    cancelPaymentDeferral: vi.fn(),
    getVisitBilling: vi.fn(),
    quoteVisitComplement: vi.fn(),
    cancelUnpaidInvoice: vi.fn(),
    quoteInvoice: vi.fn(),
    getForfaitAdvance: vi.fn(),
    billForfait: vi.fn(),
    listForfaitsToComplete: vi.fn(),
    listDeliveryAdvances: vi.fn(),
    takeDeliveryAdvance: vi.fn(),
    listRefunds: vi.fn(),
    orderRefund: vi.fn(),
    payRefund: vi.fn(),
    getPatientDue: vi.fn(),
  }
})
vi.mock('@/modules/queue/services/queueService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/queue/services/queueService')>()
  return { ...original, ticketAction: vi.fn(), listQueues: vi.fn(async () => []), getBoard: vi.fn(async () => []),
           getOpenEncounter: vi.fn(async () => null), subscribeToTickets: vi.fn(() => () => {}) }
})

vi.mock('./services/careSuppliesService', () => ({
  listCareSuppliesToBill: vi.fn(), listCareSupplyLines: vi.fn(), billCareSupplies: vi.fn(),
}))

const auth = vi.mocked(authService)
const supplies = vi.mocked(careSuppliesService)
const patients = vi.mocked(patientService)
const service = vi.mocked(cashService)
const queue = vi.mocked(queueService)

const CAISSIER: UserContext = {
  userId: 'u-caisse',
  displayName: 'Bénédicte Caisse',
  roleLabels: ['Caissier'],
  facilityId: 'f1',
  facilityName: 'Clinique Sainte Léonie — Cotonou',
  permissions: ['patient.view', 'queue.view', 'queue.call', 'billing.view', 'billing.create', 'payment.view',
                'payment.create', 'cash.open_session', 'cash.close_session'],
}

const PATIENT = {
  id: 'p1', organization_id: 'o1', facility_id: 'f1', patient_number: 'PAT-2026-000002', last_name: 'DOSSOU',
  first_name: 'Jean-Marc', middle_name: null, gender: 'M', birth_date: '1985-01-01', birth_date_is_estimated: true,
  birth_place: null, national_id: null, nationality: null, marital_status: null, occupation: null, phone: null, email: null,
  address: null, blood_group: null, photo_path: null, status: 'ACTIVE', search_text: '', created_at: '',
  created_by: null, updated_at: '', updated_by: null,
} as Patient

function item(id: string, code: string, name: string, price: number): CatalogItem {
  return { id, organization_id: 'o1', code, name, category: 'CONSULTATION', unit_price: price, insured_price: price, tax_rate: 0,
           is_active: true, family_code: null, price_to_set: false, created_at: '', created_by: null, updated_at: '', updated_by: null }
}
const CATALOG = [item('c1', 'CO-GEN', 'Consultation générale', 5000), item('c2', 'INJ', 'Injection', 1000)]

function method(id: string, code: string, name: string, type: string, ref: boolean): PaymentMethod {
  return { id, organization_id: 'o1', code, name, method_type: type, requires_reference: ref, is_active: true,
           display_order: 0, created_at: '', created_by: null, updated_at: '', updated_by: null }
}
const METHODS = [method('m1', 'CASH', 'Espèces', 'CASH', false), method('m2', 'MTN', 'MTN Mobile Money', 'MOBILE_MONEY', true)]

const SESSION = {
  id: 's1', organization_id: 'o1', facility_id: 'f1', cash_register_id: 'r1', cashier_id: 'u-caisse', status: 'OPEN',
  opened_at: '2026-12-13T07:30:00Z', opening_float: 10000, closed_at: null, closed_by: null, expected_cash: null,
  counted_cash: null, cash_difference: null, closing_notes: null, validated_at: null, validated_by: null,
  validation_notes: null, created_at: '', created_by: null, updated_at: '', updated_by: null,
} as CashSession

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

/** Caisse : déplie les prestations d'un patient. */
async function openPatient(name = /DOSSOU Jean-Marc/) {
  await userEvent.click(await screen.findByRole('button', { name, expanded: false }))
}

/** Certificat payant, facturé depuis son document. */
const CE_MED = { ...CATALOG[0], id: 'c70', code: 'CE-MED', name: 'Certificat médical général', category: 'OTHER', unit_price: 3000, insured_price: 3000, forfait: true }

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  patients.getPatient.mockResolvedValue({ patient: PATIENT, contact: null })
  service.listRegisters.mockResolvedValue([{ id: 'r1', organization_id: 'o1', facility_id: 'f1', code: 'CAISSE-1',
    name: 'Caisse principale', is_active: true, created_at: '', created_by: null, updated_at: '', updated_by: null }])
  service.listCatalog.mockResolvedValue(CATALOG)
  // Devis par défaut : patient non assuré, prix du catalogue.
  service.quoteInvoice.mockImplementation(async (_patientId, _facilityId, lines) => {
    const known = [...CATALOG, FORFAIT, ACC_FORFAIT, ACC_FORFAIT_2, LAB_GE, LAB_NFS, NIGHT_ACT, CARE_ACT, RAD_THORAX, RAD_GENOU, CE_MED]
    const priced = lines.map((l) => {
      const c = known.find((k) => k.id === l.serviceId)!
      const total = l.quantity * c.unit_price
      return { service_id: c.id, quantity: l.quantity, price_type: 'UNINSURED' as const, unit_price: c.unit_price, tax_rate: 0,
               line_total: total, coverage_rate: 0, insurer_amount: 0, patient_amount: total }
    })
    const total = priced.reduce((sum, l) => sum + l.line_total, 0)
    return { insurance: null, lines: priced, total_amount: total, insurer_amount: 0, patient_amount: total,
             insured_without_valid_card: false }
  })
  service.listPaymentMethods.mockResolvedValue(METHODS)
  service.listSessionPayments.mockResolvedValue([])
  service.getEncounterOpenInvoice.mockResolvedValue(null)
  service.listSurgeriesToBill.mockResolvedValue([])
  service.listDeliveriesToBill.mockResolvedValue([])
  service.listLabOrdersToBill.mockResolvedValue([])
  service.listImagingOrdersToBill.mockResolvedValue([])
  service.listDocumentsToBill.mockResolvedValue([])
  service.listStaysToBill.mockResolvedValue([])
  service.listStaysToCheck.mockResolvedValue([])
  service.listEmergenciesToBill.mockResolvedValue([])
  service.listEmergenciesToCheck.mockResolvedValue([])
  service.listVisitComplements.mockResolvedValue([])
  service.listVisitsToBill.mockResolvedValue([])
  service.listDeferredPayments.mockResolvedValue([])
  service.getVisitBilling.mockResolvedValue({ visit_type_name: null, service_id: null, complement: null })
  supplies.listCareSuppliesToBill.mockResolvedValue([])
  service.getForfaitAdvance.mockResolvedValue(0)
  service.listForfaitsToComplete.mockResolvedValue([])
  service.listDeliveryAdvances.mockResolvedValue([])
  service.listRefunds.mockResolvedValue([])
})

describe('à facturer, par patient', () => {
  const VISIT = {
    encounter_id: 'e1', encounter_number: 'VIS-1', arrived_at: '2026-12-16T07:00:00Z', patient_id: 'p1', patient_number: 'PAT-2026-000002',
    patient_name: 'DOSSOU Jean-Marc', visit_type_name: 'Consultation générale', service_id: 'c1', service_name: 'Consultation générale',
    unit_price: 5000, tax_rate: 0, seen: true,
  }
  const SUPPLIES: CareSuppliesToBill = {
    request_id: 'pq1', request_number: 'DPH-1', requested_at: '2026-12-16T09:00:00Z', priority: 'NORMAL', reason: 'Soin', patient_id: 'p1',
    patient_number: 'PAT-2026-000002', patient_name: 'DOSSOU Jean-Marc', item_count: 1, priced_total: 2000, unpriced_count: 0, status: 'APPROVED',
  }
  beforeEach(() => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, LAB_GE, LAB_NFS, NIGHT_ACT, CARE_ACT])
    service.listVisitsToBill.mockResolvedValue([VISIT])
    service.listLabOrdersToBill.mockResolvedValue([LAB_TO_BILL])
    service.getReceipt.mockResolvedValue(null)
  })

  it('un patient par ligne, plié ; ceux qui partent d’abord', async () => {
    service.listStaysToBill.mockResolvedValue([{ ...STAY, patient_id: 'p2', patient_number: 'PAT-2', patient_name: 'ZINSOU Rose' }])
    renderAt('/caisse')
    const rows = await screen.findAllByRole('button', { expanded: false })
    await waitFor(() => expect(screen.getAllByRole('button', { expanded: false })).toHaveLength(2))
    expect(rows.length).toBeGreaterThan(0)
    const [first, second] = screen.getAllByRole('button', { expanded: false })
    expect(first).toHaveTextContent(/ZINSOU Rose.*Va partir ou est parti.*1 prestation.*18.000 FCFA/)
    expect(second).toHaveTextContent(/DOSSOU Jean-Marc.*2 prestations.*10.500 FCFA/)
    expect(screen.queryByRole('link', { name: /^Facturer/ })).not.toBeInTheDocument()
    await userEvent.click(second)
    expect(screen.getByRole('link', { name: /^Facturer\s*: Consultation générale VIS-1$/ }))
      .toHaveAttribute('href', '/caisse/facturer?patient=p1&venue=e1&retour=caisse')
    await userEvent.click(second)
    expect(screen.queryByRole('link', { name: /^Facturer/ })).not.toBeInTheDocument()
  })

  it('coche plusieurs prestations et les encaisse sur une seule facture', async () => {
    // La goutte épaisse est aussi dans les articles : une seule ligne, quantité 2.
    supplies.listCareSuppliesToBill.mockResolvedValue([SUPPLIES])
    supplies.listCareSupplyLines.mockResolvedValue([
      { request_item_id: 'ri1', product_id: 'pr1', product_name: 'X', dispensing_unit: null, quantity: 1, service_id: 'c20', unit_price: 2000, insured_price: 2000 },
      { request_item_id: 'ri2', product_id: 'pr2', product_name: 'Y', dispensing_unit: null, quantity: 1, service_id: null, unit_price: null, insured_price: null },
    ])
    service.createInvoiceAndPay.mockResolvedValue({
      invoice_id: 'i7', invoice_number: 'F', status: 'PAID', payment_id: 'y', payment_number: 'P', total_amount: 12500, amount_received: 12500, change_given: 0,
    })
    const router = renderAt('/caisse')
    await openPatient()
    await userEvent.click(screen.getByRole('checkbox', { name: /Examens de laboratoire/ }))
    expect(screen.getByRole('link', { name: /Facturer la prestation cochée/ })).toHaveAttribute('href', '/caisse/facturer?patient=p1&examens=lo1')
    await userEvent.click(screen.getByRole('button', { name: 'Tout cocher' }))
    await userEvent.click(screen.getByRole('link', { name: /Facturer les 3 prestations sur une seule facture/ }))
    expect(await screen.findByText('3 prestations sur une seule facture')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /dispense/i })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '12500')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i7'))
    expect(service.createInvoiceAndPay.mock.calls[0][0]).toMatchObject({
      patientId: 'p1', facilityId: 'f1', expectedTotal: 12500,
      sources: [{ kind: 'VISIT', id: 'e1' }, { kind: 'LAB', id: 'lo1' }, { kind: 'SUPPLIES', id: 'pq1' }],
      lines: [{ serviceId: 'c1', quantity: 1 }, { serviceId: 'c20', quantity: 2 }, { serviceId: 'c21', quantity: 1 }],
    })
  })

  it('prestation déjà facturée entre-temps : la facture ne couvre que les autres, et le dit', async () => {
    renderAt('/caisse/facturer-ensemble?patient=p1&choix=VISIT:e1,LAB:lo1,LAB:parti')
    expect(await screen.findByText('2 prestations sur une seule facture')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Une prestation cochée n’est plus à facturer')
  })

  it('le total a changé : relit les prestations', async () => {
    service.createInvoiceAndPay.mockRejectedValueOnce(new ServiceError('Le total a changé.', '40001'))
    renderAt('/caisse/facturer-ensemble?patient=p1&choix=VISIT:e1,LAB:lo1')
    await userEvent.type(await screen.findByLabelText('Montant remis (FCFA)'), '10500')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    service.listLabOrdersToBill.mockResolvedValue([{ ...LAB_TO_BILL, items: [LAB_TO_BILL.items[0]] }])
    await userEvent.click(await screen.findByRole('button', { name: 'Relire les prestations et recommencer' }))
    expect(await screen.findByText(/passe de 10.500 FCFA à 7.000 FCFA/)).toBeInTheDocument()
  })

  it('laisse passer un examen et l’encaisse plus tard, puis retire son accord', async () => {
    service.deferItemPayment.mockResolvedValue(undefined as never)
    service.cancelPaymentDeferral.mockResolvedValue(undefined as never)
    renderAt('/caisse')
    await openPatient()
    service.listDeferredPayments.mockResolvedValue([{ source_id: 'lo1', deferral_id: 'df1', own: true,
      deferred_at: '2026-12-16T09:00:00Z', deferred_by_name: 'Bénédicte Caisse' }])
    await userEvent.click(screen.getByRole('button', { name: /Laisser passer et encaisser plus tard\s*: Examens/ }))
    expect(service.deferItemPayment.mock.calls[0][0]).toEqual({ kind: 'LAB', id: 'lo1' })
    expect(await screen.findByText(/accord de Bénédicte Caisse/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Retirer l’accord/ }))
    expect(service.cancelPaymentDeferral.mock.calls[0][0]).toBe('df1')
  })

  it('depuis la file : envoie en consultation sans encaisser', async () => {
    service.deferVisitPayment.mockResolvedValue(undefined as never)
    const router = renderAt('/caisse/facturer?patient=p1&venue=e1&ticket=t1&suite=Consultation')
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer à : Consultation, encaisser plus tard' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/file-attente'))
    expect(service.deferVisitPayment.mock.calls[0][0]).toBe('t1')
    expect(service.createInvoiceAndPay).not.toHaveBeenCalled()
  })

  it('deux séjours : un seul par facture, le caissier est prévenu avant de payer', async () => {
    service.listStaysToBill.mockResolvedValue([STAY, { ...STAY, admission_id: 'a2', admission_number: 'HOS-2' }])
    renderAt('/caisse')
    await openPatient()
    await userEvent.click(screen.getByRole('button', { name: 'Tout cocher' }))
    expect(screen.getByRole('link', { name: /Facturer les 3 prestations/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: /HOS-2$/ }))
    expect(screen.queryByRole('link', { name: /Facturer les/ })).not.toBeInTheDocument()
    expect(screen.getByText(/décochez le deuxième/)).toBeInTheDocument()
  })

  it('avance déjà versée : prévient avant d’encaisser', async () => {
    service.listCatalog.mockResolvedValue([...CATALOG, FORFAIT])
    service.listSurgeriesToBill.mockResolvedValue([TO_BILL])
    service.getForfaitAdvance.mockResolvedValue(50000)
    renderAt('/caisse/facturer-ensemble?patient=p1&choix=VISIT:e1,SURGERY:sg1')
    expect(await screen.findByText(/Une avance a déjà été versée/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Encaisser' })).not.toBeInTheDocument()
  })

  it('une prestation déjà facturée ailleurs : le caissier relit et continue', async () => {
    service.createInvoiceAndPay.mockRejectedValueOnce(new ServiceError('Ces examens sont déjà facturés (F).', '22023'))
    renderAt('/caisse/facturer-ensemble?patient=p1&choix=VISIT:e1,LAB:lo1')
    await userEvent.type(await screen.findByLabelText('Montant remis (FCFA)'), '10500')
    service.listLabOrdersToBill.mockResolvedValue([])
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Relire les prestations et recommencer' }))
    expect(await screen.findByText('Une prestation')).toBeInTheDocument()
    expect(screen.getByText(/Une prestation cochée n’est plus à facturer/)).toBeInTheDocument()
  })

  it('une liste en erreur est signalée, les autres restent visibles', async () => {
    service.listSurgeriesToBill.mockRejectedValue(new Error('Bloc injoignable'))
    renderAt('/caisse')
    expect(await screen.findByRole('button', { name: /DOSSOU Jean-Marc/ })).toBeInTheDocument()
    expect(await screen.findByText('Liste incomplète : Bloc injoignable', {}, { timeout: 5000 })).toBeInTheDocument()
  }, 10_000)
})

describe('session de caisse', () => {
  it('sans session : ouvre la session avec le fond de caisse', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(null)
    service.openSession.mockResolvedValue(SESSION)
    renderAt('/caisse')
    await userEvent.type(await screen.findByLabelText('Fond de caisse (FCFA)'), '10 000')
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir ma session' }))
    await waitFor(() => expect(service.openSession).toHaveBeenCalledWith('r1', 10000))
  })

  it('montre les espèces attendues et l’écart à la clôture', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listSessionPayments.mockResolvedValue([
      { id: 'y1', payment_number: 'PAY-2026-000001', amount: 7000, status: 'COMPLETED', paid_at: '2026-12-13T08:00:00Z', received_by: 'u-caisse', cancel_reason: null, cancelled_by_name: null,
        method_name: 'Espèces', method_type: 'CASH', patient_name: 'DOSSOU Jean-Marc', invoice_id: 'i1',
        invoice_number: 'FAC-2026-000001', invoice_cancelled: false, refund_ordered: false },
      { id: 'y2', payment_number: 'PAY-2026-000002', amount: 3000, status: 'COMPLETED', paid_at: '2026-12-13T08:10:00Z', received_by: 'u-caisse', cancel_reason: null, cancelled_by_name: null,
        method_name: 'MTN Mobile Money', method_type: 'MOBILE_MONEY', patient_name: 'AGOSSOU Rachidatou', invoice_id: 'i2',
        invoice_number: 'FAC-2026-000002', invoice_cancelled: false, refund_ordered: false },
    ])
    service.closeSession.mockResolvedValue({ ...SESSION, status: 'CLOSED', cash_difference: -500 })
    renderAt('/caisse')
    expect(await screen.findByRole('link', { name: 'FAC-2026-000001' })).toHaveAttribute('href', '/caisse/recu/i1')
    const expected = screen.getByText('Espèces attendues dans le tiroir')
    expect(expected.nextElementSibling?.textContent?.replace(/\s/g, ' ')).toBe('17 000 FCFA')
    await userEvent.click(screen.getByRole('button', { name: 'Clôturer ma session' }))
    await userEvent.type(screen.getByLabelText('Espèces comptées (FCFA)'), '16500')
    expect(screen.getByText(/Il manque/).textContent?.replace(/\s/g, ' ')).toBe('Il manque 500 FCFA.')
    service.getMyOpenSession.mockResolvedValue(null)
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer la clôture' }))
    expect(service.closeSession).toHaveBeenCalledWith('s1', 16500, '')
    expect(await screen.findByRole('status')).toHaveTextContent(/il manquait 500/)
  })

  it('paie un fournisseur en espèces, et les déduit du tiroir', async () => {
    const treasury = vi.mocked(treasuryService)
    loginAs({ ...CAISSIER, permissions: [...CAISSIER.permissions, 'cash.pay_out'] })
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listSessionPayments.mockResolvedValue([])
    treasury.listCashPayments.mockResolvedValueOnce([{ id: 'pf1', kind: 'SUPPLIER', payment_number: 'PF-2026-000001', supplier_name: 'Papeterie Démo', beneficiary: 'M. Koffi', amount: 4000, invoices: 'F-88', recorded_by_name: 'Léa', recorded_at: '2026-12-13T08:00:00Z' }])
    renderAt('/caisse')
    await userEvent.click(await screen.findByRole('button', { name: 'Payer PF-2026-000001' }))
    await userEvent.clear(screen.getByLabelText('Personne qui reçoit les espèces'))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la sortie' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez qui reçoit')
    await userEvent.type(screen.getByLabelText('Personne qui reçoit les espèces'), 'Mme Koffi')
    treasury.listSessionPayouts.mockResolvedValueOnce([{ id: 'pf1', kind: 'SUPPLIER', payment_number: 'PF-2026-000001', supplier_name: 'Papeterie Démo', beneficiary: 'Mme Koffi', amount: 4000, invoices: 'F-88', paid_at: '2026-12-13T09:00:00Z', paid_by_name: 'Awa', status: 'PAID', end_reason: null, method_type: 'CASH', method_name: 'Espèces', reference: null }])
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la sortie' }))
    expect(treasury.payOutCash).toHaveBeenCalledWith({ id: 'pf1', kind: 'SUPPLIER', receivedBy: 'Mme Koffi' }, expect.anything())
    // Le bon a quitté la liste, mais la consigne et son impression restent.
    expect(await screen.findByText(/Remettez maintenant/)).toHaveTextContent('Mme Koffi')
    expect(screen.getByRole('link', { name: 'Imprimer le bon PF-2026-000001' })).toHaveAttribute('href', '/caisse/sorties/s1/pf1')
    expect(await screen.findByRole('link', { name: 'PF-2026-000001' })).toHaveAttribute('href', '/caisse/sorties/s1/pf1')
    expect(screen.getByText('Espèces attendues dans le tiroir').nextElementSibling?.textContent?.replace(/\s/g, ' ')).toBe('6 000 FCFA')
  })

  it('bon annulé pendant ce temps : le refus reste affiché, l’argent n’est pas remis', async () => {
    const treasury = vi.mocked(treasuryService)
    loginAs({ ...CAISSIER, permissions: [...CAISSIER.permissions, 'cash.pay_out'] })
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listSessionPayments.mockResolvedValue([])
    treasury.listCashPayments.mockResolvedValueOnce([{ id: 'pf1', kind: 'SUPPLIER', payment_number: 'PF-2026-000001', supplier_name: 'Papeterie Démo', beneficiary: 'M. Koffi', amount: 4000, invoices: 'F-88', recorded_by_name: 'Léa', recorded_at: '2026-12-13T08:00:00Z' }])
    treasury.payOutCash.mockRejectedValueOnce(new Error('Ce bon n’est plus à payer.'))
    renderAt('/caisse')
    await userEvent.click(await screen.findByRole('button', { name: 'Payer PF-2026-000001' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la sortie' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('n’est plus à payer')
    expect(screen.queryByText(/Remettez maintenant/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Revenir' }))
    expect(screen.queryByText('Fournisseurs à payer en espèces')).not.toBeInTheDocument()
  })
})

it('accueil de la caisse : liste les compléments des patients réorientés', async () => {
  loginAs(CAISSIER)
  service.getMyOpenSession.mockResolvedValue(SESSION)
  service.listVisitComplements.mockResolvedValue([{
    encounter_id: 'e1', encounter_number: 'VIS-1', visit_type_name: 'Consultation de chirurgie', amount: 5000,
    changed_at: '2026-12-13T08:00:00Z', patient_id: 'p1', patient_number: 'PAT-2026-000002', patient_name: 'DOSSOU Jean-Marc',
  }])
  renderAt('/caisse')
  await openPatient()
  expect(screen.getByRole('link', { name: /^Facturer\s*: Complément après réorientation : Consultation de chirurgie/ }))
    .toHaveAttribute('href', '/caisse/facturer?patient=p1&complement=e1')
})

describe('facturer et encaisser', () => {
  it('depuis la file : consultation proposée, ajout d’un acte, monnaie, puis reçu', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.createInvoiceAndPay.mockResolvedValue({
      invoice_id: 'i1', invoice_number: 'FAC-2026-000001', status: 'PAID', payment_id: 'y1',
      payment_number: 'PAY-2026-000001', total_amount: 7000, amount_received: 10000, change_given: 3000,
    })
    service.getReceipt.mockResolvedValue(null)
    const router = renderAt('/caisse/facturer?patient=p1&venue=e1&ticket=t1&suite=Consultation')
    expect(await screen.findByRole('cell', { name: 'Consultation générale' })).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Ajouter un acte'), 'c2')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter' }))
    await userEvent.click(screen.getByRole('button', { name: 'Une de plus : Injection' }))
    expect(screen.getByText('Total à payer').nextElementSibling?.textContent?.replace(/\s/g, ' ')).toBe('7 000 FCFA')
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '10000')
    expect(screen.getByText(/Monnaie à rendre/).textContent?.replace(/\s/g, ' ')).toBe('Monnaie à rendre : 3 000 FCFA')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser et envoyer à : Consultation' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i1'))
    const [input] = service.createInvoiceAndPay.mock.calls[0]
    expect(input).toMatchObject({
      patientId: 'p1', facilityId: 'f1', encounterId: 'e1', ticketId: 't1', paymentMethodId: 'm1',
      amountReceived: 10000, expectedTotal: 7000,
      lines: [{ serviceId: 'c1', quantity: 1 }, { serviceId: 'c2', quantity: 2 }],
    })
    expect(input.requestId).toMatch(/^[0-9a-f-]{36}$/)
    expect(sessionStorage.getItem('sigap.cash.request:u-caisse:p1:t1')).toBeNull()
  })

  it('la caisse propose l’acte du type de venue, et prévient s’il est retiré', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.getVisitBilling.mockResolvedValue({ visit_type_name: 'Soins infirmiers', service_id: 'c2', complement: null })
    renderAt('/caisse/facturer?patient=p1&venue=e1&ticket=t1&suite=Consultation')
    expect(await screen.findByRole('cell', { name: 'Injection' })).toBeInTheDocument()
    expect(screen.queryByRole('cell', { name: 'Consultation générale' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Ce patient vient pour/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Retirer/ }))
    expect(screen.getByText(/Ce patient vient pour « Soins infirmiers »/)).toHaveTextContent('n’est pas dans la facture')
  })

  it('type de venue dont l’acte n’est plus au catalogue : rien d’office, le caissier est prévenu', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.getVisitBilling.mockResolvedValue({ visit_type_name: 'Consultation pédiatrique', service_id: null, complement: null })
    renderAt('/caisse/facturer?patient=p1&venue=e1&ticket=t1&suite=Consultation')
    expect(await screen.findByText(/son acte n’est plus au catalogue/)).toBeInTheDocument()
    expect(screen.getByText('Aucun acte : ajoutez-en un ci-dessous.')).toBeInTheDocument()
  })

  it('patient réorienté : seul le complément est encaissé, puis il retourne chez le médecin', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.getVisitBilling.mockResolvedValue({ visit_type_name: 'Soins', service_id: 'c2', complement: { id: 'x1', service_id: 'c2', amount: 400 } })
    service.quoteVisitComplement.mockResolvedValue({
      insurance: null, total_amount: 400, insurer_amount: 0, patient_amount: 400, insured_without_valid_card: false,
      lines: [{ service_id: 'c2', quantity: 1, price_type: 'UNINSURED', unit_price: 400, tax_rate: 0, line_total: 400, coverage_rate: 0, insurer_amount: 0, patient_amount: 400 }],
    })
    service.createInvoiceAndPay.mockResolvedValue({
      invoice_id: 'i1', invoice_number: 'FAC-2026-000009', status: 'PAID', payment_id: 'y1',
      payment_number: 'PAY-2026-000009', total_amount: 400, amount_received: 500, change_given: 100,
    })
    service.getReceipt.mockResolvedValue(null)
    const router = renderAt('/caisse/facturer?patient=p1&venue=e1&ticket=t1&suite=Consultation&complement=e1')
    expect(await screen.findByRole('heading', { name: 'Complément après réorientation : Soins' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Ajouter un acte')).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '500')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser et envoyer à : Consultation' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i1'))
    expect(service.createInvoiceAndPay.mock.calls[0][0]).toMatchObject({ complementEncounterId: 'e1', ticketId: 't1', expectedTotal: 400, amountReceived: 500 })
    expect(service.quoteInvoice).not.toHaveBeenCalled()
  })

  it('depuis la fiche d’un patient payé puis réorienté : le complément, jamais le prix entier', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.getVisitBilling.mockResolvedValue({ visit_type_name: 'Soins', service_id: 'c2', complement: { id: 'x1', service_id: 'c2', amount: 400 } })
    service.quoteVisitComplement.mockResolvedValue({ insurance: null, total_amount: 400, insurer_amount: 0, patient_amount: 400, insured_without_valid_card: false, lines: [] })
    const router = renderAt('/caisse/facturer?patient=p1&venue=e1')
    expect(await screen.findByRole('heading', { name: 'Complément après réorientation : Soins' })).toBeInTheDocument()
    expect(router.state.location.search).toContain('complement=e1')
  })

  it('après un échec réseau, le nouvel essai garde le même identifiant de demande (même après rechargement)', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.createInvoiceAndPay.mockRejectedValue(new ServiceError('Une erreur est survenue. Vérifiez le réseau puis réessayez.'))
    renderAt('/caisse/facturer?patient=p1&venue=e1&ticket=t1&suite=Consultation')
    await userEvent.type(await screen.findByLabelText('Montant remis (FCFA)'), '5000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser et envoyer à : Consultation' }))
    await screen.findByRole('alert')
    const first = service.createInvoiceAndPay.mock.calls[0][0].requestId
    expect(sessionStorage.getItem('sigap.cash.request:u-caisse:p1:t1')).toBe(first)
    // L'écran est rechargé : même demande.
    document.body.innerHTML = ''
    renderAt('/caisse/facturer?patient=p1&venue=e1&ticket=t1&suite=Consultation')
    await userEvent.type(await screen.findByLabelText('Montant remis (FCFA)'), '5000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser et envoyer à : Consultation' }))
    await waitFor(() => expect(service.createInvoiceAndPay).toHaveBeenCalledTimes(2))
    expect(service.createInvoiceAndPay.mock.calls[1][0].requestId).toBe(first)
  })

  it('la liste « Ajouter un acte » n’ajoute rien sans le bouton', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    renderAt('/caisse/facturer?patient=p1')
    await userEvent.selectOptions(await screen.findByLabelText('Ajouter un acte'), 'c2')
    expect(screen.queryByRole('cell', { name: 'Injection' })).not.toBeInTheDocument()
  })

  it('mobile money : la référence est obligatoire', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    renderAt('/caisse/facturer?patient=p1')
    await userEvent.click(await screen.findByLabelText('MTN Mobile Money'))
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Saisissez la référence de la transaction MTN Mobile Money.')
    expect(service.createInvoiceAndPay).not.toHaveBeenCalled()
  })

  it('affiche le refus de la base et garde la saisie', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.createInvoiceAndPay.mockRejectedValue(
      new ServiceError('Les prix ont changé depuis l’affichage : vérifiez le nouveau total (6000 FCFA).', '40001'))
    renderAt('/caisse/facturer?patient=p1')
    await userEvent.type(await screen.findByLabelText('Montant remis (FCFA)'), '5000')
    const quotesBefore = service.quoteInvoice.mock.calls.length
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Les prix ont changé')
    expect(screen.getByLabelText('Montant remis (FCFA)')).toHaveValue('5000')
    // Le devis est recalculé pour afficher le nouveau montant.
    await waitFor(() => expect(service.quoteInvoice.mock.calls.length).toBeGreaterThan(quotesBefore))
  })

  it('sans session ouverte : renvoie vers l’ouverture de session', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(null)
    renderAt('/caisse/facturer?patient=p1')
    expect(await screen.findByRole('link', { name: 'Ouvrir ma session' })).toHaveAttribute('href', '/caisse')
  })
})

describe('reçu', () => {
  it('patient assuré : tarif assuré, parts affichées, le patient paie sa part', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.quoteInvoice.mockResolvedValue({
      insurance: { patient_insurance_id: 'pi1', insurer_code: 'ASD', insurer_name: 'Assurances Santé Démo', card_number: 'ASD-000123', valid_to: '2027-06-19' },
      lines: [{ service_id: 'c1', quantity: 1, price_type: 'INSURED', unit_price: 6000, tax_rate: 0, line_total: 6000,
                coverage_rate: 80, insurer_amount: 4800, patient_amount: 1200 }],
      total_amount: 6000, insurer_amount: 4800, patient_amount: 1200, insured_without_valid_card: false,
    })
    service.createInvoiceAndPay.mockResolvedValue({
      invoice_id: 'i1', invoice_number: 'FAC-2026-000001', status: 'PAID', payment_id: 'y1',
      payment_number: 'PAY-2026-000001', total_amount: 6000, amount_received: 2000, change_given: 800,
    })
    service.getReceipt.mockResolvedValue(null)
    const router = renderAt('/caisse/facturer?patient=p1&venue=e1&ticket=t1&suite=Consultation')
    expect(await screen.findByText(/Assuré\(e\) :/)).toHaveTextContent('Assurances Santé Démo (ASD), carte ASD-000123')
    expect(await screen.findByText('Part du patient à payer')).toBeInTheDocument()
    expect(screen.getByText('Part du patient à payer').nextElementSibling?.textContent?.replace(/\s/g, ' ')).toBe('1 200 FCFA')
    expect(screen.getByText('Part assureur (ASD)').nextElementSibling?.textContent?.replace(/\s/g, ' ')).toBe('− 4 800 FCFA')
    expect(screen.getByRole('cell', { name: '80 %' })).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '2000')
    expect(screen.getByText(/Monnaie à rendre/).textContent?.replace(/\s/g, ' ')).toBe('Monnaie à rendre : 800 FCFA')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser et envoyer à : Consultation' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i1'))
    expect(service.createInvoiceAndPay.mock.calls[0][0]).toMatchObject({ amountReceived: 2000, expectedTotal: 6000, expectedPatientAmount: 1200 })
  })

  it('prise en charge à 100 % : rien à encaisser, pas de dispense', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.quoteInvoice.mockResolvedValue({
      insurance: { patient_insurance_id: 'pi1', insurer_code: 'GPS', insurer_name: 'Groupe Prévoyance Santé', card_number: 'GPS-1', valid_to: '2027-06-19' },
      lines: [{ service_id: 'c1', quantity: 1, price_type: 'INSURED', unit_price: 6000, tax_rate: 0, line_total: 6000,
                coverage_rate: 100, insurer_amount: 6000, patient_amount: 0 }],
      total_amount: 6000, insurer_amount: 6000, patient_amount: 0, insured_without_valid_card: false,
    })
    service.createInvoiceAndPay.mockResolvedValue({
      invoice_id: 'i1', invoice_number: 'FAC-2026-000001', status: 'PAID', payment_id: null as unknown as string,
      payment_number: null as unknown as string, total_amount: 6000, amount_received: null, change_given: null,
    })
    service.getReceipt.mockResolvedValue(null)
    renderAt('/caisse/facturer?patient=p1')
    expect(await screen.findByText(/Prise en charge à 100 %/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Montant remis (FCFA)')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /demander une dispense/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(service.createInvoiceAndPay).toHaveBeenCalled())
    expect(service.createInvoiceAndPay.mock.calls[0][0]).toMatchObject({ amountReceived: undefined, expectedTotal: 6000, expectedPatientAmount: 0 })
  })

  it('patient assuré sans carte valide : la caisse annonce le tarif non assuré', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    const base = await service.quoteInvoice('p1', 'f1', [{ serviceId: 'c1', quantity: 1 }])
    service.quoteInvoice.mockResolvedValue({ ...base, insured_without_valid_card: true })
    renderAt('/caisse/facturer?patient=p1')
    expect(await screen.findByText(/sans carte valide aujourd’hui/)).toHaveTextContent('tarif non assuré appliqué')
  })

  it('le reçu d’une facture assurée montre la part assureur et la part patient', async () => {
    loginAs(CAISSIER)
    service.getReceipt.mockResolvedValue({
      insurer: { code: 'ASD', name: 'Assurances Santé Démo', cardNumber: 'ASD-000123', policyNumber: 'POL-77',
                 subscriberName: 'SONEB' },
      invoice: { id: 'i1', invoice_number: 'FAC-2026-000001', issued_at: '2026-12-13T08:00:00Z', status: 'PAID',
                 total_amount: 6000, tax_amount: 0, cancel_reason: null, insurer_amount: 4800, patient_amount: 1200,
                 prior_authorization_number: 'BPC-1' },
      items: [{ id: 'l1', line_number: 1, description: 'Consultation générale', quantity: 1, line_total: 6000,
                coverage_rate: 80, patient_amount: 1200 }],
      patient: null, issuedByName: null, payments: [], waivedAmount: 0,
      payment: { payment_number: 'PAY-2026-000001', amount: 1200, amount_received: 2000, change_given: 800,
                 reference: null, method_name: 'Espèces', status: 'COMPLETED' },
    } as unknown as Receipt)
    renderAt('/caisse/recu/i1')
    expect((await screen.findByText('Part assureur (ASD · carte ASD-000123)')).nextElementSibling?.textContent?.replace(/\s/g, ' ')).toBe('− 4 800 FCFA')
    expect(screen.getByText('Part patient', { selector: 'dt' }).nextElementSibling?.textContent?.replace(/\s/g, ' ')).toBe('1 200 FCFA')
    // Feuille de soins : assureur, police, souscripteur, bon, taux par ligne, signature.
    expect(screen.getByText('Assurances Santé Démo (ASD) · tarif assuré')).toBeInTheDocument()
    expect(screen.getByText('POL-77')).toBeInTheDocument()
    expect(screen.getByText('SONEB')).toBeInTheDocument()
    expect(screen.getByText('BPC-1')).toBeInTheDocument()
    expect(screen.getByText('80 %')).toBeInTheDocument()
    expect(screen.getByText('Signature de l’assuré')).toBeInTheDocument()
  })

  it('le reçu d’une prise en charge à 100 % le dit dans son titre', async () => {
    loginAs(CAISSIER)
    service.getReceipt.mockResolvedValue({
      insurer: { code: 'GPS', name: 'Groupe Prévoyance Santé', cardNumber: 'GPS-1' },
      invoice: { id: 'i2', invoice_number: 'FAC-2026-000002', issued_at: '2026-12-13T08:00:00Z', status: 'PAID',
                 total_amount: 6000, tax_amount: 0, cancel_reason: null, insurer_amount: 6000, patient_amount: 0,
                 prior_authorization_number: null },
      items: [], patient: null, issuedByName: null, payments: [], waivedAmount: 0, payment: null,
    } as unknown as Receipt)
    renderAt('/caisse/recu/i2')
    expect(await screen.findByText('Prise en charge 100 % — à la charge de Groupe Prévoyance Santé')).toBeInTheDocument()
  })

  it('le caissier note le n° de bon de prise en charge, puis ne peut plus le changer', async () => {
    loginAs(CAISSIER)
    const receipt = {
      insurer: { code: 'GPS', name: 'Groupe Prévoyance Santé', cardNumber: 'GPS-1' },
      invoice: { id: 'i2', invoice_number: 'FAC-2026-000002', issued_at: '2026-12-13T08:00:00Z', status: 'PAID',
                 total_amount: 6000, tax_amount: 0, cancel_reason: null, insurer_amount: 6000, patient_amount: 0,
                 prior_authorization_number: null },
      items: [], patient: null, issuedByName: null, payments: [], waivedAmount: 0, payment: null,
    } as unknown as Receipt
    service.getReceipt.mockResolvedValueOnce(receipt).mockResolvedValue(
      { ...receipt, invoice: { ...receipt.invoice, prior_authorization_number: 'BPC-77' } } as Receipt)
    service.setPriorAuthorization.mockResolvedValue()
    renderAt('/caisse/recu/i2')
    await userEvent.click(await screen.findByRole('button', { name: 'Noter le n° de bon de prise en charge' }))
    await userEvent.type(screen.getByLabelText('N° de bon de prise en charge'), 'bpc-77')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.setPriorAuthorization).toHaveBeenCalledWith('i2', 'bpc-77'))
    expect(await screen.findByText('BPC-77')).toBeInTheDocument()
    expect(screen.getByText(/adressez-vous au directeur financier/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /bon de prise en charge/ })).not.toBeInTheDocument()
  })

  it('pas de saisie de bon sur une facture sans assurance ou annulée', async () => {
    loginAs(CAISSIER)
    service.getReceipt.mockResolvedValue({
      insurer: { code: 'GPS', name: 'Groupe Prévoyance Santé', cardNumber: 'GPS-1' },
      invoice: { id: 'i3', invoice_number: 'FAC-2026-000003', issued_at: '2026-12-13T08:00:00Z', status: 'CANCELLED',
                 total_amount: 6000, tax_amount: 0, cancel_reason: 'Erreur', insurer_amount: 6000, patient_amount: 0,
                 prior_authorization_number: null },
      items: [], patient: null, issuedByName: null, payments: [], waivedAmount: 0, payment: null,
    } as unknown as Receipt)
    renderAt('/caisse/recu/i3')
    expect(await screen.findByText('Facture annulée')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /bon de prise en charge/ })).not.toBeInTheDocument()
  })

  it('affiche le détail et la monnaie rendue', async () => {
    loginAs(CAISSIER)
    const receipt = {
      invoice: { id: 'i1', invoice_number: 'FAC-2026-000001', issued_at: '2026-12-13T08:00:00Z', status: 'PAID',
                 total_amount: 7000, tax_amount: 0, cancel_reason: null },
      items: [{ id: 'l1', line_number: 1, description: 'Consultation générale', quantity: 1, line_total: 5000 },
              { id: 'l2', line_number: 2, description: 'Injection', quantity: 2, line_total: 2000 }],
      patient: { last_name: 'DOSSOU', first_name: 'Jean-Marc', middle_name: null, patient_number: 'PAT-2026-000002' },
      issuedByName: 'Bénédicte Caisse',
      payment: { payment_number: 'PAY-2026-000001', amount: 7000, amount_received: 10000, change_given: 3000,
                 reference: null, method_name: 'Espèces' },
      payments: [], waivedAmount: 0,
    } as unknown as Receipt
    service.getReceipt.mockResolvedValue(receipt)
    renderAt('/caisse/recu/i1?retour=/file-attente')
    expect(await screen.findByText('Merci de conserver cette facture.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Facture' })).toBeInTheDocument()
    expect(screen.queryByText(/reçu de paiement/i)).not.toBeInTheDocument()
    expect(screen.getByText('Monnaie rendue').nextElementSibling?.textContent?.replace(/\s/g, ' ')).toBe('3 000 FCFA')
    expect(screen.getByText('Caissier : Bénédicte Caisse')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Retour à la file d’attente' })).toHaveAttribute('href', '/file-attente')
  })

  it('n’accepte pas un lien de retour extérieur', async () => {
    loginAs(CAISSIER)
    service.getReceipt.mockResolvedValue(null)
    renderAt('/caisse/recu/i1?retour=' + encodeURIComponent('/\\exemple.com'))
    expect(await screen.findByRole('link', { name: 'Retour' })).toHaveAttribute('href', '/caisse')
  })
})

function waiver(over: Partial<Waiver> = {}): Waiver {
  return { id: 'w1', invoice_id: 'i9', reason_type: 'INDIGENT', request_comment: 'Famille sans revenus',
           requested_by: 'u-caisse', requested_at: '2026-12-13T09:00:00Z', requested_by_name: 'Bénédicte Caisse',
           status: 'REQUESTED', amount: null, decided_at: null, decided_by_name: null, decision_note: null, ...over }
}
function due(over: Partial<InvoiceDue> = {}, status = 'ISSUED'): InvoiceDue {
  return {
    insurer: null,
    invoice: { id: 'i9', invoice_number: 'FAC-2026-000009', issued_at: '2026-12-13T09:00:00Z', status,
               total_amount: 5000, tax_amount: 0 } as InvoiceDue['invoice'],
    items: [{ id: 'l1', line_number: 1, description: 'Consultation générale', quantity: 1, line_total: 5000 }] as InvoiceDue['items'],
    patient: { last_name: 'DOSSOU', first_name: 'Jean-Marc', middle_name: null, patient_number: 'PAT-2026-000002' },
    amountPaid: 0, amountWaived: 0, balanceDue: 5000, waivers: [waiver()], ...over,
  }
}

describe('dispense de paiement à la caisse', () => {
  it('depuis la file : demande une dispense au lieu d’encaisser', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.requestWaiver.mockResolvedValue({ invoice_id: 'i9', invoice_number: 'FAC-2026-000009', total_amount: 5000, waiver_id: 'w1' })
    service.getInvoiceDue.mockResolvedValue(due())
    const router = renderAt('/caisse/facturer?patient=p1&venue=e1&ticket=t1&suite=Consultation')
    await userEvent.click(await screen.findByRole('button', { name: 'Le patient ne peut pas payer : demander une dispense' }))
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande au responsable' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez le motif')
    await userEvent.click(screen.getByLabelText('Patient sans ressources'))
    await userEvent.type(screen.getByLabelText('Situation du patient (lue par le responsable)'), 'Famille sans revenus')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande au responsable' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/factures/i9'))
    expect(router.state.location.search).toContain('ticket=t1')
    expect(service.requestWaiver.mock.calls[0][0]).toMatchObject({
      patientId: 'p1', facilityId: 'f1', encounterId: 'e1', reason: 'INDIGENT', comment: 'Famille sans revenus',
      expectedTotal: 5000, lines: [{ serviceId: 'c1', quantity: 1 }],
    })
    expect(service.createInvoiceAndPay).not.toHaveBeenCalled()
    expect(await screen.findByText(/attend la décision d’un responsable/)).toBeInTheDocument()
  })

  it('une venue qui a déjà une facture à payer reprend cette facture', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.getEncounterOpenInvoice.mockResolvedValue('i9')
    service.getInvoiceDue.mockResolvedValue(due())
    const router = renderAt('/caisse/facturer?patient=p1&venue=e1&ticket=t1&suite=Consultation')
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/factures/i9'))
  })

  it('demande en attente : le caissier peut la retirer', async () => {
    loginAs(CAISSIER)
    service.getInvoiceDue.mockResolvedValue(due())
    service.withdrawWaiver.mockResolvedValue()
    renderAt('/caisse/factures/i9')
    await userEvent.click(await screen.findByRole('button', { name: 'Retirer la demande (le patient va payer)' }))
    await waitFor(() => expect(service.withdrawWaiver).toHaveBeenCalledWith('w1'))
  })

  it('dispense partielle : encaisse le reste et termine le passage', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.getInvoiceDue.mockResolvedValue(due({
      amountWaived: 3000, balanceDue: 2000,
      waivers: [waiver({ status: 'GRANTED', amount: 3000, decided_at: '2026-12-13T09:10:00Z', decided_by_name: 'Dr Kpadonou', decision_note: 'Aide partielle' })],
    }))
    service.payInvoiceBalance.mockResolvedValue({ invoice_id: 'i9', invoice_number: 'FAC-2026-000009', status: 'PAID', payment_id: 'y9', amount: 2000 })
    service.getReceipt.mockResolvedValue(null)
    const router = renderAt('/caisse/factures/i9?ticket=t1&suite=Consultation&retour=/file-attente')
    expect(await screen.findByText(/Décision le .* par Dr Kpadonou/)).toBeInTheDocument()
    expect(screen.getByText('Reste à payer').nextElementSibling?.textContent?.replace(/\s/g, ' ')).toBe('2 000 FCFA')
    await userEvent.type(await screen.findByLabelText('Montant remis (FCFA)'), '1500')
    await userEvent.click(screen.getByRole('button', { name: /Encaisser 2.000 FCFA et envoyer à : Consultation/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('au moins 2')
    await userEvent.clear(screen.getByLabelText('Montant remis (FCFA)'))
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '2000')
    await userEvent.click(screen.getByRole('button', { name: /Encaisser 2.000 FCFA et envoyer à : Consultation/ }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i9'))
    expect(service.payInvoiceBalance.mock.calls[0][0]).toMatchObject({ invoiceId: 'i9', paymentMethodId: 'm1', amountReceived: 2000,
      reference: undefined, ticketId: 't1', expectedBalance: 2000, installment: undefined, requestId: expect.any(String) })
  })

  it('passage impossible à terminer : encaisse sans toucher à la file', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.getInvoiceDue.mockResolvedValue(due({ waivers: [waiver({ status: 'REFUSED', decided_at: '2026-12-13T09:10:00Z' })] }))
    service.payInvoiceBalance
      .mockRejectedValueOnce(new ServiceError('Ce patient n’est pas en cours de prise en charge.', '22023'))
      .mockResolvedValue({ invoice_id: 'i9', invoice_number: 'FAC-2026-000009', status: 'PAID', payment_id: 'y9', amount: 5000 })
    service.getReceipt.mockResolvedValue(null)
    renderAt('/caisse/factures/i9?ticket=t1&suite=Consultation&retour=/file-attente')
    await userEvent.type(await screen.findByLabelText('Montant remis (FCFA)'), '5000')
    await userEvent.click(screen.getByRole('button', { name: /et envoyer à : Consultation/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Encaisser sans terminer le passage' }))
    await userEvent.click(screen.getByRole('button', { name: /^Encaisser 5.000 FCFA$/ }))
    await waitFor(() => expect(service.payInvoiceBalance).toHaveBeenCalledTimes(2))
    expect(service.payInvoiceBalance.mock.calls[1][0].ticketId).toBeUndefined()
  })

  it('refus : le caissier peut redemander une dispense sur le reste', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.getInvoiceDue.mockResolvedValue(due({ waivers: [waiver({ status: 'REFUSED', decided_at: '2026-12-13T09:10:00Z', decision_note: 'Non' })] }))
    service.requestWaiverForInvoice.mockResolvedValue()
    renderAt('/caisse/factures/i9')
    await userEvent.click(await screen.findByRole('button', { name: 'Le patient ne peut pas payer : redemander une dispense' }))
    await userEvent.click(screen.getByLabelText('Urgence'))
    await userEvent.type(screen.getByLabelText('Situation du patient (lue par le responsable)'), 'Accident')
    await userEvent.click(screen.getByRole('button', { name: /Demander une dispense sur 5.000 FCFA/ }))
    await waitFor(() => expect(service.requestWaiverForInvoice).toHaveBeenCalledWith('i9', 'EMERGENCY', 'Accident'))
  })

  it('dispense totale : envoie le patient à l’étape suivante', async () => {
    loginAs(CAISSIER)
    service.getInvoiceDue.mockResolvedValue(due({ amountWaived: 5000, balanceDue: 0,
      waivers: [waiver({ status: 'GRANTED', amount: 5000, decided_at: '2026-12-13T09:10:00Z' })] }, 'PAID'))
    queue.ticketAction.mockResolvedValue({} as never)
    const router = renderAt('/caisse/factures/i9?ticket=t1&suite=Consultation&retour=/file-attente')
    expect(await screen.findByText(/Facture réglée \(dispense de 5.000 FCFA\)/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer à : Consultation' }))
    await waitFor(() => expect(queue.ticketAction).toHaveBeenCalledWith('complete', 't1'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/file-attente'))
  })

  it('le reçu montre la dispense accordée', async () => {
    loginAs(CAISSIER)
    service.getReceipt.mockResolvedValue({
      invoice: { id: 'i9', invoice_number: 'FAC-2026-000009', issued_at: '2026-12-13T09:00:00Z', status: 'PAID',
                 total_amount: 5000, tax_amount: 0, cancel_reason: null },
      items: [], patient: null, issuedByName: null, payment: null, payments: [], waivedAmount: 5000,
    } as unknown as Receipt)
    renderAt('/caisse/recu/i9')
    expect(await screen.findByText('Facture réglée par dispense')).toBeInTheDocument()
    expect(screen.getByText('Réduction accordée (dispense)').nextElementSibling?.textContent?.replace(/\s/g, ' ')).toBe('− 5 000 FCFA')
  })
})

const FORFAIT = { ...item('c9', 'CH-APP', 'Forfait appendicectomie', 200000), category: 'SURGERY', forfait: true }
const TO_BILL: SurgeryToBill = {
  surgery_id: 'sg1', surgery_number: 'INT-2026-000001', status: 'SCHEDULED', planned_start_at: '2026-12-15T07:00:00Z',
  patient_id: 'p1', patient_number: 'PAT-2026-000002', patient_name: 'DOSSOU Jean-Marc', service_id: 'c9',
  service_name: 'Forfait appendicectomie', unit_price: 200000, tax_rate: 0, service_active: true, interrupted: false,
}

describe('forfaits du bloc', () => {
  it('la caisse liste les forfaits à facturer', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listSurgeriesToBill.mockResolvedValue([TO_BILL, { ...TO_BILL, surgery_id: 'sg2', surgery_number: 'INT-2026-000002',
      service_id: null, service_name: null, unit_price: null, tax_rate: null, service_active: null }])
    renderAt('/caisse')
    await openPatient()
    expect(await screen.findByRole('link', { name: /^Facturer\s*: .*INT-2026-000001$/ }))
      .toHaveAttribute('href', '/caisse/facturer?patient=p1&intervention=sg1')
    expect(screen.getByText('Forfait absent du catalogue : prévenir le directeur financier')).toBeInTheDocument()
    expect(service.listSurgeriesToBill).toHaveBeenCalledWith('f1')
  })

  it('encaisse le forfait seul, sans modifier la ligne, puis montre le reçu', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, FORFAIT])
    service.listSurgeriesToBill.mockResolvedValue([TO_BILL])
    service.createInvoiceAndPay.mockResolvedValue({
      invoice_id: 'i4', invoice_number: 'FAC-2026-000004', status: 'PAID', payment_id: 'y4',
      payment_number: 'PAY-2026-000004', total_amount: 200000, amount_received: 200000, change_given: 0,
    })
    service.getReceipt.mockResolvedValue(null)
    const router = renderAt('/caisse/facturer?patient=p1&intervention=sg1')
    expect(await screen.findByText('Forfait de l’intervention INT-2026-000001')).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Forfait appendicectomie' })).toBeInTheDocument()
    expect(screen.queryByRole('cell', { name: 'Consultation générale' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Ajouter un acte')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Une de plus/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Retirer/ })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '200000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i4'))
    expect(router.state.location.search).toContain(encodeURIComponent('/caisse'))
    expect(service.createInvoiceAndPay.mock.calls[0][0]).toMatchObject({
      patientId: 'p1', surgeryId: 'sg1', expectedTotal: 200000, amountReceived: 200000,
      lines: [{ serviceId: 'c9', quantity: 1 }],
    })
  })

  it('dispense demandée pour le forfait', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, FORFAIT])
    service.listSurgeriesToBill.mockResolvedValue([TO_BILL])
    service.requestWaiver.mockResolvedValue({ invoice_id: 'i5', invoice_number: 'FAC-2026-000005', total_amount: 200000, waiver_id: 'w5' })
    service.getInvoiceDue.mockResolvedValue(due())
    const router = renderAt('/caisse/facturer?patient=p1&intervention=sg1')
    await userEvent.click(await screen.findByRole('button', { name: 'Le patient ne peut pas payer : demander une dispense' }))
    await userEvent.click(screen.getByLabelText('Urgence'))
    await userEvent.type(screen.getByLabelText('Situation du patient (lue par le responsable)'), 'Urgence vitale, famille absente')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande au responsable' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/factures/i5'))
    expect(service.requestWaiver.mock.calls[0][0]).toMatchObject({ surgeryId: 'sg1', reason: 'EMERGENCY', expectedTotal: 200000 })
  })

  it('intervention déjà facturée ailleurs : rien à facturer', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    renderAt('/caisse/facturer?patient=p1&intervention=sg1')
    expect(await screen.findByText(/n’est plus à facturer/)).toBeInTheDocument()
    expect(service.createInvoiceAndPay).not.toHaveBeenCalled()
  })

  it('forfait sans session ouverte : renvoie vers l’ouverture de session (pas de chargement sans fin)', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(null)
    service.listSurgeriesToBill.mockResolvedValue([TO_BILL])
    renderAt('/caisse/facturer?patient=p1&intervention=sg1')
    expect(await screen.findByRole('link', { name: 'Ouvrir ma session' })).toBeInTheDocument()
  })

  it('une facture à payer sur la venue du jour ne détourne pas la facturation du forfait', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, FORFAIT])
    service.listSurgeriesToBill.mockResolvedValue([TO_BILL])
    service.getEncounterOpenInvoice.mockResolvedValue('i-venue')
    queue.getOpenEncounter.mockResolvedValue({ encounter: { id: 'e1' } } as never)
    const router = renderAt('/caisse/facturer?patient=p1&intervention=sg1')
    expect(await screen.findByText('Forfait de l’intervention INT-2026-000001')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/caisse/facturer')
    expect(service.getEncounterOpenInvoice).not.toHaveBeenCalled()
  })

  it('forfait désactivé : la caisse le signale', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listSurgeriesToBill.mockResolvedValue([{ ...TO_BILL, service_active: false }])
    renderAt('/caisse')
    await openPatient()
    expect(await screen.findByText(/Forfait désactivé au catalogue/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Facturer/ })).not.toBeInTheDocument()
  })

  it('un forfait du bloc n’apparaît jamais dans « Ajouter un acte »', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, FORFAIT])
    renderAt('/caisse/facturer?patient=p1')
    const select = await screen.findByLabelText('Ajouter un acte')
    expect(select).not.toHaveTextContent('Forfait appendicectomie')
  })
})

const ACC_FORFAIT = { ...item('c10', 'AC-VB', 'Forfait accouchement voie basse', 35000), category: 'MATERNITY', forfait: true }
const DELIVERY_TO_BILL: DeliveryToBill = {
  delivery_id: 'ac1', delivery_number: 'ACC-2026-000001', delivery_mode: 'VAGINAL', delivered_at: '2026-12-14T05:10:00Z',
  patient_id: 'p1', patient_number: 'PAT-2026-000001', patient_name: 'HOUNKPÈ Aïcha', service_id: 'c10',
  service_name: 'Forfait accouchement voie basse', unit_price: 35000, tax_rate: 0, service_active: true,
  discharged_at: null, discharge_destination: null,
  baby_count: 1,
}
const ACC_FORFAIT_2 = { ...item('c13', 'AC-VB2', 'Forfait accouchement voie basse, 2 enfants', 50000), category: 'MATERNITY', forfait: true }
const TWINS_TO_BILL: DeliveryToBill = {
  ...DELIVERY_TO_BILL, baby_count: 2, service_id: 'c13', service_name: 'Forfait accouchement voie basse, 2 enfants', unit_price: 50000,
}

describe('forfaits d’accouchement', () => {
  it('jumeaux : la liste et la facture portent le forfait « 2 enfants »', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, ACC_FORFAIT, ACC_FORFAIT_2])
    service.listDeliveriesToBill.mockResolvedValue([TWINS_TO_BILL])
    service.createInvoiceAndPay.mockResolvedValue({
      invoice_id: 'i8', invoice_number: 'FAC-2026-000008', status: 'PAID', payment_id: 'y8',
      payment_number: 'PAY-2026-000008', total_amount: 50000, amount_received: 50000, change_given: 0,
    })
    service.getReceipt.mockResolvedValue(null)
    const router = renderAt('/caisse')
    await openPatient(/HOUNKP/)
    expect(await screen.findByText('2 enfants')).toBeInTheDocument()
    expect(screen.getAllByText(/50\s000/)).toHaveLength(2)
    await userEvent.click(screen.getByRole('link', { name: /^Facturer\s*: .*ACC-2026-000001$/ }))
    expect(await screen.findByText('Forfait de l’accouchement ACC-2026-000001')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '50000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i8'))
    expect(service.createInvoiceAndPay.mock.calls[0][0]).toMatchObject({
      deliveryId: 'ac1', expectedTotal: 50000, lines: [{ serviceId: 'c13', quantity: 1 }],
    })
  })

  it('césarienne de jumeaux : complément à facturer ; sans prix au catalogue, pas de facturation', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listDeliveriesToBill.mockResolvedValue([{ ...TWINS_TO_BILL, delivery_mode: 'CESAREAN', service_id: null, service_name: null,
      unit_price: null, tax_rate: null, service_active: null }])
    renderAt('/caisse')
    await openPatient(/HOUNKP/)
    expect(await screen.findByText(/césarienne : complément pour plusieurs enfants \(le forfait se paie au bloc\)/)).toBeInTheDocument()
    expect(screen.getByText(/Pas de prix au catalogue pour cet accouchement \(2 enfants\) : prévenir le directeur financier/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Facturer\s*: .*ACC-2026-000001$/ })).not.toBeInTheDocument()
  })

  it('la caisse liste les accouchements à facturer', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listDeliveriesToBill.mockResolvedValue([DELIVERY_TO_BILL, { ...DELIVERY_TO_BILL, delivery_id: 'ac2',
      delivery_number: 'ACC-2026-000002', delivery_mode: 'ASSISTED', service_active: false },
      { ...DELIVERY_TO_BILL, delivery_id: 'ac3', delivery_number: 'ACC-2026-000003', discharged_at: '2026-12-14T09:00:00Z',
        discharge_destination: 'DECEASED' }])
    renderAt('/caisse')
    await openPatient(/HOUNKP/)
    expect(await screen.findByRole('link', { name: /^Facturer\s*: .*ACC-2026-000001$/ }))
      .toHaveAttribute('href', '/caisse/facturer?patient=p1&accouchement=ac1')
    expect(screen.getByText(/voie basse assistée/)).toBeInTheDocument()
    expect(screen.getByText(/Mère décédée : voir avec la direction/)).toBeInTheDocument()
    expect(screen.getByText(/Forfait désactivé au catalogue/)).toBeInTheDocument()
    expect(service.listDeliveriesToBill).toHaveBeenCalledWith('f1')
  })

  it('encaisse le forfait seul, puis montre le reçu', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, ACC_FORFAIT])
    service.listDeliveriesToBill.mockResolvedValue([DELIVERY_TO_BILL])
    service.createInvoiceAndPay.mockResolvedValue({
      invoice_id: 'i6', invoice_number: 'FAC-2026-000006', status: 'PAID', payment_id: 'y6',
      payment_number: 'PAY-2026-000006', total_amount: 35000, amount_received: 35000, change_given: 0,
    })
    service.getReceipt.mockResolvedValue(null)
    const router = renderAt('/caisse/facturer?patient=p1&accouchement=ac1')
    expect(await screen.findByText('Forfait de l’accouchement ACC-2026-000001')).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Forfait accouchement voie basse' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Ajouter un acte')).not.toBeInTheDocument()
    expect(service.listSurgeriesToBill).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '35000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i6'))
    const sent = service.createInvoiceAndPay.mock.calls[0][0]
    expect(sent).toMatchObject({ patientId: 'p1', deliveryId: 'ac1', expectedTotal: 35000, lines: [{ serviceId: 'c10', quantity: 1 }] })
    expect(sent.surgeryId).toBeUndefined()
  })

  it('dispense demandée pour le forfait', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, ACC_FORFAIT])
    service.listDeliveriesToBill.mockResolvedValue([DELIVERY_TO_BILL])
    service.requestWaiver.mockResolvedValue({ invoice_id: 'i7', invoice_number: 'FAC-2026-000007', total_amount: 35000, waiver_id: 'w7' })
    service.getInvoiceDue.mockResolvedValue(due())
    const router = renderAt('/caisse/facturer?patient=p1&accouchement=ac1')
    await userEvent.click(await screen.findByRole('button', { name: 'La patiente ne peut pas payer : demander une dispense' }))
    await userEvent.click(screen.getByLabelText('Patient sans ressources'))
    await userEvent.type(screen.getByLabelText('Situation du patient (lue par le responsable)'), 'Famille sans ressources')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande au responsable' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/factures/i7'))
    expect(service.requestWaiver.mock.calls[0][0]).toMatchObject({ deliveryId: 'ac1', reason: 'INDIGENT', expectedTotal: 35000 })
  })

  it('accouchement déjà facturé : rien à facturer', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    renderAt('/caisse/facturer?patient=p1&accouchement=ac1')
    expect(await screen.findByText(/Cet accouchement n’est pas \(ou plus\) à facturer/)).toBeInTheDocument()
    expect(service.createInvoiceAndPay).not.toHaveBeenCalled()
  })

  it('un forfait d’accouchement n’apparaît jamais dans « Ajouter un acte »', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, ACC_FORFAIT])
    renderAt('/caisse/facturer?patient=p1')
    const select = await screen.findByLabelText('Ajouter un acte')
    expect(select).not.toHaveTextContent('Forfait accouchement voie basse')
  })
})

const LAB_GE = { ...item('c20', 'LB-GE', 'Goutte épaisse', 2000), category: 'LABORATORY', forfait: true }
const LAB_NFS = { ...item('c21', 'LB-NFS', 'Numération formule sanguine', 3500), category: 'LABORATORY', forfait: true }
const LAB_TO_BILL: LabOrderToBill = {
  lab_order_id: 'lo1', order_number: 'LAB-2026-000001', priority: 'ROUTINE', status: 'REQUESTED',
  requested_at: '2026-12-16T08:00:00Z', patient_id: 'p1', patient_number: 'PAT-2026-000002', patient_name: 'DOSSOU Jean-Marc',
  prescriber_name: 'Dr Mensah',
  items: [
    { service_id: 'c20', name: 'Goutte épaisse', unit_price: 2000, insured_price: null, tax_rate: 0, service_active: true },
    { service_id: 'c21', name: 'Numération formule sanguine', unit_price: 3500, insured_price: null, tax_rate: 0, service_active: true },
  ],
}

describe('examens à encaisser', () => {
  it('la caisse liste les demandes d’examens, urgentes signalées', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listLabOrdersToBill.mockResolvedValue([
      { ...LAB_TO_BILL, lab_order_id: 'lo2', order_number: 'LAB-2026-000002', priority: 'URGENT', status: 'IN_PROGRESS' },
      LAB_TO_BILL,
    ])
    renderAt('/caisse')
    await openPatient()
    expect(await screen.findByRole('link', { name: /^Facturer\s*: .*LAB-2026-000001$/ }))
      .toHaveAttribute('href', '/caisse/facturer?patient=p1&examens=lo1')
    // En tête du patient et sur la demande.
    expect(screen.getAllByText('Urgent')).toHaveLength(2)
    expect(screen.getByText(/Déjà prélevé : reste à régler/)).toBeInTheDocument()
    expect(screen.getAllByText('5 500 FCFA')).toHaveLength(2)
    expect(service.listLabOrdersToBill).toHaveBeenCalledWith('f1')
  })

  it('examen désactivé au catalogue : pas d’encaissement', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listLabOrdersToBill.mockResolvedValue([{ ...LAB_TO_BILL,
      items: [LAB_TO_BILL.items[0], { ...LAB_TO_BILL.items[1], service_active: false }] }])
    renderAt('/caisse')
    await openPatient()
    expect(await screen.findByText(/Examen désactivé au catalogue/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Facturer/ })).not.toBeInTheDocument()
  })

  it('encaisse les examens de la demande, lignes fixes, puis montre le reçu', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, LAB_GE, LAB_NFS])
    service.listLabOrdersToBill.mockResolvedValue([LAB_TO_BILL])
    service.createInvoiceAndPay.mockResolvedValue({
      invoice_id: 'i7', invoice_number: 'FAC-2026-000007', status: 'PAID', payment_id: 'y7',
      payment_number: 'PAY-2026-000007', total_amount: 5500, amount_received: 6000, change_given: 500,
    })
    service.getReceipt.mockResolvedValue(null)
    const router = renderAt('/caisse/facturer?patient=p1&examens=lo1')
    expect(await screen.findByText('Examens de la demande LAB-2026-000001')).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Goutte épaisse' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Numération formule sanguine' })).toBeInTheDocument()
    expect(screen.queryByRole('cell', { name: 'Consultation générale' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Ajouter un acte')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Retirer/ })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '6000')
    expect(await screen.findByText('Monnaie à rendre : 500 FCFA')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i7'))
    expect(service.createInvoiceAndPay.mock.calls[0][0]).toMatchObject({
      patientId: 'p1', labOrderId: 'lo1', expectedTotal: 5500, amountReceived: 6000,
      lines: [{ serviceId: 'c20', quantity: 1 }, { serviceId: 'c21', quantity: 1 }],
    })
    expect(service.createInvoiceAndPay.mock.calls[0][0].surgeryId).toBeUndefined()
  })

  it('dispense demandée pour des examens', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, LAB_GE, LAB_NFS])
    service.listLabOrdersToBill.mockResolvedValue([LAB_TO_BILL])
    service.requestWaiver.mockResolvedValue({ invoice_id: 'i8', invoice_number: 'FAC-2026-000008', total_amount: 5500, waiver_id: 'w8' })
    service.getInvoiceDue.mockResolvedValue(due())
    const router = renderAt('/caisse/facturer?patient=p1&examens=lo1')
    await userEvent.click(await screen.findByRole('button', { name: 'Le patient ne peut pas payer : demander une dispense' }))
    await userEvent.click(screen.getByLabelText('Urgence'))
    await userEvent.type(screen.getByLabelText('Situation du patient (lue par le responsable)'), 'Paludisme grave, famille absente')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande au responsable' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/factures/i8'))
    expect(service.requestWaiver.mock.calls[0][0]).toMatchObject({ labOrderId: 'lo1', reason: 'EMERGENCY', expectedTotal: 5500 })
  })

  it('demande déjà encaissée ou annulée : rien à encaisser', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    renderAt('/caisse/facturer?patient=p1&examens=lo1')
    expect(await screen.findByText(/ne sont pas \(ou plus\) à encaisser/)).toBeInTheDocument()
    expect(service.createInvoiceAndPay).not.toHaveBeenCalled()
  })

  it('un examen n’apparaît jamais dans « Ajouter un acte »', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, LAB_GE])
    renderAt('/caisse/facturer?patient=p1')
    const select = await screen.findByLabelText('Ajouter un acte')
    expect(select).not.toHaveTextContent('Goutte épaisse')
  })
})

const NIGHT_ACT: CatalogItem = { ...item('c30', 'NUIT-COM', 'Nuit en salle commune', 5000), category: 'HOSPITALIZATION' }
const CARE_ACT: CatalogItem = { ...item('c31', 'PANS', 'Pansement simple', 1500), category: 'NURSING' }
const PRICED = { insured_price: null, tax_rate: 0, service_active: true }
const NIGHTS = { kind: 'NIGHT' as const, room_type: 'WARD' as const, quantity: 3, first_night: '2026-12-20', last_night: '2026-12-22', nights: ['2026-12-20', '2026-12-21', '2026-12-22'],
                 service_id: 'c30', name: 'Nuit en salle commune', unit_price: 5000, ...PRICED }
const CARES = { kind: 'CARE' as const, care_type: null, quantity: 2, service_id: 'c31', name: 'Pansement simple', unit_price: 1500, ...PRICED }
const NO_PRICE = { ...CARES, care_type: 'MEDICATION' as const, quantity: 1, service_id: null, name: null, unit_price: null, service_active: false }
const STAY: StayToBill = {
  admission_id: 'a1', admission_number: 'HOS-2026-000001', status: 'DISCHARGE_ORDERED', admitted_at: '2026-12-20T09:00:00Z',
  discharged_at: null, patient_id: 'p1', patient_number: 'PAT-2026-000002', patient_name: 'DOSSOU Jean-Marc', service_name: 'Médecine',
  items: [NIGHTS, CARES], remaining: 0, as_of: '2026-12-23T10:00:00.123456+00:00',
}

describe('hospitalisations à encaisser', () => {
  beforeEach(() => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, NIGHT_ACT, CARE_ACT])
    service.getReceipt.mockResolvedValue(null)
    service.createInvoiceAndPay.mockResolvedValue({
      invoice_id: 'i9', invoice_number: 'FAC-2026-000009', status: 'PAID', payment_id: 'y9',
      payment_number: 'PAY-2026-000009', total_amount: 18000, amount_received: 18000, change_given: 0,
    })
  })

  it('la caisse liste les séjours avec les nuits, les soins et le total', async () => {
    service.listStaysToBill.mockResolvedValue([STAY, { ...STAY, admission_id: 'a2', admission_number: 'HOS-2026-000002', status: 'DISCHARGED',
                                                       discharged_at: '2026-12-22T09:00:00Z', items: [CARES] }])
    renderAt('/caisse')
    await openPatient()
    expect(await screen.findByRole('link', { name: /^Facturer\s*: .*HOS-2026-000001$/ })).toHaveAttribute('href', '/caisse/facturer?patient=p1&sejour=a1')
    expect(screen.getByRole('link', { name: /^Seulement les nuits\s*: .*HOS-2026-000001$/ }))
      .toHaveAttribute('href', '/caisse/facturer?patient=p1&sejour=a1&partie=nuits')
    expect(screen.getByText('Salle commune : 3 nuits, du 20/12 au 23/12/2026')).toBeInTheDocument()
    expect(screen.getByText('18 000 FCFA')).toBeInTheDocument()
    expect(screen.getByText('Sortie décidée')).toBeInTheDocument()
    expect(screen.getByText(/reste à encaisser$/)).toBeInTheDocument()
  })

  it('un soin sans prix : le type est nommé et les nuits restent encaissables', async () => {
    service.listStaysToBill.mockResolvedValue([{ ...STAY, items: [NIGHTS, NO_PRICE] }])
    renderAt('/caisse')
    await openPatient()
    expect(await screen.findByText(/Aucun prix réglé pour : soin « Médicament » : prévenir le directeur financier/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Facturer/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Seulement les nuits/ })).toBeInTheDocument()
  })

  it('encaisse exactement ce qui a été montré', async () => {
    service.listStaysToBill.mockResolvedValue([STAY])
    const router = renderAt('/caisse/facturer?patient=p1&sejour=a1')
    expect(await screen.findByText('Hospitalisation HOS-2026-000001')).toBeInTheDocument()
    expect(screen.getByText('du 20/12 au 23/12/2026')).toBeInTheDocument()
    expect(screen.queryByLabelText('Ajouter un acte')).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '18000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i9'))
    expect(service.createInvoiceAndPay.mock.calls[0][0]).toMatchObject({
      patientId: 'p1', expectedTotal: 18000,
      stay: { admissionId: 'a1', lastNight: '2026-12-22', caresUntil: '2026-12-23T10:00:00.123456+00:00' },
      lines: [{ serviceId: 'c30', quantity: 3 }, { serviceId: 'c31', quantity: 2 }],
    })
  })

  it('« Seulement les nuits » laisse les soins et le dit', async () => {
    service.listStaysToBill.mockResolvedValue([{ ...STAY, items: [NIGHTS, NO_PRICE] }])
    renderAt('/caisse/facturer?patient=p1&sejour=a1&partie=nuits')
    expect(await screen.findByText(/il restera à encaisser les soins/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '15000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(service.createInvoiceAndPay).toHaveBeenCalled())
    expect(service.createInvoiceAndPay.mock.calls[0][0]).toMatchObject({
      expectedTotal: 15000, stay: { admissionId: 'a1', lastNight: '2026-12-22', caresUntil: '1900-01-01T00:00:00Z' },
    })
  })

  it('total changé entre-temps : le caissier relit le séjour et recommence avec le nouveau montant', async () => {
    service.listStaysToBill.mockResolvedValue([STAY])
    service.createInvoiceAndPay.mockRejectedValueOnce(new ServiceError('Le total du séjour a changé.', '40001'))
    renderAt('/caisse/facturer?patient=p1&sejour=a1')
    await userEvent.type(await screen.findByLabelText('Montant remis (FCFA)'), '18000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    expect(await screen.findByText('Le total du séjour a changé.')).toBeInTheDocument()
    service.listStaysToBill.mockResolvedValue([{ ...STAY, items: [NIGHTS] }])
    await userEvent.click(screen.getByRole('button', { name: 'Relire le séjour et recommencer' }))
    expect(await screen.findByText(/passe de 18 000 FCFA à 15 000 FCFA/)).toBeInTheDocument()
    expect(screen.queryByText('Le total du séjour a changé.')).not.toBeInTheDocument()
    expect(screen.queryByRole('cell', { name: /Pansement simple/ })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '15000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(service.createInvoiceAndPay).toHaveBeenCalledTimes(2))
    expect(service.createInvoiceAndPay.mock.calls[1][0].expectedTotal).toBe(15000)
    expect(service.createInvoiceAndPay.mock.calls[1][0].requestId).not.toBe(service.createInvoiceAndPay.mock.calls[0][0].requestId)
  })

  it('dispense demandée pour un séjour', async () => {
    service.listStaysToBill.mockResolvedValue([STAY])
    service.requestWaiver.mockResolvedValue({ invoice_id: 'i8', invoice_number: 'FAC-2026-000008', total_amount: 18000, waiver_id: 'w8' })
    service.getInvoiceDue.mockResolvedValue(due())
    const router = renderAt('/caisse/facturer?patient=p1&sejour=a1')
    await userEvent.click(await screen.findByRole('button', { name: 'Le patient ne peut pas payer : demander une dispense' }))
    await userEvent.click(screen.getByLabelText('Urgence'))
    await userEvent.type(screen.getByLabelText('Situation du patient (lue par le responsable)'), 'Famille absente')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande au responsable' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/factures/i8'))
    expect(service.requestWaiver.mock.calls[0][0]).toMatchObject({ expectedTotal: 18000, stay: { admissionId: 'a1', lastNight: '2026-12-22' } })
  })

  it('paie une partie des nuits : seules les plus anciennes sont facturées', async () => {
    service.listStaysToBill.mockResolvedValue([{ ...STAY, items: [NIGHTS] }])
    renderAt('/caisse/facturer?patient=p1&sejour=a1')
    await userEvent.selectOptions(await screen.findByLabelText('Nuits à payer maintenant'), '2026-12-21')
    expect(await screen.findByText(/il restera à encaisser la nuit du 22\/12 au 23\/12\/2026/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '10000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(service.createInvoiceAndPay).toHaveBeenCalled())
    expect(service.createInvoiceAndPay.mock.calls[0][0]).toMatchObject({ expectedTotal: 10000, stay: { lastNight: '2026-12-21' }, lines: [{ serviceId: 'c30', quantity: 2 }] })
  })

  it('la relecture garde la dispense déjà rédigée ; une référence refusée ne propose pas de relire', async () => {
    service.listStaysToBill.mockResolvedValue([STAY])
    service.createInvoiceAndPay.mockRejectedValueOnce(new ServiceError('Cette référence a déjà été utilisée.', '22023'))
    service.requestWaiver.mockRejectedValueOnce(new ServiceError('Le total du séjour a changé.', '40001'))
    renderAt('/caisse/facturer?patient=p1&sejour=a1')
    await userEvent.type(await screen.findByLabelText('Montant remis (FCFA)'), '18000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    expect(await screen.findByText('Cette référence a déjà été utilisée.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Relire/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Le patient ne peut pas payer : demander une dispense' }))
    await userEvent.click(screen.getByLabelText('Urgence'))
    await userEvent.type(screen.getByLabelText('Situation du patient (lue par le responsable)'), 'Famille absente')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande au responsable' }))
    await userEvent.click(await screen.findByRole('button', { name: /^Relire/ }))
    expect(await screen.findByText(/Séjour relu/)).toBeInTheDocument()
    expect(screen.getByLabelText('Situation du patient (lue par le responsable)')).toHaveValue('Famille absente')
  })

  it('des nuits qui ne se suivent pas sont montrées séparément', () => {
    expect(nightsText(['2026-12-20', '2026-12-22', '2026-12-31'])).toBe('du 20/12 au 21/12/2026, du 22/12 au 23/12/2026 et du 31/12/2026 au 01/01/2027')
  })

  it('des nuits gratuites ne se proposent pas seules', () => {
    expect(payableParts({ ...STAY, items: [{ ...NIGHTS, unit_price: 0 }, CARES] })).toEqual(['all', 'cares'])
  })

  it('facture sans paiement à vérifier : le directeur financier l’annule avec un motif', async () => {
    loginAs({ ...CAISSIER, permissions: [...CAISSIER.permissions, 'billing.cancel'] })
    service.listStaysToCheck.mockResolvedValue([{
      admission_id: 'a3', admission_number: 'HOS-2026-000003', patient_id: 'p3', patient_number: 'PAT-2026-000003', patient_name: 'AGBO Rita',
      mismatched_nights: 0, mismatched_cares: 1,
      invoices: [{ invoice_id: 'i3', invoice_number: 'FAC-2026-000003', nights: [], error_cares: 1, session_status: 'NONE', session_id: null, cashier_name: null, paid_at: null }],
    }])
    service.cancelUnpaidInvoice.mockResolvedValue()
    renderAt('/caisse')
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler la facture FAC-2026-000003' }))
    await userEvent.type(screen.getByLabelText('Motif de l’annulation'), 'Soin noté par erreur')
    await userEvent.click(screen.getByRole('button', { name: 'Annuler la facture' }))
    await waitFor(() => expect(service.cancelUnpaidInvoice).toHaveBeenCalledWith('i3', 'Soin noté par erreur'))
  })

  it('séjour déjà facturé : rien à encaisser', async () => {
    renderAt('/caisse/facturer?patient=p1&sejour=a1')
    expect(await screen.findByText(/n’a rien à encaisser pour l’instant/)).toBeInTheDocument()
  })

  it('signale une facture qui ne correspond plus au séjour', async () => {
    service.listStaysToCheck.mockResolvedValue([{
      admission_id: 'a3', admission_number: 'HOS-2026-000003', status: 'DISCHARGED', admitted_at: '', discharged_at: '', patient_id: 'p3',
      patient_number: 'PAT-2026-000003', patient_name: 'AGBO Rita', service_name: 'Médecine', mismatched_nights: 1, mismatched_cares: 0,
      invoices: [{ invoice_id: 'i3', invoice_number: 'FAC-2026-000003', nights: ['2026-12-21'], error_cares: 0, session_status: 'CLOSED', session_id: 's0', cashier_name: 'Bella', paid_at: '2026-12-22T09:00:00Z' }],
    } as never])
    renderAt('/caisse')
    expect(await screen.findByRole('heading', { name: 'Factures d’hospitalisation à vérifier (1)' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'FAC-2026-000003' })).toHaveAttribute('href', '/caisse/recu/i3?retour=%2Fcaisse')
    expect(screen.getByText(/ne peut plus être annulée dans SIGAP/)).toBeInTheDocument()
  })
})

describe('urgences à encaisser', () => {
  const CONSULT = { kind: 'CONSULTATION' as const, quantity: 1, service_id: 'c1', name: 'Consultation générale', unit_price: 5000, insured_price: 6000, tax_rate: 0, service_active: true }
  const CARE = { kind: 'CARE' as const, quantity: 2, service_id: 'c31', name: 'Pansement simple', unit_price: 1500, insured_price: 2000, tax_rate: 0, service_active: true }
  const VISIT = {
    visit_id: 'v1', visit_number: 'URG-2026-000001', status: 'ORIENTED', arrived_at: '2026-12-23T08:00:00Z', departed_at: null, patient_id: 'p1',
    patient_number: 'PAT-2026-000001', patient_name: 'KOUDJO Awa', items: [CONSULT, CARE], remaining: 0, as_of: '2026-12-23T10:00:00.123456+00:00', deceased: false,
  }
  beforeEach(() => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, CARE_ACT])
    service.getReceipt.mockResolvedValue(null)
  })

  it('liste les passages, les prix manquants, et dit que rien ne retient le patient', async () => {
    service.listEmergenciesToBill.mockResolvedValue([VISIT, {
      ...VISIT, visit_id: 'v2', visit_number: 'URG-2026-000002', status: 'IN_CARE',
      items: [{ ...CARE, service_id: null, name: null, care_type: 'MEDICATION', unit_price: null, insured_price: null, service_active: false }],
    }])
    renderAt('/caisse')
    await openPatient(/KOUDJO Awa/)
    expect(await screen.findByRole('link', { name: /^Facturer\s*: .*URG-2026-000001$/ })).toHaveAttribute('href', '/caisse/facturer?patient=p1&urgence=v1')
    expect(screen.getAllByText('8 000 FCFA')).toHaveLength(2)
    expect(screen.getByText(/Aucun prix réglé pour : soin « Médicament »/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /URG-2026-000002/ })).toBeNull()
    expect(screen.getByText(/ne retenez jamais un patient/)).toBeInTheDocument()
  })

  it('relit le passage si un soin s’est ajouté, puis encaisse ce qui est affiché', async () => {
    service.listEmergenciesToBill.mockResolvedValue([{ ...VISIT, items: [CONSULT] }])
    service.createInvoiceAndPay.mockRejectedValueOnce(new ServiceError('Le total a changé.', '40001')).mockResolvedValue({
      invoice_id: 'i9', invoice_number: 'F', status: 'PAID', payment_id: 'y', payment_number: 'P', total_amount: 8000, amount_received: 8000, change_given: 0,
    })
    const router = renderAt('/caisse/facturer?patient=p1&urgence=v1')
    expect(await screen.findByText('Passage aux urgences URG-2026-000001')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '5000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    service.listEmergenciesToBill.mockResolvedValue([VISIT])
    await userEvent.click(await screen.findByRole('button', { name: 'Relire le passage et recommencer' }))
    expect(await screen.findByText(/passe de 5 000 FCFA à 8 000 FCFA/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '8000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i9'))
    expect(service.createInvoiceAndPay.mock.calls[1][0]).toMatchObject({ expectedTotal: 8000, emergency: { visitId: 'v1', until: VISIT.as_of } })
  })

  it('patient décédé : prévient avant de solliciter la famille', async () => {
    service.listEmergenciesToBill.mockResolvedValue([{ ...VISIT, deceased: true }])
    renderAt('/caisse')
    await openPatient(/KOUDJO Awa/)
    expect(await screen.findByText(/Patient décédé : voir avec la direction/)).toBeInTheDocument()
  })

  it('soin à refaire : ne fait pas annuler la facture tout de suite', async () => {
    service.listEmergenciesToCheck.mockResolvedValue([{
      visit_id: 'v3', visit_number: 'URG-2026-000003', patient_id: 'p3', patient_number: 'PAT-2026-000003', patient_name: 'AGBO Rita', mismatched_cares: 1,
      invoices: [{ invoice_id: 'i3', invoice_number: 'FAC-2026-000003', nights: [], error_cares: 1, redo_pending: true, session_status: 'OPEN', session_id: 's1', cashier_name: 'Bella', paid_at: '2026-12-23T09:00:00Z' }],
    }])
    renderAt('/caisse')
    expect(await screen.findByText(/Le soin est à refaire : attendez/)).toBeInTheDocument()
    expect(screen.queryByText(/l’argent est rendu/)).toBeNull()
  })

  it('signale un soin payé puis noté par erreur', async () => {
    service.listEmergenciesToCheck.mockResolvedValue([{
      visit_id: 'v3', visit_number: 'URG-2026-000003', patient_id: 'p3', patient_number: 'PAT-2026-000003', patient_name: 'AGBO Rita', mismatched_cares: 1,
      invoices: [{ invoice_id: 'i3', invoice_number: 'FAC-2026-000003', nights: [], error_cares: 1, session_status: 'OPEN', session_id: 's1', cashier_name: 'Bella', paid_at: '2026-12-23T09:00:00Z' }],
    }])
    renderAt('/caisse')
    expect(await screen.findByRole('heading', { name: 'Factures des urgences à vérifier (1)' })).toBeInTheDocument()
    expect(screen.getByText(/1 soin noté par erreur/)).toBeInTheDocument()
  })
})

const RAD_THORAX = { ...item('c60', 'RX-THO', 'Radiographie du thorax', 8000), category: 'IMAGING', forfait: true }
const RAD_GENOU = { ...item('c61', 'RX-GEN', 'Radiographie du genou', 7000), category: 'IMAGING', forfait: true }
const IMAGING_TO_BILL: ImagingOrderToBill = {
  imaging_order_id: 'io1', order_number: 'RAD-2026-000001', priority: 'ROUTINE', status: 'REQUESTED',
  requested_at: '2026-12-23T08:00:00Z', patient_id: 'p1', patient_number: 'PAT-2026-000002', patient_name: 'DOSSOU Jean-Marc',
  prescriber_name: 'Dr Mensah',
  items: [
    { service_id: 'c60', name: 'Radiographie du thorax', unit_price: 8000, insured_price: null, tax_rate: 0, service_active: true, quantity: 1 },
    { service_id: 'c61', name: 'Radiographie du genou', unit_price: 7000, insured_price: null, tax_rate: 0, service_active: true, quantity: 2 },
  ],
}

describe('examens de radiologie à encaisser', () => {
  it('la caisse liste les demandes ; les deux côtés comptent double', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listImagingOrdersToBill.mockResolvedValue([
      { ...IMAGING_TO_BILL, imaging_order_id: 'io2', order_number: 'RAD-2026-000002', priority: 'URGENT', status: 'IN_PROGRESS' },
      IMAGING_TO_BILL,
    ])
    renderAt('/caisse')
    await openPatient()
    expect(await screen.findByRole('link', { name: /^Facturer\s*: .*RAD-2026-000001$/ }))
      .toHaveAttribute('href', '/caisse/facturer?patient=p1&radiologie=io1')
    expect(screen.getByText(/Déjà réalisé : reste à régler/)).toBeInTheDocument()
    expect(screen.getAllByText('22 000 FCFA')).toHaveLength(2)
    expect(screen.getAllByText(/Radiographie du genou \(les deux côtés\)/)).toHaveLength(2)
  })

  it('encaisse la demande avec la quantité 2 pour les deux côtés', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, RAD_THORAX, RAD_GENOU])
    service.listImagingOrdersToBill.mockResolvedValue([IMAGING_TO_BILL])
    service.createInvoiceAndPay.mockResolvedValue({
      invoice_id: 'i9', invoice_number: 'FAC-2026-000009', status: 'PAID', payment_id: 'y9',
      payment_number: 'PAY-2026-000009', total_amount: 22000, amount_received: 22000, change_given: 0,
    })
    service.getReceipt.mockResolvedValue(null)
    const router = renderAt('/caisse/facturer?patient=p1&radiologie=io1')
    expect(await screen.findByText('Examens de radiologie de la demande RAD-2026-000001')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '22000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i9'))
    expect(service.createInvoiceAndPay.mock.calls[0][0]).toMatchObject({
      patientId: 'p1', imagingOrderId: 'io1', expectedTotal: 22000,
      lines: [{ serviceId: 'c60', quantity: 1 }, { serviceId: 'c61', quantity: 2 }],
    })
    expect(service.createInvoiceAndPay.mock.calls[0][0].labOrderId).toBeUndefined()
  })

  it('examen noté non réalisé entre-temps : relire la demande enlève sa ligne', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, RAD_THORAX, RAD_GENOU])
    service.listImagingOrdersToBill.mockResolvedValue([IMAGING_TO_BILL])
    service.createInvoiceAndPay.mockRejectedValue(new ServiceError('Les prix ont changé', '40001'))
    renderAt('/caisse/facturer?patient=p1&radiologie=io1')
    await userEvent.type(await screen.findByLabelText('Montant remis (FCFA)'), '22000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    const reload = await screen.findByRole('button', { name: 'Relire la demande et recommencer' })
    service.listImagingOrdersToBill.mockResolvedValue([{ ...IMAGING_TO_BILL, items: [IMAGING_TO_BILL.items[0]] }])
    await userEvent.click(reload)
    await waitFor(() => expect(screen.queryByText('Radiographie du genou')).not.toBeInTheDocument())
    expect(screen.getByText('Radiographie du thorax')).toBeInTheDocument()
    expect(await screen.findByText(/^Demande relue/)).toBeInTheDocument()
  })

  it('demande déjà encaissée ou annulée : rien à encaisser', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    renderAt('/caisse/facturer?patient=p1&radiologie=io1')
    expect(await screen.findByText(/à encaisser/)).toBeInTheDocument()
    expect(service.createInvoiceAndPay).not.toHaveBeenCalled()
  })
})

describe('articles de soins à encaisser (registre n°102)', () => {
  const TO_BILL: CareSuppliesToBill = {
    request_id: 'pq1', request_number: 'DPH-2026-000004', requested_at: '2026-12-27T09:00:00Z', priority: 'NORMAL',
    reason: 'Articles pour le soin : Perfusion', patient_id: 'p1', patient_number: 'PAT-2026-000002', patient_name: 'DOSSOU Jean-Marc',
    item_count: 3, priced_total: 1300, unpriced_count: 1, status: 'APPROVED',
  }
  const LINES: CareSupplyLine[] = [
    { request_item_id: 'ri1', product_id: 'pr1', product_name: 'Cathéter 22G', dispensing_unit: null, quantity: 1,
      service_id: 'sv1', unit_price: 500, insured_price: 500 },
    { request_item_id: 'ri2', product_id: 'pr2', product_name: 'Gants d’examen', dispensing_unit: 'paire', quantity: 4,
      service_id: 'sv2', unit_price: 200, insured_price: 200 },
    { request_item_id: 'ri3', product_id: 'pr3', product_name: 'Coton', dispensing_unit: null, quantity: 1,
      service_id: null, unit_price: null, insured_price: null },
  ]
  beforeEach(() => {
    service.quoteInvoice.mockImplementation(async (_p, _f, lines) => {
      const priced = lines.map((l) => {
        const unit = LINES.find((x) => x.service_id === l.serviceId)!.unit_price!
        return { service_id: l.serviceId, quantity: l.quantity, price_type: 'UNINSURED' as const, unit_price: unit, tax_rate: 0,
                 line_total: unit * l.quantity, coverage_rate: 0, insurer_amount: 0, patient_amount: unit * l.quantity }
      })
      const total = priced.reduce((s, l) => s + l.line_total, 0)
      return { insurance: null, lines: priced, total_amount: total, insurer_amount: 0, patient_amount: total, insured_without_valid_card: false }
    })
  })

  it('la caisse liste les demandes avec des articles chiffrés à encaisser', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    supplies.listCareSuppliesToBill.mockResolvedValue([TO_BILL])
    renderAt('/caisse')
    await openPatient()
    expect(await screen.findByRole('link', { name: /^Facturer\s*: .*DPH-2026-000004$/ })).toHaveAttribute('href', '/caisse/articles/pq1')
    expect(screen.getByText('1 sans prix, non facturé')).toBeInTheDocument()
    expect(screen.getByText('2 articles')).toBeInTheDocument()
  })

  it('encaisse les articles chiffrés en une fois, puis ouvre le reçu', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    supplies.listCareSuppliesToBill.mockResolvedValue([TO_BILL])
    supplies.listCareSupplyLines.mockResolvedValue(LINES)
    supplies.billCareSupplies.mockResolvedValue({
      invoice_id: 'i12', invoice_number: 'FAC-2026-000012', status: 'PAID', payment_id: 'y12',
      payment_number: 'PAY-2026-000012', total_amount: 1300, amount_received: 2000, change_given: 700,
    } as never)
    service.getReceipt.mockResolvedValue(null)
    const router = renderAt('/caisse/articles/pq1')
    expect(await screen.findByText('Cathéter 22G')).toBeInTheDocument()
    expect(screen.getByText('Sans prix, non facturé : Coton.')).toBeInTheDocument()
    expect(service.quoteInvoice).toHaveBeenLastCalledWith('p1', 'f1', [{ serviceId: 'sv1', quantity: 1 }, { serviceId: 'sv2', quantity: 4 }])
    const pay = await screen.findByRole('button', { name: /^Encaisser 1\s300\sFCFA$/ })
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '1000')
    await userEvent.click(pay)
    expect(await screen.findByRole('alert')).toHaveTextContent(/doit couvrir/)
    expect(supplies.billCareSupplies).not.toHaveBeenCalled()
    await userEvent.clear(screen.getByLabelText('Montant remis (FCFA)'))
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '2000')
    expect(screen.getByText(/Monnaie à rendre : 700/)).toBeInTheDocument()
    await userEvent.click(pay)
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i12'))
    expect(supplies.billCareSupplies.mock.calls[0][0]).toMatchObject({
      pharmacyRequestId: 'pq1', paymentMethodId: 'm1', amountReceived: 2000, expectedTotal: 1300, expectedPatientAmount: 1300,
    })
  })

  it('demande déjà encaissée : rien à encaisser', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    renderAt('/caisse/articles/pq1')
    expect(await screen.findByText(/ne sont pas \(ou plus\) à encaisser/)).toBeInTheDocument()
    expect(supplies.listCareSupplyLines).not.toHaveBeenCalled()
  })
})

describe('documents médicaux payants', () => {
  const CERTIFICATE = {
    charge_id: 'dc1', document_number: 'DOC-2026-000004', is_duplicate: false, issued_at: '2026-12-28T09:00:00Z', patient_id: 'p1',
    patient_number: 'PAT-2026-000001', patient_name: 'ADJOVI Koffi', deceased: false, service_id: 'c70', service_name: 'Certificat médical général',
    unit_price: 3000, insured_price: 3000, tax_rate: 0, service_active: true,
  }

  it('apparaît dans la liste par patient, avec le numéro du document', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listDocumentsToBill.mockResolvedValue([CERTIFICATE])
    renderAt('/caisse')
    await userEvent.click(await screen.findByText('ADJOVI Koffi'))
    expect(await screen.findByText('Certificat médical général')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Facturer/ })).toHaveAttribute('href', '/caisse/facturer?patient=p1&document=dc1')
  })

  it('s’encaisse depuis son document', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    service.listCatalog.mockResolvedValue([...CATALOG, CE_MED])
    service.listDocumentsToBill.mockResolvedValue([CERTIFICATE])
    service.createInvoiceAndPay.mockResolvedValue({
      invoice_id: 'i9', invoice_number: 'FAC-2026-000009', status: 'PAID', payment_id: 'y9',
      payment_number: 'PAY-2026-000009', total_amount: 3000, amount_received: 3000, change_given: 0,
    })
    service.getReceipt.mockResolvedValue(null)
    const router = renderAt('/caisse/facturer?patient=p1&document=dc1')
    expect(await screen.findByText('Document médical DOC-2026-000004')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Montant remis (FCFA)'), '3000')
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/caisse/recu/i9'))
    expect(service.createInvoiceAndPay.mock.calls[0][0]).toMatchObject({ patientId: 'p1', documentChargeId: 'dc1', expectedTotal: 3000 })
  })

  it('déjà facturé ou annulé : rien à encaisser', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(SESSION)
    renderAt('/caisse/facturer?patient=p1&document=dc1')
    expect(await screen.findByText(/Ce document n’est pas \(ou plus\) à facturer/)).toBeInTheDocument()
  })
})
