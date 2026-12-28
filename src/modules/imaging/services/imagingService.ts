import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { Json } from '@/core/supabase/database.types'
import { PATIENT_ORDERS_LIMIT, examLabel } from '../components/imagingDisplay'
import type { ImagingMime } from '../components/fileRules'
import { isRetracted } from '../components/seenRules'
import { prescriberLabel } from '@/modules/laboratory/services/labService'
import type {
  ImagingCatalogExam, ImagingExamChoice, ImagingFile, ImagingItemDetail, ImagingItemInput, ImagingItemStatus, ImagingModality, ImagingOrder,
  ImagingOrderBilling, ImagingOrderDetail, ImagingOrderRow, ImagingOrigin, ImagingPerformance, ImagingPregnancyAnswer, ImagingPriority,
  ImagingReport, ImagingServiceChoice, ImagingSide, ImagingToRead, ImagingWorklistRow, PregnancyCheck,
} from '../types'

const FILES_SELECT = 'files:imaging_files!imaging_files_item'
  + '(id, performance_id, storage_path, file_name, mime_type, size_bytes, status, added_at, withdrawn_at, withdraw_reason)'
const ORDER_SELECT =
  '*, prescriber:profiles!imaging_orders_prescriber_id_fkey(display_name), '
  + 'imaging_order_items(id, status, side, version, not_done_reason, performance_id, '
  + 'imaging_exams(id, name, uses_contrast, preparation, display_order), '
  + `reports:imaging_reports!imaging_reports_item(version, is_critical, conclusion), ${FILES_SELECT})`

interface OrderJoin extends ImagingOrderRow {
  prescriber: { display_name: string } | null
  imaging_order_items: {
    id: string
    status: string
    side: string | null
    version: number
    not_done_reason: string | null
    imaging_exams: { id: string; name: string; uses_contrast: boolean; preparation: string | null; display_order: number }
    performance_id: string | null
    reports: { version: number; is_critical: boolean; conclusion: string | null }[]
    files: ImagingFile[]
  }[]
}

/** Le compte rendu validé en vigueur est-il un résultat grave ? */
function isCritical(i: { status: string; version: number; reports: { version: number; is_critical: boolean }[] }): boolean {
  return i.status === 'VALIDATED' && i.reports.some((r) => r.version === i.version && r.is_critical)
}

function toOrder({ prescriber, imaging_order_items, ...row }: OrderJoin): ImagingOrder {
  return {
    ...row,
    prescriber_name: prescriberLabel(row, prescriber),
    items: [...imaging_order_items]
      .sort((a, b) => a.imaging_exams.display_order - b.imaging_exams.display_order
        || a.imaging_exams.name.localeCompare(b.imaging_exams.name, 'fr'))
      .map((i) => ({
        id: i.id,
        status: i.status as ImagingItemStatus,
        side: i.side as ImagingSide | null,
        version: i.version,
        not_done_reason: i.not_done_reason,
        exam_id: i.imaging_exams.id,
        exam_name: i.imaging_exams.name,
        uses_contrast: i.imaging_exams.uses_contrast,
        preparation: i.imaging_exams.preparation,
        critical: isCritical(i),
        conclusion: i.status === 'VALIDATED' ? i.reports.find((r) => r.version === i.version)?.conclusion ?? null : null,
        performance_id: i.performance_id,
        files: [...i.files].sort((a, b) => a.added_at.localeCompare(b.added_at)),
      })),
  }
}

interface ExamJoin extends Omit<ImagingExamChoice, 'price' | 'uses_radiation'> {
  uses_radiation: boolean | null
  service_catalog?: { unit_price: number; tax_rate: number; is_active: boolean; price_to_set: boolean } | null
}

