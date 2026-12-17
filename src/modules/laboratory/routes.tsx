import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { LabCatalogPage } from './pages/LabCatalogPage'
import { LabCatalogTestPage } from './pages/LabCatalogTestPage'
import { LabIndexPage } from './pages/LabIndexPage'
import { LabOrderPage } from './pages/LabOrderPage'
import { LabReportPage } from './pages/LabReportPage'
import { LabRequestPage } from './pages/LabRequestPage'

/** Routes du module Laboratoire (sous /laboratoire). */
export const labRoutes: RouteObject = {
  path: 'laboratoire',
  element: (
    <RequirePermission anyOf={['lab.view', 'lab.request_external']} what="l’espace du laboratoire">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    {
      index: true,
      element: (
        <RequirePermission anyOf={['lab.view']} what="l’espace du laboratoire">
          <LabIndexPage />
        </RequirePermission>
      ),
    },
    {
      path: 'demande',
      element: (
        <RequirePermission anyOf={['lab.request']} what="la demande d’examens">
          <LabRequestPage />
        </RequirePermission>
      ),
    },
    {
      path: 'ordonnance-exterieure',
      element: (
        <RequirePermission anyOf={['lab.request_external']} what="la saisie d’une ordonnance extérieure">
          <LabRequestPage external />
        </RequirePermission>
      ),
    },
    {
      path: 'demandes/:orderId',
      element: (
        <RequirePermission anyOf={['lab.view']} what="ces demandes d’examens">
          <Outlet />
        </RequirePermission>
      ),
      children: [
        { index: true, element: <LabOrderPage /> },
        { path: 'compte-rendu', element: <LabReportPage /> },
      ],
    },
    {
      path: 'catalogue',
      element: (
        <RequirePermission anyOf={['lab.manage_catalog']} what="le catalogue du laboratoire">
          <Outlet />
        </RequirePermission>
      ),
      children: [
        { index: true, element: <LabCatalogPage /> },
        { path: ':testId', element: <LabCatalogTestPage /> },
      ],
    },
  ],
}
