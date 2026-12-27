import type { RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { CatalogPage } from './pages/CatalogPage'
import { FinanceIndex } from './pages/FinanceIndex'
import { HospitalRatesPage } from './pages/HospitalRatesPage'
import { InsurersPage } from './pages/InsurersPage'
import { SessionDetailPage } from './pages/SessionDetailPage'
import { SuppliesPricesPage } from './pages/SuppliesPricesPage'

/** Routes du module Finances (sous /finances) : contrôle de la caisse et catalogue des prix. */
export const financeRoutes: RouteObject = {
  path: 'finances',
  children: [
    {
      index: true,
      element: <FinanceIndex />,
    },
    {
      path: 'sessions/:sessionId',
      element: (
        <RequirePermission anyOf={['cash.validate_session', 'cash.force_close']} what="le contrôle des sessions de caisse">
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
    {
      path: 'hospitalisation',
      element: (
        <RequirePermission anyOf={['billing.manage_prices']} what="les prix de l’hospitalisation">
          <HospitalRatesPage />
        </RequirePermission>
      ),
    },
    {
      path: 'articles',
      element: (
        <RequirePermission anyOf={['billing.manage_prices']} what="le prix des articles de soins">
          <SuppliesPricesPage />
        </RequirePermission>
      ),
    },
    {
      path: 'assureurs',
      element: (
        <RequirePermission anyOf={['insurance.manage']} what="la gestion des assureurs">
          <InsurersPage />
        </RequirePermission>
      ),
    },
  ],
}
