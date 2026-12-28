import type { ReactNode } from 'react'
import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { StoreItemNewPage, StoreItemPage } from './pages/StoreItemPage'
import { StoreDeliveriesPage } from './pages/StoreDeliveriesPage'
import { StoreDeliveryReceivePage } from './pages/StoreDeliveryReceivePage'
import { StoreReceiptNewPage } from './pages/StoreReceiptNewPage'
import { StoreReceiptPage, StoreReceiptsPage } from './pages/StoreReceiptsPage'
import { StoreRequestPage } from './pages/StoreRequestPage'
import { StoreRequestsPage } from './pages/StoreRequestsPage'
import { StoreStockPage } from './pages/StoreStockPage'

const only = (code: string, what: string, page: ReactNode) => <RequirePermission anyOf={[code]} what={what}>{page}</RequirePermission>
const view = (page: ReactNode) => only('store.view', 'le stock du magasin', page)

/** Routes du module Magasin (sous /magasin). Une demande s'ouvre aussi pour qui l'a faite et pour la pharmacie. */
export const storeRoutes: RouteObject = {
  path: 'magasin',
  element: <Outlet />,
  children: [
    { index: true, element: view(<StoreStockPage />) },
    { path: 'articles/nouveau', element: only('store.manage_catalog', 'les fiches des articles', <StoreItemNewPage />) },
    { path: 'articles/:itemId', element: view(<StoreItemPage />) },
    { path: 'livraisons', element: view(<StoreDeliveriesPage />) },
    { path: 'livraisons/:orderId', element: only('store.receive', 'les livraisons au magasin', <StoreDeliveryReceivePage />) },
    { path: 'entrees', element: view(<StoreReceiptsPage />) },
    { path: 'entrees/nouvelle', element: only('store.receive', 'l’enregistrement des entrées', <StoreReceiptNewPage />) },
    { path: 'entrees/:receiptId', element: view(<StoreReceiptPage />) },
    { path: 'demandes', element: view(<StoreRequestsPage />) },
    {
      path: 'demandes/:requestId',
      element: <RequirePermission anyOf={['store.view', 'store.request', 'pharmacy.view']} what="les demandes au magasin"><StoreRequestPage /></RequirePermission>,
    },
  ],
}
