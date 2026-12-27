import type { RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { WaiverReportPage } from './pages/WaiverReportPage'
import { WaiversPage } from './pages/WaiversPage'

/** Routes du module Dispenses (sous /dispenses) : décisions des responsables et rapport mensuel. */
export const waiverRoutes: RouteObject = {
  path: 'dispenses',
  children: [
    {
      index: true,
      element: (
        <RequirePermission anyOf={['billing.grant_waiver']} what="les dispenses de paiement">
          <WaiversPage />
        </RequirePermission>
      ),
    },
    {
      path: 'rapport',
      element: (
        <RequirePermission anyOf={['billing.grant_waiver']} what="le rapport des dispenses">
          <WaiverReportPage />
        </RequirePermission>
      ),
    },
  ],
}
