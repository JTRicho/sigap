import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { SurgeryBoardPage } from './pages/SurgeryBoardPage'
import { SurgeryPage } from './pages/SurgeryPage'
import { SurgeryRequestPage } from './pages/SurgeryRequestPage'

/** Routes du module Bloc opératoire (sous /bloc). */
export const surgeryRoutes: RouteObject = {
  path: 'bloc',
  element: (
    <RequirePermission anyOf={['surgery.view']} what="l’espace du bloc opératoire">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    { index: true, element: <SurgeryBoardPage /> },
    {
      path: 'demande',
      element: (
        <RequirePermission anyOf={['surgery.request']} what="la demande d’intervention">
          <SurgeryRequestPage />
        </RequirePermission>
      ),
    },
    { path: ':surgeryId', element: <SurgeryPage /> },
  ],
}
