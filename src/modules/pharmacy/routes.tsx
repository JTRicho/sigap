import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { InventoriesOnly, RequestsOnly, StockOnly } from './components/StockOnly'
import { NationalProductsPage } from './pages/NationalProductsPage'
import { PharmacyCatalogPage } from './pages/PharmacyCatalogPage'
import { PharmacyDashboardPage } from './pages/PharmacyDashboardPage'
import { PharmacyHome } from './pages/PharmacyHome'
import { PharmacyReportsPage } from './pages/PharmacyReportsPage'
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
    <RequirePermission anyOf={['pharmacy.view', 'pharmacy.request', 'pharmacy.dispense', 'pharmacy.reports', 'pharmacy.supplier_approve', 'pharmacy.supplier_confirm', 'admin.manage_users']} what="la pharmacie">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    { index: true, element: <PharmacyHome /> },
    { path: 'catalogue', element: <StockOnly><PharmacyCatalogPage /></StockOnly> },
    { path: 'repertoire', element: <StockOnly><NationalProductsPage /></StockOnly> },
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
    {
      path: 'fournisseurs',
      element: (
        <RequirePermission anyOf={['pharmacy.view', 'pharmacy.supplier_approve', 'pharmacy.supplier_confirm']} what="les fournisseurs de la pharmacie">
          <PharmacySuppliersPage />
        </RequirePermission>
      ),
    },
    {
      path: 'responsable',
      element: (
        <RequirePermission anyOf={['pharmacy.view', 'admin.manage_users']} what="le pharmacien responsable"><PharmacyResponsiblePage /></RequirePermission>
      ),
    },
    {
      path: 'tableau-de-bord',
      element: <RequirePermission anyOf={['pharmacy.reports']} what="le tableau de bord de la pharmacie"><PharmacyDashboardPage /></RequirePermission>,
    },
    {
      path: 'etats',
      element: <RequirePermission anyOf={['pharmacy.reports']} what="les états de la pharmacie"><PharmacyReportsPage /></RequirePermission>,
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
