import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as authHooks from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { BodyReleaseCard } from './components/BodyReleaseCard'
import * as bodyReleaseService from './services/bodyReleaseService'
import type { BodyReleaseStatus } from './services/bodyReleaseService'

vi.mock('@/core/auth/useAuth', () => ({ useAuth: vi.fn(), useCan: vi.fn() }))
vi.mock('./services/bodyReleaseService', () => ({ getBodyRelease: vi.fn(), recordBodyRelease: vi.fn(), decideBodyRelease: vi.fn() }))
const service = vi.mocked(bodyReleaseService)

const BLOCKED: BodyReleaseStatus = { maternal: false, to_settle: true, amount_due: null, other_site: false, unbilled: null, approval: null, release: null }
const APPROVAL = { approved_at: '2026-12-27T10:00:00Z', approved_by_name: 'Awa Directrice', reason: null }

function renderAs(permissions: string[], status: BodyReleaseStatus | null) {
  vi.mocked(authHooks.useAuth).mockReturnValue({ user: { facilityId: 'f1' } } as never)
  vi.mocked(authHooks.useCan).mockImplementation((p) => permissions.includes(p as string))
  service.getBodyRelease.mockResolvedValue(status)
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BodyReleaseCard patientId="p1" />
    </QueryClientProvider>,
  )
}

beforeEach(() => vi.clearAllMocks())

describe('retrait du corps', () => {
  it('impayé : l’accueil voit le blocage, sans montant ni bouton', async () => {
    renderAs(['patient.update'], BLOCKED)
    expect(await screen.findByText('Bloqué : tout n’est pas encore réglé.')).toBeVisible()
    expect(screen.queryByText(/Reste dû/)).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('la direction autorise, motif obligatoire', async () => {
    service.decideBodyRelease.mockResolvedValue()
    renderAs(['billing.grant_waiver'], { ...BLOCKED, amount_due: 45000, unbilled: ['hospitalisation'] })
    expect(await screen.findByText('Pas encore facturé : hospitalisation.')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Autoriser le retrait sans attendre le paiement' }))
    await userEvent.click(screen.getByRole('button', { name: 'Autoriser le retrait' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez le motif.')
    await userEvent.type(screen.getByLabelText('Motif'), 'Famille démunie')
    await userEvent.click(screen.getByRole('button', { name: 'Autoriser le retrait' }))
    await waitFor(() => expect(service.decideBodyRelease.mock.calls[0][0]).toEqual({ patientId: 'p1', facilityId: 'f1', decision: 'approve', reason: 'Famille démunie' }))
  })

  it('accord donné : l’accueil enregistre le retrait, et un refus de la base s’affiche', async () => {
    service.recordBodyRelease.mockRejectedValue(new ServiceError('La facture n’est pas réglée.', '22023'))
    renderAs(['patient.update'], { ...BLOCKED, approval: APPROVAL })
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer le retrait du corps' }))
    await userEvent.type(screen.getByLabelText('Personne qui reçoit le corps'), 'Koffi Agossou')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le retrait' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez qui reçoit le corps')
    expect(service.recordBodyRelease).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText(/Lien avec le défunt/), 'Frère')
    await userEvent.type(screen.getByLabelText(/Pièce d’identité/), 'CIP 1234')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le retrait' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('La facture n’est pas réglée.'))
  })

  it('mère décédée : voir avec la direction', async () => {
    renderAs(['patient.update'], { ...BLOCKED, maternal: true })
    expect(await screen.findByText(/voir avec la direction avant de solliciter la famille/)).toBeVisible()
  })

  it('tout est réglé : la caisse ne remet pas le corps, l’infirmier oui', async () => {
    const { unmount } = renderAs(['billing.create'], { ...BLOCKED, to_settle: false, amount_due: 0, unbilled: [] })
    expect(await screen.findByText(/Rien à régler sur ce dossier/)).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
    unmount()
    renderAs(['hospitalization.manage_beds'], { ...BLOCKED, to_settle: false })
    expect(await screen.findByRole('button', { name: 'Enregistrer le retrait du corps' })).toBeVisible()
  })
})
