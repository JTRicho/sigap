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
import * as cashService from './services/cashService'
import type { CashSession, CatalogItem, PaymentMethod, Receipt } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/patients/services/patientService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/patients/services/patientService')>()
  return { ...original, getPatient: vi.fn() }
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
  }
})

const auth = vi.mocked(authService)
const patients = vi.mocked(patientService)
const service = vi.mocked(cashService)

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
  birth_place: null, nationality: null, marital_status: null, occupation: null, phone: null, email: null,
  address: null, blood_group: null, photo_path: null, status: 'ACTIVE', search_text: '', created_at: '',
  created_by: null, updated_at: '', updated_by: null,
} as Patient

function item(id: string, code: string, name: string, price: number): CatalogItem {
  return { id, organization_id: 'o1', code, name, category: 'CONSULTATION', unit_price: price, tax_rate: 0,
           is_active: true, created_at: '', created_by: null, updated_at: '', updated_by: null }
}
const CATALOG = [item('c1', 'CONS-GEN', 'Consultation générale', 5000), item('c2', 'INJ', 'Injection', 1000)]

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

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  patients.getPatient.mockResolvedValue({ patient: PATIENT, contact: null })
  service.listRegisters.mockResolvedValue([{ id: 'r1', organization_id: 'o1', facility_id: 'f1', code: 'CAISSE-1',
    name: 'Caisse principale', is_active: true, created_at: '', created_by: null, updated_at: '', updated_by: null }])
  service.listCatalog.mockResolvedValue(CATALOG)
  service.listPaymentMethods.mockResolvedValue(METHODS)
  service.listSessionPayments.mockResolvedValue([])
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
        invoice_number: 'FAC-2026-000001' },
      { id: 'y2', payment_number: 'PAY-2026-000002', amount: 3000, status: 'COMPLETED', paid_at: '2026-12-13T08:10:00Z', received_by: 'u-caisse', cancel_reason: null, cancelled_by_name: null,
        method_name: 'MTN Mobile Money', method_type: 'MOBILE_MONEY', patient_name: 'AGOSSOU Rachidatou', invoice_id: 'i2',
        invoice_number: 'FAC-2026-000002' },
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
    await userEvent.click(screen.getByRole('button', { name: 'Encaisser' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Les prix ont changé')
    expect(screen.getByLabelText('Montant remis (FCFA)')).toHaveValue('5000')
  })

  it('sans session ouverte : renvoie vers l’ouverture de session', async () => {
    loginAs(CAISSIER)
    service.getMyOpenSession.mockResolvedValue(null)
    renderAt('/caisse/facturer?patient=p1')
    expect(await screen.findByRole('link', { name: 'Ouvrir ma session' })).toHaveAttribute('href', '/caisse')
  })
})

describe('reçu', () => {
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
    } as unknown as Receipt
    service.getReceipt.mockResolvedValue(receipt)
    renderAt('/caisse/recu/i1?retour=/file-attente')
    expect(await screen.findByText('Reçu de paiement')).toBeInTheDocument()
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
