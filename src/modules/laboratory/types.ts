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

type Functions = Database['public']['Functions']

/** Ligne de la liste de travail du laboratoire. */
/** Les fonctions SQL « RETURNS TABLE » sont typées non nulles par le générateur : on rétablit les colonnes facultatives. */
export type LabWorklistRow = Omit<Functions['lab_worklist']['Returns'][number], 'completed_at' | 'prescriber_name' | 'patient_birth_date'> & {
  completed_at: string | null
  prescriber_name: string | null
  patient_birth_date: string | null
}

export type LabParameter = Tables['lab_test_parameters']['Row']
export type LabRange = Tables['lab_reference_ranges']['Row']
export type LabResult = Tables['lab_results']['Row']
export type LabNote = Tables['lab_result_notes']['Row']
export type LabSampleRow = Tables['lab_samples']['Row']
export type LabResultFlag = 'NORMAL' | 'LOW' | 'HIGH' | 'CRITICAL_LOW' | 'CRITICAL_HIGH' | 'ABNORMAL'

export interface LabSample extends LabSampleRow {
  collector_name: string | null
}

export interface LabParameterWithRanges extends LabParameter {
  ranges: LabRange[]
}

/** Examen d'une demande, avec ce qu'il faut pour le prélever, saisir, valider et corriger. */
export interface LabItemDetail {
  id: string
  status: LabItemStatus
  version: number
  updated_at: string
  sample_id: string | null
  entered_at: string | null
  entered_by_name: string | null
  validated_at: string | null
  validated_by_name: string | null
  correction_reason: string | null
  not_done_reason: string | null
  test: {
    id: string
    code: string
    name: string
    sample_type: string
    display_order: number
  }
  parameters: LabParameterWithRanges[]
  /** Toutes les versions lisibles (le prescripteur ne voit que les versions validées). */
  results: LabResult[]
  notes: LabNote[]
}

export interface LabOrderDetail {
  order: LabOrderRow
  prescriber_name: string | null
  items: LabItemDetail[]
  samples: LabSample[]
}

/** Valeur saisie pour un paramètre (texte tel que tapé ; vide = non rendu). */
export interface LabValueInput {
  parameter_id: string
  value: string
}
