import type { RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { WaiversPage } from './pages/WaiversPage'

/** Routes du module Dispenses (sous /dispenses) : décisions des responsables. */
export const waiverRoutes: RouteObject = {
  path: 'dispenses',
  element: (
    <RequirePermission anyOf={['billing.grant_waiver']} what="les dispenses de paiement">
      <WaiversPage />
    </RequirePermission>
  ),
}
