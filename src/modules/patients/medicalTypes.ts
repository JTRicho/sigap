import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']
type Recorded<T> = T & { recorder: { display_name: string } | null; closer: { display_name: string } | null }

export type Allergy = Recorded<Tables['patient_allergies']['Row']>
export type HistoryItem = Recorded<Tables['patient_history_items']['Row']> & { diagnosis: { code: string } | null }
export type Treatment = Recorded<Tables['patient_treatments']['Row']> & { medication: { name: string; atc_code: string | null } | null }
export type MedicalSummaryRow = Tables['patient_medical_summaries']['Row']
/** Allergie, antécédent ou traitement écrit dans un autre document (urgences, séjour, bloc). */
export type MedicalMention = Database['public']['Functions']['patient_medical_mentions']['Returns'][number]

export interface MedicalSummary {
  allergies: Allergy[]
  history: HistoryItem[]
  treatments: Treatment[]
  none: MedicalSummaryRow | null
  mentions: MedicalMention[]
}

export type MedicalTopic = 'ALLERGIES' | 'HISTORY' | 'TREATMENTS'
export type MedicalKind = 'ALLERGY' | 'HISTORY' | 'TREATMENT'

export interface AllergyInput { substance: string; category: string; reaction: string; severity: string }
export interface HistoryInput { category: string; diagnosisId: string; label: string; onsetYear: string; notes: string }
export interface TreatmentInput { medicationId: string; freeText: string; posology: string; reason: string; startedOn: string }

export const ALLERGY_CATEGORIES = [
  { value: 'MEDICATION', label: 'Médicament' },
  { value: 'FOOD', label: 'Aliment' },
  { value: 'ENVIRONMENT', label: 'Environnement (poussière, latex, piqûre…)' },
  { value: 'OTHER', label: 'Autre' },
]
export const ALLERGY_SEVERITIES = [
  { value: 'MILD', label: 'Légère' },
  { value: 'MODERATE', label: 'Modérée' },
  { value: 'SEVERE', label: 'Grave' },
]
export const HISTORY_CATEGORIES = [
  { value: 'MEDICAL', label: 'Médical' },
  { value: 'SURGICAL', label: 'Chirurgical' },
  { value: 'OBSTETRIC', label: 'Gynécologique et obstétrical' },
  { value: 'FAMILY', label: 'Familial' },
  { value: 'LIFESTYLE', label: 'Mode de vie (tabac, alcool…)' },
]
export const MENTION_SOURCES: Record<string, string> = {
  EMERGENCY: 'aux urgences',
  HOSPITALIZATION: 'en hospitalisation',
  ANESTHESIA: 'avant une anesthésie',
}
