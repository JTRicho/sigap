import { Navigate, Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { AccountsPage } from './pages/AccountsPage'
import { AgingPage } from './pages/AgingPage'
import { BalancePage } from './pages/BalancePage'
import { BalanceSheetPage } from './pages/BalanceSheetPage'
import { EntriesPage } from './pages/EntriesPage'
import { EntryFormPage } from './pages/EntryFormPage'
import { EntryPage } from './pages/EntryPage'
import { IncomeStatementPage } from './pages/IncomeStatementPage'
import { JournalPage } from './pages/JournalPage'
import { LedgerPage } from './pages/LedgerPage'
import { PartiesPage } from './pages/PartiesPage'
import { PeriodsPage } from './pages/PeriodsPage'
import { TemplatesPage } from './pages/TemplatesPage'
import { ToPostPage } from './pages/ToPostPage'

/** Routes du module Comptabilité (sous /comptabilite). */
export const accountingRoutes: RouteObject = {
  path: 'comptabilite',
  element: <RequirePermission anyOf={['accounting.view']} what="la comptabilité"><Outlet /></RequirePermission>,
  children: [
    { index: true, element: <Navigate to="/comptabilite/a-comptabiliser" replace /> },
    { path: 'a-comptabiliser', element: <ToPostPage /> },
    { path: 'ecritures', element: <EntriesPage /> },
    { path: 'ecritures/nouvelle', element: <RequirePermission anyOf={['accounting.record']} what="la saisie des écritures"><EntryFormPage /></RequirePermission> },
    { path: 'ecritures/:entryId', element: <EntryPage /> },
    { path: 'grand-livre', element: <LedgerPage /> },
    { path: 'balance', element: <BalancePage /> },
    { path: 'tiers', element: <PartiesPage /> },
    { path: 'etats', element: <Navigate to="/comptabilite/etats/bilan" replace /> },
    { path: 'etats/bilan', element: <BalanceSheetPage /> },
    { path: 'etats/resultat', element: <IncomeStatementPage /> },
    { path: 'etats/creances-dettes', element: <AgingPage /> },
    { path: 'etats/journal', element: <JournalPage /> },
    { path: 'modeles', element: <TemplatesPage /> },
    { path: 'comptes', element: <AccountsPage /> },
    { path: 'mois', element: <PeriodsPage /> },
  ],
}
