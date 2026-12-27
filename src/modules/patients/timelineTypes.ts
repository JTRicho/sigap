/** Sortes d'événements de la chronologie (fonction patient_timeline). */
export type TimelineKind =
  | 'CONSULTATION' | 'PRESCRIPTION' | 'VITALS' | 'LAB' | 'IMAGING' | 'ADMISSION' | 'DISCHARGE' | 'SURGERY' | 'EMERGENCY'
  | 'PREGNANCY' | 'ANTENATAL' | 'PREGNANCY_END' | 'DELIVERY' | 'BIRTH' | 'CARE' | 'MEDICATION' | 'WARD_VISIT' | 'NURSING_NOTE'

export interface PrescribedItem {
  label: string | null
  dosage: string | null
  frequency: string | null
  route: string | null
  duration: string | null
  quantity: string | null
  instructions: string | null
}

/** Ajout à un document déjà signé ; peut en corriger le contenu. */
export interface Addendum { at: string; content: string }

export interface TimelineDetails {
  CONSULTATION: {
    reason: string | null
    follow_up_date: string | null
    abandon_reason: string | null
    addenda: Addendum[] | null
    diagnoses: { label: string | null; code: string | null; type: 'PRIMARY' | 'SECONDARY' }[]
  }
  PRESCRIPTION: { consultation_id: string; instructions: string | null; items: PrescribedItem[] }
  VITALS: {
    temperature: number | null; heart_rate: number | null; respiratory_rate: number | null; systolic_bp: number | null
    diastolic_bp: number | null; oxygen_saturation: number | null; weight: number | null; height: number | null; notes: string | null
  }
  LAB: {
    external_prescriber: string | null
    clinical_info: string | null
    cancel_reason: string | null
    tests: { name: string; status: string; validated_at: string | null; version: number; correction_reason: string | null }[]
    /** Résultats validés qui ne sont pas dans les normes ; `flag` vide = pas de norme pour ce patient. */
    results: { name: string; value_numeric: number | null; value_text: string | null; unit: string | null; flag: string | null }[]
  }
  IMAGING: {
    external_prescriber: string | null
    clinical_info: string | null
    cancel_reason: string | null
    exams: {
      name: string; side: string | null; status: string; version: number; validated_at: string | null; conclusion: string | null; critical: boolean; files: number
    }[]
  }
  ADMISSION: { service: string | null; reason: string; admitted_at: string | null; discharged_at: string | null; cancel_reason: string | null; notes: string | null }
  DISCHARGE: { final_diagnosis: string; destination: string | null; signed_at: string; died_at: string | null; departed: boolean; addenda: Addendum[] | null }
  SURGERY: {
    procedure: string; indication: string; started_at: string | null; planned_at: string | null; destination: string | null
    aborted_reason: string | null; cancel_reason: string | null; report_signed: boolean; procedure_performed: string | null; complications: string | null
    addenda: Addendum[] | null
  }
  EMERGENCY: {
    reason: string; triage_level: number | null; outcome: string | null; outcome_at: string | null; outcome_notes: string | null
    destination: string | null; cancel_reason: string | null
    triage: { consciousness: string | null; pain_score: number | null; notes: string | null } | null
    /** Soins prescrits pas encore faits, tant que le patient est aux urgences. */
    pending_cares: { care_type: string; label: string; dose: string | null; route: string | null; instructions: string | null }[] | null
  }
  PREGNANCY: {
    lmp_date: string | null; expected_due_date: string | null; due_date_is_estimated: boolean; gravida: number | null; parity: number | null
    risk_level: string | null; risk_factors: string | null; notes: string | null
  }
  ANTENATAL: {
    fundal_height_cm: number | null; fetal_presentation: string | null; fetal_movements: boolean | null; edema: boolean | null; urine_protein: string | null
    visit_number: number; gestational_age_days: number | null; weight: number | null; systolic_bp: number | null; diastolic_bp: number | null
    fetal_heart_rate: number | null; notes: string | null; next_visit_date: string | null
    addenda: Addendum[] | null
  }
  PREGNANCY_END: { reason: string | null }
  DELIVERY: {
    blood_loss_ml: number | null; perineum: string | null; placenta_complete: boolean | null; notes: string | null
    mode: string | null; gestational_age_weeks: number | null; complications: string | null; cancel_type: string | null; cancel_reason: string | null
    destination: string | null; discharged_at: string | null; addenda: Addendum[] | null
    newborns: { sex: string; outcome: string; weight_g: number | null; discharge_outcome: string | null; discharge_at: string | null }[]
  }
  BIRTH: {
    mode: string | null; gestational_age_weeks: number | null; weight_g: number | null
    apgar_1: number | null; apgar_5: number | null; apgar_10: number | null; resuscitation: boolean; notes: string | null
    discharge_outcome: string | null; discharge_at: string | null; addenda: Addendum[] | null
  }
  CARE: {
    items: {
      label: string; dose: string | null; done: number; not_done: number
      /** Valeur mesurée, raison d'un soin non fait, remarque, produit donné s'il n'est pas celui prescrit. */
      remarks: { at: string; result: string | null; not_done_reason: string | null; note: string | null; products: string | null }[] | null
    }[]
  }
  MEDICATION: { product: string; quantity: number; unit: string; note: string | null }
  WARD_VISIT: { observations: string; plan: string | null }
  NURSING_NOTE: { topic: string | null; content: string; important: boolean }
}

interface EventOf<K extends TimelineKind> {
  occurred_at: string
  kind: K
  /** Document à ouvrir : la consultation, la demande, le séjour… */
  ref_id: string
  ref_number: string | null
  status: string | null
  author_name: string | null
  details: TimelineDetails[K]
}
export type TimelineEvent = { [K in TimelineKind]: EventOf<K> }[TimelineKind]
