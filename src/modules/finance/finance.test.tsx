import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as cashService from '@/modules/cash/services/cashService'
import type { CatalogItem, Receipt, SessionPayment } from '@/modules/cash/types'
import { ROOM_TYPE_LABELS } from '@/modules/hospitalization/components/hospitalizationDisplay'
import * as financeService from './services/financeService'
import * as suppliesPricesService from './services/suppliesPricesService'
import * as visitTypesService from './services/visitTypesService'
import type { SupplyPrice } from './services/suppliesPricesService'
import type { Insurer, SessionSummary } from './types'

vi.mock('@/modules/treasury/services/treasuryService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/treasury/services/treasuryService')>()
  return { ...original, listSessionPayouts: vi.fn(async () => []), listCashPayments: vi.fn(async () => []), payOutCash: vi.fn() }
})
vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/cash/services/cashService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/cash/services/cashService')>()
  return { ...original, listSessionPayments: vi.fn(), getReceipt: vi.fn(), listStaysToCheck: vi.fn(async () => []), listCatalog: vi.fn() }
})
vi.mock('./services/financeService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/financeService')>()
  return {
    ...original,
    listSessions: vi.fn(),
    getSession: vi.fn(),
    validateSession: vi.fn(),
    forceCloseSession: vi.fn(),
    cancelInvoice: vi.fn(),
    listFullCatalog: vi.fn(),
    saveCatalogItem: vi.fn(),
    catalogItemHistory: vi.fn(),
    listServiceFamilies: vi.fn(async () => []),
    listServiceUses: vi.fn(async () => new Map()),
    saveServicePrices: vi.fn(),
    setServicesActive: vi.fn(),
    listInsurers: vi.fn(),
    saveInsurer: vi.fn(),
    insurerHistory: vi.fn(),
    insurerReceivables: vi.fn(),
    listRenewalAttestations: vi.fn(),
    withdrawAttestation: vi.fn(),
    getHospitalRates: vi.fn(),
    setEmergencyRate: vi.fn(),
    setRoomRate: vi.fn(),
    setCareRate: vi.fn(),
  }
})

vi.mock('./services/visitTypesService', () => ({ listVisitTypeSettings: vi.fn(), getVisitTypeCandidates: vi.fn(), saveVisitType: vi.fn() }))
vi.mock('./services/suppliesPricesService', () => ({ listSupplyPrices: vi.fn(), setSupplyPrice: vi.fn() }))

const auth = vi.mocked(authService)
const supplies = vi.mocked(suppliesPricesService)
const cash = vi.mocked(cashService)
const service = vi.mocked(financeService)

const DF: UserContext = {
  userId: 'u-df',
  displayName: 'Directeur Finances',
  roleLabels: ['Directeur financier'],
  facilityId: 'f1',
  facilityName: 'Clinique Sainte Léonie — Cotonou',
  permissions: ['patient.view', 'billing.view', 'billing.validate', 'billing.cancel', 'payment.view', 'payment.cancel',
                'cash.validate_session', 'report.view', 'billing.manage_prices'],
}
const COMPTABLE: UserContext = {
  ...DF,
  userId: 'u-compta',
  roleLabels: ['Comptable'],
  permissions: ['patient.view', 'billing.view', 'payment.view', 'cash.force_close'],
}
const CAISSIER: UserContext = {
  ...DF,
  userId: 'u-caisse',
  roleLabels: ['Caissier'],
  permissions: ['patient.view', 'billing.view', 'billing.create', 'payment.view', 'payment.create', 'cash.open_session'],
}

function session(over: Partial<SessionSummary>): SessionSummary {
  return {
    id: 's1', organization_id: 'o1', facility_id: 'f1', cash_register_id: 'r1', cashier_id: 'u-caisse', status: 'OPEN',
    opened_at: '2026-12-13T07:30:00Z', opening_float: 10000, closed_at: null, closed_by: null, expected_cash: null,
    counted_cash: null, cash_difference: null, closing_notes: null, validated_at: null, validated_by: null,
    validation_notes: null, created_at: '', created_by: null, updated_at: '', updated_by: null,
    cashier_name: 'Bénédicte Caisse', register_name: 'Caisse principale', closed_by_name: null, validated_by_name: null,
    ...over,
  }
}
const CLOSED = session({
  id: 's0', status: 'CLOSED', closed_at: '2026-12-12T18:00:00Z', closed_by: 'u-caisse', expected_cash: 19000,
  counted_cash: 18000, cash_difference: -1000, closed_by_name: 'Bénédicte Caisse',
})
const OPEN = session({})

const PAYMENTS: SessionPayment[] = [
  { id: 'y1', payment_number: 'PAY-2026-000004', amount: 5000, status: 'COMPLETED', paid_at: '2026-12-13T08:00:00Z',
    received_by: 'u-caisse', cancel_reason: null, cancelled_by_name: null, method_name: 'Espèces', method_type: 'CASH', patient_name: 'HOUNKPÈ Afi', invoice_id: 'i4',
    invoice_number: 'FAC-2026-000004', invoice_cancelled: false, refund_ordered: false },
  { id: 'y2', payment_number: 'PAY-2026-000005', amount: 3000, status: 'COMPLETED', paid_at: '2026-12-13T08:10:00Z',
    received_by: 'u-caisse', cancel_reason: null, cancelled_by_name: null, method_name: 'MTN Mobile Money', method_type: 'MOBILE_MONEY', patient_name: 'ADJOVI Paul',
    invoice_id: 'i5', invoice_number: 'FAC-2026-000005', invoice_cancelled: false, refund_ordered: false },
]

