import type { RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { ExamsPage } from './pages/ExamsPage'

/** Résultats des examens demandés par la personne connectée : biologie et radiologie (sous /examens). */
export const examRoutes: RouteObject = {
  path: 'examens',
  element: <RequirePermission anyOf={['lab.request', 'imaging.request']} what="les résultats d’examens"><ExamsPage /></RequirePermission>,
}
