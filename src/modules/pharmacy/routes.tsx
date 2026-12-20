import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { PharmacyProductPage } from './pages/PharmacyProductPage'
import { PharmacyStockPage } from './pages/PharmacyStockPage'

/** Routes du module Pharmacie (sous /pharmacie). */
export const pharmacyRoutes: RouteObject = {
  path: 'pharmacie',
  element: (
    <RequirePermission anyOf={['pharmacy.view']} what="le stock de la pharmacie">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    { index: true, element: <PharmacyStockPage /> },
    { path: 'produits/:productId', element: <PharmacyProductPage /> },
  ],
}
