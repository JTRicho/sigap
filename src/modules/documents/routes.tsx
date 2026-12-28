import type { RouteObject } from 'react-router'
import { RequirePermission } from '@/core/auth/RequirePermission'
import { DocumentPage } from './pages/DocumentPage'
import { NewDocumentPage } from './pages/NewDocumentPage'
import { RegisterPage } from './pages/RegisterPage'

/** Certificats et attestations : registre, lecture, délivrance depuis un patient. */
export const documentRoutes: RouteObject[] = [
  {
    path: 'documents',
    element: (
      <RequirePermission anyOf={['document.view_register']} what="le registre des certificats et attestations">
        <RegisterPage />
      </RequirePermission>
    ),
  },
  {
    path: 'documents/:documentId',
    element: (
      <RequirePermission anyOf={['document.view', 'document.issue_presence']} what="les certificats et attestations">
        <DocumentPage />
      </RequirePermission>
    ),
  },
  {
    path: 'patients/:patientId/documents/nouveau',
    element: (
      <RequirePermission anyOf={['document.issue_medical', 'document.issue_maternity', 'document.issue_presence']} what="la délivrance des documents">
        <NewDocumentPage />
      </RequirePermission>
    ),
  },
]
