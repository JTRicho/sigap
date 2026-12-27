import type { Database } from '@/core/supabase/database.types'

export type VitalSigns = Database['public']['Tables']['vital_signs']['Row']
/** Une prise de constantes avec le nom de qui l'a faite. */
export type VitalSignsWithAuthor = VitalSigns & { recorded_by_name: string | null; corrected_by_name?: string | null }

/** Champs du formulaire (texte saisi ; la virgule décimale est acceptée). */
export interface VitalFormValues {
  temperature: string
  systolicBp: string
  diastolicBp: string
  heartRate: string
  respiratoryRate: string
  oxygenSaturation: string
  weight: string
  height: string
  notes: string
}

export const EMPTY_VITAL_FORM: VitalFormValues = {
  temperature: '',
  systolicBp: '',
  diastolicBp: '',
  heartRate: '',
  respiratoryRate: '',
  oxygenSaturation: '',
  weight: '',
  height: '',
  notes: '',
}

/** Mesures prêtes à envoyer (null = non mesuré). */
export interface VitalMeasures {
  temperature: number | null
  systolicBp: number | null
  diastolicBp: number | null
  heartRate: number | null
  respiratoryRate: number | null
  oxygenSaturation: number | null
  weight: number | null
  height: number | null
  notes: string
}
