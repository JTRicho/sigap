import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import { accountsFor, awaitingSignature, checkPayment, checkSettlement, payoutsTotal, receivingAccounts, type PaymentDraft, type SettlementDraft } from './components/treasuryChecks'
import * as treasuryService from './services/treasuryService'
import type { CashPayout, FundsTransfer, InsurerInvoice, InsurerSettlement, InvoiceToPay, SupplierPayment, TreasuryAccount } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/treasuryService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/treasuryService')>()
  return Object.fromEntries(Object.entries(original).map(([name, value]) => [name, typeof value === 'function' ? vi.fn() : value]))
})
vi.mock('@/core/format/dates', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/format/dates')>()
  return { ...original, todayIso: () => '2026-12-24' }
})

const auth = vi.mocked(authService)
const service = vi.mocked(treasuryService)

const BASE = { roleLabels: [], facilityId: 'f1', facilityName: 'Clinique Sainte Léonie — Cotonou' }
const COMPTABLE: UserContext = { ...BASE, userId: 'u-cpt', displayName: 'Léa', permissions: ['treasury.view', 'treasury.record'] }
const FINANCES: UserContext = { ...BASE, userId: 'u-fin', displayName: 'Paul', permissions: ['treasury.view', 'treasury.sign'] }
const AUDITEUR: UserContext = { ...BASE, userId: 'u-aud', displayName: 'Aline', permissions: ['treasury.view'] }

const account = (number: string, name: string, balance = 0): TreasuryAccount => ({ account_id: `a${number}`, account_number: number, account_name: name, balance })
const ACCOUNTS = [account('513', 'Chèques à encaisser'), account('5211', 'Banque principale', 250000), account('552', 'Mobile money'), account('5711', 'Caisse', -500)]

const toPay = (over: Partial<InvoiceToPay> = {}): InvoiceToPay => ({
  invoice_id: 'i1', invoice_number: 'FF-1', supplier_reference: 'F-88', supplier_id: 's1', supplier_name: 'Papeterie Démo', invoice_date: '2026-12-01', due_date: '2026-12-20',
  total_amount: 60000, paid_amount: 0, in_progress_amount: 0, remaining_amount: 60000, ...over,
})
const INVOICES = [toPay(), toPay({ invoice_id: 'i2', supplier_reference: 'F-89', due_date: '2027-01-20', total_amount: 90000, remaining_amount: 50000 }),
  toPay({ invoice_id: 'i3', supplier_reference: 'E-1', supplier_id: 's2', supplier_name: 'Énergie Démo' })]

const payment = (over: Partial<SupplierPayment> = {}): SupplierPayment => ({
  id: 'p1', payment_number: 'PF-1', supplier_id: 's1', supplier_name: 'Papeterie Démo', method: 'TRANSFER', account_name: 'Banque principale', amount: 60000, fees: 0, reference: null,
  beneficiary: null, notes: null, direction_required: false, status: 'TO_SIGN', recorded_by: 'u-cpt', recorded_by_name: 'Léa', recorded_at: '2026-12-23T09:00:00Z', finance_by_name: null, finance_at: null,
  direction_by_name: null, direction_at: null, paid_on: null, paid_by_name: null, ended_by_name: null, ended_at: null, end_reason: null, can_sign: false, session_open: false,
  lines: [{ invoice_id: 'i1', invoice_number: 'FF-1', supplier_reference: 'F-88', invoice_date: '2026-12-01', total_amount: 60000, amount: 60000 }], ...over,
})

