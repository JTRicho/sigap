import type { Database } from '@/core/supabase/database.types'
import type { LabBillingStatus } from '@/modules/laboratory/types'

type Tables = Database['public']['Tables']
type Functions = Database['public']['Functions']

export type ImagingPriority = 'ROUTINE' | 'URGENT'
export type ImagingOrderStatus = 'REQUESTED' | 'IN_PROGRESS' | 'PARTIAL' | 'COMPLETED' | 'CANCELLED'
export type ImagingItemStatus = 'PENDING' | 'PERFORMED' | 'REPORTED' | 'VALIDATED' | 'NOT_DONE'
export type ImagingModality = 'XRAY' | 'ULTRASOUND' | 'CT' | 'MRI' | 'MAMMOGRAPHY' | 'FLUOROSCOPY'
export type ImagingSide = 'LEFT' | 'RIGHT' | 'BOTH'
/** Même état de paiement qu'au laboratoire. */
export type ImagingBillingStatus = LabBillingStatus

/** Examen proposé au prescripteur, avec son prix indicatif (tarif non assuré, taxes comprises). */
export interface ImagingExamChoice {
  id: string
  code: string
  name: string
  modality: ImagingModality
  uses_radiation: boolean
  requires_side: boolean
  uses_contrast: boolean
  preparation: string | null
  /** Prix non assuré TTC d'un côté (null : acte désactivé au catalogue des prix, ou prix pas demandé). */
  price: number | null
}

export type ImagingOrderRow = Tables['imaging_orders']['Row']

/** Image ou PDF joint à une réalisation ; WITHDRAWN : retiré, plus ouvrable, motif gardé. */
export type ImagingFile = Pick<Tables['imaging_files']['Row'],
  'id' | 'performance_id' | 'storage_path' | 'file_name' | 'mime_type' | 'size_bytes' | 'status' | 'added_at' | 'withdrawn_at' | 'withdraw_reason'>

export interface ImagingOrderItem {
  id: string
  status: ImagingItemStatus
  side: ImagingSide | null
  version: number
  not_done_reason: string | null
  exam_id: string
  exam_name: string
  uses_contrast: boolean
  preparation: string | null
  /** Compte rendu validé en vigueur signalé « résultat grave ». */
  critical: boolean
  /** Conclusion du compte rendu validé en vigueur. */
  conclusion: string | null
  performance_id: string | null
  /** Fichiers joints, du plus ancien au plus récent (retirés et anciennes réalisations compris). */
  files: ImagingFile[]
}

/** Demande d'imagerie avec ses examens. */
export interface ImagingOrder extends ImagingOrderRow {
  prescriber_name: string | null
  items: ImagingOrderItem[]
}

export type ImagingPregnancyAnswer = 'NO' | 'POSSIBLE' | 'YES'

/** Réalisation d'un examen ; REJECTED : à refaire, elle reste lisible avec sa dose. */
export type ImagingPerformance = Omit<Tables['imaging_performances']['Row'], 'performed_by' | 'rejected_by'> & {
  performed_by_name: string | null
  rejected_by_name: string | null
}

/** Compte rendu, par version ; le brouillon n'est lu que par la radiologie. */
export type ImagingReport = Tables['imaging_reports']['Row'] & {
  written_by_name: string | null
  validated_by_name: string | null
}

export type ImagingExam = Tables['imaging_exams']['Row']

export interface ImagingItemDetail extends ImagingOrderItem {
  updated_at: string
  exam: Pick<ImagingExam, 'modality' | 'uses_radiation' | 'uses_contrast' | 'report_technique' | 'report_findings' | 'report_conclusion'>
  /** De la plus ancienne à la plus récente. */
  performances: ImagingPerformance[]
  /** De la version 1 à la plus récente. */
  reports: ImagingReport[]
}

/** Demande dont des comptes rendus n'ont pas encore été vus par un médecin. */
export interface ImagingToRead {
  id: string
  order_number: string
  priority: ImagingPriority
  requested_at: string
  prescriber_name: string | null
  patient: { id: string; last_name: string; first_name: string; patient_number: string } | null
  /** Examens (avec le côté) dont le compte rendu est validé ; corrected : une version précédente existait. */
  validated: { label: string; critical: boolean; corrected: boolean }[]
  not_done: string[]
  /** Examens dont le compte rendu a été annulé, sans nouveau compte rendu validé. */
  retracted: string[]
  pending_count: number
}

export interface ImagingOrderDetail extends Omit<ImagingOrder, 'items'> {
  seen_by_name: string | null
  facility: { name: string; address: string | null; phone: string | null } | null
  items: ImagingItemDetail[]
}

/** Examen du catalogue de la radiologie, avec l'acte qui porte son prix. */
export interface ImagingCatalogExam extends ImagingExam {
  service: { code: string; unit_price: number; tax_rate: number; is_active: boolean; price_to_set?: boolean } | null
}

/** Acte « Imagerie » du catalogue des prix, et l'examen qui l'utilise déjà. */
export interface ImagingServiceChoice {
  id: string
  code: string
  name: string
  unit_price: number
  /** Vrai : prix pas encore fixé par les finances. */
  price_to_set?: boolean
  tax_rate: number
  is_active: boolean
  used_by_exam_id: string | null
}

/** Origine d'une demande : au plus une consultation, une CPN ou une intervention. */
export interface ImagingOrigin {
  consultationId?: string
  antenatalVisitId?: string
  surgeryId?: string
}

export interface ImagingItemInput {
  exam_id: string
  side: ImagingSide | null
}

export interface ImagingOrderBilling {
  status: ImagingBillingStatus
  invoice_number: string | null
}

/** Faut-il poser la question de la grossesse, et une grossesse suivie ici est-elle en cours ? */
export interface PregnancyCheck {
  question: boolean
  known: boolean
}

export interface ImagingWorklistItem {
  id: string
  name: string
  modality: ImagingModality
  side: ImagingSide | null
  status: ImagingItemStatus
}

/** Ligne de la liste de la radiologie (les colonnes facultatives sont typées non nulles par le générateur). */
export type ImagingWorklistRow = Omit<Functions['imaging_worklist']['Returns'][number],
  'items' | 'scheduled_at' | 'completed_at' | 'prescriber_name' | 'patient_birth_date' | 'payment' | 'priority' | 'status'> & {
  priority: ImagingPriority
  status: ImagingOrderStatus
  scheduled_at: string | null
  completed_at: string | null
  prescriber_name: string | null
  patient_birth_date: string | null
  payment: ImagingBillingStatus
  items: ImagingWorklistItem[]
}
