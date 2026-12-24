import { Navigate } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { AgendaPage } from './AgendaPage'

/** Accueil du module : l'agenda, ou les réglages des rappels pour l'administrateur (il ne voit pas les patients). */
export function AppointmentIndex() {
  return useCan('appointment.view') ? <AgendaPage /> : <Navigate to="/rendez-vous/rappels" replace />
}
