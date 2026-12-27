import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']

/** État de l'assurance d'un patient aujourd'hui (fonction patient_insurance_status). */
export type InsuranceState =
  | 'UNINSURED' | 'NO_CARD' | 'INSURER_INACTIVE' | 'NOT_YET' | 'VALID' | 'EXPIRING' | 'RENEWAL_PENDING' | 'EXPIRED'

export interface InsuranceStatus {
  insurance_type: 'INSURED' | 'UNINSURED'
  state: InsuranceState
  /** Carte appliquée aujourd'hui (l'ancienne pendant un renouvellement en avance). */
  patient_insurance_id: string | null
  insurer_code: string | null
  insurer_name: string | null
  card_number: string | null
  valid_from: string | null
  valid_to: string | null
  days_left: number | null
  /** Une nouvelle carte est déjà saisie et commence à cette date. */
  next_valid_from: string | null
  /** Attestation de renouvellement en cours sur la carte (dérogation : tarif assuré maintenu). */
  attestation_id: string | null
  attestation_reference: string | null
  /** Dernier jour de la dérogation (fin de la carte + 30 jours). */
  grace_until: string | null
  /** La carte a eu une dérogation, retirée par le directeur financier (définitif). */
  attestation_withdrawn: boolean
}

/** Taux de prise en charge par catégorie d'actes (en %). */
export type Rates = Record<string, number>

export interface InsurerOption {
  id: string
  code: string
  name: string
  is_active: boolean
  /** Taux habituels de l'assureur, proposés pour une nouvelle carte. */
  rates: Rates
}

export type PatientCard = Tables['patient_insurances']['Row'] & {
  insurer: { code: string; name: string } | null
  rates: Rates
}

/** Saisie d'une carte (tout en texte, comme les champs). */
export interface CardDraft {
  insurerId: string
  cardNumber: string
  policyNumber: string
  subscriberName: string
  validFrom: string
  validTo: string
  /** Taux saisis par catégorie ('' = non pris en charge). */
  rates: Record<string, string>
}

export const EMPTY_CARD_DRAFT: CardDraft = {
  insurerId: '',
  cardNumber: '',
  policyNumber: '',
  subscriberName: '',
  validFrom: '',
  validTo: '',
  rates: {},
}

export const CARD_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'En cours',
  REPLACED: 'Remplacée',
  CANCELLED: 'Annulée',
}
