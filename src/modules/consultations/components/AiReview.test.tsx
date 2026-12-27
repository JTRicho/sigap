import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ServiceError } from '@/core/data/serviceError'
import * as reviewService from '../services/reviewService'
import type { Review, ReviewRemark } from '../services/reviewService'
import { AiReview } from './AiReview'

vi.mock('../services/reviewService', () => ({
  isReviewEnabled: vi.fn(), getReviewState: vi.fn(), requestReview: vi.fn(), decideRemark: vi.fn(),
}))
const service = vi.mocked(reviewService)

const REMARK = {
  id: 'k1', kind: 'INCONSISTENCY', section: 'PRESCRIPTION', message: 'Amoxicilline malgré une allergie.',
  explanation: 'Une allergie à la pénicilline est notée.', decision: null, position: 1,
} as ReviewRemark
const REVIEW: Review = { id: 'r1', requested_at: '2026-12-26T10:00:00Z', consultation_updated_at: 'v1', remarks: [REMARK] }

function show(props: Partial<Parameters<typeof AiReview>[0]> = {}) {
  const prepare = vi.fn<() => Promise<string | null>>().mockResolvedValue('v1')
  const onReload = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <AiReview consultationId="c1" facilityId="f1" version="v1" dirty={false} disabled={false} prepare={prepare} onReload={onReload} {...props} />
    </QueryClientProvider>,
  )
  return { prepare, onReload }
}

beforeEach(() => {
  vi.resetAllMocks()
  service.isReviewEnabled.mockResolvedValue(true)
  service.getReviewState.mockResolvedValue({ last: null, pending: false })
  service.requestReview.mockResolvedValue()
})

describe('relecture par l’IA', () => {
  it('n’apparaît pas quand elle est éteinte dans l’établissement', async () => {
    service.isReviewEnabled.mockResolvedValue(false)
    show()
    await waitFor(() => expect(service.isReviewEnabled).toHaveBeenCalledWith('f1'))
    expect(screen.queryByText('Relecture par l’IA')).not.toBeInTheDocument()
    expect(service.getReviewState).not.toHaveBeenCalled()
  })

  it('enregistre, fait relire cette version, puis montre les remarques et leurs raisons', async () => {
    const { prepare } = show()
    const button = await screen.findByRole('button', { name: 'Relire avec l’IA' })
    service.getReviewState.mockResolvedValue({ last: REVIEW, pending: false })
    await userEvent.click(button)
    expect(await screen.findByText('Amoxicilline malgré une allergie.')).toBeInTheDocument()
    expect(screen.getByText(/Une allergie à la pénicilline est notée/)).toBeInTheDocument()
    expect(prepare).toHaveBeenCalledOnce()
    expect(service.requestReview).toHaveBeenCalledExactlyOnceWith('c1', 'v1')
  })

  it('enregistrement refusé : rien n’est envoyé à l’IA', async () => {
    show({ prepare: vi.fn().mockResolvedValue(null) })
    await userEvent.click(await screen.findByRole('button', { name: 'Relire avec l’IA' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Relire avec l’IA' })).toBeEnabled())
    expect(service.requestReview).not.toHaveBeenCalled()
  })

  it('montre le refus ou la panne', async () => {
    service.requestReview.mockRejectedValue(new ServiceError('Une relecture est déjà en cours. Attendez sa réponse.'))
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Relire avec l’IA' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('déjà en cours')
  })

  it('le médecin écarte une remarque', async () => {
    service.getReviewState.mockResolvedValue({ last: REVIEW, pending: false })
    service.decideRemark.mockResolvedValue({ ...REMARK, decision: 'DISMISSED' })
    show()
    const button = await screen.findByRole('button', { name: 'J’écarte' })
    service.getReviewState.mockResolvedValue({ last: { ...REVIEW, remarks: [{ ...REMARK, decision: 'DISMISSED' }] }, pending: false })
    await userEvent.click(button)
    expect(service.decideRemark).toHaveBeenCalledExactlyOnceWith('k1', 'DISMISSED')
    await waitFor(() => expect(screen.getByRole('button', { name: 'J’écarte' })).toHaveAttribute('aria-pressed', 'true'))
  })

  it('prévient quand la consultation a changé depuis la relecture', async () => {
    service.getReviewState.mockResolvedValue({ last: REVIEW, pending: false })
    show({ version: 'v2' })
    expect(await screen.findByText(/a changé depuis cette relecture/)).toBeInTheDocument()
  })

  it('aucune remarque ne veut pas dire que tout est juste', async () => {
    service.getReviewState.mockResolvedValue({ last: { ...REVIEW, remarks: [] }, pending: false })
    show()
    expect(await screen.findByText(/Cela ne garantit pas/)).toBeInTheDocument()
  })

  it('après un rechargement, la demande en cours reste visible et n’est pas refaite', async () => {
    service.getReviewState.mockResolvedValue({ last: REVIEW, pending: true })
    show({ dirty: true })
    await userEvent.click(await screen.findByRole('button', { name: 'Relecture en cours…' }))
    expect(service.requestReview).not.toHaveBeenCalled()
    expect(screen.getByText(/a changé depuis cette relecture/)).toBeInTheDocument()
  })

  it('consultation modifiée ailleurs : propose de recharger', async () => {
    service.requestReview.mockRejectedValue(new ServiceError('Cette consultation a été modifiée entre-temps.', '40001'))
    const { onReload } = show()
    await userEvent.click(await screen.findByRole('button', { name: 'Relire avec l’IA' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Recharger la consultation' }))
    expect(onReload).toHaveBeenCalledOnce()
  })
})
