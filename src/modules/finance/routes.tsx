import type { RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { CatalogPage } from './pages/CatalogPage'
import { SessionDetailPage } from './pages/SessionDetailPage'
import { SessionsPage } from './pages/SessionsPage'

/** Routes du module Finances (sous /finances) : contrôle de la caisse et catalogue des prix. */
export const financeRoutes: RouteObject = {
  path: 'finances',
  children: [
    {
      index: true,
      element: (
        <RequirePermission anyOf={['cash.validate_session']} what="le contrôle des sessions de caisse">
          <SessionsPage />
        </RequirePermission>
      ),
    },
    {
      path: 'sessions/:sessionId',
      element: (
        <RequirePermission anyOf={['cash.validate_session']} what="le contrôle des sessions de caisse">
          <SessionDetailPage />
        </RequirePermission>
      ),
    },
    {
      path: 'catalogue',
      element: (
        <RequirePermission anyOf={['billing.manage_prices']} what="le catalogue des prix">
          <CatalogPage />
        </RequirePermission>
      ),
    },
  ],
}
