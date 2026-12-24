import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { AppointmentIndex } from './pages/AppointmentIndex'
import { AppointmentPage } from './pages/AppointmentPage'
import { BookingPage, ReschedulePage } from './pages/BookingPage'
import { CallsPage } from './pages/CallsPage'
import { FollowUpsPage } from './pages/FollowUpsPage'
import { HoursListPage, HoursPage } from './pages/HoursPage'
import { ReminderSettingsPage } from './pages/ReminderSettingsPage'
import { SlipPage } from './pages/SlipPage'

const VIEW = ['appointment.view']
/** Droit de donner des rendez-vous : l'accueil pour tous, un praticien pour lui-même. */
const MANAGE = ['appointment.manage', 'appointment.manage_own']

/** Routes du module Rendez-vous (sous /rendez-vous). */
export const appointmentRoutes: RouteObject = {
  path: 'rendez-vous',
  element: (
    <RequirePermission anyOf={['appointment.view', 'admin.manage_settings']} what="les rendez-vous">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    { index: true, element: <AppointmentIndex /> },
    { path: 'nouveau', element: <RequirePermission anyOf={MANAGE} what="la prise de rendez-vous"><BookingPage /></RequirePermission> },
    { path: 'appels', element: <RequirePermission anyOf={MANAGE} what="les appels de la veille"><CallsPage /></RequirePermission> },
    { path: 'controles', element: <RequirePermission anyOf={MANAGE} what="les contrôles à programmer"><FollowUpsPage /></RequirePermission> },
    { path: 'horaires', element: <RequirePermission anyOf={MANAGE} what="les horaires des praticiens"><HoursListPage /></RequirePermission> },
    { path: 'horaires/:practitionerId', element: <RequirePermission anyOf={MANAGE} what="les horaires des praticiens"><HoursPage /></RequirePermission> },
    { path: 'rappels', element: <RequirePermission anyOf={['admin.manage_settings']} what="les rappels automatiques"><ReminderSettingsPage /></RequirePermission> },
    { path: ':appointmentId', element: <RequirePermission anyOf={VIEW} what="les rendez-vous"><AppointmentPage /></RequirePermission> },
    { path: ':appointmentId/bulletin', element: <RequirePermission anyOf={VIEW} what="les rendez-vous"><SlipPage /></RequirePermission> },
    { path: ':appointmentId/deplacer', element: <RequirePermission anyOf={MANAGE} what="le déplacement d’un rendez-vous"><ReschedulePage /></RequirePermission> },
  ],
}
