import type { Database } from '@/core/supabase/database.types'

export type Patient = Database['public']['Tables']['patients']['Row']
export type PatientContact = Database['public']['Tables']['patient_contacts']['Row']

export type Gender = 'M' | 'F' | 'U'

/** Valeurs du formulaire (tout en texte, comme les champs HTML). */
export interface PatientFormValues {
  lastName: string
  firstName: string
  middleName: string
  gender: Gender | ''
  birthDate: string
  birthDateIsEstimated: boolean
  birthPlace: string
  /** Numéro personnel d'identification (NPI). */
  nationalId: string
  nationality: string
  maritalStatus: string
  occupation: string
  phone: string
  email: string
  address: string
  bloodGroup: string
  contactName: string
  contactRelationship: string
  contactPhone: string
}

export const EMPTY_PATIENT_FORM: PatientFormValues = {
  lastName: '',
  firstName: '',
  middleName: '',
  gender: '',
  birthDate: '',
  birthDateIsEstimated: false,
  birthPlace: '',
  nationalId: '',
  nationality: 'Béninoise',
  maritalStatus: '',
  occupation: '',
  phone: '',
  email: '',
  address: '',
  bloodGroup: '',
  contactName: '',
  contactRelationship: '',
  contactPhone: '',
}

export const GENDER_LABELS: Record<Gender, string> = { M: 'Masculin', F: 'Féminin', U: 'Indéterminé' }

export const MARITAL_STATUS_LABELS: Record<string, string> = {
  SINGLE: 'Célibataire',
  MARRIED: 'Marié(e)',
  COHABITING: 'En concubinage',
  DIVORCED: 'Divorcé(e)',
  WIDOWED: 'Veuf / veuve',
}

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const

export const PATIENT_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Actif',
  INACTIVE: 'Inactif',
  DECEASED: 'Décédé',
}
