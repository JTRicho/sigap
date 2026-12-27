import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { usePatientInvoices } from '../hooks/useCash'
import { DeceasedDue } from './DeceasedNotice'
import { invoiceDuePath } from './cashPaths'
import { formatFcfa } from './money'

const STATUS: Record<string, { label: string; className: string }> = {
  PAID: { label: 'payée', className: 'bg-emerald-100 text-emerald-900' },
  ISSUED: { label: 'à payer', className: 'bg-amber-100 text-amber-900' },
  CANCELLED: { label: 'annulée', className: 'bg-slate-200 text-slate-700' },
}

/** Encadré « Factures » de la fiche patient (qui a payé quoi), avec le lien de facturation. */
export function PatientInvoicesCard({ patientId, deceased = false }: { patientId: string; deceased?: boolean }) {
  const canView = useCan('billing.view')
  const canBill = useCan('billing.create')
  const canCash = useCan('payment.create')
  const { data, isPending, isError, error } = usePatientInvoices(patientId, canView)
  if (!canView) return null

  return (
    <section aria-labelledby="invoices-title" className="rounded-sm border border-slate-200 p-4">
      <div className="flex items-center gap-3">
        <h3 id="invoices-title" className="text-base font-semibold text-slate-800">Factures</h3>
        {canBill && (
          <Link to={`/caisse/facturer?patient=${patientId}`} className="ml-auto text-sm font-medium text-(--mod) underline hover:bg-slate-100">
            Facturer
          </Link>
        )}
      </div>
      {deceased && <DeceasedDue patientId={patientId} />}
      {isPending ? (
        <p className="mt-2 text-sm text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="mt-2 text-sm text-red-800">{error.message}</p>
      ) : data.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">Aucune facture.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {data.map((i) => {
            const status = STATUS[i.status] ?? { label: i.status, className: 'bg-slate-100' }
            return (
              <li key={i.id} className="flex flex-wrap items-center gap-2 py-1.5">
                <Link
                  to={i.status === 'ISSUED' && canCash
                    ? invoiceDuePath(i.id, undefined, null, `/patients/${patientId}`)
                    : `/caisse/recu/${i.id}?retour=${encodeURIComponent(`/patients/${patientId}`)}`}
                  className="font-mono text-(--mod) underline"
                >
                  {i.invoice_number}
                </Link>
                <span className="text-slate-600">{formatDayTime(i.issued_at)}</span>
                <span className={`rounded-sm px-1.5 py-0.5 text-xs font-semibold ${status.className}`}>{status.label}</span>
                <span className="ml-auto font-mono">{formatFcfa(i.total_amount)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
