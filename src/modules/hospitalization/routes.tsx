import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { AdmissionRequestPage } from './pages/AdmissionRequestPage'
import { CarePlanPage } from './pages/CarePlanPage'
import { DischargeReportPage } from './pages/DischargeReportPage'
import { HospitalizationIndex } from './pages/HospitalizationIndex'
import { InstallPage } from './pages/InstallPage'
import { RoomsPage } from './pages/RoomsPage'
import { StayPage } from './pages/StayPage'

/** Routes du module Hospitalisation (sous /hospitalisation). */
export const hospitalizationRoutes: RouteObject = {
  path: 'hospitalisation',
  element: (
    <RequirePermission anyOf={['hospitalization.view', 'admin.manage_settings']} what="l’espace d’hospitalisation">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    { index: true, element: <HospitalizationIndex /> },
    {
      path: 'chambres',
      element: (
        <RequirePermission anyOf={['admin.manage_settings']} what="les chambres et les lits">
          <RoomsPage />
        </RequirePermission>
      ),
    },
    {
      path: 'demande',
      element: (
        <RequirePermission anyOf={['hospitalization.request']} what="la demande d’hospitalisation">
          <AdmissionRequestPage />
        </RequirePermission>
      ),
    },
    {
      path: 'demandes/:admissionId/lit',
      element: (
        <RequirePermission anyOf={['hospitalization.admit', 'hospitalization.manage_beds']} what="l’installation des patients">
          <InstallPage />
        </RequirePermission>
      ),
    },
    {
      path: 'plan-de-soins',
      element: (
        <RequirePermission anyOf={['hospitalization.view_record']} what="le plan de soins">
          <CarePlanPage />
        </RequirePermission>
      ),
    },
    {
      path: 'sejours/:admissionId',
      element: (
        <RequirePermission anyOf={['hospitalization.view_record']} what="les dossiers d’hospitalisation">
          <StayPage />
        </RequirePermission>
      ),
    },
    {
      path: 'sejours/:admissionId/compte-rendu',
      element: (
        <RequirePermission anyOf={['hospitalization.view_record']} what="les dossiers d’hospitalisation">
          <DischargeReportPage />
        </RequirePermission>
      ),
    },
  ],
}