function item(id: string, code: string, name: string, price: number, active = true): CatalogItem {
  return { id, organization_id: 'o1', code, name, category: 'CONSULTATION', unit_price: price, insured_price: price, tax_rate: 0,
           is_active: active, family_code: null, price_to_set: false, created_at: '', created_by: null, updated_at: `2026-12-13T08:00:00.00000${id.length}Z`, updated_by: null }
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

/** Versements de la facture, tels que l'annulation les rend. */
function receiptOf(invoiceId: string): Receipt {
  return {
    payments: PAYMENTS.filter((p) => p.invoice_id === invoiceId).map((p) => ({ id: p.id, number: p.payment_number, methodName: p.method_name, reference: null, paidAt: p.paid_at,
      amount: p.amount, isAdvance: false, fullAmount: p.amount, isCash: p.method_type === 'CASH', sessionId: 's1', sessionOpen: true })),
  } as unknown as Receipt
}

beforeEach(() => {
  vi.clearAllMocks()
  cash.listSessionPayments.mockResolvedValue(PAYMENTS)
  cash.getReceipt.mockImplementation(async (id) => receiptOf(id))
})

describe('sessions de caisse', () => {
  it('range les sessions : à valider (avec l’écart), ouvertes', async () => {
    loginAs(DF)
    service.listSessions.mockResolvedValue([OPEN, CLOSED])
    renderAt('/finances')
    const toValidate = (await screen.findByRole('heading', { name: /Clôtures à valider/ })).closest('section')!
    expect(within(toValidate).getByText('Manque 1 000 FCFA')).toBeInTheDocument()
    expect(within(toValidate).getByRole('link', { name: /Contrôler la session/ })).toHaveAttribute('href', '/finances/sessions/s0')
    const open = screen.getByRole('heading', { name: 'Sessions ouvertes' }).closest('section')!
    expect(within(open).getByRole('link', { name: /Voir la session/ })).toHaveAttribute('href', '/finances/sessions/s1')
  })

  it('le caissier n’a pas accès au contrôle', async () => {
    loginAs(CAISSIER)
    renderAt('/finances')
    expect(await screen.findByRole('heading', { name: 'Accès non autorisé' })).toBeInTheDocument()
    expect(service.listSessions).not.toHaveBeenCalled()
  })
})

describe('contrôle d’une clôture', () => {
  it('exige un commentaire quand il y a un écart, puis valide', async () => {
    loginAs(DF)
    service.getSession.mockResolvedValue(CLOSED)
    service.validateSession.mockResolvedValue({ ...CLOSED, status: 'VALIDATED' })
    renderAt('/finances/sessions/s0')
    await userEvent.click(await screen.findByRole('button', { name: 'Valider la clôture' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('indiquez un commentaire')
    expect(service.validateSession).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('Commentaire (obligatoire)'), 'Erreur de monnaie')
    await userEvent.click(screen.getByRole('button', { name: 'Valider la clôture' }))
    await waitFor(() => expect(service.validateSession).toHaveBeenCalledWith('s0', 'Erreur de monnaie'))
    expect(await screen.findByText('Clôture validée.')).toBeInTheDocument()
  })

  it('un refus de la base reste affiché en haut de page', async () => {
    loginAs(DF)
    service.getSession.mockResolvedValue(session({ ...CLOSED, cash_difference: 0 }))
    service.validateSession.mockRejectedValue(
      new ServiceError('Seule une session clôturée et pas encore validée peut être validée.', '22023'))
    renderAt('/finances/sessions/s0')
    await userEvent.click(await screen.findByRole('button', { name: 'Valider la clôture' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('pas encore validée')
  })

  it('ne propose pas de valider une session qu’on a clôturée soi-même', async () => {
    loginAs(DF)
    service.getSession.mockResolvedValue({ ...CLOSED, closed_by: 'u-df' })
    renderAt('/finances/sessions/s0')
    expect(await screen.findByText(/Vous avez clôturé cette session vous-même/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Valider la clôture' })).not.toBeInTheDocument()
  })

  it('pas d’annulation dans une session clôturée', async () => {
    loginAs(DF)
    service.getSession.mockResolvedValue(CLOSED)
    renderAt('/finances/sessions/s0')
    await screen.findByText('HOUNKPÈ Afi')
    expect(screen.queryByRole('button', { name: /Annuler la facture/ })).not.toBeInTheDocument()
  })
})

describe('session ouverte', () => {
  it('annule une facture avec un motif', async () => {
    loginAs(DF)
    service.getSession.mockResolvedValue(OPEN)
    service.cancelInvoice.mockResolvedValue({} as never)
    renderAt('/finances/sessions/s1')
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler la facture FAC-2026-000004' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez le motif')
    await userEvent.type(screen.getByLabelText('Motif de l’annulation'), 'Facturé deux fois')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
    await waitFor(() => expect(service.cancelInvoice).toHaveBeenCalledWith('i4', 'Facturé deux fois'))
    expect(await screen.findByText(/FAC-2026-000004 annulée\. À rendre au patient : 5.000 FCFA en espèces, pris dans le tiroir de cette caisse/)).toBeInTheDocument()
  })

  it('mobile money : le remboursement se fait hors tiroir', async () => {
    loginAs(DF)
    service.getSession.mockResolvedValue(OPEN)
    service.cancelInvoice.mockResolvedValue({} as never)
    renderAt('/finances/sessions/s1')
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler la facture FAC-2026-000005' }))
    await userEvent.type(screen.getByLabelText('Motif de l’annulation'), 'Erreur')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
    expect(await screen.findByText(/annulée\. À rendre au patient : 3.000 FCFA par MTN Mobile Money \(hors tiroir\)/)).toBeInTheDocument()
  })

  it('forfait en plusieurs versements : tout ce qui est à rendre est annoncé', async () => {
    loginAs(DF)
    service.getSession.mockResolvedValue(OPEN)
    const one = receiptOf('i4')
    cash.getReceipt.mockResolvedValue({ ...one, payments: [...one.payments, { ...receiptOf('i5').payments[0], sessionId: 's2' }] })
    renderAt('/finances/sessions/s1')
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler la facture FAC-2026-000004' }))
    expect(await screen.findByText(/À rendre au patient \(8.000 FCFA\) : 5.000 FCFA en espèces.* ; 3.000 FCFA par MTN Mobile Money/)).toBeInTheDocument()
  })

  it('montre le refus de la base', async () => {
    loginAs(DF)
    service.getSession.mockResolvedValue(OPEN)
    service.cancelInvoice.mockRejectedValue(
      new ServiceError('La session de caisse de ce paiement est clôturée : l’annulation n’est plus possible.', '22023'))
    renderAt('/finances/sessions/s1')
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler la facture FAC-2026-000004' }))
    await userEvent.type(screen.getByLabelText('Motif de l’annulation'), 'Erreur')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('n’est plus possible')
  })

  it('n’offre pas d’annuler un encaissement fait par soi-même', async () => {
    loginAs(DF)
    service.getSession.mockResolvedValue(OPEN)
    cash.listSessionPayments.mockResolvedValue([{ ...PAYMENTS[0], received_by: 'u-df' }])
    renderAt('/finances/sessions/s1')
    expect(await screen.findByText('encaissé par vous')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Annuler la facture/ })).not.toBeInTheDocument()
  })

  it('le directeur financier ne clôture pas une caisse lui-même', async () => {
    loginAs(DF)
    service.getSession.mockResolvedValue(OPEN)
    renderAt('/finances/sessions/s1')
    expect(await screen.findByText(/c’est le comptable qui clôture sa session/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clôturer à la place du caissier' })).not.toBeInTheDocument()
  })

  it('le comptable voit les sessions mais ne valide pas et n’annule pas', async () => {
    loginAs(COMPTABLE)
    service.listSessions.mockResolvedValue([OPEN, CLOSED])
    renderAt('/finances')
    const toValidate = (await screen.findByRole('heading', { name: /en attente de validation/ })).closest('section')!
    expect(within(toValidate).getByRole('link', { name: /^Voir la session/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Catalogue des prix' })).not.toBeInTheDocument()
  })

  it('le comptable ne valide pas une clôture', async () => {
    loginAs(COMPTABLE)
    service.getSession.mockResolvedValue(CLOSED)
    renderAt('/finances/sessions/s0')
    await screen.findByText('HOUNKPÈ Afi')
    expect(screen.queryByRole('button', { name: 'Valider la clôture' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Annuler la facture/ })).not.toBeInTheDocument()
  })

  it('clôture à la place du caissier (comptable) : espèces attendues, écart, motif', async () => {
    loginAs(COMPTABLE)
    service.getSession.mockResolvedValue(OPEN)
    service.forceCloseSession.mockResolvedValue({ ...OPEN, status: 'CLOSED' })
    renderAt('/finances/sessions/s1')
    // Fond 10 000 + espèces 5 000 (le mobile money ne va pas dans le tiroir)
    const tile = (await screen.findByText('Espèces attendues (provisoire)')).parentElement!
    await waitFor(() => expect(tile).toHaveTextContent('15 000 FCFA'))
    await userEvent.click(screen.getByRole('button', { name: 'Clôturer à la place du caissier' }))
    await userEvent.type(screen.getByLabelText('Espèces comptées dans le tiroir (FCFA)'), '14 500')
    expect(screen.getByText('Manque 500 FCFA')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer la clôture' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez le motif')
    await userEvent.type(screen.getByLabelText('Motif (ex. caissier malade)'), 'Malade')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer la clôture' }))
    await waitFor(() => expect(service.forceCloseSession).toHaveBeenCalledWith('s1', 14500, 'Malade'))
  })
})

describe('détails', () => {
  it('un paiement annulé ne compte pas dans les espèces attendues, avec son motif', async () => {
    loginAs(DF)
    service.getSession.mockResolvedValue(OPEN)
    cash.listSessionPayments.mockResolvedValue([
      PAYMENTS[0],
      { ...PAYMENTS[0], id: 'y3', status: 'CANCELLED', amount: 2000, invoice_number: 'FAC-2026-000006', invoice_id: 'i6',
        cancel_reason: 'Doublon', cancelled_by_name: 'Paul Finances' },
    ])
    renderAt('/finances/sessions/s1')
    const tile = (await screen.findByText('Espèces attendues (provisoire)')).parentElement!
    await waitFor(() => expect(tile).toHaveTextContent('15 000 FCFA'))
    expect(screen.getByText('Annulé par Paul Finances : Doublon')).toBeInTheDocument()
    const totals = screen.getByRole('table', { name: 'Totaux par mode de paiement' })
    expect(within(totals).getByRole('row', { name: /Annulés \(non comptés\)/ })).toHaveTextContent('2 000 FCFA')
    expect(within(totals).getByRole('row', { name: /Total encaissé/ })).toHaveTextContent('5 000 FCFA')
  })

  it('sa propre session ouverte : pas de clôture forcée', async () => {
    loginAs(COMPTABLE)
    service.getSession.mockResolvedValue({ ...OPEN, cashier_id: 'u-compta' })
    renderAt('/finances/sessions/s1')
    expect(await screen.findByText(/C’est votre propre session/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clôturer à la place du caissier' })).not.toBeInTheDocument()
  })

  it('session sans encaissement', async () => {
    loginAs(DF)
    service.getSession.mockResolvedValue(OPEN)
    cash.listSessionPayments.mockResolvedValue([])
    renderAt('/finances/sessions/s1')
    expect(await screen.findByText('Aucun encaissement dans cette session.')).toBeInTheDocument()
  })

  it('une clôture faite par soi-même n’est pas comptée « à valider »', async () => {
    loginAs(DF)
    service.listSessions.mockResolvedValue([{ ...CLOSED, closed_by: 'u-df' }])
    renderAt('/finances')
    expect(await screen.findByText(/clôturée par vous/)).toBeInTheDocument()
    const heading = screen.getByRole('heading', { name: /Clôtures à valider/ })
    expect(heading).toHaveTextContent(/^Clôtures à valider\s*$/)
    expect(screen.getByRole('link', { name: /^Voir la session/ })).toBeInTheDocument()
  })

  it('un rôle qui ne gère que les prix arrive sur le catalogue', async () => {
    loginAs({ ...DF, permissions: ['billing.manage_prices'] })
    service.listFullCatalog.mockResolvedValue([])
    renderAt('/finances')
    expect(await screen.findByRole('button', { name: 'Ajouter un acte' })).toBeInTheDocument()
  })
})

describe('catalogue des prix', () => {
  it('modifie un prix en envoyant la version lue', async () => {
    loginAs(DF)
    const cons = item('c1', 'CO-GEN', 'Consultation générale', 5000)
    service.listFullCatalog.mockResolvedValue([cons, item('c22', 'OLD', 'Ancien acte', 100, false)])
    service.saveCatalogItem.mockResolvedValue({ ...cons, unit_price: 6000 })
    renderAt('/finances/catalogue')
    expect(await screen.findByText('désactivée')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Modifier Consultation générale' }))
    const price = screen.getByLabelText('Prix non assuré (FCFA)')
    await userEvent.clear(price)
    await userEvent.type(price, '6 000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCatalogItem).toHaveBeenCalledWith(expect.objectContaining({
      id: 'c1', code: 'CO-GEN', unitPrice: 6000, taxRate: 0, isActive: true, expectedUpdatedAt: cons.updated_at,
    })))
    expect(await screen.findByText('« Consultation générale » enregistré.')).toBeInTheDocument()
  })

  it('ajoute un acte et montre un code déjà pris', async () => {
    loginAs(DF)
    service.listFullCatalog.mockResolvedValue([])
    service.saveCatalogItem.mockRejectedValue(new ServiceError('Le code ECG est déjà utilisé.', '22023'))
    renderAt('/finances/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un acte' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez le code')
    await userEvent.type(screen.getByLabelText('Code'), 'ecg')
    expect(screen.getByLabelText('Code')).toHaveValue('ECG')
    await userEvent.type(screen.getByLabelText('Libellé'), 'Électrocardiogramme')
    await userEvent.type(screen.getByLabelText('Prix non assuré (FCFA)'), '8000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCatalogItem).toHaveBeenCalledWith(expect.objectContaining({
      id: undefined, code: 'ECG', unitPrice: 8000, expectedUpdatedAt: undefined,
    })))
    expect(await screen.findByRole('alert')).toHaveTextContent('Le code ECG est déjà utilisé.')
  })

  it('modifié par quelqu’un d’autre : garde la saisie, montre la version à jour, puis réessaie', async () => {
    loginAs(DF)
    const cons = item('c1', 'CO-GEN', 'Consultation générale', 5000)
    const newer = { ...cons, unit_price: 5500, updated_at: '2026-12-13T09:00:00.000001Z' }
    service.listFullCatalog.mockResolvedValueOnce([cons]).mockResolvedValue([newer])
    service.saveCatalogItem
      .mockRejectedValueOnce(new ServiceError('Cet acte a été modifié entre-temps.', '40001'))
      .mockResolvedValueOnce({ ...newer, unit_price: 6000 })
    renderAt('/finances/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier Consultation générale' }))
    const price = screen.getByLabelText('Prix non assuré (FCFA)')
    await userEvent.clear(price)
    await userEvent.type(price, '6000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText(/modifié par quelqu’un d’autre \(prix actuels : non assuré 5 500 FCFA/)).toBeInTheDocument()
    expect(screen.getByLabelText('Prix non assuré (FCFA)')).toHaveValue('6000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCatalogItem).toHaveBeenLastCalledWith(expect.objectContaining({
      unitPrice: 6000, expectedUpdatedAt: newer.updated_at,
    })))
  })

  it('accepte un taux avec virgule et refuse un taux invalide', async () => {
    loginAs(DF)
    const cons = item('c1', 'CO-GEN', 'Consultation générale', 5000)
    service.listFullCatalog.mockResolvedValue([cons])
    service.saveCatalogItem.mockResolvedValue({ ...cons, tax_rate: 18.5 })
    renderAt('/finances/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier Consultation générale' }))
    const rate = screen.getByLabelText('Taxe (%)')
    await userEvent.clear(rate)
    await userEvent.type(rate, '180')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('taux de taxe')
    await userEvent.clear(rate)
    await userEvent.type(rate, '18,5')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCatalogItem).toHaveBeenCalledWith(expect.objectContaining({
      taxRate: 18.5, isActive: true,
    })))
  })
})

