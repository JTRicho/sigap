import { Link } from 'react-router'
import { formatDate } from '@/core/format/dates'
import { useStaysToCheck } from '../hooks/useCash'

/** Séjours dont la facture ne correspond plus (départ corrigé, lit changé, soin noté par erreur). Rien n'est affiché s'il n'y en a pas. */
export function StaysToCheck({ facilityId }: { facilityId: string }) {
  const toCheck = useStaysToCheck(facilityId)
  if (toCheck.isError) return <p role="alert" className="text-sm text-red-800">Factures d’hospitalisation à vérifier : {toCheck.error.message}</p>
  if (!toCheck.data || toCheck.data.length === 0) return null
  return (
    <section aria-labelledby="sejours-a-verifier" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-slate-900">
      <h2 id="sejours-a-verifier" className="font-semibold text-amber-950">Factures d’hospitalisation à vérifier ({toCheck.data.length})</h2>
      <p className="mb-2">
        Le séjour a été corrigé après le paiement. Le directeur financier ouvre la session de caisse, annule la facture,
        puis la caisse encaisse de nouveau le bon montant.
      </p>
      <ul className="divide-y divide-amber-200">
        {toCheck.data.map((s) => (
          <li key={s.admission_id} className="py-1.5">
            <strong>{s.patient_name}</strong> <span className="font-mono text-xs">{s.patient_number}</span> · {s.admission_number}
            {s.mismatched_nights > 0 && ` · ${s.mismatched_nights} nuit${s.mismatched_nights > 1 ? 's' : ''} en trop ou au mauvais prix`}
            {s.mismatched_cares > 0 && ` · ${s.mismatched_cares} soin${s.mismatched_cares > 1 ? 's' : ''} noté${s.mismatched_cares > 1 ? 's' : ''} par erreur`}
            {(s.invoices ?? []).map((i) => (
              <span key={i.invoice_id} className="block">
                Facture <Link to={`/caisse/recu/${i.invoice_id}`} className="font-mono underline">{i.invoice_number}</Link>
                {i.nights.length > 0 && ` : nuit${i.nights.length > 1 ? 's' : ''} du ${i.nights.map((n) => formatDate(n)).join(', ')}`}
                {i.error_cares > 0 && ` : ${i.error_cares} soin${i.error_cares > 1 ? 's' : ''} en erreur`}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </section>
  )
}
