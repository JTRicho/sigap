import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { useCancelUnpaidInvoice, useEmergenciesToCheck, useStaysToCheck } from '../hooks/useCash'
import type { InvoiceToCheck } from '../types'
import { nightsText } from './nights'

/** Ce qu'il est possible de faire : la base refuse d'annuler un paiement dont la session de caisse est clôturée. */
function NextStep({ invoice }: { invoice: InvoiceToCheck }) {
  const canCancel = useCan('billing.cancel')
  const cancel = useCancelUnpaidInvoice()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  if (invoice.redo_pending) return <p>Le soin est à refaire : attendez qu’il soit noté avant d’annuler. La facture sera alors juste.</p>
  if (invoice.session_status === 'CLOSED') {
    return (
      <p>
        Payée le {formatDayTime(invoice.paid_at ?? '')}, caisse déjà clôturée : cette facture ne peut plus être annulée dans SIGAP.
        Le directeur financier décide de la suite avec le patient.
      </p>
    )
  }
  if (invoice.session_status === 'OPEN') {
    const where = `session de ${invoice.cashier_name ?? 'caisse'}`
    return (
      <p>
        À faire avant la clôture de la caisse : le directeur financier annule la facture
        ({canCancel ? <Link to={`/finances/sessions/${invoice.session_id}`} className="font-medium underline">{where}</Link> : `Finances, ${where}`}),
        l’argent est rendu, puis la caisse refait la facture s’il reste quelque chose à payer.
      </p>
    )
  }
  if (!canCancel) return <p>Aucun paiement sur cette facture : le directeur financier peut l’annuler, puis la caisse la refait si besoin.</p>
  if (!open) return <button type="button" className="font-medium underline" onClick={() => setOpen(true)}>Annuler la facture {invoice.invoice_number}</button>
  return (
    <form noValidate aria-label={`Annuler la facture ${invoice.invoice_number}`} className="mt-1 flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault()
      if (cancel.isPending) return
      if (reason.trim() === '') return setFormError('Indiquez le motif.')
      setFormError(null)
      cancel.mutate({ invoiceId: invoice.invoice_id, reason })
    }}>
      <TextField label="Motif de l’annulation" autoFocus className="min-w-72 flex-1" maxLength={300} value={reason} disabled={cancel.isPending}
        onChange={(e) => setReason(e.target.value)} />
      <Button type="submit" variant="dark" disabled={cancel.isPending}>Annuler la facture</Button>
      <Button variant="outline" disabled={cancel.isPending} onClick={() => setOpen(false)}>Fermer</Button>
      {(formError ?? cancel.error?.message) && <p role="alert" className="w-full text-red-800">{formError ?? cancel.error?.message}</p>}
    </form>
  )
}

interface Row { key: string; patientName: string; patientNumber: string; number: string; invoices: InvoiceToCheck[] }

/** Factures à vérifier. Rien n'est affiché s'il n'y en a pas. */
function ToCheck({ id, title, note, error, rows }: { id: string; title: string; note: string; error: Error | null; rows: Row[] | undefined }) {
  const { pathname } = useLocation()
  if (error && !rows) return <p role="alert" className="text-sm text-red-800">{title} : {error.message}</p>
  if (!rows || rows.length === 0) return null
  return (
    <section aria-labelledby={id} className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-slate-900">
      <h2 id={id} className="font-semibold text-amber-950">{title} ({rows.length})</h2>
      <p>{note}</p>
      <ul className="divide-y divide-amber-200">
        {rows.map((s) => (
          <li key={s.key} className="space-y-1 py-2">
            <strong>{s.patientName}</strong> <span className="font-mono text-xs">{s.patientNumber}</span> · {s.number}
            {s.invoices.map((i) => (
              <div key={i.invoice_id}>
                <p>
                  Facture <Link to={`/caisse/recu/${i.invoice_id}?retour=${encodeURIComponent(pathname)}`} className="font-mono underline">{i.invoice_number}</Link>
                  {i.nights.length > 0 && ` : ${i.nights.length} nuit${i.nights.length > 1 ? 's' : ''} en trop ou au mauvais prix (${nightsText(i.nights)})`}
                  {i.error_cares > 0 && ` : ${i.error_cares} soin${i.error_cares > 1 ? 's' : ''} noté${i.error_cares > 1 ? 's' : ''} par erreur`}
                </p>
                <NextStep invoice={i} />
              </div>
            ))}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Séjours corrigés après la facture (départ corrigé, lit changé, soin noté par erreur). */
export function StaysToCheck({ facilityId }: { facilityId: string }) {
  const { data, error } = useStaysToCheck(facilityId)
  return (
    <ToCheck id="sejours-a-verifier" title="Factures d’hospitalisation à vérifier" note="Le séjour a été corrigé après la facture." error={error}
      rows={data?.map((s) => ({ key: s.admission_id, patientName: s.patient_name, patientNumber: s.patient_number, number: s.admission_number, invoices: s.invoices ?? [] }))} />
  )
}

/** Passages aux urgences dont un soin facturé a ensuite été signalé en erreur. */
export function EmergenciesToCheck({ facilityId }: { facilityId: string }) {
  const { data, error } = useEmergenciesToCheck(facilityId)
  return (
    <ToCheck id="urgences-a-verifier" title="Factures des urgences à vérifier" note="Un soin facturé a ensuite été signalé comme noté par erreur." error={error}
      rows={data?.map((v) => ({ key: v.visit_id, patientName: v.patient_name, patientNumber: v.patient_number, number: v.visit_number, invoices: v.invoices ?? [] }))} />
  )
}
