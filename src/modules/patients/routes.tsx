import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { PatientCreatePage } from './pages/PatientCreatePage'
import { PatientEditPage } from './pages/PatientEditPage'
import { PatientListPage } from './pages/PatientListPage'
import { PatientRecordPage } from './pages/PatientRecordPage'

/** Routes du module Patients (sous /patients). */
export const patientRoutes: RouteObject = {
  path: 'patients',
  element: (
    <RequirePermission anyOf={['patient.view']} what="l'espace « Patients »">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    { index: true, element: <PatientListPage /> },
    {
      path: 'nouveau',
      element: (
        <RequirePermission anyOf={['patient.create']} what="l'enregistrement des patients">
          <PatientCreatePage />
        </RequirePermission>
      ),
    },
    { path: ':patientId', element: <PatientRecordPage /> },
    {
      path: ':patientId/modifier',
      element: (
        <RequirePermission anyOf={['patient.update']} what="la modification des fiches patients">
          <PatientEditPage />
        </RequirePermission>
      ),
    },
  ],
}
