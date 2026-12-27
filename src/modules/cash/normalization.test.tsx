import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as cashService from './services/cashService'
import * as normalizationService from './services/normalizationService'
import type { InvoiceNormalization, Normalization } from './services/normalizationService'
import type { Receipt } from './types'

// Articles de soins à encaisser (registre n°102) : rien à encaisser dans ces essais.
vi.mock('./services/careSuppliesService', () => ({
  listCareSuppliesToBill: vi.fn(async () => []), listCareSupplyLines: vi.fn(async () => []), billCareSupplies: vi.fn(),
}))
vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn() }
})
vi.mock('./services/cashService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/cashService')>()
  return { ...original, getReceipt: vi.fn() }
})
vi.mock('./services/normalizationService', () => ({
  getNormalization: vi.fn(), normalizeInvoice: vi.fn(), listNormalizationsToDo: vi.fn(), resolveNormalization: vi.fn(), getFiscalSettings: vi.fn(), setFiscalSettings: vi.fn(),
}))

const auth = vi.mocked(authService)
const service = vi.mocked(normalizationService)
const CAISSIER: UserContext = {
  userId: 'u-caisse', displayName: 'Bénédicte Caisse', roleLabels: ['Caissier'], facilityId: 'f1', facilityName: 'Cotonou',
  permissions: ['billing.view', 'billing.create', 'payment.view', 'payment.create', 'cash.open_session'],
}
const DF: UserContext = { ...CAISSIER, userId: 'u-df', roleLabels: ['Directeur financier'],
  permissions: ['billing.view', 'billing.cancel', 'payment.view', 'payment.cancel', 'cash.validate_session', 'accounting.close'] }
const DONE: Normalization = { id: 'n1', status: 'NORMALIZED', dgi_code: 'TEST-ABCD-EFGH-IJKL-MNOP-QRST', dgi_nim: 'XX01', dgi_counters: '1/1 FV',
  dgi_datetime: '27/12/2026 10:00:00', dgi_qr: 'F;XX01;TESTABCD', problem: null }
const READY: InvoiceNormalization = { enabled: true, environment: 'TEST', tax_id: '3201234567890', sale: null, credit_note: null }

function open(user: UserContext, path: string, status = 'PAID') {
  auth.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: user.userId } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue(user)
  vi.mocked(cashService).getReceipt.mockResolvedValue({
    insurer: null, items: [], patient: null, issuedByName: null, waivedAmount: 0, nights: [], payment: null, payments: [],
    invoice: { id: 'i1', invoice_number: 'FAC-1', issued_at: '2026-12-27T09:00:00Z', status, total_amount: 5000, patient_amount: 5000, tax_amount: 0 },
  } as unknown as Receipt)
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}

beforeEach(() => {
  vi.clearAllMocks()
  service.listNormalizationsToDo.mockResolvedValue([])
  service.getFiscalSettings.mockResolvedValue({ settings: null, taxId: '' })
})

describe('« Normaliser la facture » sur le reçu', () => {
  it('sans accès e-MECeF : bouton visible mais éteint, avec l’explication', async () => {
    service.getNormalization.mockResolvedValue({ ...READY, enabled: false })
    open(CAISSIER, '/caisse/recu/i1')
    expect(await screen.findByRole('button', { name: 'Normaliser la facture' })).toBeDisabled()
    expect(screen.getByText(/dès que la clinique aura son accès/)).toBeInTheDocument()
    expect(screen.queryByText('FACTURE NON NORMALISÉE')).not.toBeInTheDocument()
  })

  it('normalise, puis montre le code et le QR code à imprimer', async () => {
    service.getNormalization.mockResolvedValueOnce(READY).mockResolvedValue({ ...READY, sale: DONE })
    service.normalizeInvoice.mockResolvedValue()
    open(CAISSIER, '/caisse/recu/i1')
    expect(await screen.findByText('FACTURE NON NORMALISÉE')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Normaliser la facture' }))
    expect(await screen.findByText('TEST-ABCD-EFGH-IJKL-MNOP-QRST')).toBeInTheDocument()
    expect(service.normalizeInvoice.mock.calls[0][0]).toBe('i1')
    expect(screen.getByRole('img', { name: /QR code/ })).toBeInTheDocument()
    expect(screen.getByText('ESSAI, SANS VALEUR FISCALE')).toBeInTheDocument()
    expect(screen.getByText('3201234567890')).toBeInTheDocument()
    expect(screen.queryByText('FACTURE NON NORMALISÉE')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Normaliser la facture' })).not.toBeInTheDocument()
  })

  it('montre le refus et laisse réessayer', async () => {
    service.getNormalization.mockResolvedValue(READY)
    service.normalizeInvoice.mockRejectedValue(new ServiceError('L’administration ne répond pas.', null))
    open(CAISSIER, '/caisse/recu/i1')
    await userEvent.click(await screen.findByRole('button', { name: 'Normaliser la facture' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('ne répond pas')
    expect(screen.getByRole('button', { name: 'Normaliser la facture' })).toBeEnabled()
  })

  it('réponse perdue : plus de bouton, le directeur financier vérifie', async () => {
    service.getNormalization.mockResolvedValue({ ...READY, sale: { ...DONE, status: 'TO_CHECK', dgi_code: null } })
    open(CAISSIER, '/caisse/recu/i1')
    expect(await screen.findByText(/Le directeur financier doit vérifier/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Normaliser/ })).not.toBeInTheDocument()
  })

  it('facture normalisée puis annulée : l’avoir', async () => {
    service.getNormalization.mockResolvedValue({ ...READY, sale: DONE })
    open(CAISSIER, '/caisse/recu/i1', 'CANCELLED')
    expect(await screen.findByRole('button', { name: 'Normaliser l’avoir' })).toBeEnabled()
  })

  it('facture encore à payer : pas de bouton', async () => {
    open(CAISSIER, '/caisse/recu/i1', 'ISSUED')
    expect(await screen.findByText('Reste à payer')).toBeInTheDocument()
    expect(service.getNormalization).not.toHaveBeenCalled()
  })
})

describe('Finances, Normalisation', () => {
  it('règle l’accès et tranche une réponse perdue', async () => {
    service.listNormalizationsToDo.mockResolvedValue([{ invoice_id: 'i1', invoice_number: 'FAC-1', patient_name: 'DOSSOU Jean', issued_at: '2026-12-27T09:00:00Z',
      total_amount: 5000, kind: 'FV', status: 'TO_CHECK', normalization_id: 'n1', problem: null }])
    service.setFiscalSettings.mockResolvedValue()
    service.resolveNormalization.mockResolvedValue()
    open(DF, '/finances/normalisation')
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer le code' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Recopiez le code')
    await userEvent.click(screen.getByRole('button', { name: 'Elle n’y est pas' }))
    expect(service.resolveNormalization).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: /^Confirmer/ }))
    await waitFor(() => expect(service.resolveNormalization).toHaveBeenCalledWith('n1', ''))
    await userEvent.type(screen.getByLabelText(/Numéro IFU/), '3201234567890')
    await userEvent.click(screen.getByLabelText(/Activer le bouton/))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(service.setFiscalSettings.mock.calls[0][0]).toEqual({ taxId: '3201234567890', environment: 'TEST', enabled: true }))
  })
})
