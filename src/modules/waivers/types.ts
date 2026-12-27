import type { Waiver } from '@/modules/cash/types'

/** Une dispense vue par un responsable : la demande, la facture et le patient. */
export interface WaiverCase extends Waiver {
  invoice_number: string
  invoice_total: number
  /** Part due par l'assureur (la dispense ne porte que sur la part du patient). */
  invoice_insurer_amount: number
  invoice_status: string
  /** Caissier qui a établi la facture (il ne décide pas non plus). */
  invoice_issued_by: string | null
  /** Reste à payer de la facture (avant la décision). */
  balance_due: number
  patient_name: string
  patient_number: string | null
}

export interface WaiverReportLine {
  id: string
  decided_at: string
  invoice_number: string
  patient_name: string
  patient_number: string
  reason_type: WaiverCase['reason_type']
  /** Part du patient sur la facture, avant la dispense. */
  patient_amount: number
  amount: number
  requested_by_name: string
  decided_by_name: string
  decision_note: string | null
}

/** Rapport mensuel des dispenses accordées. */
export interface WaiverReport {
  month: string
  granted_count: number
  granted_amount: number
  refused_count: number
  /** Accordées ce mois, mais dont la facture a été annulée depuis. */
  cancelled_count: number
  cancelled_amount: number
  previous_amount: number
  by_reason: { reason_type: WaiverCase['reason_type']; count: number; amount: number }[]
  by_decider: { name: string; count: number; amount: number }[]
  lines: WaiverReportLine[]
}
