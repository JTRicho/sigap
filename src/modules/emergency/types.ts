import type { Database } from '@/core/supabase/database.types'

export type BoardRow = Database['public']['Functions']['emergency_board']['Returns'][number]
export type TriageLevel = Pick<Database['public']['Tables']['emergency_triage_levels']['Row'], 'level' | 'name' | 'max_wait_minutes' | 'description'>
export type TriageSign = Pick<Database['public']['Tables']['emergency_triage_signs']['Row'], 'id' | 'name' | 'level'> & { category: SignCategory }

export type VisitStatus = 'WAITING' | 'IN_CARE' | 'ORIENTED'
export type ArrivalMode = 'WALK_IN' | 'AMBULANCE' | 'RESCUE' | 'POLICE' | 'REFERRED' | 'OTHER'
export type SignCategory = 'VITAL' | 'MEDICAL' | 'TRAUMA' | 'CHILD' | 'PREGNANCY' | 'LOCAL'
export type Consciousness = 'ALERT' | 'VOICE' | 'PAIN' | 'UNRESPONSIVE'

/** Ce que renvoient les écritures sur un passage. */
export interface VisitResult {
  id: string
  visit_number: string
  status: string
  patient_id: string
  updated_at: string
}

/** Passage visé et version lue à l'écran (renvoyée telle quelle à la base). */
export interface VisitVersion {
  id: string
  updatedAt: string
}

/** Constantes saisies au tri (absentes si non mesurées). */
export interface TriageVitals {
  temperature?: number
  heart_rate?: number
  respiratory_rate?: number
  systolic_bp?: number
  diastolic_bp?: number
  oxygen_saturation?: number
  weight?: number
  height?: number
}

/** Ce qui fait proposer un niveau. */
export interface TriageFindings {
  signIds: string[]
  consciousness: Consciousness | ''
  painScore: number | null
  vitals: TriageVitals | null
}

export interface TriageSuggestion {
  /** Vide : rien de saisi ne donne un niveau. */
  level: number | null
  reasons: { label: string; level: number }[]
}

export interface ArrivalFields {
  reason: string
  mode: ArrivalMode
  /** Vide : maintenant. */
  arrivedAt?: string
  accompaniedBy: string
}
