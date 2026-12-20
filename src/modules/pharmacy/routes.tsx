import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { StockOnly } from './components/StockOnly'
import { PharmacyCatalogPage } from './pages/PharmacyCatalogPage'
import { PharmacyHome } from './pages/PharmacyHome'
import { PharmacyReceiptNewPage } from './pages/PharmacyReceiptNewPage'
import { PharmacyReceiptPage } from './pages/PharmacyReceiptPage'
import { PharmacyReceiptsPage } from './pages/PharmacyReceiptsPage'
import { PharmacyProductPage } from './pages/PharmacyProductPage'
import { PharmacyResponsiblePage } from './pages/PharmacyResponsiblePage'
import { PharmacySuppliersPage } from './pages/PharmacySuppliersPage'

/** Routes du module Pharmacie (sous /pharmacie). */
export const pharmacyRoutes: RouteObject = {
  path: 'pharmacie',
  element: (
    <RequirePermission anyOf={['pharmacy.view', 'admin.manage_users']} what="la pharmacie">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    { index: true, element: <PharmacyHome /> },
    { path: 'catalogue', element: <StockOnly><PharmacyCatalogPage /></StockOnly> },
    { path: 'produits/:productId', element: <StockOnly><PharmacyProductPage /></StockOnly> },
    { path: 'receptions', element: <StockOnly><PharmacyReceiptsPage /></StockOnly> },
    {
      path: 'receptions/nouvelle',
      element: (
        <StockOnly>
          <RequirePermission anyOf={['pharmacy.receive']} what="l’enregistrement des réceptions"><PharmacyReceiptNewPage /></RequirePermission>
        </StockOnly>
      ),
    },
    { path: 'receptions/:receiptId', element: <StockOnly><PharmacyReceiptPage /></StockOnly> },
    { path: 'fournisseurs', element: <StockOnly><PharmacySuppliersPage /></StockOnly> },
    { path: 'responsable', element: <PharmacyResponsiblePage /> },
  ],
}
