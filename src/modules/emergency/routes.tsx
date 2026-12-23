import { Outlet, type RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { ArrivalPage, UnknownArrivalPage } from './pages/ArrivalPage'
import { EmergencyIndex } from './pages/EmergencyIndex'
import { IdentityPage } from './pages/IdentityPage'
import { RecordPage } from './pages/RecordPage'
import { TriagePage } from './pages/TriagePage'
import { TriageSettingsPage } from './pages/TriageSettingsPage'

/** Routes du module Urgences (sous /urgences). */
export const emergencyRoutes: RouteObject = {
  path: 'urgences',
  element: (
    <RequirePermission anyOf={['emergency.view', 'admin.manage_settings']} what="les urgences">
      <Outlet />
    </RequirePermission>
  ),
  children: [
    { index: true, element: <EmergencyIndex /> },
    { path: 'reglages', element: <RequirePermission anyOf={['admin.manage_settings']} what="les réglages du tri"><TriageSettingsPage /></RequirePermission> },
    { path: 'arrivee', element: <RequirePermission anyOf={['emergency.register']} what="l’enregistrement des arrivées"><ArrivalPage /></RequirePermission> },
    { path: 'inconnu', element: <RequirePermission anyOf={['emergency.register']} what="l’enregistrement des arrivées"><UnknownArrivalPage /></RequirePermission> },
    { path: ':visitId', element: <RequirePermission anyOf={['emergency.view_record']} what="les dossiers des urgences"><RecordPage /></RequirePermission> },
    { path: ':visitId/tri', element: <RequirePermission anyOf={['emergency.triage']} what="le tri"><TriagePage /></RequirePermission> },
    { path: ':visitId/identite', element: <RequirePermission anyOf={['emergency.triage', 'emergency.treat']} what="l’identité des patients"><IdentityPage /></RequirePermission> },
  ],
}
