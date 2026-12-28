/** Suivi du paiement, sans montant. NOT_BILLED et DUE : reste à payer. */
export interface DocumentBilling {
  /** Imprimer un duplicata maintenant créerait une ligne à la caisse. */
  duplicate_charged: boolean
  charges: { id: string; is_duplicate: boolean; charged_at: string; status: 'NOT_BILLED' | 'DUE' | 'WAIVER_PENDING' | 'WAIVED' | 'PAID' }[]
}

export type DocumentKind = 'GENERAL' | 'REST' | 'HOSPITALIZATION' | 'CARE' | 'PRESENCE' | 'DEATH'
  | 'PREGNANCY' | 'DELIVERY' | 'FITNESS' | 'INJURY' | 'WORK_ACCIDENT' | 'WORK_RETURN' | 'MEDICAL_REPORT' | 'OPERATIVE_REPORT'
export type DocumentStatus = 'ISSUED' | 'CANCELLED'
export type PrintKind = 'ORIGINAL' | 'REPRINT' | 'DUPLICATE'

/** Contenu figé à la signature : il s'imprime tel quel, même si le dossier change ensuite. */
export interface DocumentContent {
  patient: {
    last_name: string
    first_name: string
    middle_name?: string
    gender: string
    birth_date: string
    birth_date_is_estimated: boolean
    birth_place?: string
    patient_number: string
    national_id?: string
    /** Le document ne lui est pas remis : il va à un ayant droit. */
    deceased?: boolean
  }
  facility: { name: string; address?: string; phone?: string }
  signer: { name?: string; title?: string; license?: string }
  facts: {
    examined_on?: string
    body?: string
    rest_from?: string
    rest_until?: string
    rest_days?: number
    extends_number?: string
    admitted_at?: string
    discharged_at?: string | null
    service?: string | null
    care_days?: CareDay[]
    arrived_at?: string
    left_at?: string | null
    present_at?: string | null
    died_at?: string
    examined_at?: string
    /** Constatation demandée par la police ou la justice : autorité et référence. */
    requisition?: string
    legal_obstacle?: boolean
    /** Patient arrivé déjà décédé : l'heure est rapportée. */
    before_arrival?: boolean
    due_on?: string
    due_is_estimated?: boolean
    /** Âge de la grossesse le jour de l'examen. */
    gestational_days?: number
    delivered_at?: string
    delivery_number?: string
    /** Naissance hors de l'établissement : rapportée, pas constatée. */
    outside?: boolean
    babies?: { born_at: string; sex: string; alive: boolean }[]
    purpose?: 'SPORT' | 'WORK'
    activity?: string
    conclusion?: 'FIT' | 'LIMITED' | 'UNFIT'
    limits?: string
    return_on?: string
    declared?: string
    occurred_on?: string
    incapacity_days?: number
    surgery_number?: string
    sections?: { title: string; text: string }[]
    addenda?: { at: string; author: string; text: string }[]
    diagnosis?: string
    diagnosis_requested?: boolean
    replaces_number?: string
  }
}

export interface CareDay {
  day: string
  label: string
}

export interface MedicalDocument {
  id: string
  patient_id: string
  facility_id: string
  /** Vide sur un aperçu : le numéro est donné à la signature. */
  document_number: string | null
  kind: DocumentKind
  status: DocumentStatus
  content: DocumentContent
  consultation_id: string | null
  admission_id: string | null
  encounter_id: string | null
  antenatal_visit_id: string | null
  delivery_id: string | null
  surgery_id: string | null
  extends_document_id: string | null
  signed_at: string
  signed_by: string
  cancelled_at: string | null
  cancel_reason: string | null
}

export interface DocumentPrint {
  id: string
  kind: PrintKind
  printed_at: string
  printed_by: string
  printedByName: string | null
}

export interface DocumentDetail {
  document: MedicalDocument
  prints: DocumentPrint[]
  /** Document qui remplace celui-ci. */
  replacedBy: { id: string; document_number: string } | null
}

export interface PatientDocumentRow {
  id: string
  document_number: string
  /** OTHER : la personne ne peut pas l'ouvrir, et son type en dirait trop. */
  kind: DocumentKind | 'OTHER'
  status: DocumentStatus
  signed_at: string
  signer_name: string | null
  cancel_reason: string | null
  replaced_by_number: string | null
  prints: number
  can_open: boolean
}

export interface RegisterRow {
  id: string
  document_number: string
  kind: DocumentKind
  status: DocumentStatus
  signed_at: string
  signer_name: string | null
  facility_name: string
  prints: number
  patient_name: string | null
  can_open: boolean
}

/** Ce sur quoi un document peut s'appuyer. Les listes médicales sont vides (null) pour l'accueil. */
export interface DocumentSources {
  /** Patient des urgences encore inconnu : aucun document à son nom. */
  identity_pending: boolean
  encounters: { id: string; arrived_at: string; closed_at: string | null }[]
  consultations: { id: string; examined_at: string; draft: boolean; report_number: string | null }[] | null
  /** exams : visites faites par la personne connectée pendant ce séjour, de la plus récente à la plus ancienne. */
  admissions: { id: string; admitted_at: string; discharged_at: string | null; exams: string[]; service: string | null }[] | null
  care_days: CareDay[] | null
  rests: { id: string; number: string; rest_from: string; rest_until: string }[] | null
  /** Consultations prénatales faites par la personne connectée. */
  antenatal_visits: { id: string; examined_at: string }[] | null
  /** Grossesse en cours. */
  pregnancy: { number: string; due_on: string | null } | null
  /** has_addenda : un avenant complète l'accouchement ou un nouveau-né, et le certificat ne le reprend pas. */
  deliveries: { id: string; number: string; delivered_at: string; has_addenda: boolean; issued_number: string | null }[] | null
  /** Interventions dont la personne connectée a signé le compte rendu. */
  surgeries: { id: string; number: string; operated_at: string; issued_number: string | null }[] | null
  death: { died_at: string | null; national_id: string | null; issued_number: string | null } | null
}

/** Valeurs du formulaire (texte, comme les champs HTML). */
export interface DocumentDraft {
  kind: DocumentKind | ''
  /** « consultation:<id> », « sejour:<id>|<heure de la visite> » ou « cpn:<id> ». */
  exam: string
  admissionId: string
  encounterId: string
  stillPresent: '' | 'oui' | 'non'
  body: string
  diagnosisRequested: boolean
  diagnosis: string
  restFrom: string
  restDays: string
  extendsId: string
  confirmLong: boolean
  careFrom: string
  careTo: string
  diedAt: string
  examinedAt: string
  legalObstacle: '' | 'oui' | 'non'
  deliveryId: string
  reportId: string
  surgeryId: string
  purpose: '' | 'SPORT' | 'WORK'
  activity: string
  conclusion: '' | 'FIT' | 'LIMITED' | 'UNFIT'
  limits: string
  returnOn: string
  declared: string
  occurredOn: string
  incapacityDays: string
  requisition: string
  replaceReason: string
}
