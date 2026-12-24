import { Navigate, Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { AccountCheckPage } from './pages/AccountCheckPage'
import { AssetEditPage } from './pages/AssetEditPage'
import { AssetPage } from './pages/AssetPage'
import { CategoriesPage } from './pages/CategoriesPage'
import { DisposalsPage } from './pages/DisposalsPage'
import { InventoriesPage } from './pages/InventoriesPage'
import { InventoryPage } from './pages/InventoryPage'
import { LabelsPage } from './pages/LabelsPage'
import { PeriodReportPage } from './pages/PeriodReportPage'
import { RegisterFormPage } from './pages/RegisterFormPage'
import { RegisterPage } from './pages/RegisterPage'
import { ToRegisterPage } from './pages/ToRegisterPage'
import { ToValidatePage } from './pages/ToValidatePage'

/** Routes du module Immobilisations (sous /immobilisations). */
export const assetRoutes: RouteObject = {
  path: 'immobilisations',
  element: <RequirePermission anyOf={['asset.view']} what="le registre des immobilisations"><Outlet /></RequirePermission>,
  children: [
    { index: true, element: <Navigate to="/immobilisations/registre" replace /> },
    { path: 'registre', element: <RegisterPage /> },
    { path: 'a-inscrire', element: <ToRegisterPage /> },
    { path: 'a-inscrire/:lineId', element: <RequirePermission anyOf={['asset.record']} what="la saisie des fiches"><RegisterFormPage /></RequirePermission> },
    { path: 'a-valider', element: <ToValidatePage /> },
    { path: 'biens/:assetId', element: <AssetPage /> },
    { path: 'biens/:assetId/modifier', element: <RequirePermission anyOf={['asset.record']} what="la saisie des fiches"><AssetEditPage /></RequirePermission> },
    { path: 'sorties', element: <DisposalsPage /> },
    { path: 'inventaires', element: <InventoriesPage /> },
    { path: 'inventaires/:inventoryId', element: <InventoryPage /> },
    { path: 'etiquettes', element: <LabelsPage /> },
    { path: 'tableaux', element: <PeriodReportPage /> },
    { path: 'familles', element: <CategoriesPage /> },
    { path: 'controle', element: <AccountCheckPage /> },
  ],
}
