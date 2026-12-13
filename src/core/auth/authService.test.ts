import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthError, signIn, signOut } from './authService'

const auth = { signInWithPassword: vi.fn(), signOut: vi.fn() }
vi.mock('@/core/supabase/client', () => ({ getSupabase: () => ({ auth }) }))

beforeEach(() => vi.clearAllMocks())

describe('signIn', () => {
  it('traduit un mauvais mot de passe', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { status: 400, code: 'invalid_credentials' } })
    await expect(signIn(' caisse@sainte-leonie.example ', 'x')).rejects.toThrow(
      new AuthError('Adresse e-mail ou mot de passe incorrect.'),
    )
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'caisse@sainte-leonie.example', password: 'x' })
  })

  it('signale les tentatives trop nombreuses', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { status: 429, code: 'over_request_rate_limit' } })
    await expect(signIn('a@b.c', 'x')).rejects.toThrow('Trop de tentatives')
  })

  it("ne fait pas passer une autre erreur pour un mauvais mot de passe", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { status: 400, code: 'validation_failed' } })
    await expect(signIn('a@b.c', 'x')).rejects.toThrow('Connexion impossible pour le moment')
  })

  it('réussit sans erreur', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null })
    await expect(signIn('a@b.c', 'x')).resolves.toBeUndefined()
  })
})

describe('signOut', () => {
  it('efface la session de ce poste même sans réseau', async () => {
    auth.signOut.mockResolvedValue({ error: null })
    await signOut()
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
})
