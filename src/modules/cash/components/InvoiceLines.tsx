import { formatFcfa } from './money'
import type { InvoiceInsurer, InvoiceItem } from '../types'

type Line = Pick<InvoiceItem, 'id' | 'description' | 'quantity' | 'line_total'> &
  Partial<Pick<InvoiceItem, 'coverage_rate' | 'patient_amount'>>

/**
 * Lignes d'une facture. Facture assurée : taux de prise en charge et part patient de chaque
 * ligne (ce que l'assureur demande sur la feuille de soins).
 */
export function InvoiceLines({ items, insured, cellClass, className }: { items: Line[]; insured: boolean; cellClass: string; className: string }) {
  return (
    <table className={className}>
      <thead className="text-slate-600">
        <tr>
          <th className={`${cellClass} font-medium`}>Acte</th>
          <th className={`${cellClass} text-center font-medium`}>Qté</th>
          <th className={`${cellClass} text-right font-medium`}>Montant</th>
          {insured && <th className={`${cellClass} text-right font-medium`}>Taux</th>}
          {insured && <th className={`${cellClass} text-right font-medium`}>Part patient</th>}
        </tr>
      </thead>
      <tbody>
        {items.map((i) => (
          <tr key={i.id}>
            <td className={cellClass}>{i.description}</td>
            <td className={`${cellClass} text-center`}>{i.quantity}</td>
            <td className={`${cellClass} text-right font-mono`}>{formatFcfa(i.line_total)}</td>
            {insured && <td className={`${cellClass} text-right font-mono`}>{Number(i.coverage_rate ?? 0)} %</td>}
            {insured && <td className={`${cellClass} text-right font-mono`}>{formatFcfa(i.patient_amount ?? i.line_total)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Assureur, carte, police, souscripteur et bon de prise en charge d'une facture assurée. */
export function InsuranceCardDetails({ insurer, priorAuthorization }: { insurer: InvoiceInsurer | null; priorAuthorization: string | null }) {
  if (!insurer) return null
  return (
    <>
      <dt className="text-slate-600">Assureur</dt><dd>{insurer.name} ({insurer.code}) · tarif assuré</dd>
      {insurer.cardNumber && (<><dt className="text-slate-600">Carte</dt><dd className="font-mono">{insurer.cardNumber}</dd></>)}
      {insurer.policyNumber && (<><dt className="text-slate-600">Police</dt><dd className="font-mono">{insurer.policyNumber}</dd></>)}
      {insurer.subscriberName && (<><dt className="text-slate-600">Souscripteur</dt><dd>{insurer.subscriberName}</dd></>)}
      {priorAuthorization && (<><dt className="text-slate-600">Bon de prise en charge</dt><dd className="font-mono">{priorAuthorization}</dd></>)}
    </>
  )
}
