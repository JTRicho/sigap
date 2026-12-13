import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { VitalsCorrectPage } from './pages/VitalsCorrectPage'
import { VitalsEntryPage } from './pages/VitalsEntryPage'
import { VitalsTodayPage } from './pages/VitalsTodayPage'

/** Routes du module Constantes (sous /constantes). */
export const vitalsRoutes: RouteObject = {
  path: 'constantes',
  element: (
    <RequirePermission anyOf={['vitals.view']} what="les constantes">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    { index: true, element: <VitalsTodayPage /> },
    {
      path: 'saisie',
      element: (
        <RequirePermission anyOf={['vitals.create']} what="la saisie des constantes">
          <VitalsEntryPage />
        </RequirePermission>
      ),
    },
    {
      path: ':vitalId/corriger',
      element: (
        <RequirePermission anyOf={['vitals.update']} what="la correction des constantes">
          <VitalsCorrectPage />
        </RequirePermission>
      ),
    },
  ],
}
