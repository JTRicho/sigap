import { formatFcfa } from './money'
import type { InvoiceInsurer } from '../types'

/** Lignes « Part assureur » et « Part patient » d'une facture assurée (rien si non assurée). */
export function InsuranceShares({ insurer, insurerAmount, patientAmount }: { insurer: InvoiceInsurer | null; insurerAmount: number; patientAmount: number | null }) {
  if (!insurer) return null
  return (
    <>
      <dt>Part assureur ({insurer.code}{insurer.cardNumber ? ` · carte ${insurer.cardNumber}` : ''})</dt>
      <dd className="text-right font-mono">− {formatFcfa(insurerAmount)}</dd>
      <dt className="font-semibold">Part patient</dt>
      <dd className="text-right font-mono font-semibold">{formatFcfa(patientAmount)}</dd>
    </>
  )
}
