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
  /** Prix non assuré TTC d'un côté (null : acte désactivé au catalogue des prix). */
  price: number | null
}

export type ImagingOrderRow = Tables['imaging_orders']['Row']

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
}

/** Demande d'imagerie avec ses examens. */
export interface ImagingOrder extends ImagingOrderRow {
  prescriber_name: string | null
  items: ImagingOrderItem[]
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
