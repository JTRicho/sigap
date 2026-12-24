import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { AgendaPage } from './pages/AgendaPage'
import { AppointmentPage } from './pages/AppointmentPage'
import { BookingPage, ReschedulePage } from './pages/BookingPage'

/** Droit de donner des rendez-vous : l'accueil pour tous, un praticien pour lui-même. */
const MANAGE = ['appointment.manage', 'appointment.manage_own']

/** Routes du module Rendez-vous (sous /rendez-vous). */
export const appointmentRoutes: RouteObject = {
  path: 'rendez-vous',
  element: (
    <RequirePermission anyOf={['appointment.view']} what="les rendez-vous">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    { index: true, element: <AgendaPage /> },
    { path: 'nouveau', element: <RequirePermission anyOf={MANAGE} what="la prise de rendez-vous"><BookingPage /></RequirePermission> },
    { path: ':appointmentId', element: <AppointmentPage /> },
    { path: ':appointmentId/deplacer', element: <RequirePermission anyOf={MANAGE} what="le déplacement d’un rendez-vous"><ReschedulePage /></RequirePermission> },
  ],
}