describe('catalogue : tarif assuré et historique', () => {
  it('enregistre les deux prix ; prix assuré vide = même prix', async () => {
    loginAs(DF)
    const cons = item('c1', 'CO-GEN', 'Consultation générale', 5000)
    service.listFullCatalog.mockResolvedValue([{ ...cons, insured_price: 4000 }])
    service.saveCatalogItem.mockResolvedValue(cons)
    renderAt('/finances/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier Consultation générale' }))
    const insured = screen.getByLabelText('Prix assuré (FCFA)')
    expect(insured).toHaveValue('4000')
    await userEvent.clear(insured)
    await userEvent.type(insured, '4 500')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCatalogItem).toHaveBeenCalledWith(expect.objectContaining({ unitPrice: 5000, insuredPrice: 4500 })))
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier Consultation générale' }))
    await userEvent.clear(screen.getByLabelText('Prix assuré (FCFA)'))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCatalogItem).toHaveBeenLastCalledWith(expect.objectContaining({ unitPrice: 5000, insuredPrice: 5000 })))
  })

  it('montre qui a changé un prix, quand, avant et après', async () => {
    loginAs(DF)
    service.listFullCatalog.mockResolvedValue([item('c1', 'CO-GEN', 'Consultation générale', 5000)])
    service.catalogItemHistory.mockResolvedValue([
      { occurred_at: '2026-12-16T09:15:00Z', action: 'UPDATE', user_name: 'Directeur Finances', changed_fields: ['insured_price'],
        old_values: { insured_price: 5000 }, new_values: { insured_price: 4000 } },
    ])
    renderAt('/finances/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: 'Historique de Consultation générale' }))
    const box = await screen.findByRole('region', { name: 'Historique des prix : Consultation générale' })
    expect(await within(box).findByText(/Prix assuré : 5\u202f?\s?000 FCFA → 4\u202f?\s?000 FCFA/)).toBeInTheDocument()
    expect(within(box).getByText('Directeur Finances')).toBeInTheDocument()
    expect(service.catalogItemHistory).toHaveBeenCalledWith('c1')
  })
})

