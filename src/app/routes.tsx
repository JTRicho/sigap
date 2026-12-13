import type { RouteObject } from 'react-router'
import { AppShell } from '@/core/layout/AppShell'
import { HomePage } from './HomePage'
import { NotFoundPage } from './NotFoundPage'

/** Table des routes. Chaque module ajoutera ses propres routes ici. */
export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { index: true, element: <HomePage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