/** Examens actifs. Le prix non assuré TTC de l'acte relié n'est lu que pour une ordonnance extérieure : le prescripteur ne le voit pas. */
export async function listExams(withPrices: boolean): Promise<ImagingExamChoice[]> {
  const { data, error } = await getSupabase()
    .from('imaging_exams')
    .select(`id, code, name, modality, uses_radiation, requires_side, uses_contrast, preparation${withPrices ? ', service_catalog(unit_price, tax_rate, is_active, price_to_set)' : ''}`)
    .eq('is_active', true)
    .order('display_order')
    .order('name')
  if (error) throw toServiceError(error)
  return (data as unknown as ExamJoin[]).map(({ service_catalog: c, ...e }) => ({
    ...e,
    uses_radiation: e.uses_radiation ?? true,
    price: c && c.is_active && !c.price_to_set ? Math.round((c.unit_price * (100 + c.tax_rate)) / 100) : null,
  }))
}

interface CommonRequestInput {
  patientId: string
  facilityId: string
  items: ImagingItemInput[]
  priority: ImagingPriority
  clinicalInfo: string
  /** Identifiant de la demande : un double envoi rend la même demande. */
  requestId: string
}

export interface ImagingRequestInput extends CommonRequestInput {
  origin: ImagingOrigin
}

