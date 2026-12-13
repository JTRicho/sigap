import { useContext } from 'react'
import { AuthContext, type AuthState } from './authContext'

/** Accès à la personne connectée et aux actions de connexion. */
export function useAuth(): AuthState {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth doit être utilisé sous <AuthProvider>.')
  return value
}

/** Vrai si la personne connectée a la permission `module.action` demandée. */
export function useCan(code: string): boolean {
  const { user } = useAuth()
  return user?.permissions.includes(code) ?? false
}
