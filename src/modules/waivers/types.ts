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
