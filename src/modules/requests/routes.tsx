import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { MyRequestsPage } from './pages/MyRequestsPage'
import { NewRequestPage } from './pages/NewRequestPage'

/** Demandes des services, au magasin, à la pharmacie ou aux achats (sous /demandes). */
export const requestRoutes: RouteObject = {
  path: 'demandes',
  element: <RequirePermission anyOf={['store.request', 'pharmacy.request', 'purchasing.request', 'purchasing.receive']} what="les demandes"><Outlet /></RequirePermission>,
  children: [
    { index: true, element: <MyRequestsPage /> },
    { path: 'nouvelle', element: <NewRequestPage /> },
  ],
}
