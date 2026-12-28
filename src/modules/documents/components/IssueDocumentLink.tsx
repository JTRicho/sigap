import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { newDocumentPath } from './documentDisplay'

/** « Délivrer un document » depuis une consultation, un séjour, les urgences, la maternité ou le bloc. */
export function IssueDocumentLink({ patientId, ...origin }: { patientId: string; consultation?: string; sejour?: string; venue?: string; accouchement?: string; intervention?: string; grossesse?: string }) {
  const medical = useCan('document.issue_medical')
  const presence = useCan('document.issue_presence')
  if (!medical && !presence) return null
  return (
    <Link to={newDocumentPath(patientId, origin)} className="inline-flex min-h-9 items-center rounded-sm border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50">
      Délivrer un document
    </Link>
  )
}