export async function requestOrder(input: ImagingRequestInput): Promise<ImagingOrderRow> {
  const { data, error } = await getSupabase().rpc('request_imaging_order', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_items: input.items as unknown as Json,
    p_clinical_info: input.clinicalInfo.trim(),
    p_priority: input.priority,
    p_consultation_id: input.origin.consultationId,
    p_antenatal_visit_id: input.origin.antenatalVisitId,
    p_surgery_id: input.origin.surgeryId,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data
}

export interface ExternalImagingRequestInput extends CommonRequestInput {
  prescriber: string
  origin: string
  contact: string
}

/** Ordonnance d'un médecin extérieur, saisie par l'accueil ou la radiologie. */
export async function requestExternalOrder(input: ExternalImagingRequestInput): Promise<ImagingOrderRow> {
  const { data, error } = await getSupabase().rpc('request_external_imaging_order', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_items: input.items as unknown as Json,
    p_clinical_info: input.clinicalInfo.trim(),
    p_prescriber: input.prescriber.trim(),
    p_origin: input.origin.trim() || undefined,
    p_contact: input.contact.trim() || undefined,
    p_priority: input.priority,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Parmi ces examens, ceux déjà demandés et pas encore rendus pour ce patient (numéro de demande). */
export async function listPendingExams(patientId: string, facilityId: string, examIds: string[]): Promise<{ imaging_exam_id: string; order_number: string }[]> {
  const { data, error } = await getSupabase().rpc('imaging_pending_exams', {
    p_patient_id: patientId, p_facility_id: facilityId, p_exam_ids: examIds,
  })
  if (error) throw toServiceError(error)
  return data ?? []
}

export async function getPregnancyCheck(patientId: string, facilityId: string): Promise<PregnancyCheck> {
  const { data, error } = await getSupabase().rpc('imaging_pregnancy_check', { p_patient_id: patientId, p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as PregnancyCheck
}

export async function cancelOrder(orderId: string, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_imaging_order', { p_order_id: orderId, p_reason: reason.trim() })
  if (error) throw toServiceError(error)
}

/** Demandes d'un patient, les plus récentes d'abord. */
export async function listForPatient(patientId: string): Promise<ImagingOrder[]> {
  const { data, error } = await getSupabase()
    .from('imaging_orders')
    .select(ORDER_SELECT)
    .eq('patient_id', patientId)
    .order('requested_at', { ascending: false })
    .limit(PATIENT_ORDERS_LIMIT)
  if (error) throw toServiceError(error)
  return (data as unknown as OrderJoin[]).map(toOrder)
}

const NAME = (key: string) => `profiles!${key}(display_name)`
const DETAIL_SELECT =
  '*, prescriber:profiles!imaging_orders_prescriber_id_fkey(display_name), '
  + `seen_by:${NAME('imaging_orders_results_seen_by_fkey')}, facility:facilities(name, address, phone), `
  + 'imaging_order_items(id, status, side, version, not_done_reason, updated_at, performance_id, '
  + 'imaging_exams(id, name, preparation, display_order, modality, uses_radiation, uses_contrast, report_technique, report_findings, report_conclusion), '
  + `performances:imaging_performances!imaging_performances_item(*, performer:${NAME('imaging_performances_performed_by_fkey')}, `
  + `rejecter:${NAME('imaging_performances_rejected_by_fkey')}), `
  + `reports:imaging_reports!imaging_reports_item(*, writer:${NAME('imaging_reports_written_by_fkey')}, `
  + `validator:${NAME('imaging_reports_validated_by_fkey')}), ${FILES_SELECT})`

type Named = { display_name: string } | null
type DetailItemJoin = Omit<OrderJoin['imaging_order_items'][number], 'reports'> & {
  updated_at: string
  imaging_exams: ImagingItemDetail['exam']
  performances: (Omit<ImagingPerformance, 'performed_by_name' | 'rejected_by_name'> & { performer: Named; rejecter: Named })[]
  reports: (Omit<ImagingReport, 'written_by_name' | 'validated_by_name'> & { writer: Named; validator: Named })[]
}

/** Demande avec ses réalisations et ses comptes rendus (la base cache les brouillons hors radiologie). */
export async function getOrder(orderId: string): Promise<ImagingOrderDetail | null> {
  const { data, error } = await getSupabase().from('imaging_orders').select(DETAIL_SELECT).eq('id', orderId).maybeSingle()
  if (error) throw toServiceError(error)
  if (!data) return null
  const { seen_by, facility, ...join } = data as unknown as OrderJoin & { seen_by: Named; facility: ImagingOrderDetail['facility'] }
  const byId = new Map((join.imaging_order_items as unknown as DetailItemJoin[]).map((i) => [i.id, i]))
  const order = toOrder(join)
  return {
    ...order,
    seen_by_name: seen_by?.display_name ?? null,
    facility,
    items: order.items.map((item) => {
      const i = byId.get(item.id)!
      return {
        ...item,
        updated_at: i.updated_at,
        exam: i.imaging_exams,
        performances: i.performances
          .map(({ performer, rejecter, ...p }) => ({ ...p, performed_by_name: performer?.display_name ?? null, rejected_by_name: rejecter?.display_name ?? null }))
          .sort((x, y) => x.created_at.localeCompare(y.created_at)),
        reports: i.reports
          .map(({ writer, validator, ...r }) => ({ ...r, written_by_name: writer?.display_name ?? null, validated_by_name: validator?.display_name ?? null }))
          .sort((x, y) => x.version - y.version),
      }
    }),
  }
}

export async function getOrderBilling(orderId: string): Promise<ImagingOrderBilling> {
  const { data, error } = await getSupabase().rpc('imaging_order_billing', { p_order_id: orderId })
  if (error) throw toServiceError(error)
  return data as unknown as ImagingOrderBilling
}

export async function getWorklist(facilityId: string, since?: string): Promise<ImagingWorklistRow[]> {
  const { data, error } = await getSupabase().rpc('imaging_worklist', { p_facility_id: facilityId, p_since: since })
  if (error) throw toServiceError(error)
  return data as unknown as ImagingWorklistRow[]
}

/** Chaque geste de la radiologie porte l'heure de la version lue : la base refuse (40001) si l'examen a changé. */
export interface ItemRef {
  itemId: string
  expectedUpdatedAt: string
}

export async function scheduleOrder(input: { orderId: string; expectedUpdatedAt: string; scheduledAt: string | null; note: string }): Promise<void> {
  const { error } = await getSupabase().rpc('schedule_imaging_order', {
    p_order_id: input.orderId,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_scheduled_at: input.scheduledAt ?? (null as unknown as string),
    p_note: input.note.trim() || undefined,
  })
  if (error) throw toServiceError(error)
}

export interface PerformInput extends ItemRef {
  /** Vide : maintenant (heure de la base). */
  performedAt?: string
  side: ImagingSide | null
  imagesCount?: number
  dose: string
  pregnancy?: ImagingPregnancyAnswer
  pregnancyNote: string
  contrastProduct: string
  contrastChecked: boolean
  note: string
}

export async function performExam(input: PerformInput): Promise<void> {
  const { error } = await getSupabase().rpc('perform_imaging_exam', {
    p_item_id: input.itemId,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_performed_at: input.performedAt,
    p_side: input.side ?? undefined,
    p_images_count: input.imagesCount,
    p_dose: input.dose.trim() || undefined,
    p_pregnancy: input.pregnancy,
    p_pregnancy_note: input.pregnancyNote.trim() || undefined,
    p_contrast_product: input.contrastProduct.trim() || undefined,
    p_contrast_checked: input.contrastChecked,
    p_note: input.note.trim() || undefined,
  })
  if (error) throw toServiceError(error)
}

export async function redoExam(input: ItemRef & { reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('redo_imaging_exam', {
    p_item_id: input.itemId, p_expected_updated_at: input.expectedUpdatedAt, p_reason: input.reason.trim(),
  })
  if (error) throw toServiceError(error)
}

export async function markNotDone(input: ItemRef & { reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('mark_imaging_item_not_done', {
    p_item_id: input.itemId, p_expected_updated_at: input.expectedUpdatedAt, p_reason: input.reason.trim(),
  })
  if (error) throw toServiceError(error)
}

export async function restoreItem(input: ItemRef): Promise<void> {
  const { error } = await getSupabase().rpc('restore_imaging_item', { p_item_id: input.itemId, p_expected_updated_at: input.expectedUpdatedAt })
  if (error) throw toServiceError(error)
}

export interface ReportText {
  technique: string
  findings: string
  conclusion: string
  isCritical: boolean
  criticalNotice: string
}

function reportArgs(input: ItemRef & ReportText) {
  return {
    p_item_id: input.itemId,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_technique: input.technique,
    p_findings: input.findings,
    p_conclusion: input.conclusion,
    p_is_critical: input.isCritical,
    p_critical_notice: input.isCritical ? input.criticalNotice : '',
  }
}

/** Enregistre le brouillon ; rend la nouvelle version de l'examen, pour continuer sans relire. */
export async function saveReport(input: ItemRef & ReportText): Promise<{ updated_at: string }> {
  const { data, error } = await getSupabase().rpc('save_imaging_report', reportArgs(input))
  if (error) throw toServiceError(error)
  return data
}

export async function validateReport(input: ItemRef): Promise<void> {
  const { error } = await getSupabase().rpc('validate_imaging_report', { p_item_id: input.itemId, p_expected_updated_at: input.expectedUpdatedAt })
  if (error) throw toServiceError(error)
}

export async function correctReport(input: ItemRef & ReportText & { reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('correct_imaging_report', { ...reportArgs(input), p_reason: input.reason.trim() })
  if (error) throw toServiceError(error)
}

/** Catalogue de la radiologie, examens retirés compris. */
export async function listCatalogExams(): Promise<ImagingCatalogExam[]> {
  const { data, error } = await getSupabase()
    .from('imaging_exams')
    .select('*, service:service_catalog(code, unit_price, tax_rate, is_active, price_to_set)')
    .order('display_order')
    .order('name')
  if (error) throw toServiceError(error)
  return data as unknown as ImagingCatalogExam[]
}

export async function listImagingServices(): Promise<ImagingServiceChoice[]> {
  const sb = getSupabase()
  const [services, exams] = await Promise.all([
    sb.from('service_catalog').select('id, code, name, unit_price, tax_rate, is_active, price_to_set').eq('category', 'IMAGING').order('name'),
    sb.from('imaging_exams').select('id, service_catalog_id'),
  ])
  if (services.error) throw toServiceError(services.error)
  if (exams.error) throw toServiceError(exams.error)
  const usedBy = new Map(exams.data.map((e) => [e.service_catalog_id, e.id]))
  return services.data.map((s) => ({ ...s, used_by_exam_id: usedBy.get(s.id) ?? null }))
}

export interface ExamInput {
  id?: string
  expectedUpdatedAt?: string
  serviceCatalogId: string
  code: string
  name: string
  modality: ImagingModality
  requiresSide: boolean
  usesContrast: boolean
  preparation: string
  technique: string
  findings: string
  conclusion: string
  displayOrder: number
  isActive: boolean
}

export async function saveExam(input: ExamInput): Promise<{ id: string }> {
  const { data, error } = await getSupabase().rpc('save_imaging_exam', {
    p_id: input.id ?? (null as unknown as string),
    p_service_catalog_id: input.serviceCatalogId,
    p_code: input.code,
    p_name: input.name,
    p_modality: input.modality,
    p_requires_side: input.requiresSide,
    p_uses_contrast: input.usesContrast,
    p_preparation: input.preparation,
    p_report_technique: input.technique,
    p_report_findings: input.findings,
    p_report_conclusion: input.conclusion,
    p_display_order: input.displayOrder,
    p_is_active: input.isActive,
    p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) {
    // Message rédigé par la base ; ce code n'est pas relayé par défaut.
    if (error.code === '23505') throw new ServiceError(error.message, '23505')
    throw toServiceError(error)
  }
  return { id: data.id }
}

const TO_READ_SELECT =
  'id, order_number, priority, requested_at, prescriber:profiles!imaging_orders_prescriber_id_fkey(display_name), '
  + 'patient:patients!imaging_orders_patient_same_org(id, last_name, first_name, patient_number), '
  // Sert de filtre : au moins un examen à lire.
  + 'readable:imaging_order_items!inner(id), '
  + 'imaging_order_items(id, status, side, version, imaging_exams(name, display_order), reports:imaging_reports!imaging_reports_item(version, is_critical))'
const TO_READ_LIMIT = 200
const SEEN_LIMIT = 50

interface ToReadJoin extends Pick<ImagingToRead, 'id' | 'order_number' | 'priority' | 'requested_at' | 'patient'> {
  prescriber: Named
  imaging_order_items: {
    id: string
    status: ImagingItemStatus
    side: ImagingSide | null
    version: number
    imaging_exams: { name: string; display_order: number }
    reports: { version: number; is_critical: boolean }[]
  }[]
}

/**
 * Demandes du prescripteur avec au moins un compte rendu. Déjà vues (`seen`) : les dernières lues ; pas encore vues :
 * Résultats graves, puis comptes rendus annulés ou corrigés, puis urgences, puis les plus récentes.
 */
export async function listOwnResults(facilityId: string, prescriberId: string, seen: boolean): Promise<{ rows: ImagingToRead[]; truncated: boolean }> {
  const query = getSupabase().from('imaging_orders').select(TO_READ_SELECT)
    .eq('facility_id', facilityId).eq('prescriber_id', prescriberId).neq('status', 'CANCELLED')
    .or('status.in.(VALIDATED,NOT_DONE),version.gt.1', { referencedTable: 'readable' })
  const limit = seen ? SEEN_LIMIT : TO_READ_LIMIT
  const { data, error } = await (seen
    ? query.not('results_seen_at', 'is', null).order('results_seen_at', { ascending: false })
    : query.is('results_seen_at', null).order('updated_at', { ascending: false })).limit(limit + 1)
  if (error) throw toServiceError(error)
  const rows = (data as unknown as ToReadJoin[]).slice(0, limit).map((o): ImagingToRead => {
    const items = [...o.imaging_order_items].sort((a, b) => a.imaging_exams.display_order - b.imaging_exams.display_order)
    const labels = (test: (i: (typeof items)[number]) => boolean) => items.filter(test).map((i) => examLabel(i.imaging_exams.name, i.side))
    return {
      id: o.id, order_number: o.order_number, priority: o.priority, requested_at: o.requested_at, patient: o.patient,
      prescriber_name: o.prescriber?.display_name ?? null,
      validated: items.filter((i) => i.status === 'VALIDATED')
        .map((i) => ({ label: examLabel(i.imaging_exams.name, i.side), critical: isCritical(i), corrected: i.version > 1 })),
      not_done: labels((i) => i.status === 'NOT_DONE'),
      retracted: labels(isRetracted),
      pending_count: items.filter((i) => i.status !== 'VALIDATED' && i.status !== 'NOT_DONE').length,
    }
  })
  const rank = (r: ImagingToRead) => (r.validated.some((v) => v.critical) ? 4 : 0) + (r.retracted.length > 0 || r.validated.some((v) => v.corrected) ? 2 : 0) + (r.priority === 'URGENT' ? 1 : 0)
  return { rows: seen ? rows : rows.sort((a, b) => rank(b) - rank(a)), truncated: data.length > limit }
}

/** Le médecin renvoie ce qu'il a lu ; refus (40001) si la radiologie a changé quelque chose entre-temps. */
export async function markSeen(input: { orderId: string; seen: { id: string; status: string; version: number; files: string[] }[] }): Promise<void> {
  const { error } = await getSupabase().rpc('mark_imaging_results_seen', { p_order_id: input.orderId, p_seen: input.seen })
  if (error) throw toServiceError(error)
}

const BUCKET = 'imaging'

export interface AttachFileInput {
  itemId: string
  /** Choisi par l'écran, le même à chaque essai. */
  path: string
  file: File
  mime: ImagingMime
  /** Interrompu (page quittée, « Arrêter ») : le fichier n'est pas rattaché. */
  signal: AbortSignal
}

/** Envoie le fichier dans l'espace privé, puis le rattache à l'examen. Rejouable sans doublon. */
export async function attachFile({ itemId, path, file, mime, signal }: AttachFileInput): Promise<void> {
  // Le service de fichiers lit le type porté par le contenu : certains postes ne le donnent pas.
  const content = file.slice(0, file.size, mime)
  const { error: uploadError } = await getSupabase().storage.from(BUCKET).upload(path, content, { contentType: mime, upsert: false, cacheControl: '0' })
  // Déjà arrivé lors d'un essai précédent (réponse perdue) : il reste à le rattacher.
  if (uploadError && !isDuplicate(uploadError)) throw uploadProblem(uploadError)
  if (signal.aborted) throw new ServiceError('Envoi arrêté : ce fichier n’est pas joint.')
  const { error } = await getSupabase().rpc('attach_imaging_file', { p_item_id: itemId, p_path: path, p_file_name: file.name.slice(-200) })
  if (error) throw toServiceError(error)
}

type StorageFailure = { message: string; status?: number; statusCode?: string }
const isDuplicate = (e: StorageFailure) => e.statusCode === '409' || e.status === 409

function uploadProblem(e: StorageFailure): ServiceError {
  const code = e.statusCode ?? String(e.status ?? '')
  if (code === '413') return new ServiceError('Fichier trop lourd : 20 Mo au plus.')
  if (code === '415') return new ServiceError('Type de fichier refusé : seulement JPEG, PNG ou PDF.')
  if (code === '403') return new ServiceError('Envoi refusé : l’examen a peut-être changé. Rechargez la page.')
  return new ServiceError('Le fichier n’est pas parti. Vérifiez le réseau puis réessayez.')
}

/** Contenu d'un fichier joint, sans copie gardée par le navigateur ; l'espace privé vérifie les droits à chaque ouverture. */
export async function downloadFile(path: string): Promise<Blob> {
  const { data, error } = await getSupabase().storage.from(BUCKET).download(path, {}, { cache: 'no-store' })
  if (error) throw new ServiceError('Impossible d’ouvrir ce fichier : il a peut-être été retiré, ou le réseau est coupé.')
  return data
}

export async function withdrawFile(input: { fileId: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('withdraw_imaging_file', { p_file_id: input.fileId, p_reason: input.reason.trim() })
  if (error) throw toServiceError(error)
}
