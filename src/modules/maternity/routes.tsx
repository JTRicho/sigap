import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { AdmissionPage } from './pages/AdmissionPage'
import { DeliveryPage } from './pages/DeliveryPage'
import { MaternityBoardPage } from './pages/MaternityBoardPage'
import { PregnancyNewPage } from './pages/PregnancyNewPage'
import { PregnancyPage } from './pages/PregnancyPage'

/** Routes du module Maternité (sous /maternite). */
export const maternityRoutes: RouteObject = {
  path: 'maternite',
  element: (
    <RequirePermission anyOf={['maternity.view']} what="l’espace de la maternité">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    { index: true, element: <MaternityBoardPage /> },
    {
      path: 'grossesses/nouvelle',
      element: (
        <RequirePermission anyOf={['maternity.follow_pregnancy']} what="l’ouverture d’un suivi de grossesse">
          <PregnancyNewPage />
        </RequirePermission>
      ),
    },
    { path: 'grossesses/:pregnancyId', element: <PregnancyPage /> },
    {
      path: 'admission',
      element: (
        <RequirePermission anyOf={['maternity.record_delivery']} what="l’admission en salle de naissance">
          <AdmissionPage />
        </RequirePermission>
      ),
    },
    { path: 'accouchements/:deliveryId', element: <DeliveryPage /> },
  ],
}
