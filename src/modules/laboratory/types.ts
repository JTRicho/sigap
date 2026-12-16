import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']

export type LabPriority = 'ROUTINE' | 'URGENT'
export type LabOrderStatus = 'REQUESTED' | 'IN_PROGRESS' | 'PARTIAL' | 'COMPLETED' | 'CANCELLED'
export type LabItemStatus = 'PENDING' | 'COLLECTED' | 'ENTERED' | 'VALIDATED' | 'NOT_DONE'
export type LabSection = 'HEMATOLOGY' | 'BIOCHEMISTRY' | 'SEROLOGY' | 'PARASITOLOGY' | 'MICROBIOLOGY' | 'URINE' | 'HORMONOLOGY' | 'OTHER'

/** Examen proposé au prescripteur, avec son prix indicatif (tarif non assuré, taxes comprises). */
export interface LabTestChoice {
  id: string
  code: string
  name: string
  section: LabSection
  sample_type: string
  turnaround_minutes: number | null
  /** Prix non assuré TTC (null : acte désactivé au catalogue des prix). */
  price: number | null
}

export type LabOrderRow = Tables['lab_orders']['Row']

/** Demande d'examens avec ses lignes, telle que l'affichent le dossier et le détail. */
export interface LabOrder extends LabOrderRow {
  prescriber_name: string | null
  items: LabOrderItem[]
}

export interface LabOrderItem {
  id: string
  status: LabItemStatus
  test_name: string
  test_code: string
  not_done_reason: string | null
}

/** Origine d'une demande : au plus une consultation, une CPN ou une intervention. */
export interface LabOrigin {
  consultationId?: string
  antenatalVisitId?: string
  surgeryId?: string
}

export type LabBillingStatus = 'NOT_BILLED' | 'DUE' | 'WAIVER_PENDING' | 'PAID' | 'WAIVED'

export interface LabOrderBilling {
  status: LabBillingStatus
  invoice_number: string | null
  waived_in_full?: boolean
}
