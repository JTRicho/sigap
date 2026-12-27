import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { ServiceError } from '@/core/data/serviceError'
import * as waiverService from './services/waiverService'
import type { WaiverCase } from './types'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/waiverService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/waiverService')>()
  return { ...original, listPendingWaivers: vi.fn(), listRecentDecisions: vi.fn(), decideWaiver: vi.fn(), getWaiverReport: vi.fn() }
})

const auth = vi.mocked(authService)
const service = vi.mocked(waiverService)

const DIRECTEUR: UserContext = {
  userId: 'u-directeur',
  displayName: 'Directeur de démonstration',
  roleLabels: ['Directeur'],
  facilityId: 'f1',
  facilityName: 'Clinique Sainte Léonie — Cotonou',
  permissions: ['patient.view', 'billing.view', 'billing.grant_waiver', 'payment.view'],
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

function item(over: Partial<WaiverCase> = {}): WaiverCase {
  return {
    id: 'w1', invoice_id: 'i1', reason_type: 'INDIGENT', request_comment: 'Famille sans revenus',
    requested_by: 'u-caisse', requested_at: '2026-12-13T09:00:00Z', requested_by_name: 'Bella Caisse',
    status: 'REQUESTED', amount: null, decided_at: null, decided_by_name: null, decision_note: null,
    invoice_number: 'FAC-2026-000001', invoice_total: 5000, invoice_insurer_amount: 0, invoice_status: 'ISSUED', invoice_issued_by: 'u-caisse', balance_due: 5000,
    patient_name: 'DOSSOU Jean-Marc', patient_number: 'PAT-2026-000002', ...over,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  service.listRecentDecisions.mockResolvedValue([])
})

describe('dispenses à décider', () => {
  it('le menu montre « Dispenses » au directeur', async () => {
    loginAs(DIRECTEUR)
    service.listPendingWaivers.mockResolvedValue([])
    renderAt('/')
    const links = await screen.findAllByRole('link', { name: /dispenses/i })
    expect(links.every((l) => l.getAttribute('href') === '/dispenses')).toBe(true)
  })

  it('accorde une partie avec un motif', async () => {
    loginAs(DIRECTEUR)
    service.listPendingWaivers.mockResolvedValue([item()])
    service.decideWaiver.mockResolvedValue()
    renderAt('/dispenses')
    const card = await screen.findByRole('article', { name: /DOSSOU Jean-Marc/ })
    expect(within(card).getByText('« Famille sans revenus »')).toBeInTheDocument()
    await userEvent.click(within(card).getByLabelText('Accorder une partie'))
    await userEvent.type(within(card).getByLabelText('Montant dispensé (FCFA)'), '5000')
    await userEvent.type(within(card).getByLabelText('Motif de votre décision'), 'Aide partielle')
    await userEvent.click(within(card).getByRole('button', { name: 'Enregistrer la décision' }))
    expect(within(card).getByRole('alert')).toHaveTextContent('entre 1 et 4')
    await userEvent.clear(within(card).getByLabelText('Montant dispensé (FCFA)'))
    await userEvent.type(within(card).getByLabelText('Montant dispensé (FCFA)'), '3000')
    await userEvent.click(within(card).getByRole('button', { name: 'Enregistrer la décision' }))
    await waitFor(() =>
      expect(service.decideWaiver).toHaveBeenCalledWith({ waiverId: 'w1', grant: true, amount: 3000, note: 'Aide partielle' }))
    expect(await screen.findByText(/Dispense de 3.000 FCFA accordée pour DOSSOU Jean-Marc/)).toBeInTheDocument()
  })

  it('facture assurée : montre la part assureur, la dispense ne porte que sur la part patient', async () => {
    loginAs(DIRECTEUR)
    service.listPendingWaivers.mockResolvedValue([item({ invoice_total: 10000, invoice_insurer_amount: 8000, balance_due: 2000 })])
    renderAt('/dispenses')
    expect(await screen.findByText(/dont part assureur 8\u202f?\s?000 FCFA/)).toBeInTheDocument()
    expect(screen.getByText(/Reste à payer : 2\u202f?\s?000 FCFA/)).toBeInTheDocument()
  })

  it('refuse sans montant ; le motif est obligatoire', async () => {
    loginAs(DIRECTEUR)
    service.listPendingWaivers.mockResolvedValue([item()])
    service.decideWaiver.mockResolvedValue()
    renderAt('/dispenses')
    const card = await screen.findByRole('article', { name: /DOSSOU Jean-Marc/ })
    await userEvent.click(within(card).getByLabelText('Refuser'))
    await userEvent.click(within(card).getByRole('button', { name: 'Enregistrer la décision' }))
    expect(within(card).getByRole('alert')).toHaveTextContent('Indiquez le motif de votre décision.')
    await userEvent.type(within(card).getByLabelText('Motif de votre décision'), 'La famille peut payer')
    await userEvent.click(within(card).getByRole('button', { name: 'Enregistrer la décision' }))
    await waitFor(() => expect(service.decideWaiver).toHaveBeenCalledWith(
      { waiverId: 'w1', grant: false, amount: undefined, note: 'La famille peut payer' }))
  })

  it('accorder tout envoie le reste à payer', async () => {
    loginAs(DIRECTEUR)
    service.listPendingWaivers.mockResolvedValue([item({ balance_due: 4000 })])
    service.decideWaiver.mockResolvedValue()
    renderAt('/dispenses')
    const card = await screen.findByRole('article', { name: /DOSSOU Jean-Marc/ })
    await userEvent.click(within(card).getByLabelText(/Accorder tout \(4.000 FCFA\)/))
    await userEvent.type(within(card).getByLabelText('Motif de votre décision'), 'Urgence vitale')
    await userEvent.click(within(card).getByRole('button', { name: 'Enregistrer la décision' }))
    await waitFor(() => expect(service.decideWaiver).toHaveBeenCalledWith(
      { waiverId: 'w1', grant: true, amount: 4000, note: 'Urgence vitale' }))
  })

  it('sa propre demande ne se décide pas ; un refus de la base reste affiché', async () => {
    loginAs(DIRECTEUR)
    service.listPendingWaivers.mockResolvedValue([
      item({ id: 'w2', requested_by: 'u-directeur', patient_name: 'AGOSSOU Rachidatou' }),
      item(),
    ])
    service.decideWaiver.mockRejectedValue(new ServiceError('Cette demande a déjà été traitée ou retirée.', '22023'))
    renderAt('/dispenses')
    const mine = await screen.findByRole('article', { name: /AGOSSOU/ })
    expect(within(mine).getByText(/un autre responsable doit décider/)).toBeInTheDocument()
    expect(within(mine).queryByRole('button')).not.toBeInTheDocument()
    const card = screen.getByRole('article', { name: /DOSSOU/ })
    await userEvent.click(within(card).getByLabelText('Refuser'))
    await userEvent.type(within(card).getByLabelText('Motif de votre décision'), 'Non')
    await userEvent.click(within(card).getByRole('button', { name: 'Enregistrer la décision' }))
    expect(await screen.findByText(/DOSSOU Jean-Marc \(FAC-2026-000001\) : Cette demande a déjà été traitée/)).toBeInTheDocument()
  })

  it('ni partie à 1 FCFA, ni décision sur une facture qu’on a établie', async () => {
    loginAs(DIRECTEUR)
    service.listPendingWaivers.mockResolvedValue([
      item({ balance_due: 1 }),
      item({ id: 'w3', invoice_issued_by: 'u-directeur', patient_name: 'TOSSOU Gildas' }),
    ])
    renderAt('/dispenses')
    const card = await screen.findByRole('article', { name: /DOSSOU/ })
    expect(within(card).queryByLabelText('Accorder une partie')).not.toBeInTheDocument()
    const issued = screen.getByRole('article', { name: /TOSSOU/ })
    expect(within(issued).getByText(/un autre responsable doit décider/)).toBeInTheDocument()
  })

  it('prévient quand une demande disparaît (retirée ou décidée ailleurs)', async () => {
    loginAs(DIRECTEUR)
    service.listPendingWaivers.mockResolvedValueOnce([item()]).mockResolvedValue([])
    renderAt('/dispenses')
    await screen.findByRole('article', { name: /DOSSOU/ })
    // Rafraîchissement : on simule la fin de l'intervalle de 20 s.
    await waitFor(() => expect(screen.queryByRole('article', { name: /DOSSOU/ })).not.toBeInTheDocument(), { timeout: 25_000 })
    expect(screen.getByText(/Demande retirée par la caisse ou déjà décidée.*DOSSOU Jean-Marc/)).toBeInTheDocument()
  }, 30_000)

  it('montre les décisions récentes', async () => {
    loginAs(DIRECTEUR)
    service.listPendingWaivers.mockResolvedValue([])
    service.listRecentDecisions.mockResolvedValue([item({ status: 'GRANTED', amount: 3000, decided_at: '2026-12-13T09:10:00Z',
      decided_by_name: 'Paul Finances', decision_note: 'Aide partielle' })])
    renderAt('/dispenses')
    expect(await screen.findByText('Aucune demande en attente.')).toBeInTheDocument()
    const row = (await screen.findByRole('cell', { name: 'Paul Finances' })).closest('tr')
    expect(row?.textContent?.replace(/\s/g, ' ')).toContain('Accordée : 3 000 FCFA')
  })

  it('un caissier n’a pas accès aux dispenses', async () => {
    loginAs({ ...DIRECTEUR, permissions: ['billing.view', 'payment.create'] })
    service.listPendingWaivers.mockResolvedValue([])
    renderAt('/dispenses')
    expect(await screen.findByText(/accès aux dispenses de paiement/)).toBeInTheDocument()
    expect(service.listPendingWaivers).not.toHaveBeenCalled()
  })
})

describe('Rapport mensuel des dispenses', () => {
  it('montre le total, le détail et charge un autre mois', async () => {
    loginAs(DIRECTEUR)
    service.getWaiverReport.mockResolvedValue({
      month: '2026-12-01', granted_count: 1, granted_amount: 3000, refused_count: 2, cancelled_count: 1, cancelled_amount: 500, previous_amount: 0,
      by_reason: [{ reason_type: 'INDIGENT', count: 1, amount: 3000 }], by_decider: [{ name: 'Awa Directrice', count: 1, amount: 3000 }],
      lines: [{ id: 'w1', decided_at: '2026-12-13T09:00:00Z', invoice_number: 'FAC-2026-000001', patient_name: 'DOSSOU Jean-Marc', patient_number: 'PAT-2026-000002',
        reason_type: 'INDIGENT', patient_amount: 5000, amount: 3000, requested_by_name: 'Bella Caisse', decided_by_name: 'Awa Directrice', decision_note: 'Sans revenus' }],
    })
    renderAt('/dispenses/rapport')
    expect(await screen.findByText(/dispensés sur 1 facture/)).toBeInTheDocument()
    expect(screen.getByText('DOSSOU Jean-Marc')).toBeInTheDocument()
    expect(screen.getByText(/dont la facture a été annulée depuis/)).toBeInTheDocument()
    const month = screen.getByLabelText('Mois')
    await userEvent.clear(month)
    await userEvent.type(month, '2026-11')
    await waitFor(() => expect(service.getWaiverReport).toHaveBeenLastCalledWith('f1', '2026-11'))
  })

  it('reste fermé à qui n’accorde pas de dispense', async () => {
    loginAs({ ...DIRECTEUR, permissions: ['consultation.view'] })
    renderAt('/dispenses/rapport')
    await waitFor(() => expect(auth.loadUserContext).toHaveBeenCalled())
    expect(service.getWaiverReport).not.toHaveBeenCalled()
  })
})
