import { Navigate, Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { PurchaseRequestFormPage } from './pages/PurchaseRequestFormPage'
import { PurchaseRequestPage } from './pages/PurchaseRequestPage'
import { PurchaseRequestsPage } from './pages/PurchaseRequestsPage'
import { PurchaseSuppliersPage } from './pages/PurchaseSuppliersPage'
import { PurchasingRulesPage } from './pages/PurchasingRulesPage'

/** Routes du module Achats (sous /achats). */
export const purchasingRoutes: RouteObject = {
  path: 'achats',
  element: <RequirePermission anyOf={['purchasing.view', 'purchasing.request']} what="les achats"><Outlet /></RequirePermission>,
  children: [
    { index: true, element: <Navigate to="/achats/demandes" replace /> },
    { path: 'demandes', element: <PurchaseRequestsPage /> },
    {
      path: 'demandes/nouvelle',
      element: <RequirePermission anyOf={['purchasing.request']} what="les demandes d’achat"><PurchaseRequestFormPage /></RequirePermission>,
    },
    { path: 'demandes/:requestId', element: <PurchaseRequestPage /> },
    {
      path: 'demandes/:requestId/modifier',
      element: <RequirePermission anyOf={['purchasing.request']} what="les demandes d’achat"><PurchaseRequestFormPage /></RequirePermission>,
    },
    { path: 'fournisseurs', element: <RequirePermission anyOf={['purchasing.view']} what="les fournisseurs"><PurchaseSuppliersPage /></RequirePermission> },
    { path: 'regles', element: <RequirePermission anyOf={['purchasing.view']} what="les règles d’achat"><PurchasingRulesPage /></RequirePermission> },
  ],
}
