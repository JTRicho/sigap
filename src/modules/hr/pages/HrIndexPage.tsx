import { Navigate } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { HR_PERMISSIONS } from '@/core/navigation/modules'

/** L'annuaire pour qui gère le personnel, son propre dossier pour les autres. */
export function HrIndexPage() {
  const { user } = useAuth()
  const manages = HR_PERMISSIONS.some((code) => user?.permissions.includes(code))
  return <Navigate to={manages ? '/personnel/annuaire' : '/personnel/mon-dossier'} replace />
}
