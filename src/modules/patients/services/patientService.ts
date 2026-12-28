import type { PostgrestError } from '@supabase/supabase-js'
import { getSupabase } from '@/core/supabase/client'
import type { Patient, PatientContact, PatientFormValues } from '../types'

/** Erreur à montrer telle quelle (messages en français écrits par la base). */
export class PatientServiceError extends Error {
  /** Code de la base (ex. 40001 = fiche modifiée entre-temps), quand il est utile à l'écran. */
  readonly code: string | null
  constructor(message: string, code: string | null = null) {
    super(message)
    this.code = code
  }
}

function toError(error: PostgrestError): PatientServiceError {
  // 22023 = saisie refusée, 42501 = droit manquant : la base a rédigé un message clair.
  // 40001 = fiche modifiée entre-temps par quelqu'un d'autre.
  if (['22023', '42501', 'P0002', '40001'].includes(error.code)) {
    return new PatientServiceError(error.message, error.code)
  }
  return new PatientServiceError('Une erreur est survenue. Vérifiez le réseau puis réessayez.')
}

const empty = (value: string) => (value.trim() === '' ? undefined : value.trim())

function toRpcArgs(values: PatientFormValues) {
  return {
    p_last_name: values.lastName,
    p_first_name: values.firstName,
    p_gender: values.gender,
    p_birth_date: values.birthDate,
    p_birth_date_is_estimated: values.birthDateIsEstimated,
    p_middle_name: empty(values.middleName),
    p_phone: empty(values.phone),
    p_email: empty(values.email),
    p_address: empty(values.address),
    p_birth_place: empty(values.birthPlace),
    // Toujours envoyé : absent, la base garderait l'ancien numéro.
    p_national_id: values.nationalId.trim(),
    p_nationality: empty(values.nationality),
    p_marital_status: empty(values.maritalStatus),
    p_occupation: empty(values.occupation),
    p_blood_group: empty(values.bloodGroup),
    p_contact_name: empty(values.contactName),
    p_contact_relationship: empty(values.contactRelationship),
    p_contact_phone: empty(values.contactPhone),
  }
}

/** Derniers patients enregistrés (liste par défaut, sans recherche). */
export async function listRecentPatients(limit = 20): Promise<Patient[]> {
  const { data, error } = await getSupabase()
    .from('patients')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw toError(error)
  return data
}

export async function searchPatients(query: string): Promise<Patient[]> {
  const { data, error } = await getSupabase().rpc('search_patients', { p_query: query, p_limit: 30 })
  if (error) throw toError(error)
  return data
}

export type DuplicateCriteria = Pick<PatientFormValues, 'lastName' | 'firstName' | 'birthDate' | 'phone'>

export async function findDuplicates(values: DuplicateCriteria): Promise<Patient[]> {
  const { data, error } = await getSupabase().rpc('find_patient_duplicates', {
    p_last_name: values.lastName,
    p_first_name: values.firstName,
    p_birth_date: empty(values.birthDate),
    p_phone: empty(values.phone),
  })
  if (error) throw toError(error)
  return data
}

export async function getPatient(id: string): Promise<{ patient: Patient; contact: PatientContact | null } | null> {
  const supabase = getSupabase()
  const [patientResult, contactResult] = await Promise.all([
    supabase.from('patients').select('*').eq('id', id).maybeSingle(),
    supabase
      .from('patient_contacts')
      .select('*')
      .eq('patient_id', id)
      .eq('status', 'ACTIVE')
      .eq('is_primary', true)
      .maybeSingle(),
  ])
  if (patientResult.error) throw toError(patientResult.error)
  if (contactResult.error) throw toError(contactResult.error)
  if (!patientResult.data) return null
  return { patient: patientResult.data, contact: contactResult.data }
}

export async function createPatient(facilityId: string, values: PatientFormValues): Promise<Patient> {
  const { data, error } = await getSupabase().rpc('create_patient', {
    p_facility_id: facilityId,
    ...toRpcArgs(values),
  })
  if (error) throw toError(error)
  return data
}

/** expectedUpdatedAt : date de dernière modification de la fiche affichée (contrôle de concurrence). */
export async function updatePatient(id: string, expectedUpdatedAt: string, values: PatientFormValues): Promise<Patient> {
  const { data, error } = await getSupabase().rpc('update_patient', {
    p_patient_id: id,
    p_expected_updated_at: expectedUpdatedAt,
    ...toRpcArgs(values),
  })
  if (error) throw toError(error)
  return data
}
