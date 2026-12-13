import { createContext } from 'react'
import type { UserContext } from './authService'

export type AuthStatus = 'loading' | 'signed_out' | 'signed_in' | 'error'

export interface AuthState {
  status: AuthStatus
  user: UserContext | null
  /** Message (français) quand le chargement du profil a échoué. */
  error: string | null
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  /** Relance le chargement du profil après une erreur. */
  retry: () => void
}

export const AuthContext = createContext<AuthState | null>(null)
