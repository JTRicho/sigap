import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { ConsultationPage } from './pages/ConsultationPage'
import { ConsultationStartPage } from './pages/ConsultationStartPage'
import { ConsultationsTodayPage } from './pages/ConsultationsTodayPage'
import { PrescriptionPrintPage } from './pages/PrescriptionPrintPage'

/** Routes du module Consultations (sous /consultations). */
export const consultationRoutes: RouteObject = {
  path: 'consultations',
  element: (
    <RequirePermission anyOf={['consultation.view']} what="les consultations">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    { index: true, element: <ConsultationsTodayPage /> },
    {
      path: 'nouvelle',
      element: (
        <RequirePermission anyOf={['consultation.create']} what="la rédaction d’une consultation">
          <ConsultationStartPage />
        </RequirePermission>
      ),
    },
    { path: ':consultationId', element: <ConsultationPage /> },
    { path: ':consultationId/ordonnance', element: <PrescriptionPrintPage /> },
  ],
}
