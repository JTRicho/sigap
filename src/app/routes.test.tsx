import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as authService from '@/core/auth/authService'
import type { UserContext } from '@/core/auth/authService'
import { routes } from './routes'

vi.mock('@/core/auth/authService', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/core/auth/authService')>()
  return {
    ...original,
    getSession: vi.fn(),
    onSessionChange: vi.fn(() => () => {}),
    loadUserContext: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
  }
})

const mocked = vi.mocked(authService)

const CAISSIER: UserContext = {
  userId: 'u-caisse',
  displayName: 'Aïcha Caissière',
  roleLabels: ['Caissier'],
  facilityId: 'f1',
  facilityName: 'Clinique Sainte Léonie — Cotonou',
  permissions: ['patient.view', 'queue.view', 'payment.create', 'cash.open_session'],
}

function signedIn(user: UserContext) {
  mocked.getSession.mockResolvedValue({ user: { id: user.userId } } as never)
  mocked.loadUserContext.mockResolvedValue(user)
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  vi.clearAllMocks()
  mocked.onSessionChange.mockImplementation(() => () => {})
})

describe('routes', () => {
  it('envoie vers la connexion quand personne n’est connecté', async () => {
    mocked.getSession.mockResolvedValue(null)
    const router = renderAt('/caisse')
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/connexion')
  })

  it('affiche le cadre avec seulement les modules autorisés', async () => {
    signedIn(CAISSIER)
    renderAt('/')
    expect(await screen.findByRole('heading', { name: 'Tableau de bord' })).toBeInTheDocument()
    const menu = screen.getByRole('navigation', { name: 'Menu principal' })
    expect(within(menu).getByRole('link', { name: 'Caisse' })).toBeInTheDocument()
    expect(within(menu).getByRole('link', { name: 'Patients' })).toBeInTheDocument()
    expect(within(menu).queryByRole('link', { name: 'Finances' })).not.toBeInTheDocument()
    expect(within(menu).queryByRole('link', { name: 'Bloc opératoire' })).not.toBeInTheDocument()
    expect(screen.getByText('Aïcha Caissière')).toBeInTheDocument()
  })

  it("refuse poliment un module que le rôle n'a pas", async () => {
    signedIn(CAISSIER)
    renderAt('/bloc')
    expect(await screen.findByRole('heading', { name: 'Accès non autorisé' })).toBeInTheDocument()
  })

  it('montre une erreur en français si le profil ne se charge pas', async () => {
    mocked.getSession.mockResolvedValue({ user: { id: 'u1' } } as never)
    mocked.loadUserContext.mockRejectedValue(new authService.AuthError("Votre compte n'est pas actif."))
    renderAt('/')
    expect(await screen.findByRole('alert')).toHaveTextContent("Votre compte n'est pas actif.")
    expect(screen.getByRole('button', { name: 'Se déconnecter' })).toBeInTheDocument()
  })

  it('affiche une page 404 pour une adresse inconnue', async () => {
    signedIn(CAISSIER)
    renderAt('/nexiste-pas')
    expect(await screen.findByRole('heading', { name: 'Page introuvable' })).toBeInTheDocument()
  })
})

describe('écran de connexion', () => {
  it('demande les deux champs avant d’appeler le serveur', async () => {
    mocked.getSession.mockResolvedValue(null)
    renderAt('/connexion')
    await userEvent.click(await screen.findByRole('button', { name: 'Se connecter' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Saisissez votre adresse e-mail et votre mot de passe.')
    expect(mocked.signIn).not.toHaveBeenCalled()
  })

  it('affiche le message du serveur en cas de mauvais mot de passe', async () => {
    mocked.getSession.mockResolvedValue(null)
    mocked.signIn.mockRejectedValue(new authService.AuthError('Adresse e-mail ou mot de passe incorrect.'))
    renderAt('/connexion')
    await userEvent.type(await screen.findByLabelText('Adresse e-mail'), 'caisse@sainte-leonie.example')
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'mauvais')
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }))
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Adresse e-mail ou mot de passe incorrect.'),
    )
    expect(mocked.signIn).toHaveBeenCalledWith('caisse@sainte-leonie.example', 'mauvais')
  })
})
