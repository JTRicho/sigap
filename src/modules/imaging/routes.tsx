import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { ImagingCatalogPage } from './pages/ImagingCatalogPage'
import { ImagingIndexPage } from './pages/ImagingIndexPage'
import { ImagingOrderPage } from './pages/ImagingOrderPage'
import { ImagingReportPage } from './pages/ImagingReportPage'
import { ImagingRequestPage } from './pages/ImagingRequestPage'
import { ImagingResultsPage } from './pages/ImagingResultsPage'

/** Routes du module Radiologie (sous /radiologie). */
export const imagingRoutes: RouteObject = {
  path: 'radiologie',
  element: (
    <RequirePermission anyOf={['imaging.view', 'imaging.request_external']} what="l’espace de la radiologie">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    {
      index: true,
      element: (
        <RequirePermission anyOf={['imaging.view']} what="l’espace de la radiologie">
          <ImagingIndexPage />
        </RequirePermission>
      ),
    },
    {
      path: 'a-voir',
      element: (
        <RequirePermission anyOf={['imaging.request']} what="les comptes rendus à voir">
          <ImagingResultsPage />
        </RequirePermission>
      ),
    },
    {
      path: 'demande',
      element: (
        <RequirePermission anyOf={['imaging.request']} what="la demande d’examens de radiologie">
          <ImagingRequestPage />
        </RequirePermission>
      ),
    },
    {
      path: 'ordonnance-exterieure',
      element: (
        <RequirePermission anyOf={['imaging.request_external']} what="la saisie d’une ordonnance extérieure">
          <ImagingRequestPage external />
        </RequirePermission>
      ),
    },
    {
      path: 'catalogue',
      element: (
        <RequirePermission anyOf={['imaging.manage_catalog']} what="le catalogue de la radiologie">
          <ImagingCatalogPage />
        </RequirePermission>
      ),
    },
    {
      path: 'demandes/:orderId',
      element: (
        <RequirePermission anyOf={['imaging.view']} what="ces demandes de radiologie">
          <ImagingOrderPage />
        </RequirePermission>
      ),
    },
    {
      path: 'demandes/:orderId/compte-rendu',
      element: (
        <RequirePermission anyOf={['imaging.view']} what="ces comptes rendus de radiologie">
          <ImagingReportPage />
        </RequirePermission>
      ),
    },
  ],
}
