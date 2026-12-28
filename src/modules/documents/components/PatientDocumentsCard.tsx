import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatFullDayTime } from '@/core/format/dates'
import { usePatientDocuments } from '../hooks/useDocuments'
import { KIND_LABELS, documentPath, newDocumentPath } from './documentDisplay'

/** Fiche patient : certificats et attestations délivrés, et le bouton pour en délivrer un. */
export function PatientDocumentsCard({ patientId }: { patientId: string }) {
  const permissions = useAuth().user?.permissions ?? []
  const canIssue = permissions.includes('document.issue_medical') || permissions.includes('document.issue_presence')
  const canSee = canIssue || permissions.includes('document.view')
  const { data, isPending, isError, error } = usePatientDocuments(patientId, canSee)
  if (!canSee) return null
  return (
    <section aria-labelledby="issued-documents-title" className="rounded-sm border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="issued-documents-title" className="text-base font-semibold text-slate-800">Certificats et attestations</h3>
        {canIssue && (
          <Link to={newDocumentPath(patientId)} className="ml-auto inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white hover:brightness-95">
            Délivrer un document
          </Link>
        )}
      </div>
      {isPending ? <p className="mt-2 text-sm text-slate-600">Chargement…</p>
        : isError ? <p role="alert" className="mt-2 text-sm text-red-800">{error.message}</p>
        : data.length === 0 ? <p className="mt-2 text-sm text-slate-600">Aucun document délivré.</p>
        : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {data.map((d) => (
              <li key={d.id} className="py-2">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  {d.can_open ? <Link to={documentPath(d.id)} className="font-semibold text-(--mod) underline">{KIND_LABELS[d.kind]}</Link> : <span className="font-semibold text-slate-800">{KIND_LABELS[d.kind]}</span>}
                  <span className="font-mono text-xs text-slate-600">{d.document_number}</span>
                  {d.status === 'CANCELLED' && <span className="rounded-sm bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-900">Annulé</span>}
                  <span className="ml-auto text-xs text-slate-600">{[formatFullDayTime(d.signed_at), d.signer_name].filter(Boolean).join(' · ')}</span>
                </div>
                {d.status === 'CANCELLED' && (d.cancel_reason || d.replaced_by_number) && (
                  <p className="text-xs text-slate-600">{d.cancel_reason}{d.replaced_by_number && `${d.cancel_reason ? '. ' : ''}Remplacé par ${d.replaced_by_number}`}</p>
                )}
                {d.status === 'ISSUED' && d.prints === 0 && <p className="text-xs text-amber-900">Pas encore imprimé</p>}
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}
