import { Navigate, Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { MedicalAdvicePage } from './pages/MedicalAdvicePage'
import { PurchaseDeliveriesPage } from './pages/PurchaseDeliveriesPage'
import { PurchaseOrderFormPage } from './pages/PurchaseOrderFormPage'
import { PurchaseOrderPage } from './pages/PurchaseOrderPage'
import { PurchaseOrderPrintPage } from './pages/PurchaseOrderPrintPage'
import { PurchaseOrdersPage } from './pages/PurchaseOrdersPage'
import { PurchaseRequestFormPage } from './pages/PurchaseRequestFormPage'
import { PurchaseRequestPage } from './pages/PurchaseRequestPage'
import { PurchaseRequestsPage } from './pages/PurchaseRequestsPage'
import { PurchaseSuppliersPage } from './pages/PurchaseSuppliersPage'
import { PurchasingRulesPage } from './pages/PurchasingRulesPage'
import { ReceiveOrderPage } from './pages/ReceiveOrderPage'
import { SupplierInvoiceFormPage } from './pages/SupplierInvoiceFormPage'
import { SupplierInvoicePage } from './pages/SupplierInvoicePage'
import { SupplierInvoicesPage } from './pages/SupplierInvoicesPage'

/** Routes du module Achats (sous /achats). */
export const purchasingRoutes: RouteObject = {
  path: 'achats',
  element: <RequirePermission anyOf={['purchasing.view', 'purchasing.request', 'purchasing.receive', 'purchasing.advise_medical']} what="les achats"><Outlet /></RequirePermission>,
  children: [
    { index: true, element: <Navigate to="/achats/demandes" replace /> },
    { path: 'demandes', element: <PurchaseRequestsPage /> },
    { path: 'avis', element: <RequirePermission anyOf={['purchasing.advise_medical']} what="les avis sur les achats médicaux"><MedicalAdvicePage /></RequirePermission> },
    {
      path: 'demandes/nouvelle',
      element: <RequirePermission anyOf={['purchasing.request']} what="les demandes d’achat"><PurchaseRequestFormPage /></RequirePermission>,
    },
    { path: 'demandes/:requestId', element: <PurchaseRequestPage /> },
    {
      path: 'demandes/:requestId/modifier',
      element: <RequirePermission anyOf={['purchasing.request']} what="les demandes d’achat"><PurchaseRequestFormPage /></RequirePermission>,
    },
    {
      path: 'demandes/:requestId/commander',
      element: <RequirePermission anyOf={['purchasing.order']} what="les commandes"><PurchaseOrderFormPage /></RequirePermission>,
    },
    { path: 'commandes', element: <RequirePermission anyOf={['purchasing.view']} what="les commandes"><PurchaseOrdersPage /></RequirePermission> },
    // Le demandeur suit aussi les commandes de ses demandes : la base ne rend que celles qu'il peut lire.
    { path: 'commandes/:orderId', element: <PurchaseOrderPage /> },
    { path: 'commandes/:orderId/bon', element: <RequirePermission anyOf={['purchasing.view']} what="les commandes"><PurchaseOrderPrintPage /></RequirePermission> },
    { path: 'livraisons', element: <PurchaseDeliveriesPage /> },
    { path: 'livraisons/:orderId', element: <ReceiveOrderPage /> },
    { path: 'factures', element: <RequirePermission anyOf={['purchasing.view']} what="les factures des fournisseurs"><SupplierInvoicesPage /></RequirePermission> },
    {
      path: 'factures/nouvelle',
      element: <RequirePermission anyOf={['purchasing.record_invoice']} what="la saisie des factures"><SupplierInvoiceFormPage /></RequirePermission>,
    },
    { path: 'factures/:invoiceId', element: <RequirePermission anyOf={['purchasing.view']} what="les factures des fournisseurs"><SupplierInvoicePage /></RequirePermission> },
    { path: 'fournisseurs', element: <RequirePermission anyOf={['purchasing.view']} what="les fournisseurs"><PurchaseSuppliersPage /></RequirePermission> },
    { path: 'regles', element: <RequirePermission anyOf={['purchasing.view']} what="les règles d’achat"><PurchasingRulesPage /></RequirePermission> },
  ],
}
