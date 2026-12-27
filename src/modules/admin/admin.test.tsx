import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import * as authService from '@/core/auth/authService'
import * as journalService from './services/journalService'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return { ...original, onSessionChange: vi.fn(), loadUserContext: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }
})
vi.mock('./services/journalService', async (importOriginal) => {
  const original = await importOriginal<typeof import('./services/journalService')>()
  return { ...original, listJournal: vi.fn() }
})

const auth = vi.mocked(authService)
const service = vi.mocked(journalService)

function openAs(permissions: string[]) {
  auth.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback({ user: { id: 'u-adm' } } as never))
    return () => {}
  })
  auth.loadUserContext.mockResolvedValue({
    userId: 'u-adm', displayName: 'Admin', roleLabels: [], facilityId: 'f1', facilityName: 'Clinique', permissions,
  })
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/administration'] })} />)
}

const row = (i: number) => ({
  occurred_at: `2026-12-27T10:${String(i % 60).padStart(2, '0')}:00.${String(i).padStart(3, '0')}Z`, user_name: 'Dr Mensah',
  action: 'SIGNED', consultation_number: `CON-${i}`, patient_number: `PAT-${i}`,
})

beforeEach(() => { vi.clearAllMocks() })

describe('journal des consultations', () => {
  it('montre qui a fait quoi, puis cherche', async () => {
    service.listJournal.mockResolvedValue([row(1)])
    openAs(['audit.view'])
    expect(await screen.findByText('Consultation signée')).toBeInTheDocument()
    expect(screen.getByText('Dr Mensah')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Afficher la suite' })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Rechercher'), 'CON-1')
    await userEvent.click(screen.getByRole('button', { name: 'Afficher' }))
    await waitFor(() => expect(service.listJournal).toHaveBeenLastCalledWith(expect.objectContaining({ facilityId: 'f1', search: 'CON-1' }), undefined))
  })

  it('charge la suite à partir de la dernière ligne', async () => {
    const page = Array.from({ length: journalService.JOURNAL_PAGE }, (_, i) => row(i))
    service.listJournal.mockResolvedValueOnce(page).mockResolvedValueOnce([row(500)])
    openAs(['audit.view'])
    await userEvent.click(await screen.findByRole('button', { name: 'Afficher la suite' }))
    expect(await screen.findByText('CON-500')).toBeInTheDocument()
    expect(service.listJournal).toHaveBeenLastCalledWith(expect.anything(), page[page.length - 1].occurred_at)
  })

  it('reste fermé sans le droit de lire le journal', async () => {
    openAs(['admin.manage_users'])
    expect(await screen.findByText('Accès non autorisé')).toBeInTheDocument()
    expect(service.listJournal).not.toHaveBeenCalled()
  })
})
