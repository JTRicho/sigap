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

/** Simule la session lue au démarrage (événement INITIAL_SESSION de Supabase). */
function sessionOf(userId: string | null) {
  mocked.onSessionChange.mockImplementation((callback) => {
    queueMicrotask(() => callback(userId ? ({ user: { id: userId } } as never) : null))
    return () => {}
  })
}

function signedIn(user: UserContext) {
  sessionOf(user.userId)
  mocked.loadUserContext.mockResolvedValue(user)
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  vi.clearAllMocks()
  sessionOf(null)
})

describe('routes', () => {
  it('envoie vers la connexion quand personne n’est connecté', async () => {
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

  it("refuse poliment un module que le rôle n'a pas, avec un retour", async () => {
    signedIn(CAISSIER)
    renderAt('/bloc')
    expect(await screen.findByRole('heading', { name: 'Accès non autorisé' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Retour au tableau de bord' })).toBeInTheDocument()
  })

  it('déconnecte depuis le menu', async () => {
    signedIn(CAISSIER)
    mocked.signOut.mockResolvedValue()
    renderAt('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Se déconnecter' }))
    expect(mocked.signOut).toHaveBeenCalledOnce()
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
  })

  it('montre une erreur en français si le profil ne se charge pas', async () => {
    sessionOf('u1')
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
    renderAt('/connexion')
    await userEvent.click(await screen.findByRole('button', { name: 'Se connecter' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Saisissez votre adresse e-mail et votre mot de passe.')
    expect(mocked.signIn).not.toHaveBeenCalled()
  })

  it('affiche le message du serveur en cas de mauvais mot de passe', async () => {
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

  it('ramène à la page demandée après une connexion réussie', async () => {
    let notify: ((session: never) => void) | undefined
    mocked.onSessionChange.mockImplementation((callback) => {
      notify = callback as never
      queueMicrotask(() => callback(null))
      return () => {}
    })
    mocked.loadUserContext.mockResolvedValue(CAISSIER)
    mocked.signIn.mockImplementation(async () => notify?.({ user: { id: CAISSIER.userId } } as never))
    const router = renderAt('/caisse')
    await userEvent.type(await screen.findByLabelText('Adresse e-mail'), 'caisse@sainte-leonie.example')
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'Sigap2026!')
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }))
    expect(await screen.findByRole('heading', { name: 'Caisse' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/caisse')
  })

  it("affiche l'erreur de profil après un mot de passe accepté", async () => {
    let notify: ((session: never) => void) | undefined
    mocked.onSessionChange.mockImplementation((callback) => {
      notify = callback as never
      queueMicrotask(() => callback(null))
      return () => {}
    })
    mocked.loadUserContext.mockRejectedValue(new authService.AuthError("Votre compte n'est pas actif."))
    mocked.signIn.mockImplementation(async () => notify?.({ user: { id: 'u2' } } as never))
    renderAt('/connexion')
    await userEvent.type(await screen.findByLabelText('Adresse e-mail'), 'x@sainte-leonie.example')
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'Sigap2026!')
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Votre compte n'est pas actif.")
  })
})
