import { Navigate, Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { InsurerSettlementsPage } from './pages/InsurerSettlementsPage'
import { PaymentFormPage } from './pages/PaymentFormPage'
import { PaymentPage } from './pages/PaymentPage'
import { PaymentPrintPage } from './pages/PaymentPrintPage'
import { PaymentsPage } from './pages/PaymentsPage'
import { SettlementFormPage } from './pages/SettlementFormPage'
import { TransfersPage } from './pages/TransfersPage'

/** Routes du module Trésorerie (sous /tresorerie). */
export const treasuryRoutes: RouteObject = {
  path: 'tresorerie',
  element: <RequirePermission anyOf={['treasury.view']} what="la trésorerie"><Outlet /></RequirePermission>,
  children: [
    { index: true, element: <Navigate to="/tresorerie/paiements" replace /> },
    { path: 'paiements', element: <PaymentsPage /> },
    { path: 'paiements/nouveau', element: <RequirePermission anyOf={['treasury.record']} what="la préparation des paiements"><PaymentFormPage /></RequirePermission> },
    { path: 'paiements/:paymentId', element: <PaymentPage /> },
    { path: 'paiements/:paymentId/imprimer', element: <PaymentPrintPage /> },
    { path: 'assureurs', element: <InsurerSettlementsPage /> },
    { path: 'assureurs/nouveau', element: <RequirePermission anyOf={['treasury.record']} what="la saisie des règlements"><SettlementFormPage /></RequirePermission> },
    { path: 'mouvements', element: <TransfersPage /> },
  ],
}
