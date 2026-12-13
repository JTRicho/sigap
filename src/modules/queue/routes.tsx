import type { RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { QueueBoardPage } from './pages/QueueBoardPage'

/** Routes du module File d'attente (sous /file-attente). */
export const queueRoutes: RouteObject = {
  path: 'file-attente',
  element: (
    <RequirePermission anyOf={['queue.view']} what="les files d’attente">
      <QueueBoardPage />
    </RequirePermission>
  ),
}
