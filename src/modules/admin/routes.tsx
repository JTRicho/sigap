import type { RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { JournalPage } from './pages/JournalPage'

/** Routes du module Administration (sous /administration). Les autres réglages viendront s'y ajouter. */
export const adminRoutes: RouteObject = {
  path: 'administration',
  element: (
    <RequirePermission anyOf={['audit.view']} what="le journal des actions">
      <JournalPage />
    </RequirePermission>
  ),
}
