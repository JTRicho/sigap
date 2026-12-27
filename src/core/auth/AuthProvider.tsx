import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AuthContext, type AuthState } from './authContext'
import * as authService from './authService'
import { clearOpenRecords } from '@/core/workspace/openRecordsStorage'
import { clearDismissed } from '@/core/workspace/dismissedNotices'
import type { UserContext } from './authService'

// Deux allers-retours vers le serveur : on laisse de la marge pour les réseaux mobiles lents.
const LOAD_TIMEOUT_MS = 15000

interface LoadResult {
  userId: string
  user: UserContext | null
  error: string | null
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new authService.AuthError('Le serveur ne répond pas. Réessayez.')),
      ms,
    )
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

function messageOf(error: unknown): string {
  return error instanceof authService.AuthError
    ? error.message
    : 'Une erreur inattendue est survenue. Réessayez.'
}

/** Garde la session Supabase et le contexte de l'utilisateur pour toute l'application. */
export function AuthProvider({ children }: { children: ReactNode }) {
  // undefined = session pas encore lue ; null = personne n'est connecté.
  const [sessionUserId, setSessionUserId] = useState<string | null | undefined>(undefined)
  // Résultat du chargement du profil, rattaché à la personne pour qui il a été fait.
  const [result, setResult] = useState<LoadResult | null>(null)
  const [attempt, setAttempt] = useState(0)

  // 1. Suivre la session : au démarrage, puis à chaque connexion / déconnexion.
  // On ne fait aucun appel réseau dans ce rappel (recommandation Supabase) :
  // on note seulement qui est connecté, l'effet suivant charge le reste.
  // Si la session se termine (déconnexion, expiration, autre onglet), on efface aussi
  // les dossiers ouverts de la personne précédente : le poste peut être partagé.
  useEffect(() => {
    let previous: string | null = null
    return authService.onSessionChange((session) => {
      const next = session?.user.id ?? null
      if (previous && previous !== next) {
        clearOpenRecords(previous)
        clearDismissed(previous)
      }
      previous = next
      setSessionUserId(next)
    })
  }, [])

  // 2. Charger profil, rôles et permissions quand la personne connectée change.
  useEffect(() => {
    if (!sessionUserId) return
    let active = true
    withTimeout(authService.loadUserContext(sessionUserId), LOAD_TIMEOUT_MS)
      .then((user) => active && setResult({ userId: sessionUserId, user, error: null }))
      .catch((loadError: unknown) => {
        if (active) setResult({ userId: sessionUserId, user: null, error: messageOf(loadError) })
      })
    return () => {
      active = false
    }
  }, [sessionUserId, attempt])

  const signIn = useCallback(async (email: string, password: string) => {
    await authService.signIn(email, password)
  }, [])

  const signOut = useCallback(async () => {
    await authService.signOut()
    setSessionUserId(null)
    setResult(null)
  }, [])

  const retry = useCallback(() => {
    setResult(null)
    setAttempt((n) => n + 1)
  }, [])

  const value = useMemo<AuthState>(() => {
    const current = sessionUserId && result?.userId === sessionUserId ? result : null
    let status: AuthState['status']
    if (sessionUserId === undefined) status = 'loading'
    else if (sessionUserId === null) status = 'signed_out'
    else if (current?.error) status = 'error'
    else if (current?.user) status = 'signed_in'
    else status = 'loading'
    return {
      status,
      user: status === 'signed_in' ? (current?.user ?? null) : null,
      error: status === 'error' ? (current?.error ?? null) : null,
      signIn,
      signOut,
      retry,
    }
  }, [sessionUserId, result, signIn, signOut, retry])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
