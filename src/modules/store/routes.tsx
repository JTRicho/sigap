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
import { StoreDestinationsPage } from './pages/StoreDestinationsPage'
import { StoreHistoryPage } from './pages/StoreHistoryPage'
import { StoreLocationLabelsPage } from './pages/StoreLocationLabelsPage'
import { StoreLocationsPage } from './pages/StoreLocationsPage'
import { StoreCategoriesPage } from './pages/StoreCategoriesPage'
import { StoreItemUnitsPage } from './pages/StoreItemUnitsPage'
import { StoreUnitsPage } from './pages/StoreUnitsPage'
import { StoreSettingsPage } from './pages/StoreSettingsPage'
import { StoreAlertsPage } from './pages/StoreAlertsPage'
import { StoreLotsPage } from './pages/StoreLotsPage'
import { StoreMovementsPage } from './pages/StoreMovementsPage'
import { StoreReasonsPage } from './pages/StoreReasonsPage'
import { StoreReturnPage } from './pages/StoreReturnPage'
import { StoreRulesPage } from './pages/StoreRulesPage'

const only = (code: string, what: string, page: ReactNode) => <RequirePermission anyOf={[code]} what={what}>{page}</RequirePermission>
const settings = (page: ReactNode) => only('store.manage_settings', 'les paramètres du magasin', page)
/** Tenus par le magasinier pour les fournitures, par le pharmacien pour les produits médicaux. */
const lists = (page: ReactNode) => <RequirePermission anyOf={['store.manage_settings', 'pharmacy.manage_catalog']} what="les unités et les catégories">{page}</RequirePermission>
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
    { path: 'mouvements', element: view(<StoreMovementsPage />) },
    { path: 'mouvements/retour', element: only('store.manage_stock', 'les retours des services', <StoreReturnPage />) },
    { path: 'parametres', element: view(<StoreSettingsPage />) },
    { path: 'parametres/emplacements', element: settings(<StoreLocationsPage />) },
    { path: 'parametres/etiquettes', element: settings(<StoreLocationLabelsPage />) },
    // Qui consulte le magasin lit les règles ; la base réserve leur changement au magasinier.
    { path: 'parametres/regles', element: view(<StoreRulesPage />) },
    { path: 'parametres/alertes', element: view(<StoreAlertsPage />) },
    { path: 'parametres/motifs', element: view(<StoreReasonsPage />) },
    { path: 'parametres/lots', element: <RequirePermission anyOf={['store.view', 'store.release_medical']} what="les lots du magasin"><StoreLotsPage /></RequirePermission> },
    { path: 'parametres/historique', element: <RequirePermission anyOf={['store.view', 'pharmacy.manage_catalog']} what="l’historique des réglages"><StoreHistoryPage /></RequirePermission> },
    { path: 'parametres/unites', element: lists(<StoreUnitsPage />) },
    { path: 'parametres/unites/:itemId', element: lists(<StoreItemUnitsPage />) },
    { path: 'parametres/categories', element: lists(<StoreCategoriesPage />) },
    {
      path: 'parametres/destinations',
      element: <RequirePermission anyOf={['store.manage_settings', 'admin.manage_settings']} what="les destinations du magasin"><StoreDestinationsPage /></RequirePermission>,
    },
    { path: 'demandes', element: view(<StoreRequestsPage />) },
    {
      path: 'demandes/:requestId',
      element: <RequirePermission anyOf={['store.view', 'store.request', 'pharmacy.view']} what="les demandes au magasin"><StoreRequestPage /></RequirePermission>,
    },
  ],
}
