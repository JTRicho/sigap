import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type {
  Admission, AdmissionDetail, AdmissionOrigin, AdmissionStatus, AdmissionSummary, AdmissionType, BedRow, BedStay, BedStatus,
  BedType, Option, RoomDetail, RoomType, StayBilling, WaitingRow,
} from '../types'

type Name = { display_name: string } | null

/** Paramètre SANS valeur par défaut en base : il faut envoyer null (une clé absente rend la fonction introuvable). */
const optNull = (v: string) => (v.trim() === '' ? null : v) as unknown as string
const opt = (v: string) => (v.trim() === '' ? undefined : v)

export async function getBedBoard(facilityId: string): Promise<BedRow[]> {
  const { data, error } = await getSupabase().rpc('bed_board', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as BedRow[]
}

export async function getWaiting(facilityId: string): Promise<WaitingRow[]> {
  const { data, error } = await getSupabase().rpc('admissions_waiting', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as WaitingRow[]
}

export async function listDoctors(facilityId: string): Promise<Option[]> {
  const { data, error } = await getSupabase().rpc('hospitalization_doctors', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data.map((d) => ({ id: d.user_id, name: d.display_name }))
}

/** Services où l'on peut hospitaliser : ceux qui ont au moins une chambre en service. */
export async function listServices(facilityId: string): Promise<Option[]> {
  const { data, error } = await getSupabase().from('rooms').select('service:services(id, name, is_active)')
    .eq('facility_id', facilityId).eq('is_active', true)
  if (error) throw toServiceError(error)
  const byId = new Map<string, Option>()
  for (const { service } of data as unknown as { service: (Option & { is_active: boolean }) | null }[]) {
    if (service?.is_active) byId.set(service.id, { id: service.id, name: service.name })
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'))
}

export async function listForPatient(patientId: string): Promise<AdmissionSummary[]> {
  const { data, error } = await getSupabase().from('admissions')
    .select('id, admission_number, status, requested_at, admitted_at, discharged_at, service:services!admissions_service_id_fkey(name)')
    .eq('patient_id', patientId).order('requested_at', { ascending: false }).limit(50)
  if (error) throw toServiceError(error)
  return (data as unknown as (Omit<AdmissionSummary, 'serviceName'> & { service: { name: string } | null })[])
    .map(({ service, ...a }) => ({ ...a, serviceName: service?.name ?? '' }))
}

export async function getAdmission(id: string): Promise<AdmissionDetail | null> {
  const supabase = getSupabase()
  const [admission, beds] = await Promise.all([
    supabase.from('admissions').select('*, '
      + 'patient:patients(id, last_name, first_name, middle_name, patient_number, gender, birth_date, birth_date_is_estimated, status, phone), '
      + 'facility:facilities(name, address, phone), '
      + 'service:services!admissions_service_id_fkey(name), reservedBed:beds!admissions_reserved_bed(code), doctor:profiles!admissions_attending_doctor_id_fkey(display_name), '
      + 'requester:profiles!admissions_requested_by_fkey(display_name), '
      + 'canceller:profiles!admissions_cancelled_by_fkey(display_name)').eq('id', id).maybeSingle(),
    supabase.from('bed_assignments').select('id, start_at, end_at, status, reason, cancel_reason, created_at, room_type, '
      + 'bed:beds(code, room:rooms(name)), service:services(name), '
      + 'assigner:profiles!bed_assignments_assigned_by_fkey(display_name)')
      .eq('admission_id', id).order('start_at', { ascending: false }).order('created_at', { ascending: false }),
  ])
  if (admission.error) throw toServiceError(admission.error)
  if (beds.error) throw toServiceError(beds.error)
  if (!admission.data) return null
  const { patient, facility, service, reservedBed, doctor, requester, canceller, ...row } = admission.data as unknown as Admission & {
    patient: AdmissionDetail['patient']
    facility: AdmissionDetail['facility']
    service: { name: string } | null
    reservedBed: { code: string } | null
    doctor: Name
    requester: Name
    canceller: Name
  }
  type BedJoin = Omit<BedStay, 'bedCode' | 'roomName' | 'serviceName' | 'assignedByName'> & {
    bed: { code: string; room: { name: string } | null } | null
    service: { name: string } | null
    assigner: Name
  }
  return {
    admission: row,
    patient,
    facility,
    serviceName: service?.name ?? '',
    reservedBedCode: reservedBed?.code ?? null,
    doctorName: doctor?.display_name ?? null,
    requesterName: requester?.display_name ?? null,
    cancelledByName: canceller?.display_name ?? null,
    beds: (beds.data as unknown as BedJoin[]).map(({ bed, service: s, assigner, ...b }) => ({
      ...b, bedCode: bed?.code ?? '—', roomName: bed?.room?.name ?? '', serviceName: s?.name ?? '',
      assignedByName: assigner?.display_name ?? null,
    })),
  }
}

export interface AdmissionFields {
  serviceId: string
  type: AdmissionType
  reason: string
  doctorId: string
  /** AAAA-MM-JJ, ou vide. */
  expectedDischargeDate: string
  notes: string
}

export async function requestAdmission(
  input: AdmissionFields & AdmissionOrigin & { patientId: string; facilityId: string },
): Promise<{ id: string }> {
  const { data, error } = await getSupabase().rpc('request_admission', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_service_id: input.serviceId,
    p_admission_type: input.type,
    p_reason: input.reason,
    p_attending_doctor_id: input.doctorId,
    p_expected_discharge_date: opt(input.expectedDischargeDate),
    p_notes: opt(input.notes),
    p_encounter_id: input.encounterId,
    p_surgery_id: input.surgeryId,
    p_delivery_id: input.deliveryId,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Hospitalisation visée et version lue à l'écran (renvoyée telle quelle à la base). */
export interface Versioned {
  id: string
  updatedAt: string
}

export async function updateAdmission(a: Versioned, input: AdmissionFields): Promise<void> {
  const { error } = await getSupabase().rpc('update_admission', {
    p_admission_id: a.id,
    p_expected_updated_at: a.updatedAt,
    p_service_id: input.serviceId,
    p_admission_type: input.type,
    p_reason: input.reason,
    p_attending_doctor_id: input.doctorId,
    p_expected_discharge_date: optNull(input.expectedDischargeDate),
    p_notes: optNull(input.notes),
  })
  if (error) throw toServiceError(error)
}

/** Réserve un lit ; null libère la réservation. */
export async function reserveBed(a: Versioned, bedId: string | null): Promise<void> {
  const { error } = await getSupabase().rpc('reserve_bed', {
    p_admission_id: a.id, p_expected_updated_at: a.updatedAt, p_bed_id: bedId as string,
  })
  if (error) throw toServiceError(error)
}

/** Installe le patient ; sans heure, la base prend maintenant. */
export async function admitPatient(a: Versioned, bedId: string, at?: string): Promise<{ status: AdmissionStatus }> {
  const { data, error } = await getSupabase().rpc('admit_patient', {
    p_admission_id: a.id, p_expected_updated_at: a.updatedAt, p_bed_id: bedId, p_admitted_at: at,
  })
  if (error) throw toServiceError(error)
  return data as unknown as { status: AdmissionStatus }
}

export async function transferPatient(a: Versioned, bedId: string, reason: string, at?: string): Promise<void> {
  const { error } = await getSupabase().rpc('transfer_patient', {
    p_admission_id: a.id, p_expected_updated_at: a.updatedAt, p_bed_id: bedId, p_reason: reason, p_at: at,
  })
  if (error) throw toServiceError(error)
}

export async function cancelAdmission(a: Versioned, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_admission', {
    p_admission_id: a.id, p_expected_updated_at: a.updatedAt, p_reason: reason,
  })
  if (error) throw toServiceError(error)
}

export async function undoAdmission(a: Versioned, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('undo_admission', {
    p_admission_id: a.id, p_expected_updated_at: a.updatedAt, p_reason: reason,
  })
  if (error) throw toServiceError(error)
}

export async function setBedStatus(bed: Versioned, status: BedStatus, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('set_bed_status', {
    p_bed_id: bed.id, p_expected_updated_at: bed.updatedAt, p_status: status, p_reason: opt(reason),
  })
  if (error) throw toServiceError(error)
}

/** État du paiement du séjour ; il n'empêche jamais la sortie. */
export async function getStayBilling(admissionId: string): Promise<StayBilling> {
  const { data, error } = await getSupabase().rpc('admission_billing', { p_admission_id: admissionId })
  if (error) throw toServiceError(error)
  return data as unknown as StayBilling
}

/** Chambres et lits de l'établissement, sans les patients (administrateur). */
export async function listRooms(facilityId: string): Promise<RoomDetail[]> {
  const { data, error } = await getSupabase().from('rooms').select('*, service:services(name), beds(*)')
    .eq('facility_id', facilityId).order('code')
  if (error) throw toServiceError(error)
  return (data as unknown as (Omit<RoomDetail, 'serviceName'> & { service: { name: string } | null })[])
    .map(({ service, beds, ...room }) => ({
      ...room, serviceName: service?.name ?? '', beds: [...beds].sort((a, b) => a.code.localeCompare(b.code, 'fr', { numeric: true })),
    }))
}

/** Services de soins où une chambre peut être créée. */
export async function listCareServices(facilityId: string): Promise<Option[]> {
  const { data, error } = await getSupabase().from('services').select('id, name').eq('facility_id', facilityId)
    .eq('is_active', true).in('service_type', ['MEDICAL', 'SURGICAL']).order('name')
  if (error) throw toServiceError(error)
  return data
}

export interface RoomInput {
  facilityId: string
  serviceId: string
  code: string
  name: string
  roomType: RoomType
  floor: string
  isActive: boolean
}

export async function saveRoom(room: Versioned | null, input: RoomInput): Promise<void> {
  const { error } = await getSupabase().rpc('save_room', {
    p_id: optNull(room?.id ?? ''), p_facility_id: input.facilityId, p_service_id: input.serviceId, p_code: input.code,
    p_name: input.name, p_room_type: input.roomType, p_floor: optNull(input.floor), p_is_active: input.isActive,
    p_expected_updated_at: room?.updatedAt,
  })
  if (error) throw toServiceError(error)
}

export async function saveBed(bed: Versioned | null, input: { roomId: string; code: string; bedType: BedType }): Promise<void> {
  const { error } = await getSupabase().rpc('save_bed', {
    p_id: optNull(bed?.id ?? ''), p_room_id: input.roomId, p_code: input.code, p_bed_type: input.bedType,
    p_expected_updated_at: bed?.updatedAt,
  })
  if (error) throw toServiceError(error)
}
