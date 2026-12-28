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
  /** Prix non assuré TTC (null : acte désactivé au catalogue des prix, ou prix pas demandé). */
  price: number | null
}

export type LabOrderRow = Tables['lab_orders']['Row']

/** Demande d'examens avec ses lignes, telle que l'affichent le dossier et le détail. */
export interface LabOrder extends LabOrderRow {
  prescriber_name: string | null
  /** Une valeur critique dans un résultat validé. */
  critical: boolean
  items: LabOrderItem[]
}

export interface LabOrderItem {
  id: string
  status: LabItemStatus
  test_name: string
  test_code: string
  not_done_reason: string | null
  /** Résultats validés en vigueur, dans l'ordre du compte rendu ; vide tant que rien n'est validé. */
  results: LabOrderResult[]
}

export interface LabOrderResult {
  name: string
  value_numeric: number | null
  value_text: string | null
  unit: string | null
  reference_low: number | null
  reference_high: number | null
  reference_text: string | null
  flag: string | null
}

/** Origine d'une demande : au plus une consultation, une CPN ou une intervention. */
export interface LabOrigin {
  consultationId?: string
  antenatalVisitId?: string
  surgeryId?: string
}

/** DEFERRED : la caisse a accepté d'encaisser plus tard ; le service peut faire l'examen. */
export type LabBillingStatus = 'NOT_BILLED' | 'DUE' | 'WAIVER_PENDING' | 'PAID' | 'WAIVED' | 'DEFERRED'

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
  /** Méthode et commentaire d'interprétation figés à la validation. */
  method: string | null
  interpretation: string | null
  /** Appels notés pour une valeur critique (toutes versions). */
  calls: LabCriticalCall[]
  parameters: LabParameterWithRanges[]
  /** Toutes les versions lisibles (le prescripteur ne voit que les versions validées). */
  results: LabResult[]
  notes: LabNote[]
}

export interface LabOrderDetail {
  order: LabOrderRow
  prescriber_name: string | null
  /** Qui a marqué les résultats comme vus. */
  seen_by_name: string | null
  items: LabItemDetail[]
  samples: LabSample[]
  handovers: LabHandover[]
}

export type LabContactMethod = 'PHONE' | 'IN_PERSON' | 'OTHER'

export interface LabCriticalCall {
  id: string
  version: number
  called_at: string
  called_by_name: string | null
  contacted_name: string
  contact_method: LabContactMethod
  outcome: 'REACHED' | 'NO_ANSWER'
  read_back: boolean
  /** Valeurs critiques transmises lors de cet appel. */
  critical_values: { parameter_id: string; name: string; value: string; unit: string | null }[]
  note: string | null
}

export interface LabHandover {
  id: string
  handed_at: string
  handed_by_name: string | null
  recipient_kind: 'PATIENT' | 'COMPANION'
  recipient_name: string | null
  id_checked: boolean
  id_document: string | null
  note: string | null
  items: { id: string; version: number }[]
}

/** Valeur saisie pour un paramètre (texte tel que tapé ; vide = non rendu). */
export interface LabValueInput {
  parameter_id: string
  value: string
}

// -----------------------------------------------------------------------------
// Catalogue du laboratoire (examens, paramètres, valeurs de référence)
// -----------------------------------------------------------------------------
export type LabResultType = 'NUMERIC' | 'CHOICE' | 'TEXT'

export interface LabCatalogParameter extends LabParameter {
  ranges: LabRange[]
}

/** Examen du catalogue avec son acte de prix et ses paramètres (actifs ou non). */
export interface LabCatalogTest extends Omit<Tables['lab_tests']['Row'], 'section'> {
  section: LabSection
  service: { id: string; code: string; name: string; unit_price: number; tax_rate: number; is_active: boolean; price_to_set?: boolean } | null
  parameters: LabCatalogParameter[]
}

/** Acte « Laboratoire » du catalogue des prix, et l'examen qui l'utilise déjà. */
export interface LabServiceChoice {
  id: string
  code: string
  name: string
  unit_price: number
  /** Vrai : prix pas encore fixé par les finances. */
  price_to_set?: boolean
  tax_rate: number
  is_active: boolean
  used_by_test_id: string | null
}

export interface LabTestInput {
  id?: string
  serviceCatalogId: string
  code: string
  name: string
  section: LabSection
  sampleType: string
  turnaroundMinutes: number | null
  displayOrder: number
  isActive: boolean
  method?: string | null
  interpretation?: string | null
  expectedUpdatedAt?: string
}

/** Une ligne de l'historique du catalogue ; REPLACE = nouvelle grille de valeurs de référence. */
export interface LabCatalogChange {
  occurred_at: string
  table_name: 'lab_tests' | 'lab_test_parameters' | 'lab_reference_ranges'
  action: 'INSERT' | 'UPDATE' | 'DELETE' | 'REPLACE'
  user_name: string
  parameter_name: string | null
  changed_fields: string[] | null
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | Record<string, unknown>[] | null
}

export interface LabParameterInput {
  id?: string
  labTestId: string
  code: string
  name: string
  resultType: LabResultType
  unit: string | null
  decimals: number
  choices: string[] | null
  normalChoices: string[] | null
  isRequired: boolean
  displayOrder: number
  isActive: boolean
  defaultChoice?: string | null
  plausibleMin?: number | null
  plausibleMax?: number | null
  expectedUpdatedAt?: string
}

export interface LabRangeInput {
  sex: 'M' | 'F' | null
  age_min_days: number
  age_max_days: number | null
  low: number | null
  high: number | null
  critical_low: number | null
  critical_high: number | null
}

/** Demande dont des résultats validés attendent d'être vus par un médecin. */
export interface LabResultsToSee {
  id: string
  order_number: string
  priority: LabPriority
  status: string
  requested_at: string
  updated_at: string
  prescriber_id: string
  prescriber_name: string | null
  patient: { id: string; last_name: string; first_name: string; patient_number: string } | null
  validated_tests: string[]
  not_done_tests: string[]
  /** Examens pas encore rendus (ni validés ni « non réalisés »). */
  pending_count: number
  critical: boolean
}