describe('catalogue : catégories, prix en lot, désactivation', () => {
  const FAMILIES = [
    { code: '01-03', name: 'Pédiatrie', group_code: '01', group_name: 'Consultations' },
    { code: '07-02', name: 'Échographie', group_code: '07', group_name: 'Imagerie' },
  ]
  const PED = { ...item('p1', 'CO-PED', 'Consultation pédiatrique', 0), family_code: '01-03', price_to_set: true }
  const VAC = { ...item('p2', 'CO-VAC', 'Conseil vaccinal', 3000), family_code: '01-03' }
  const PEL = { ...item('e1', 'EC-PEL', 'Échographie pelvienne', 15000), family_code: '07-02', category: 'IMAGING' }
  const CHIEF: UserContext = { ...DF, userId: 'u-chef', roleLabels: ['Médecin-chef'], permissions: ['billing.toggle_services'] }

  beforeEach(() => {
    service.listServiceFamilies.mockResolvedValue(FAMILIES)
    service.listFullCatalog.mockResolvedValue([PED, VAC, PEL])
    service.listServiceUses.mockResolvedValue(new Map([['p1', 'types de venue de l’accueil']]))
  })

  it('range par catégorie et par famille, repliées, et trouve sans les accents', async () => {
    loginAs(DF)
    renderAt('/finances/catalogue')
    const group = await screen.findByRole('button', { name: /^Consultations 2 prestations · 1 prix à fixer/ })
    expect(screen.queryByText('CO-PED')).not.toBeInTheDocument()
    await userEvent.click(group)
    const family = screen.getByRole('region', { name: 'Pédiatrie' })
    expect(within(family).getByText('CO-PED')).toBeInTheDocument()
    expect(within(family).getByText('prix à fixer')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Rechercher une prestation'), 'echographie pel')
    expect(await screen.findByText('1 prestation trouvée.')).toBeInTheDocument()
    expect(screen.getByText('EC-PEL')).toBeInTheDocument()
    expect(screen.queryByText('CO-PED')).not.toBeInTheDocument()
  })

  it('saisit les prix d’une famille : seules les lignes remplies partent, assuré vide = même prix', async () => {
    loginAs(DF)
    service.saveServicePrices.mockResolvedValue(1)
    renderAt('/finances/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: /^Consultations/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Saisir les prix de Pédiatrie' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer les prix' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Aucun prix n’a changé.')
    await userEvent.type(screen.getByLabelText('Prix assuré de Consultation pédiatrique'), '4000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer les prix' }))
    expect(screen.getByRole('alert')).toHaveTextContent('le prix non assuré est obligatoire')
    await userEvent.clear(screen.getByLabelText('Prix assuré de Consultation pédiatrique'))
    await userEvent.type(screen.getByLabelText('Prix non assuré de Consultation pédiatrique'), '5 000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer les prix' }))
    await waitFor(() => expect(service.saveServicePrices).toHaveBeenCalledWith([
      { id: 'p1', unitPrice: 5000, insuredPrice: 5000, expectedUpdatedAt: PED.updated_at },
    ]))
    expect(await screen.findByText('1 prix enregistré dans « Pédiatrie ».')).toBeInTheDocument()
  })

  it('prix changé entre-temps : garde la saisie, montre la nouvelle valeur et réessaie avec sa version', async () => {
    loginAs(DF)
    const newer = { ...VAC, unit_price: 3500, insured_price: 3500, updated_at: '2026-12-13T09:00:00.000001Z' }
    service.listFullCatalog.mockResolvedValueOnce([PED, VAC, PEL]).mockResolvedValue([PED, newer, PEL])
    service.saveServicePrices.mockRejectedValueOnce(new ServiceError('La prestation « Conseil vaccinal » a été modifiée entre-temps.', '40001')).mockResolvedValue(1)
    renderAt('/finances/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: /^Consultations/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Saisir les prix de Pédiatrie' }))
    const price = screen.getByLabelText('Prix non assuré de Conseil vaccinal')
    await userEvent.clear(price)
    await userEvent.type(price, '4000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer les prix' }))
    expect(await screen.findByText(/Modifiée entre-temps : 3\s500 FCFA/)).toBeInTheDocument()
    expect(price).toHaveValue('4000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer les prix' }))
    await waitFor(() => expect(service.saveServicePrices).toHaveBeenLastCalledWith([
      { id: 'p2', unitPrice: 4000, insuredPrice: 3500, expectedUpdatedAt: newer.updated_at },
    ]))
    expect(service.saveServicePrices.mock.calls[0][0]).toEqual([{ id: 'p2', unitPrice: 4000, insuredPrice: 3000, expectedUpdatedAt: VAC.updated_at }])
  })

  it('le catalogue relu pendant une modification ne cache pas le changement de prix d’un autre', async () => {
    loginAs(DF)
    const newer = { ...VAC, unit_price: 6000, insured_price: 6000, updated_at: '2026-12-13T09:00:00.000001Z' }
    service.listFullCatalog.mockResolvedValueOnce([PED, VAC, PEL]).mockResolvedValue([PED, newer, PEL])
    service.saveServicePrices.mockResolvedValue(1)
    service.saveCatalogItem.mockRejectedValueOnce(new ServiceError('Cet acte a été modifié entre-temps.', '40001')).mockResolvedValue(newer)
    renderAt('/finances/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: /^Consultations/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Modifier Conseil vaccinal' }))
    await userEvent.type(screen.getByLabelText('Libellé'), ' annuel')
    // Un enregistrement ailleurs dans la page relit la liste.
    await userEvent.click(screen.getByRole('button', { name: 'Saisir les prix de Pédiatrie' }))
    await userEvent.type(screen.getByLabelText('Prix non assuré de Consultation pédiatrique'), '5000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer les prix' }))
    await screen.findByText(/1 prix enregistré/)
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCatalogItem).toHaveBeenCalledWith(expect.objectContaining({ unitPrice: 3000, expectedUpdatedAt: VAC.updated_at })))
    expect(await screen.findByText(/modifié par quelqu’un d’autre/)).toBeInTheDocument()
    expect(screen.getByLabelText('Prix non assuré (FCFA)')).toHaveValue('6000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCatalogItem).toHaveBeenLastCalledWith(expect.objectContaining({
      name: 'Conseil vaccinal annuel', unitPrice: 6000, insuredPrice: 6000, expectedUpdatedAt: newer.updated_at,
    })))
  })

  it('ne perd pas des prix commencés en ouvrant une autre famille', async () => {
    loginAs(DF)
    renderAt('/finances/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: /^Consultations/ }))
    await userEvent.click(screen.getByRole('button', { name: /^Imagerie/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Saisir les prix de Pédiatrie' }))
    await userEvent.type(screen.getByLabelText('Prix non assuré de Consultation pédiatrique'), '5000')
    await userEvent.click(screen.getByRole('button', { name: 'Saisir les prix de Échographie' }))
    expect(await screen.findByText(/Des prix sont en cours de saisie dans « Pédiatrie »/)).toBeInTheDocument()
    expect(screen.getByLabelText('Prix non assuré de Consultation pédiatrique')).toHaveValue('5000')
  })

  it('famille en partie désactivée : tout activer et tout désactiver, chacun pour ce qui change', async () => {
    loginAs({ ...DF, permissions: [...DF.permissions, 'billing.toggle_services'] })
    service.listFullCatalog.mockResolvedValue([{ ...PED, is_active: false }, VAC, PEL])
    service.setServicesActive.mockRejectedValue(new ServiceError('Refus de la base.', '42501'))
    renderAt('/finances/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: /^Consultations/ }))
    expect(screen.getByRole('button', { name: 'Désactiver la famille Pédiatrie' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Activer la famille Pédiatrie' }))
    const box = await screen.findByRole('dialog')
    await userEvent.click(within(box).getByRole('button', { name: 'Activer' }))
    await waitFor(() => expect(service.setServicesActive).toHaveBeenCalledWith(['p1'], true))
    expect(await within(box).findByRole('alert')).toHaveTextContent('Refus de la base.')
  })

  it('modifie une prestation sans fixer son prix', async () => {
    loginAs(DF)
    service.saveCatalogItem.mockResolvedValue(PED)
    renderAt('/finances/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: /^Consultations/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Modifier Consultation pédiatrique' }))
    expect(screen.getByLabelText('Famille')).toHaveValue('01-03')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCatalogItem).toHaveBeenCalledWith(expect.objectContaining({
      id: 'p1', unitPrice: null, insuredPrice: null, familyCode: '01-03',
    })))
    expect(await screen.findByText(/Son prix reste à fixer/)).toBeInTheDocument()
  })

  it('le médecin-chef désactive une prestation après avertissement, sans voir les prix', async () => {
    loginAs(CHIEF)
    service.setServicesActive.mockResolvedValue(1)
    renderAt('/finances')
    await userEvent.click(await screen.findByRole('button', { name: /^Consultations/ }))
    expect(screen.queryByText(/FCFA/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Saisir les prix|Modifier|Ajouter un acte|Historique/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Désactiver Consultation pédiatrique' }))
    const box = await screen.findByRole('dialog')
    expect(await within(box).findByText(/types de venue de l’accueil/)).toBeInTheDocument()
    expect(service.setServicesActive).not.toHaveBeenCalled()
    await userEvent.click(within(box).getByRole('button', { name: 'Désactiver' }))
    await waitFor(() => expect(service.setServicesActive).toHaveBeenCalledWith(['p1'], false))
    expect(await screen.findByText('« Consultation pédiatrique » est désactivée.')).toBeInTheDocument()
  })

  it('désactive toute une catégorie', async () => {
    loginAs({ ...DF, permissions: [...DF.permissions, 'billing.toggle_services'] })
    service.setServicesActive.mockResolvedValue(2)
    renderAt('/finances/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: 'Désactiver la catégorie Consultations' }))
    const box = await screen.findByRole('dialog', { name: 'Désactiver 2 prestations' })
    await waitFor(() => expect(within(box).getByRole('button', { name: 'Désactiver' })).toBeEnabled())
    await userEvent.click(within(box).getByRole('button', { name: 'Désactiver' }))
    await waitFor(() => expect(service.setServicesActive).toHaveBeenCalledWith(['p1', 'p2'], false))
  })

  it('le comptable fixe les prix mais ne désactive pas', async () => {
    loginAs({ ...COMPTABLE, permissions: ['billing.manage_prices'] })
    renderAt('/finances/catalogue')
    await userEvent.click(await screen.findByRole('button', { name: /^Consultations/ }))
    expect(screen.getByRole('button', { name: 'Modifier Conseil vaccinal' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /ésactiver/ })).not.toBeInTheDocument()
  })
})

describe('assureurs', () => {
  const MANAGER: UserContext = { ...DF, permissions: [...DF.permissions, 'insurance.manage'] }
  const ASD: Insurer = {
    id: 'a1', code: 'ASD', name: 'Assurance Santé Démo', correspondent_name: 'Dr KOUDOU', correspondent_phone: '+229 01 00 00 00',
    correspondent_email: null, address: 'Cotonou', phone: null, email: null, is_active: true, updated_at: '2026-12-16T08:00:00Z',
    rates: { CONSULTATION: 80, LABORATORY: 70.5 },
  }

  beforeEach(() => {
    service.insurerReceivables.mockResolvedValue([])
    service.listRenewalAttestations.mockResolvedValue([])
  })

  it('dérogations sur attestation : liste et retrait avec motif', async () => {
    loginAs(MANAGER)
    service.listInsurers.mockResolvedValue([ASD])
    const att = {
      id: 'att1', status: 'ACTIVE' as const, reference: 'ATT-77', attested_on: '2026-12-20', grace_until: '2027-01-23',
      patient_id: 'p1', patient_name: 'HOUNSOU Aïcha', patient_number: 'PAT-000001', insurer_code: 'ASD', card_number: 'ASD-000123',
      card_valid_to: '2026-12-24', recorded_at: '2026-12-27T09:00:00Z', recorded_by_name: 'Accueil Démo', withdrawn_at: null,
      withdrawn_by_name: null, withdraw_reason: null, invoice_count: 1, insurer_amount: 4800,
    }
    service.listRenewalAttestations.mockResolvedValueOnce([att]).mockResolvedValue([])
    service.withdrawAttestation.mockResolvedValue()
    renderAt('/finances/assureurs')
    expect(await screen.findByText(/Tarif assuré jusqu’au/)).toHaveTextContent('23/01/2027')
    expect(screen.getByText(/1 facture sous dérogation, part assureur/)).toHaveTextContent(/4\s800/)
    await userEvent.click(screen.getByRole('button', { name: 'Retirer la dérogation de HOUNSOU Aïcha' }))
    await userEvent.click(screen.getByRole('button', { name: 'Retirer la dérogation' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez le motif')
    expect(service.withdrawAttestation).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('Motif du retrait *'), 'Attestation non confirmée par l’assureur')
    await userEvent.click(screen.getByRole('button', { name: 'Retirer la dérogation' }))
    await waitFor(() => expect(service.withdrawAttestation).toHaveBeenCalledWith('att1', 'Attestation non confirmée par l’assureur'))
    expect(await screen.findByText('Dérogation de HOUNSOU Aïcha retirée.')).toBeInTheDocument()
    expect(await screen.findByText('Aucune dérogation en cours.')).toBeInTheDocument()
  })

  it('un rôle qui ne gère que les assureurs arrive sur la liste des assureurs', async () => {
    loginAs({ ...DF, permissions: ['insurance.manage'] })
    service.listInsurers.mockResolvedValue([ASD])
    renderAt('/finances')
    expect(await screen.findByText(/Taux habituels : Consultation 80 % · Laboratoire 70,5 %/)).toBeInTheDocument()
  })

  it('ajoute un assureur avec ses taux habituels', async () => {
    loginAs(MANAGER)
    service.listInsurers.mockResolvedValue([])
    service.saveInsurer.mockResolvedValue()
    renderAt('/finances/assureurs')
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un assureur' }))
    await userEvent.type(screen.getByLabelText('Code / sigle'), 'nsia')
    await userEvent.type(screen.getByLabelText('Nom complet'), 'NSIA Assurances')
    await userEvent.type(screen.getByLabelText('Consultation'), '150')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('entre 0 et 100')
    await userEvent.clear(screen.getByLabelText('Consultation'))
    await userEvent.type(screen.getByLabelText('Consultation'), '80')
    await userEvent.type(screen.getByLabelText('Laboratoire'), '70,5')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveInsurer).toHaveBeenCalledWith(expect.objectContaining({
      id: undefined, name: 'NSIA Assurances', isActive: true, rates: { CONSULTATION: 80, LABORATORY: 70.5 }, expectedUpdatedAt: undefined,
    })))
    expect(await screen.findByText('« NSIA Assurances » ajouté à la liste des assureurs.')).toBeInTheDocument()
  })

  it('modifie un assureur en envoyant la version lue et montre un conflit', async () => {
    loginAs(MANAGER)
    const newer = { ...ASD, phone: '+229 21 00 00 00', updated_at: '2026-12-16T09:30:00Z' }
    service.listInsurers.mockResolvedValueOnce([ASD]).mockResolvedValue([newer])
    service.saveInsurer.mockRejectedValueOnce(new ServiceError('Modifié entre-temps.', '40001')).mockResolvedValueOnce()
    renderAt('/finances/assureurs')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier Assurance Santé Démo' }))
    expect(screen.getByLabelText('Consultation')).toHaveValue('80')
    await userEvent.click(screen.getByLabelText(/Assureur actif/))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveInsurer).toHaveBeenCalledWith(expect.objectContaining({
      id: 'a1', isActive: false, rates: { CONSULTATION: 80, LABORATORY: 70.5 }, expectedUpdatedAt: ASD.updated_at,
    })))
    expect(await screen.findByRole('alert')).toHaveTextContent('modifié par quelqu’un d’autre')
    // La saisie est gardée et le nouvel envoi porte la version à jour.
    expect(screen.getByLabelText(/Assureur actif/)).not.toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveInsurer).toHaveBeenLastCalledWith(expect.objectContaining({
      id: 'a1', isActive: false, expectedUpdatedAt: newer.updated_at,
    })))
  })

  it('historique d’un assureur, y compris ses taux', async () => {
    loginAs(MANAGER)
    service.listInsurers.mockResolvedValue([ASD])
    service.insurerHistory.mockResolvedValue([
      { occurred_at: '2026-12-16T10:00:00Z', table_name: 'insurer_default_rates', action: 'UPDATE', user_name: 'Comptable Démo',
        changed_fields: ['coverage_rate'], old_values: { category: 'CONSULTATION', coverage_rate: 70 }, new_values: { category: 'CONSULTATION', coverage_rate: 80 } },
      { occurred_at: '2026-12-16T09:00:00Z', table_name: 'insurers', action: 'UPDATE', user_name: 'Comptable Démo',
        changed_fields: ['phone'], old_values: { phone: null }, new_values: { phone: '+229 21 00 00 00' } },
    ])
    renderAt('/finances/assureurs')
    await userEvent.click(await screen.findByRole('button', { name: 'Historique de Assurance Santé Démo' }))
    expect(await screen.findByText('Taux Consultation : 70 % → 80 %')).toBeInTheDocument()
    expect(screen.getByText('Téléphone : (vide) → +229 21 00 00 00')).toBeInTheDocument()
  })

  it('montants dus par assureur sur une période', async () => {
    loginAs(MANAGER)
    service.listInsurers.mockResolvedValue([ASD])
    service.insurerReceivables.mockResolvedValue([
      { insurer_id: 'a1', insurer_code: 'ASD', insurer_name: 'Assurance Santé Démo', invoice_count: 3,
        total_amount: 15000, insurer_amount: 12000, patient_amount: 3000, settled_amount: 5000, remaining_amount: 7000 },
    ])
    renderAt('/finances/assureurs')
    const section = (await screen.findByRole('heading', { name: 'Montants dus par les assureurs' })).closest('section')!
    expect(await within(section).findByText('Total dû')).toBeInTheDocument()
    expect(within(section).getAllByText(/^7\s000 FCFA/)).toHaveLength(2)
    await userEvent.type(within(section).getByLabelText('Du'), '2026-12-01')
    await waitFor(() => expect(service.insurerReceivables).toHaveBeenLastCalledWith('2026-12-01', ''))
    await userEvent.type(within(section).getByLabelText('Au'), '2026-11-01')
    expect(await within(section).findByRole('alert')).toHaveTextContent('doit précéder')
  })
})

describe('prix de l’hospitalisation', () => {
  const NIGHT = { ...item('n1', 'NUIT-COM', 'Nuit en salle commune', 5000), category: 'HOSPITALIZATION' }
  const NIGHT_VIP = { ...item('n2', 'HO-VIP', 'Nuit VIP', 40000), category: 'HOSPITALIZATION' }
  const DRESSING = { ...item('n3', 'PANS', 'Pansement simple', 1500), category: 'NURSING' }

  it('choisit l’acte d’un soin sans prix, parmi les soins seulement', async () => {
    loginAs(DF)
    service.listFullCatalog.mockResolvedValue([item('c1', 'CONS', 'Consultation', 5000), NIGHT, NIGHT_VIP, DRESSING])
    service.getHospitalRates.mockResolvedValue({ rooms: { WARD: 'n1' }, cares: {} })
    service.setCareRate.mockResolvedValue()
    renderAt('/finances/hospitalisation')
    const dressing = await screen.findByLabelText('Pansement')
    expect(within(dressing).queryByRole('option', { name: /Consultation|Nuit/ })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Salle commune')).toHaveValue('n1')
    // Un acte déjà pris par une catégorie n'est pas proposé pour une autre.
    expect(within(screen.getByLabelText(ROOM_TYPE_LABELS.VIP)).queryByRole('option', { name: /salle commune/ })).not.toBeInTheDocument()
    await userEvent.selectOptions(dressing, 'n3')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : Pansement' }))
    await waitFor(() => expect(service.setCareRate).toHaveBeenCalledWith('DRESSING', 'n3'))
  })

  it('choisit l’acte de la consultation d’urgence, parmi les consultations', async () => {
    loginAs(DF)
    service.listFullCatalog.mockResolvedValue([{ ...item('c1', 'CONS', 'Consultation', 5000), category: 'CONSULTATION' }, NIGHT, DRESSING])
    service.getHospitalRates.mockResolvedValue({ rooms: {}, cares: {} })
    service.setEmergencyRate.mockResolvedValue()
    renderAt('/finances/hospitalisation')
    const field = await screen.findByLabelText('Consultation d’urgence')
    expect(within(field).queryByRole('option', { name: /Nuit|Pansement/ })).not.toBeInTheDocument()
    await userEvent.selectOptions(field, 'c1')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer : Consultation d’urgence' }))
    await waitFor(() => expect(service.setEmergencyRate).toHaveBeenCalledWith('c1'))
  })

  it('le comptable sans droit sur les prix n’y a pas accès', async () => {
    loginAs(COMPTABLE)
    renderAt('/finances/hospitalisation')
    expect(await screen.findByText(/prix de l’hospitalisation/)).toBeInTheDocument()
    expect(service.getHospitalRates).not.toHaveBeenCalled()
  })
})

describe('prix des articles de soins (registre n°102)', () => {
  const GLOVES: SupplyPrice = { product_id: 'pr1', code: 'GANT-EX', name: 'Gants d’examen', category: 'CONSUMABLE',
    dispensing_unit: 'paire', status: 'ACTIVE', service_id: null, service_code: null, unit_price: null, insured_price: null,
    price_updated_at: null }
  const CATHETER: SupplyPrice = { ...GLOVES, product_id: 'pr2', code: 'CATH-22', name: 'Cathéter 22G', dispensing_unit: null,
    service_id: 'sv2', service_code: 'ART-CATH-22', unit_price: 500, insured_price: 400, price_updated_at: '2026-12-27T10:00:00Z' }

  it('le DF fixe le prix d’un article sans prix ; l’onglet est dans les Finances', async () => {
    loginAs(DF)
    supplies.listSupplyPrices.mockResolvedValue([GLOVES, CATHETER])
    supplies.setSupplyPrice.mockResolvedValue()
    renderAt('/finances/articles')
    expect(await screen.findByText('1 produit actif sans prix.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Articles de soins' })).toHaveAttribute('href', '/finances/articles')
    const row = screen.getByRole('form', { name: 'Prix : Gants d’examen' })
    expect(within(row).getByText('Pas de prix : non facturé')).toBeInTheDocument()
    await userEvent.type(within(row).getByLabelText('Non assuré (par paire)'), '150')
    await userEvent.click(within(row).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(supplies.setSupplyPrice.mock.calls[0]?.[0]).toEqual(
      { productId: 'pr1', unitPrice: 150, insuredPrice: null, expectedUpdatedAt: null }))
  })

  it('modifie un prix en envoyant la version lue ; un montant invalide est refusé', async () => {
    loginAs(DF)
    supplies.listSupplyPrices.mockResolvedValue([CATHETER])
    supplies.setSupplyPrice.mockResolvedValue()
    renderAt('/finances/articles')
    const row = await screen.findByRole('form', { name: 'Prix : Cathéter 22G' })
    expect(within(row).getByText(/500\sFCFA · assuré 400\sFCFA/)).toBeInTheDocument()
    const unit = within(row).getByLabelText('Non assuré')
    await userEvent.clear(unit)
    await userEvent.type(unit, '5,5')
    await userEvent.click(within(row).getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Prix non assuré : un montant entier en FCFA.')
    expect(supplies.setSupplyPrice).not.toHaveBeenCalled()
    await userEvent.clear(unit)
    await userEvent.type(unit, '600')
    await userEvent.click(within(row).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(supplies.setSupplyPrice.mock.calls[0]?.[0]).toEqual(
      { productId: 'pr2', unitPrice: 600, insuredPrice: 400, expectedUpdatedAt: '2026-12-27T10:00:00Z' }))
  })

  it('le comptable sans droit sur les prix n’y a pas accès', async () => {
    loginAs(COMPTABLE)
    renderAt('/finances/articles')
    expect(await screen.findByText(/prix des articles de soins/)).toBeInTheDocument()
    expect(supplies.listSupplyPrices).not.toHaveBeenCalled()
  })
})

describe('types de venue', () => {
  const visitTypes = vi.mocked(visitTypesService)
  beforeEach(() => {
    cash.listCatalog.mockResolvedValue([
      item('c1', 'CO-GEN', 'Consultation générale', 5000),
      item('c2', 'CO-PED', 'Consultation pédiatrique', 8000),
      { ...item('c3', 'NFS', 'Numération', 4000), category: 'LAB' },
    ])
    visitTypes.listVisitTypeSettings.mockResolvedValue([{
      id: 'v1', name: 'Consultation générale', kind: 'CONSULTATION', service_catalog_id: 'c1', display_order: 10, is_active: true,
      updated_at: '2026-12-28T08:00:00Z', service: { name: 'Consultation générale', unit_price: 5000, is_active: true },
      roleIds: ['r1'], practitionerIds: [],
    }])
    visitTypes.getVisitTypeCandidates.mockResolvedValue({
      roles: [{ id: 'r1', name: 'Médecin généraliste' }, { id: 'r2', name: 'Sage-femme' }], practitioners: [{ id: 'd1', name: 'Dr Mensah' }],
    })
    visitTypes.saveVisitType.mockResolvedValue()
  })

  it('ajoute un type avec son acte et ses praticiens', async () => {
    loginAs(DF)
    renderAt('/finances/types-de-venue')
    expect(await screen.findByRole('cell', { name: 'Médecin généraliste' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un type' }))
    await userEvent.type(screen.getByLabelText('Nom vu par l’accueil'), 'Pédiatrie')
    // Un examen de laboratoire n'est pas une consultation.
    expect(screen.queryByRole('option', { name: /Numération/ })).not.toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Acte facturé à la caisse'), 'c2')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Cochez au moins un métier ou un praticien')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Dr Mensah' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('« Pédiatrie » enregistré.')).toBeInTheDocument()
    expect(visitTypes.saveVisitType.mock.calls[0][0]).toEqual({
      id: null, name: 'Pédiatrie', kind: 'CONSULTATION', serviceId: 'c2', displayOrder: 20, isActive: true,
      roleIds: [], practitionerIds: ['d1'], expectedUpdatedAt: undefined,
    })
  })

  it('retire un type de la liste de l’accueil', async () => {
    loginAs(DF)
    renderAt('/finances/types-de-venue')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier Consultation générale' }))
    await userEvent.click(screen.getByRole('checkbox', { name: /Proposé à l’accueil/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(visitTypes.saveVisitType).toHaveBeenCalled())
    expect(visitTypes.saveVisitType.mock.calls[0][0]).toMatchObject({ id: 'v1', isActive: false, roleIds: ['r1'], expectedUpdatedAt: '2026-12-28T08:00:00Z' })
  })
})
