import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as cashService from '@/modules/cash/services/cashService'
import type { CatalogItem, SessionPayment } from '@/modules/cash/types'
import * as financeService from './services/financeService'
import type { SessionSummary } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('@/modules/cash/services/cashService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/modules/cash/services/cashService')>()
  return { ...original, listSessionPayments: vi.fn() }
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
  }
})

const auth = vi.mocked(authService)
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
    received_by: 'u-caisse', method_name: 'Espèces', method_type: 'CASH', patient_name: 'HOUNKPÈ Afi', invoice_id: 'i4',
    invoice_number: 'FAC-2026-000004' },
  { id: 'y2', payment_number: 'PAY-2026-000005', amount: 3000, status: 'COMPLETED', paid_at: '2026-12-13T08:10:00Z',
    received_by: 'u-caisse', method_name: 'MTN Mobile Money', method_type: 'MOBILE_MONEY', patient_name: 'ADJOVI Paul',
    invoice_id: 'i5', invoice_number: 'FAC-2026-000005' },
]

function item(id: string, code: string, name: string, price: number, active = true): CatalogItem {
  return { id, organization_id: 'o1', code, name, category: 'CONSULTATION', unit_price: price, tax_rate: 0,
           is_active: active, created_at: '', created_by: null, updated_at: `2026-12-13T08:00:00.00000${id.length}Z`, updated_by: null }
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
  vi.clearAllMocks()
  cash.listSessionPayments.mockResolvedValue(PAYMENTS)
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
    expect(await screen.findByText(/FAC-2026-000004 annulée\. Rendez 5 000 FCFA au patient\./)).toBeInTheDocument()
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

  it('clôture à la place du caissier : espèces attendues, écart, motif', async () => {
    loginAs(DF)
    service.getSession.mockResolvedValue(OPEN)
    service.forceCloseSession.mockResolvedValue({ ...OPEN, status: 'CLOSED' })
    renderAt('/finances/sessions/s1')
    // Fond 10 000 + espèces 5 000 (le mobile money ne va pas dans le tiroir)
    expect(await screen.findByText('15 000 FCFA')).toBeInTheDocument()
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

describe('catalogue des prix', () => {
  it('modifie un prix en envoyant la version lue', async () => {
    loginAs(DF)
    const cons = item('c1', 'CONS-GEN', 'Consultation générale', 5000)
    service.listFullCatalog.mockResolvedValue([cons, item('c22', 'OLD', 'Ancien acte', 100, false)])
    service.saveCatalogItem.mockResolvedValue({ ...cons, unit_price: 6000 })
    renderAt('/finances/catalogue')
    expect(await screen.findByText('retiré')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Modifier Consultation générale' }))
    const price = screen.getByLabelText('Prix (FCFA)')
    await userEvent.clear(price)
    await userEvent.type(price, '6 000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCatalogItem).toHaveBeenCalledWith(expect.objectContaining({
      id: 'c1', code: 'CONS-GEN', unitPrice: 6000, taxRate: 0, isActive: true, expectedUpdatedAt: cons.updated_at,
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
    await userEvent.type(screen.getByLabelText('Prix (FCFA)'), '8000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.saveCatalogItem).toHaveBeenCalledWith(expect.objectContaining({
      id: undefined, code: 'ECG', unitPrice: 8000, expectedUpdatedAt: undefined,
    })))
    expect(await screen.findByRole('alert')).toHaveTextContent('Le code ECG est déjà utilisé.')
  })
})