const owed = (over: Partial<InsurerInvoice> = {}): InsurerInvoice => ({
  invoice_id: 'v1', invoice_number: 'FAC-1', invoice_date: '2026-12-02', patient_name: 'HOUNSOU Aline', prior_authorization_number: null, insurer_amount: 6000, settled_amount: 0,
  in_progress_amount: 0, remaining_amount: 6000, ...over,
})
const DOCUMENT = { status: 'TO_CONFIRM', notes: null, recorded_by: 'u-cpt', recorded_by_name: 'Léa', recorded_at: '2026-12-23T09:00:00Z', confirmed_by_name: null, confirmed_at: null, ended_by_name: null, ended_at: null, end_reason: null } as const
const SETTLEMENT: InsurerSettlement = {
  ...DOCUMENT, id: 'r1', settlement_number: 'RA-1', insurer_name: 'Assurance Santé Démo', account_name: 'Banque principale', received_on: '2026-12-22', reference: 'VIR-5', amount: 5000, fees: 0, loss_amount: 1000,
  other_amount: 0, other_note: null, lines: [{ invoice_number: 'FAC-1', invoice_date: '2026-12-02', patient_name: 'HOUNSOU Aline', insurer_amount: 6000, amount: 5000, loss_amount: 1000, loss_reason: 'Acte non couvert' }],
}
const TRANSFER: FundsTransfer = { ...DOCUMENT, id: 't1', transfer_number: 'VF-1', from_name: 'Caisse', to_name: 'Banque principale', operation_date: '2026-12-23', amount: 40000, fees: 500, reference: 'BRD-7' }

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
  service.listAccounts.mockResolvedValue(ACCOUNTS)
  service.listInvoicesToPay.mockResolvedValue(INVOICES)
  service.listPayments.mockResolvedValue([])
  service.getPayment.mockResolvedValue(payment())
  service.listInsurers.mockResolvedValue([{ id: 'n1', name: 'Assurance Santé Démo' }])
  service.listInsurerInvoices.mockResolvedValue([owed(), owed({ invoice_id: 'v2', invoice_number: 'FAC-2', remaining_amount: 4000 })])
  service.listSettlements.mockResolvedValue([])
  service.listTransfers.mockResolvedValue([])
})

describe('contrôles', () => {
  const draft: PaymentDraft = { method: 'TRANSFER', accountId: 'a5211', reference: '', beneficiary: '', amounts: { i1: '60 000' } }
  it('un paiement : factures, montants, moyen', () => {
    expect(checkPayment(draft, INVOICES)).toBeNull()
    expect(checkPayment({ ...draft, amounts: {} }, INVOICES)).toMatch(/Cochez/)
    expect(checkPayment({ ...draft, amounts: { i1: '2,5' } }, INVOICES)).toMatch(/sans virgule/)
    expect(checkPayment({ ...draft, amounts: { i1: '60001' } }, INVOICES)).toMatch(/il ne reste que/)
    expect(checkPayment({ ...draft, method: '' }, INVOICES)).toMatch(/moyen/)
    expect(checkPayment({ ...draft, accountId: '' }, INVOICES)).toMatch(/compte/)
    expect(checkPayment({ ...draft, method: 'CHEQUE' }, INVOICES)).toMatch(/numéro du chèque/)
  })
  it('des espèces : moins de 100 000 par facture et par paiement, et quelqu’un qui vient', () => {
    const cash: PaymentDraft = { ...draft, method: 'CASH', beneficiary: 'M. Koffi' }
    expect(checkPayment(cash, INVOICES)).toBeNull()
    expect(checkPayment({ ...cash, beneficiary: ' ' }, INVOICES)).toMatch(/qui viendra/)
    expect(checkPayment({ ...cash, amounts: { i1: '60000', i2: '40000' } }, INVOICES)).toMatch(/100 000 FCFA ou plus/)
    expect(checkPayment({ ...cash, amounts: { i2: '50000' } }, [toPay({ invoice_id: 'i2', total_amount: 100000, remaining_amount: 80000 })])).toMatch(/même en partie/)
  })
  it('un règlement d’assureur : tout ce qui est reçu est réparti, un abandon a son motif', () => {
    const d: SettlementDraft = { amount: '5000', fees: '', otherAmount: '', otherNote: '', accountId: 'a5211', reference: 'V1', lines: { v1: { amount: '5000', loss: '1000', reason: 'Non couvert' } } }
    expect(checkSettlement(d, [owed()])).toBeNull()
    expect(checkSettlement({ ...d, amount: '4000' }, [owed()])).toMatch(/mais vous avez réparti/)
    expect(checkSettlement({ ...d, amount: '4900', fees: '100' }, [owed()])).toBeNull()
    expect(checkSettlement({ ...d, fees: '5000' }, [owed()])).toMatch(/frais/)
    expect(checkSettlement({ ...d, otherNote: 'Solde 2025' }, [owed()])).toMatch(/effacez ce qu’elle paie/)
    expect(checkSettlement({ ...d, lines: { v1: { amount: '5000', loss: '1001', reason: 'x' } } }, [owed()])).toMatch(/ne doit que/)
    expect(checkSettlement({ ...d, lines: { v1: { amount: '5000', loss: '1000', reason: '' } } }, [owed()])).toMatch(/pourquoi/)
    expect(checkSettlement({ ...d, lines: { v1: { amount: '5000', loss: '', reason: 'x' } } }, [owed()])).toMatch(/effacez le motif/)
    expect(checkSettlement({ ...d, lines: {}, otherAmount: '5000' }, [owed()])).toMatch(/Dites ce que paie/)
    expect(checkSettlement({ ...d, lines: {}, otherAmount: '5000', otherNote: 'Solde 2025' }, [owed()])).toBeNull()
  })
  it('comptes proposés, signatures attendues, espèces sorties', () => {
    const numbers = (list: TreasuryAccount[]) => list.map((a) => a.account_number)
    expect(numbers(accountsFor('CHEQUE', ACCOUNTS))).toEqual(['5211'])
    expect(numbers(accountsFor('MOBILE_MONEY', ACCOUNTS))).toEqual(['552'])
    expect(numbers(receivingAccounts(ACCOUNTS))).toEqual(['513', '5211', '552'])
    expect(awaitingSignature(payment({ direction_required: true, finance_at: 'x' }))).toBe('la signature du directeur')
    expect(awaitingSignature(payment({ direction_required: true }))).toMatch(/les signatures/)
    expect(payoutsTotal([{ status: 'PAID', amount: 3000, method_type: 'CASH' }, { status: 'CANCELLED', amount: 2000, method_type: 'CASH' }, { status: 'PAID', amount: 700, method_type: 'MOBILE_MONEY' }] as CashPayout[])).toBe(3000)
  })
})

