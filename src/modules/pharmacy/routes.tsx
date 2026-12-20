import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { InventoriesOnly, RequestsOnly, StockOnly } from './components/StockOnly'
import { PharmacyCatalogPage } from './pages/PharmacyCatalogPage'
import { PharmacyHome } from './pages/PharmacyHome'
import { PharmacyInventoriesPage } from './pages/PharmacyInventoriesPage'
import { PharmacyInventoryNewPage } from './pages/PharmacyInventoryNewPage'
import { PharmacyInventoryPage } from './pages/PharmacyInventoryPage'
import { PharmacyRequestFormPage } from './pages/PharmacyRequestFormPage'
import { PharmacyRequestPage } from './pages/PharmacyRequestPage'
import { PharmacyRequestsPage } from './pages/PharmacyRequestsPage'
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
    <RequirePermission anyOf={['pharmacy.view', 'pharmacy.request', 'pharmacy.dispense', 'admin.manage_users']} what="la pharmacie">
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
    {
      path: 'responsable',
      element: (
        <RequirePermission anyOf={['pharmacy.view', 'admin.manage_users']} what="le pharmacien responsable"><PharmacyResponsiblePage /></RequirePermission>
      ),
    },
    {
      path: 'inventaires',
      element: <StockOnly><InventoriesOnly><PharmacyInventoriesPage /></InventoriesOnly></StockOnly>,
    },
    {
      path: 'inventaires/nouveau',
      element: (
        <StockOnly>
          <RequirePermission anyOf={['pharmacy.inventory']} what="l’ouverture des inventaires"><PharmacyInventoryNewPage /></RequirePermission>
        </StockOnly>
      ),
    },
    {
      path: 'inventaires/:inventoryId',
      element: <StockOnly><InventoriesOnly><PharmacyInventoryPage /></InventoriesOnly></StockOnly>,
    },
    { path: 'demandes', element: <RequestsOnly><PharmacyRequestsPage /></RequestsOnly> },
    {
      path: 'demandes/nouvelle',
      element: <RequirePermission anyOf={['pharmacy.request']} what="les demandes à la pharmacie"><PharmacyRequestFormPage /></RequirePermission>,
    },
    { path: 'demandes/:requestId', element: <RequestsOnly><PharmacyRequestPage /></RequestsOnly> },
    {
      path: 'demandes/:requestId/modifier',
      element: <RequirePermission anyOf={['pharmacy.request']} what="les demandes à la pharmacie"><PharmacyRequestFormPage /></RequirePermission>,
    },
  ],
}