describe('paiements', () => {
  it('le comptable voit les factures à payer et prépare un virement partiel', async () => {
    service.recordPayment.mockResolvedValue('p1')
    loginAs(COMPTABLE)
    const router = renderAt('/tresorerie')
    expect(await screen.findByText('Échéance passée', { selector: 'tr:first-child span' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Payer la facture F-88' }))
    const amount = await screen.findByLabelText('Montant payé sur F-88')
    expect(screen.queryByText(/E-1/)).not.toBeInTheDocument()
    await userEvent.clear(amount)
    await userEvent.type(amount, '20000')
    await userEvent.selectOptions(screen.getByLabelText('Moyen de paiement'), 'TRANSFER')
    expect(screen.getByLabelText('Compte qui paie')).toHaveValue('a5211')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer à la signature' }))
    expect(service.recordPayment.mock.calls[0][0]).toMatchObject({ facilityId: 'f1', supplierId: 's1', method: 'TRANSFER', accountId: 'a5211', lines: [{ invoice_id: 'i1', amount: 20000 }] })
    await waitFor(() => expect(router.state.location.pathname).toBe('/tresorerie/paiements/p1'))
  })

  it('en espèces, le refus de la base s’affiche et la saisie reste', async () => {
    service.recordPayment.mockRejectedValue(new ServiceError('Ce fournisseur recevrait 100 000 FCFA ou plus.'))
    loginAs(COMPTABLE)
    renderAt('/tresorerie/paiements/nouveau?facture=i1')
    await userEvent.selectOptions(await screen.findByLabelText('Moyen de paiement'), 'CASH')
    expect(screen.queryByLabelText('Compte qui paie')).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Personne qui viendra à la caisse'), 'M. Koffi')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer à la caisse' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ce fournisseur recevrait')
    expect(service.recordPayment.mock.calls[0][0]).toMatchObject({ accountId: null, beneficiary: 'M. Koffi' })
    expect(screen.getByLabelText('Personne qui viendra à la caisse')).toHaveValue('M. Koffi')
  })

  it('réponse perdue : la facture reste à l’écran et le même envoi peut repartir', async () => {
    service.recordPayment.mockRejectedValueOnce(new Error('Vérifiez le réseau puis réessayez.')).mockResolvedValueOnce('p1')
    loginAs(COMPTABLE)
    const router = renderAt('/tresorerie/paiements/nouveau?facture=i1')
    await userEvent.selectOptions(await screen.findByLabelText('Moyen de paiement'), 'TRANSFER')
    // La base a enregistré : la facture n'est plus à payer.
    service.listInvoicesToPay.mockResolvedValue([])
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer à la signature' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('réessayez')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer à la signature' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/tresorerie/paiements/p1'))
    expect(service.recordPayment.mock.calls[1][0]).toEqual(service.recordPayment.mock.calls[0][0])
  })

  it('le directeur financier arrive sur ce qu’il doit signer, signe ou refuse avec un motif', async () => {
    service.listPayments.mockResolvedValue([payment({ can_sign: true })])
    service.getPayment.mockResolvedValue(payment({ can_sign: true }))
    loginAs(FINANCES)
    renderAt('/tresorerie/paiements')
    expect(await screen.findByRole('link', { name: /Paiements aux fournisseurs.*1 à signer/ })).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('link', { name: 'PF-1' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Refuser…' }))
    await userEvent.click(screen.getByRole('button', { name: 'Refuser' }))
    expect(screen.getByRole('alert')).toHaveTextContent('motif du refus')
    await userEvent.click(screen.getByRole('button', { name: 'Revenir' }))
    await userEvent.click(screen.getByRole('button', { name: 'Signer ce paiement' }))
    expect(service.signPayment).toHaveBeenCalledWith({ id: 'p1', decision: 'SIGNED' }, expect.anything())
  })

  it('le comptable note le départ, avec le numéro', async () => {
    service.getPayment.mockResolvedValue(payment({ status: 'TO_PAY', finance_at: '2026-12-23T10:00:00Z', finance_by_name: 'Paul' }))
    loginAs(COMPTABLE)
    renderAt('/tresorerie/paiements/p1')
    await userEvent.click(await screen.findByRole('button', { name: 'Le paiement est fait' }))
    expect(screen.getByRole('alert')).toHaveTextContent('numéro du virement')
    await userEvent.type(screen.getByLabelText('Numéro du virement'), 'VIR-9')
    await userEvent.type(screen.getByLabelText(/Frais pris en plus/), '150')
    await userEvent.click(screen.getByRole('button', { name: 'Le paiement est fait' }))
    expect(service.completePayment).toHaveBeenCalledWith({ id: 'p1', paidOn: '2026-12-24', reference: 'VIR-9', fees: 150 }, expect.anything())
  })

  it('payé : le comptable n’annule plus ; espèces d’une caisse clôturée : personne', async () => {
    service.getPayment.mockResolvedValue(payment({ status: 'PAID', paid_on: '2026-12-23' }))
    loginAs(COMPTABLE)
    renderAt('/tresorerie/paiements/p1')
    expect(await screen.findByRole('link', { name: 'Bon à imprimer' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Annuler/ })).not.toBeInTheDocument()
  })
  it('espèces d’une caisse clôturée : le directeur financier non plus', async () => {
    service.getPayment.mockResolvedValue(payment({ status: 'PAID', method: 'CASH', paid_on: '2026-12-23', beneficiary: 'M. Koffi' }))
    loginAs(FINANCES)
    renderAt('/tresorerie/paiements/p1')
    expect(await screen.findByText(/est clôturée : il ne s’annule plus/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Annuler/ })).not.toBeInTheDocument()
  })

  it('imprime un paiement signé, avec ses deux signatures', async () => {
    service.getPayment.mockResolvedValue(payment({ status: 'TO_PAY', direction_required: true }))
    loginAs(AUDITEUR)
    renderAt('/tresorerie/paiements/p1/imprimer')
    expect(await screen.findByRole('button', { name: 'Imprimer' })).toBeInTheDocument()
    expect(screen.getByText('Le directeur')).toBeInTheDocument()
  })
  it('n’imprime pas un paiement à signer', async () => {
    loginAs(AUDITEUR)
    renderAt('/tresorerie/paiements/p1/imprimer')
    expect(await screen.findByText(/rien à imprimer/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Imprimer' })).not.toBeInTheDocument()
  })
})

describe('règlements des assureurs', () => {
  it('répartit la somme entre les factures, avec un abandon', async () => {
    loginAs(COMPTABLE)
    const router = renderAt('/tresorerie/assureurs/nouveau')
    await userEvent.selectOptions(await screen.findByLabelText('Assureur'), 'n1')
    await userEvent.type(await screen.findByLabelText('Somme reçue (FCFA)'), '9000')
    await userEvent.selectOptions(screen.getByLabelText('Arrivée sur'), 'a5211')
    await userEvent.type(screen.getByLabelText('N° du virement ou du chèque'), 'VIR-5')
    await userEvent.click(screen.getByRole('button', { name: 'Tout cocher' }))
    expect(screen.getByText(/C’est 1\s000 FCFA de trop/)).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('Payé sur FAC-1'))
    await userEvent.type(screen.getByLabelText('Payé sur FAC-1'), '5000')
    await userEvent.type(screen.getByLabelText('Abandonné sur FAC-1'), '1000')
    expect(screen.getByText(/toute la somme payée/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer au directeur financier' }))
    expect(screen.getByRole('alert')).toHaveTextContent('pourquoi')
    await userEvent.type(screen.getByLabelText('Motif de l’abandon sur FAC-1'), 'Non couvert')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer au directeur financier' }))
    expect(service.recordSettlement.mock.calls[0][0]).toMatchObject({
      insurerId: 'n1', amount: 9000, otherAmount: 0, receivedOn: '2026-12-24',
      lines: [{ invoice_id: 'v1', amount: 5000, loss_amount: 1000, loss_reason: 'Non couvert' }, { invoice_id: 'v2', amount: 4000, loss_amount: 0, loss_reason: null }],
    })
    await waitFor(() => expect(router.state.location.pathname).toBe('/tresorerie/assureurs'))
  })

  it('réponse perdue : les factures restent réparties et le même envoi repart', async () => {
    service.recordSettlement.mockRejectedValueOnce(new Error('Vérifiez le réseau puis réessayez.'))
    loginAs(COMPTABLE)
    const router = renderAt('/tresorerie/assureurs/nouveau')
    await userEvent.selectOptions(await screen.findByLabelText('Assureur'), 'n1')
    await userEvent.type(await screen.findByLabelText('Somme reçue (FCFA)'), '9900')
    await userEvent.type(screen.getByLabelText(/Frais retenus/), '100')
    await userEvent.selectOptions(screen.getByLabelText('Arrivée sur'), 'a5211')
    await userEvent.type(screen.getByLabelText('N° du virement ou du chèque'), 'VIR-5')
    await userEvent.click(screen.getByRole('button', { name: 'Tout cocher' }))
    service.listInsurerInvoices.mockResolvedValue([])
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer au directeur financier' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('réessayez')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer au directeur financier' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/tresorerie/assureurs'))
    expect(service.recordSettlement.mock.calls[1][0]).toEqual(service.recordSettlement.mock.calls[0][0])
    expect(service.recordSettlement.mock.calls[0][0]).toMatchObject({ amount: 9900, fees: 100 })
  })

  it('le directeur financier confirme ou refuse', async () => {
    service.listSettlements.mockResolvedValue([SETTLEMENT])
    loginAs(FINANCES)
    renderAt('/tresorerie/assureurs')
    expect(await screen.findByText(/la clinique abandonne 1\s000 FCFA/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer RA-1' }))
    expect(service.decideSettlement).toHaveBeenCalledWith({ id: 'r1', decision: 'CONFIRMED' }, expect.anything())
    expect(screen.getByRole('button', { name: 'Refuser RA-1' })).toBeInTheDocument()
  })
})

describe('banque et caisse', () => {
  it('montre les soldes et saisit un versement', async () => {
    loginAs(COMPTABLE)
    renderAt('/tresorerie/mouvements')
    expect(await screen.findByText(/250\s000 FCFA/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Saisir un mouvement' }))
    const form = within(screen.getByRole('form', { name: 'Nouveau mouvement' }))
    await userEvent.selectOptions(form.getByLabelText('L’argent sort de'), 'a5711')
    await userEvent.selectOptions(form.getByLabelText('Il arrive sur'), 'a5211')
    await userEvent.type(form.getByLabelText('Montant sorti (FCFA)'), '40000')
    await userEvent.type(form.getByLabelText(/Frais retenus/), '40000')
    await userEvent.type(form.getByLabelText(/bordereau/), 'BRD-7')
    await userEvent.click(form.getByRole('button', { name: 'Envoyer au directeur financier' }))
    expect(form.getByRole('alert')).toHaveTextContent('plus petits')
    await userEvent.clear(form.getByLabelText(/Frais retenus/))
    await userEvent.click(form.getByRole('button', { name: 'Envoyer au directeur financier' }))
    expect(service.recordTransfer.mock.calls[0][0]).toMatchObject({ fromId: 'a5711', toId: 'a5211', amount: 40000, fees: 0, reference: 'BRD-7', date: '2026-12-24' })
  })

  it('le comptable retire sa saisie en attente, sans pouvoir la confirmer', async () => {
    service.listTransfers.mockResolvedValue([TRANSFER])
    loginAs(COMPTABLE)
    renderAt('/tresorerie/mouvements')
    await userEvent.click(await screen.findByRole('button', { name: 'Retirer VF-1' }))
    expect(screen.queryByRole('button', { name: 'Confirmer VF-1' })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Motif'), 'Doublon')
    await userEvent.click(screen.getByRole('button', { name: 'Retirer' }))
    expect(service.decideTransfer).toHaveBeenCalledWith({ id: 't1', decision: 'CANCELLED', reason: 'Doublon' }, expect.anything())
  })

  it('l’auditeur lit sans bouton', async () => {
    service.listTransfers.mockResolvedValue([TRANSFER])
    loginAs(AUDITEUR)
    renderAt('/tresorerie/mouvements')
    expect(await screen.findByText(/Attend la confirmation/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /VF-1|Saisir/ })).not.toBeInTheDocument()
  })
})
