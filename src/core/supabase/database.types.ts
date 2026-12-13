
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "audit_logs": {
                  Row: {
                    "action": string,"changed_fields": (string)[] | null,"facility_id": string | null,"id": number,"ip_address": string | null,"module": string | null,"new_values": Json | null,"occurred_at": string,"old_values": Json | null,"organization_id": string | null,"record_id": string | null,"table_name": string | null,"user_agent": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"changed_fields"?: (string)[] | null,"facility_id"?: string | null,"id"?: never,"ip_address"?: string | null,"module"?: string | null,"new_values"?: Json | null,"occurred_at"?: string,"old_values"?: Json | null,"organization_id"?: string | null,"record_id"?: string | null,"table_name"?: string | null,"user_agent"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"changed_fields"?: (string)[] | null,"facility_id"?: string | null,"id"?: never,"ip_address"?: string | null,"module"?: string | null,"new_values"?: Json | null,"occurred_at"?: string,"old_values"?: Json | null,"organization_id"?: string | null,"record_id"?: string | null,"table_name"?: string | null,"user_agent"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"cash_registers": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"is_active": boolean,"name": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_registers_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "cash_registers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_sessions": {
                  Row: {
                    "cash_difference": number | null,"cash_register_id": string,"cashier_id": string,"closed_at": string | null,"closed_by": string | null,"closing_notes": string | null,"counted_cash": number | null,"created_at": string,"created_by": string | null,"expected_cash": number | null,"facility_id": string,"id": string,"opened_at": string,"opening_float": number,"organization_id": string,"status": string,"updated_at": string,"updated_by": string | null,"validated_at": string | null,"validated_by": string | null,"validation_notes": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cash_difference"?: never,"cash_register_id": string,"cashier_id": string,"closed_at"?: string | null,"closed_by"?: string | null,"closing_notes"?: string | null,"counted_cash"?: number | null,"created_at"?: string,"created_by"?: string | null,"expected_cash"?: number | null,"facility_id": string,"id"?: string,"opened_at"?: string,"opening_float": number,"organization_id": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"validated_at"?: string | null,"validated_by"?: string | null,"validation_notes"?: string | null
                  }
                  Update: {
                    "cash_difference"?: never,"cash_register_id"?: string,"cashier_id"?: string,"closed_at"?: string | null,"closed_by"?: string | null,"closing_notes"?: string | null,"counted_cash"?: number | null,"created_at"?: string,"created_by"?: string | null,"expected_cash"?: number | null,"facility_id"?: string,"id"?: string,"opened_at"?: string,"opening_float"?: number,"organization_id"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"validated_at"?: string | null,"validated_by"?: string | null,"validation_notes"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_sessions_cashier_id_fkey"
      columns: ["cashier_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_sessions_closed_by_fkey"
      columns: ["closed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_sessions_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "cash_sessions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_sessions_register_same_facility"
      columns: ["cash_register_id","facility_id"]
isOneToOne: false
      referencedRelation: "cash_registers"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "cash_sessions_validated_by_fkey"
      columns: ["validated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"consultation_addenda": {
                  Row: {
                    "author_id": string,"consultation_id": string,"content": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"consultation_id": string,"content": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "author_id"?: string,"consultation_id"?: string,"content"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "consultation_addenda_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "consultation_addenda_consultation"
      columns: ["consultation_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "consultations"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "consultation_addenda_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"consultation_diagnoses": {
                  Row: {
                    "consultation_id": string,"created_at": string,"created_by": string | null,"diagnosis_id": string | null,"diagnosis_type": string,"facility_id": string,"free_text": string | null,"id": string,"notes": string | null,"organization_id": string,"position": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "consultation_id": string,"created_at"?: string,"created_by"?: string | null,"diagnosis_id"?: string | null,"diagnosis_type": string,"facility_id": string,"free_text"?: string | null,"id"?: string,"notes"?: string | null,"organization_id": string,"position": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "consultation_id"?: string,"created_at"?: string,"created_by"?: string | null,"diagnosis_id"?: string | null,"diagnosis_type"?: string,"facility_id"?: string,"free_text"?: string | null,"id"?: string,"notes"?: string | null,"organization_id"?: string,"position"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "consultation_diagnoses_consultation"
      columns: ["consultation_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "consultations"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "consultation_diagnoses_diagnosis_same_org"
      columns: ["diagnosis_id","organization_id"]
isOneToOne: false
      referencedRelation: "diagnoses"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "consultation_diagnoses_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"consultations": {
                  Row: {
                    "clinical_notes": string | null,"consultation_date": string,"consultation_number": string,"created_at": string,"created_by": string | null,"doctor_id": string,"encounter_id": string,"facility_id": string,"follow_up_date": string | null,"id": string,"organization_id": string,"patient_id": string,"reason": string | null,"signed_at": string | null,"signed_by": string | null,"status": string,"takeover_reason": string | null,"treatment_plan": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "clinical_notes"?: string | null,"consultation_date"?: string,"consultation_number": string,"created_at"?: string,"created_by"?: string | null,"doctor_id": string,"encounter_id": string,"facility_id": string,"follow_up_date"?: string | null,"id"?: string,"organization_id": string,"patient_id": string,"reason"?: string | null,"signed_at"?: string | null,"signed_by"?: string | null,"status"?: string,"takeover_reason"?: string | null,"treatment_plan"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "clinical_notes"?: string | null,"consultation_date"?: string,"consultation_number"?: string,"created_at"?: string,"created_by"?: string | null,"doctor_id"?: string,"encounter_id"?: string,"facility_id"?: string,"follow_up_date"?: string | null,"id"?: string,"organization_id"?: string,"patient_id"?: string,"reason"?: string | null,"signed_at"?: string | null,"signed_by"?: string | null,"status"?: string,"takeover_reason"?: string | null,"treatment_plan"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "consultations_doctor_id_fkey"
      columns: ["doctor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "consultations_encounter_coherent"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "consultations_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "consultations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "consultations_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "consultations_signed_by_fkey"
      columns: ["signed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"departments": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"description": string | null,"facility_id": string,"id": string,"is_active": boolean,"name": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"facility_id": string,"id"?: string,"is_active"?: boolean,"name": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"facility_id"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "departments_facility_id_fkey"
      columns: ["facility_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id"]
    }
                  ]
                },"diagnoses": {
                  Row: {
                    "classification_system": string,"code": string,"created_at": string,"created_by": string | null,"description": string | null,"id": string,"is_active": boolean,"name": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "classification_system"?: string,"code": string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "classification_system"?: string,"code"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "diagnoses_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"domain_events": {
                  Row: {
                    "actor_id": string | null,"entity_id": string | null,"entity_type": string,"event_type": string,"facility_id": string | null,"id": number,"occurred_at": string,"organization_id": string,"payload": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"entity_id"?: string | null,"entity_type": string,"event_type": string,"facility_id"?: string | null,"id"?: never,"occurred_at"?: string,"organization_id": string,"payload"?: NonNullable<Json>
                  }
                  Update: {
                    "actor_id"?: string | null,"entity_id"?: string | null,"entity_type"?: string,"event_type"?: string,"facility_id"?: string | null,"id"?: never,"occurred_at"?: string,"organization_id"?: string,"payload"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "domain_events_facility_id_fkey"
      columns: ["facility_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "domain_events_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"encounters": {
                  Row: {
                    "arrival_date": string,"arrived_at": string,"cancel_reason": string | null,"closed_at": string | null,"created_at": string,"created_by": string | null,"daily_number": number,"encounter_number": string,"facility_id": string,"id": string,"organization_id": string,"patient_id": string,"priority": string,"reason": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "arrival_date": string,"arrived_at"?: string,"cancel_reason"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"daily_number": number,"encounter_number": string,"facility_id": string,"id"?: string,"organization_id": string,"patient_id": string,"priority"?: string,"reason"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "arrival_date"?: string,"arrived_at"?: string,"cancel_reason"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"daily_number"?: number,"encounter_number"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"patient_id"?: string,"priority"?: string,"reason"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "encounters_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "encounters_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "encounters_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"facilities": {
                  Row: {
                    "address": string | null,"code": string,"created_at": string,"created_by": string | null,"email": string | null,"facility_type": string,"id": string,"name": string,"organization_id": string,"phone": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"code": string,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"facility_type"?: string,"id"?: string,"name": string,"organization_id": string,"phone"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"code"?: string,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"facility_type"?: string,"id"?: string,"name"?: string,"organization_id"?: string,"phone"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "facilities_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"invoice_items": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string,"facility_id": string,"id": string,"invoice_id": string,"line_number": number,"line_subtotal": number | null,"line_total": number | null,"organization_id": string,"quantity": number,"service_id": string,"tax_amount": number | null,"tax_rate": number,"unit_price": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description": string,"facility_id": string,"id"?: string,"invoice_id": string,"line_number": number,"line_subtotal"?: never,"line_total"?: never,"organization_id": string,"quantity": number,"service_id": string,"tax_amount"?: never,"tax_rate"?: number,"unit_price": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string,"facility_id"?: string,"id"?: string,"invoice_id"?: string,"line_number"?: number,"line_subtotal"?: never,"line_total"?: never,"organization_id"?: string,"quantity"?: number,"service_id"?: string,"tax_amount"?: never,"tax_rate"?: number,"unit_price"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_items_invoice_same_facility"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoice_balances"
      referencedColumns: ["invoice_id","facility_id"]
    },{
      foreignKeyName: "invoice_items_invoice_same_facility"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "invoice_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_items_service_same_org"
      columns: ["service_id","organization_id"]
isOneToOne: false
      referencedRelation: "service_catalog"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"invoice_waivers": {
                  Row: {
                    "amount": number | null,"cancelled_at": string | null,"cancelled_by": string | null,"created_at": string,"created_by": string | null,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"facility_id": string,"id": string,"invoice_id": string,"organization_id": string,"reason_type": string,"request_comment": string,"requested_at": string,"requested_by": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"facility_id": string,"id"?: string,"invoice_id": string,"organization_id": string,"reason_type": string,"request_comment": string,"requested_at"?: string,"requested_by": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"facility_id"?: string,"id"?: string,"invoice_id"?: string,"organization_id"?: string,"reason_type"?: string,"request_comment"?: string,"requested_at"?: string,"requested_by"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_waivers_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_waivers_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_waivers_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "invoice_waivers_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoice_balances"
      referencedColumns: ["invoice_id","facility_id"]
    },{
      foreignKeyName: "invoice_waivers_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "invoice_waivers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_waivers_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"invoices": {
                  Row: {
                    "cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"cash_session_id": string,"created_at": string,"created_by": string | null,"currency_code": string,"encounter_id": string | null,"exchange_rate": number,"facility_id": string,"id": string,"invoice_date": string,"invoice_number": string,"issued_at": string,"issued_by": string,"organization_id": string,"patient_id": string,"request_id": string | null,"status": string,"subtotal": number,"tax_amount": number,"total_amount": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"cash_session_id": string,"created_at"?: string,"created_by"?: string | null,"currency_code"?: string,"encounter_id"?: string | null,"exchange_rate"?: number,"facility_id": string,"id"?: string,"invoice_date": string,"invoice_number": string,"issued_at"?: string,"issued_by": string,"organization_id": string,"patient_id": string,"request_id"?: string | null,"status"?: string,"subtotal"?: number,"tax_amount"?: number,"total_amount"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"cash_session_id"?: string,"created_at"?: string,"created_by"?: string | null,"currency_code"?: string,"encounter_id"?: string | null,"exchange_rate"?: number,"facility_id"?: string,"id"?: string,"invoice_date"?: string,"invoice_number"?: string,"issued_at"?: string,"issued_by"?: string,"organization_id"?: string,"patient_id"?: string,"request_id"?: string | null,"status"?: string,"subtotal"?: number,"tax_amount"?: number,"total_amount"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoices_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_encounter_coherent"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "invoices_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "invoices_issued_by_fkey"
      columns: ["issued_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "invoices_session_same_facility"
      columns: ["cash_session_id","facility_id"]
isOneToOne: false
      referencedRelation: "cash_sessions"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"medications": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"form": string,"generic_name": string,"id": string,"is_active": boolean,"name": string,"organization_id": string,"requires_prescription": boolean,"strength": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"form": string,"generic_name": string,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"requires_prescription"?: boolean,"strength"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"form"?: string,"generic_name"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"requires_prescription"?: boolean,"strength"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "medications_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"numbering_sequences": {
                  Row: {
                    "created_at": string,"created_by": string | null,"current_number": number,"current_year": number | null,"document_type": string,"facility_id": string | null,"id": string,"include_year": boolean,"organization_id": string,"padding_length": number,"prefix": string,"reset_frequency": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"current_number"?: number,"current_year"?: number | null,"document_type": string,"facility_id"?: string | null,"id"?: string,"include_year"?: boolean,"organization_id": string,"padding_length"?: number,"prefix": string,"reset_frequency"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"current_number"?: number,"current_year"?: number | null,"document_type"?: string,"facility_id"?: string | null,"id"?: string,"include_year"?: boolean,"organization_id"?: string,"padding_length"?: number,"prefix"?: string,"reset_frequency"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "numbering_sequences_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "numbering_sequences_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "address": string | null,"code": string,"country_code": string,"created_at": string,"created_by": string | null,"currency_code": string,"email": string | null,"id": string,"legal_name": string | null,"logo_path": string | null,"name": string,"phone": string | null,"registration_number": string | null,"status": string,"tax_id": string | null,"timezone": string,"updated_at": string,"updated_by": string | null,"website": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"code": string,"country_code"?: string,"created_at"?: string,"created_by"?: string | null,"currency_code"?: string,"email"?: string | null,"id"?: string,"legal_name"?: string | null,"logo_path"?: string | null,"name": string,"phone"?: string | null,"registration_number"?: string | null,"status"?: string,"tax_id"?: string | null,"timezone"?: string,"updated_at"?: string,"updated_by"?: string | null,"website"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"code"?: string,"country_code"?: string,"created_at"?: string,"created_by"?: string | null,"currency_code"?: string,"email"?: string | null,"id"?: string,"legal_name"?: string | null,"logo_path"?: string | null,"name"?: string,"phone"?: string | null,"registration_number"?: string | null,"status"?: string,"tax_id"?: string | null,"timezone"?: string,"updated_at"?: string,"updated_by"?: string | null,"website"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"patient_contacts": {
                  Row: {
                    "address": string | null,"created_at": string,"created_by": string | null,"email": string | null,"id": string,"is_emergency_contact": boolean,"is_primary": boolean,"name": string,"organization_id": string,"patient_id": string,"phone": string | null,"relationship": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"is_emergency_contact"?: boolean,"is_primary"?: boolean,"name": string,"organization_id": string,"patient_id": string,"phone"?: string | null,"relationship"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"is_emergency_contact"?: boolean,"is_primary"?: boolean,"name"?: string,"organization_id"?: string,"patient_id"?: string,"phone"?: string | null,"relationship"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "patient_contacts_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_contacts_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"patients": {
                  Row: {
                    "address": string | null,"birth_date": string,"birth_date_is_estimated": boolean,"birth_place": string | null,"blood_group": string | null,"created_at": string,"created_by": string | null,"email": string | null,"facility_id": string,"first_name": string,"gender": string,"id": string,"last_name": string,"marital_status": string | null,"middle_name": string | null,"nationality": string | null,"occupation": string | null,"organization_id": string,"patient_number": string,"phone": string | null,"photo_path": string | null,"search_text": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"birth_date": string,"birth_date_is_estimated"?: boolean,"birth_place"?: string | null,"blood_group"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"facility_id": string,"first_name": string,"gender": string,"id"?: string,"last_name": string,"marital_status"?: string | null,"middle_name"?: string | null,"nationality"?: string | null,"occupation"?: string | null,"organization_id": string,"patient_number": string,"phone"?: string | null,"photo_path"?: string | null,"search_text"?: never,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"birth_date"?: string,"birth_date_is_estimated"?: boolean,"birth_place"?: string | null,"blood_group"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"facility_id"?: string,"first_name"?: string,"gender"?: string,"id"?: string,"last_name"?: string,"marital_status"?: string | null,"middle_name"?: string | null,"nationality"?: string | null,"occupation"?: string | null,"organization_id"?: string,"patient_number"?: string,"phone"?: string | null,"photo_path"?: string | null,"search_text"?: never,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "patients_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "patients_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_allocations": {
                  Row: {
                    "amount": number,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"invoice_id": string,"organization_id": string,"payment_id": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"invoice_id": string,"organization_id": string,"payment_id": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"invoice_id"?: string,"organization_id"?: string,"payment_id"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_allocations_invoice_same_facility"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoice_balances"
      referencedColumns: ["invoice_id","facility_id"]
    },{
      foreignKeyName: "payment_allocations_invoice_same_facility"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "payment_allocations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_allocations_payment_same_facility"
      columns: ["payment_id","facility_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"payment_methods": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"display_order": number,"id": string,"is_active": boolean,"method_type": string,"name": string,"organization_id": string,"requires_reference": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"display_order"?: number,"id"?: string,"is_active"?: boolean,"method_type": string,"name": string,"organization_id": string,"requires_reference"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"display_order"?: number,"id"?: string,"is_active"?: boolean,"method_type"?: string,"name"?: string,"organization_id"?: string,"requires_reference"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_methods_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount": number,"amount_received": number | null,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"cash_session_id": string,"change_given": number | null,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"organization_id": string,"paid_at": string,"patient_id": string,"payment_method_id": string,"payment_number": string,"received_by": string,"reference": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"amount_received"?: number | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"cash_session_id": string,"change_given"?: never,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"paid_at"?: string,"patient_id": string,"payment_method_id": string,"payment_number": string,"received_by": string,"reference"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"amount_received"?: number | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"cash_session_id"?: string,"change_given"?: never,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"paid_at"?: string,"patient_id"?: string,"payment_method_id"?: string,"payment_number"?: string,"received_by"?: string,"reference"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "payments_method_same_org"
      columns: ["payment_method_id","organization_id"]
isOneToOne: false
      referencedRelation: "payment_methods"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "payments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "payments_received_by_fkey"
      columns: ["received_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_session_same_facility"
      columns: ["cash_session_id","facility_id"]
isOneToOne: false
      referencedRelation: "cash_sessions"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"permissions": {
                  Row: {
                    "action": string,"code": string,"created_at": string,"description": string,"id": string,"module": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"code": string,"created_at"?: string,"description": string,"id"?: string,"module": string
                  }
                  Update: {
                    "action"?: string,"code"?: string,"created_at"?: string,"description"?: string,"id"?: string,"module"?: string
                  }
                  Relationships: [
                    
                  ]
                },"prescription_items": {
                  Row: {
                    "created_at": string,"created_by": string | null,"dosage": string | null,"duration": string | null,"facility_id": string,"free_text": string | null,"frequency": string | null,"id": string,"instructions": string | null,"line_number": number,"medication_id": string | null,"organization_id": string,"prescription_id": string,"quantity": string | null,"route": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"dosage"?: string | null,"duration"?: string | null,"facility_id": string,"free_text"?: string | null,"frequency"?: string | null,"id"?: string,"instructions"?: string | null,"line_number": number,"medication_id"?: string | null,"organization_id": string,"prescription_id": string,"quantity"?: string | null,"route"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"dosage"?: string | null,"duration"?: string | null,"facility_id"?: string,"free_text"?: string | null,"frequency"?: string | null,"id"?: string,"instructions"?: string | null,"line_number"?: number,"medication_id"?: string | null,"organization_id"?: string,"prescription_id"?: string,"quantity"?: string | null,"route"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "prescription_items_medication_same_org"
      columns: ["medication_id","organization_id"]
isOneToOne: false
      referencedRelation: "medications"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "prescription_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "prescription_items_prescription"
      columns: ["prescription_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "prescriptions"
      referencedColumns: ["id","facility_id","organization_id"]
    }
                  ]
                },"prescriptions": {
                  Row: {
                    "consultation_id": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"instructions": string | null,"organization_id": string,"patient_id": string,"prescriber_id": string,"prescription_date": string | null,"prescription_number": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "consultation_id": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"instructions"?: string | null,"organization_id": string,"patient_id": string,"prescriber_id": string,"prescription_date"?: string | null,"prescription_number"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "consultation_id"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"instructions"?: string | null,"organization_id"?: string,"patient_id"?: string,"prescriber_id"?: string,"prescription_date"?: string | null,"prescription_number"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "prescriptions_consultation"
      columns: ["consultation_id","facility_id","organization_id","patient_id"]
isOneToOne: false
      referencedRelation: "consultations"
      referencedColumns: ["id","facility_id","organization_id","patient_id"]
    },{
      foreignKeyName: "prescriptions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "prescriptions_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "prescriptions_prescriber_id_fkey"
      columns: ["prescriber_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"created_by": string | null,"default_facility_id": string | null,"display_name": string,"id": string,"last_login_at": string | null,"organization_id": string,"phone": string | null,"status": string,"updated_at": string,"updated_by": string | null,"username": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"default_facility_id"?: string | null,"display_name": string,"id": string,"last_login_at"?: string | null,"organization_id": string,"phone"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"username": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"default_facility_id"?: string | null,"display_name"?: string,"id"?: string,"last_login_at"?: string | null,"organization_id"?: string,"phone"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"username"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_default_facility_id_fkey"
      columns: ["default_facility_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profiles_default_facility_same_org"
      columns: ["default_facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "profiles_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"queue_tickets": {
                  Row: {
                    "called_at": string | null,"called_by": string | null,"completed_at": string | null,"completed_by": string | null,"created_at": string,"created_by": string | null,"encounter_id": string,"enqueued_at": string,"facility_id": string,"id": string,"no_show_count": number,"organization_id": string,"patient_id": string,"previous_ticket_id": string | null,"priority": string,"queue_id": string,"requeued_at": string | null,"started_at": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "called_at"?: string | null,"called_by"?: string | null,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"encounter_id": string,"enqueued_at"?: string,"facility_id": string,"id"?: string,"no_show_count"?: number,"organization_id": string,"patient_id": string,"previous_ticket_id"?: string | null,"priority"?: string,"queue_id": string,"requeued_at"?: string | null,"started_at"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "called_at"?: string | null,"called_by"?: string | null,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"encounter_id"?: string,"enqueued_at"?: string,"facility_id"?: string,"id"?: string,"no_show_count"?: number,"organization_id"?: string,"patient_id"?: string,"previous_ticket_id"?: string | null,"priority"?: string,"queue_id"?: string,"requeued_at"?: string | null,"started_at"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "queue_tickets_called_by_fkey"
      columns: ["called_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "queue_tickets_completed_by_fkey"
      columns: ["completed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "queue_tickets_encounter_coherent"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "queue_tickets_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "queue_tickets_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "queue_tickets_previous_ticket_id_fkey"
      columns: ["previous_ticket_id"]
isOneToOne: false
      referencedRelation: "queue_tickets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "queue_tickets_queue_same_facility"
      columns: ["queue_id","facility_id"]
isOneToOne: false
      referencedRelation: "queues"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"queues": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"is_active": boolean,"name": string,"organization_id": string,"serve_permission": string,"service_id": string | null,"step_order": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"serve_permission": string,"service_id"?: string | null,"step_order": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"serve_permission"?: string,"service_id"?: string | null,"step_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "queues_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "queues_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "queues_serve_permission_fkey"
      columns: ["serve_permission"]
isOneToOne: false
      referencedRelation: "permissions"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "queues_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    }
                  ]
                },"role_permissions": {
                  Row: {
                    "permission_id": string,"role_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "permission_id": string,"role_id": string
                  }
                  Update: {
                    "permission_id"?: string,"role_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "role_permissions_permission_id_fkey"
      columns: ["permission_id"]
isOneToOne: false
      referencedRelation: "permissions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "role_permissions_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["id"]
    }
                  ]
                },"roles": {
                  Row: {
                    "code": string,"created_at": string,"description": string | null,"id": string,"is_active": boolean,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"service_catalog": {
                  Row: {
                    "category": string,"code": string,"created_at": string,"created_by": string | null,"id": string,"is_active": boolean,"name": string,"organization_id": string,"tax_rate": number,"unit_price": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: string,"code": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"tax_rate"?: number,"unit_price": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "category"?: string,"code"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"tax_rate"?: number,"unit_price"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "service_catalog_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"services": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"department_id": string | null,"description": string | null,"facility_id": string,"id": string,"is_active": boolean,"name": string,"service_type": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"department_id"?: string | null,"description"?: string | null,"facility_id": string,"id"?: string,"is_active"?: boolean,"name": string,"service_type": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"department_id"?: string | null,"description"?: string | null,"facility_id"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"service_type"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "services_department_id_fkey"
      columns: ["department_id"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "services_facility_id_fkey"
      columns: ["facility_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id"]
    }
                  ]
                },"user_roles": {
                  Row: {
                    "created_at": string,"created_by": string | null,"facility_id": string | null,"id": string,"role_id": string,"service_id": string | null,"status": string,"updated_at": string,"updated_by": string | null,"user_id": string,"valid_from": string,"valid_to": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id"?: string | null,"id"?: string,"role_id": string,"service_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"user_id": string,"valid_from"?: string,"valid_to"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id"?: string | null,"id"?: string,"role_id"?: string,"service_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string,"valid_from"?: string,"valid_to"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_roles_facility_id_fkey"
      columns: ["facility_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_roles_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_roles_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_roles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"vital_signs": {
                  Row: {
                    "bmi": number | null,"created_at": string,"created_by": string | null,"diastolic_bp": number | null,"encounter_id": string | null,"facility_id": string,"heart_rate": number | null,"height": number | null,"id": string,"notes": string | null,"organization_id": string,"oxygen_saturation": number | null,"patient_id": string,"recorded_at": string,"recorded_by": string,"respiratory_rate": number | null,"status": string,"systolic_bp": number | null,"temperature": number | null,"updated_at": string,"updated_by": string | null,"weight": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bmi"?: never,"created_at"?: string,"created_by"?: string | null,"diastolic_bp"?: number | null,"encounter_id"?: string | null,"facility_id": string,"heart_rate"?: number | null,"height"?: number | null,"id"?: string,"notes"?: string | null,"organization_id": string,"oxygen_saturation"?: number | null,"patient_id": string,"recorded_at"?: string,"recorded_by": string,"respiratory_rate"?: number | null,"status"?: string,"systolic_bp"?: number | null,"temperature"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"weight"?: number | null
                  }
                  Update: {
                    "bmi"?: never,"created_at"?: string,"created_by"?: string | null,"diastolic_bp"?: number | null,"encounter_id"?: string | null,"facility_id"?: string,"heart_rate"?: number | null,"height"?: number | null,"id"?: string,"notes"?: string | null,"organization_id"?: string,"oxygen_saturation"?: number | null,"patient_id"?: string,"recorded_at"?: string,"recorded_by"?: string,"respiratory_rate"?: number | null,"status"?: string,"systolic_bp"?: number | null,"temperature"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"weight"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "vital_signs_encounter_coherent"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "vital_signs_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "vital_signs_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vital_signs_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "vital_signs_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "invoice_balances": {
                  Row: {
                    "amount_paid": number | null,"amount_waived": number | null,"balance_due": number | null,"facility_id": string,"invoice_id": string,"status": string,"total_amount": number
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "add_consultation_addendum":
{ Args: { "p_consultation_id": string,"p_content": string }; Returns: {
              "author_id": string,
"consultation_id": string,
"content": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "consultation_addenda"
        isOneToOne: true
        isSetofReturn: false
      } },
"call_next_ticket":
{ Args: { "p_queue_id": string }; Returns: {
              "called_at": string | null,
"called_by": string | null,
"completed_at": string | null,
"completed_by": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string,
"enqueued_at": string,
"facility_id": string,
"id": string,
"no_show_count": number,
"organization_id": string,
"patient_id": string,
"previous_ticket_id": string | null,
"priority": string,
"queue_id": string,
"requeued_at": string | null,
"started_at": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "queue_tickets"
        isOneToOne: true
        isSetofReturn: false
      } },
"call_ticket":
{ Args: { "p_ticket_id": string }; Returns: {
              "called_at": string | null,
"called_by": string | null,
"completed_at": string | null,
"completed_by": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string,
"enqueued_at": string,
"facility_id": string,
"id": string,
"no_show_count": number,
"organization_id": string,
"patient_id": string,
"previous_ticket_id": string | null,
"priority": string,
"queue_id": string,
"requeued_at": string | null,
"started_at": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "queue_tickets"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_encounter":
{ Args: { "p_encounter_id": string,"p_reason": string }; Returns: {
              "arrival_date": string,
"arrived_at": string,
"cancel_reason": string | null,
"closed_at": string | null,
"created_at": string,
"created_by": string | null,
"daily_number": number,
"encounter_number": string,
"facility_id": string,
"id": string,
"organization_id": string,
"patient_id": string,
"priority": string,
"reason": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "encounters"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_invoice":
{ Args: { "p_invoice_id": string,"p_reason": string }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"cash_session_id": string,
"created_at": string,
"created_by": string | null,
"currency_code": string,
"encounter_id": string | null,
"exchange_rate": number,
"facility_id": string,
"id": string,
"invoice_date": string,
"invoice_number": string,
"issued_at": string,
"issued_by": string,
"organization_id": string,
"patient_id": string,
"request_id": string | null,
"status": string,
"subtotal": number,
"tax_amount": number,
"total_amount": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "invoices"
        isOneToOne: true
        isSetofReturn: false
      } },
"close_cash_session":
{ Args: { "p_counted_cash": number,"p_notes"?: string,"p_session_id": string }; Returns: {
              "cash_difference": number | null,
"cash_register_id": string,
"cashier_id": string,
"closed_at": string | null,
"closed_by": string | null,
"closing_notes": string | null,
"counted_cash": number | null,
"created_at": string,
"created_by": string | null,
"expected_cash": number | null,
"facility_id": string,
"id": string,
"opened_at": string,
"opening_float": number,
"organization_id": string,
"status": string,
"updated_at": string,
"updated_by": string | null,
"validated_at": string | null,
"validated_by": string | null,
"validation_notes": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "cash_sessions"
        isOneToOne: true
        isSetofReturn: false
      } },
"complete_ticket":
{ Args: { "p_ticket_id": string }; Returns: {
              "called_at": string | null,
"called_by": string | null,
"completed_at": string | null,
"completed_by": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string,
"enqueued_at": string,
"facility_id": string,
"id": string,
"no_show_count": number,
"organization_id": string,
"patient_id": string,
"previous_ticket_id": string | null,
"priority": string,
"queue_id": string,
"requeued_at": string | null,
"started_at": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "queue_tickets"
        isOneToOne: true
        isSetofReturn: false
      } },
"correct_vital_signs":
{ Args: { "p_diastolic_bp"?: number,"p_entered_in_error"?: boolean,"p_expected_updated_at": string,"p_heart_rate"?: number,"p_height"?: number,"p_notes"?: string,"p_oxygen_saturation"?: number,"p_respiratory_rate"?: number,"p_systolic_bp"?: number,"p_temperature"?: number,"p_vital_signs_id": string,"p_weight"?: number }; Returns: {
              "bmi": number | null,
"created_at": string,
"created_by": string | null,
"diastolic_bp": number | null,
"encounter_id": string | null,
"facility_id": string,
"heart_rate": number | null,
"height": number | null,
"id": string,
"notes": string | null,
"organization_id": string,
"oxygen_saturation": number | null,
"patient_id": string,
"recorded_at": string,
"recorded_by": string,
"respiratory_rate": number | null,
"status": string,
"systolic_bp": number | null,
"temperature": number | null,
"updated_at": string,
"updated_by": string | null,
"weight": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "vital_signs"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_invoice_and_pay":
{ Args: { "p_amount_received"?: number,"p_complete_ticket_id"?: string,"p_encounter_id"?: string,"p_expected_total"?: number,"p_facility_id": string,"p_items": Json,"p_patient_id": string,"p_payment_method_id": string,"p_reference"?: string,"p_request_id"?: string }; Returns: Json
                           },
"create_patient":
{ Args: { "p_address"?: string,"p_birth_date": string,"p_birth_date_is_estimated"?: boolean,"p_birth_place"?: string,"p_blood_group"?: string,"p_contact_name"?: string,"p_contact_phone"?: string,"p_contact_relationship"?: string,"p_email"?: string,"p_facility_id": string,"p_first_name": string,"p_gender": string,"p_last_name": string,"p_marital_status"?: string,"p_middle_name"?: string,"p_nationality"?: string,"p_occupation"?: string,"p_phone"?: string }; Returns: {
              "address": string | null,
"birth_date": string,
"birth_date_is_estimated": boolean,
"birth_place": string | null,
"blood_group": string | null,
"created_at": string,
"created_by": string | null,
"email": string | null,
"facility_id": string,
"first_name": string,
"gender": string,
"id": string,
"last_name": string,
"marital_status": string | null,
"middle_name": string | null,
"nationality": string | null,
"occupation": string | null,
"organization_id": string,
"patient_number": string,
"phone": string | null,
"photo_path": string | null,
"search_text": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "patients"
        isOneToOne: true
        isSetofReturn: false
      } },
"decide_invoice_waiver":
{ Args: { "p_amount"?: number,"p_grant": boolean,"p_note"?: string,"p_waiver_id": string }; Returns: {
              "amount": number | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"facility_id": string,
"id": string,
"invoice_id": string,
"organization_id": string,
"reason_type": string,
"request_comment": string,
"requested_at": string,
"requested_by": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "invoice_waivers"
        isOneToOne: true
        isSetofReturn: false
      } },
"find_patient_duplicates":
{ Args: { "p_birth_date"?: string,"p_first_name": string,"p_last_name": string,"p_phone"?: string }; Returns: {
              "address": string | null,
"birth_date": string,
"birth_date_is_estimated": boolean,
"birth_place": string | null,
"blood_group": string | null,
"created_at": string,
"created_by": string | null,
"email": string | null,
"facility_id": string,
"first_name": string,
"gender": string,
"id": string,
"last_name": string,
"marital_status": string | null,
"middle_name": string | null,
"nationality": string | null,
"occupation": string | null,
"organization_id": string,
"patient_number": string,
"phone": string | null,
"photo_path": string | null,
"search_text": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "patients"
        isOneToOne: false
        isSetofReturn: true
      } },
"force_close_cash_session":
{ Args: { "p_counted_cash": number,"p_reason": string,"p_session_id": string }; Returns: {
              "cash_difference": number | null,
"cash_register_id": string,
"cashier_id": string,
"closed_at": string | null,
"closed_by": string | null,
"closing_notes": string | null,
"counted_cash": number | null,
"created_at": string,
"created_by": string | null,
"expected_cash": number | null,
"facility_id": string,
"id": string,
"opened_at": string,
"opening_float": number,
"organization_id": string,
"status": string,
"updated_at": string,
"updated_by": string | null,
"validated_at": string | null,
"validated_by": string | null,
"validation_notes": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "cash_sessions"
        isOneToOne: true
        isSetofReturn: false
      } },
"my_permissions":
{ Args: { "p_facility_id"?: string }; Returns: string[]
                           },
"open_cash_session":
{ Args: { "p_cash_register_id": string,"p_opening_float": number }; Returns: {
              "cash_difference": number | null,
"cash_register_id": string,
"cashier_id": string,
"closed_at": string | null,
"closed_by": string | null,
"closing_notes": string | null,
"counted_cash": number | null,
"created_at": string,
"created_by": string | null,
"expected_cash": number | null,
"facility_id": string,
"id": string,
"opened_at": string,
"opening_float": number,
"organization_id": string,
"status": string,
"updated_at": string,
"updated_by": string | null,
"validated_at": string | null,
"validated_by": string | null,
"validation_notes": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "cash_sessions"
        isOneToOne: true
        isSetofReturn: false
      } },
"open_encounter":
{ Args: { "p_facility_id": string,"p_first_queue_id"?: string,"p_patient_id": string,"p_priority"?: string,"p_reason"?: string }; Returns: {
              "arrival_date": string,
"arrived_at": string,
"cancel_reason": string | null,
"closed_at": string | null,
"created_at": string,
"created_by": string | null,
"daily_number": number,
"encounter_number": string,
"facility_id": string,
"id": string,
"organization_id": string,
"patient_id": string,
"priority": string,
"reason": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "encounters"
        isOneToOne: true
        isSetofReturn: false
      } },
"pay_invoice_balance":
{ Args: { "p_amount_received"?: number,"p_complete_ticket_id"?: string,"p_invoice_id": string,"p_payment_method_id": string,"p_reference"?: string }; Returns: Json
                           },
"queue_board":
{ Args: { "p_facility_id": string }; Returns: {
              "arrived_at": string,"birth_date": string,"birth_date_is_estimated": boolean,"called_at": string,"called_by": string,"called_by_name": string,"daily_number": number,"encounter_id": string,"encounter_number": string,"enqueued_at": string,"first_name": string,"gender": string,"last_name": string,"no_show_count": number,"patient_id": string,"patient_number": string,"priority": string,"queue_id": string,"reason": string,"requeued_at": string,"started_at": string,"status": string,"ticket_id": string
            }[]
                           },
"record_vital_signs":
{ Args: { "p_complete_ticket_id"?: string,"p_diastolic_bp"?: number,"p_encounter_id"?: string,"p_facility_id": string,"p_heart_rate"?: number,"p_height"?: number,"p_notes"?: string,"p_oxygen_saturation"?: number,"p_patient_id": string,"p_respiratory_rate"?: number,"p_systolic_bp"?: number,"p_temperature"?: number,"p_weight"?: number }; Returns: {
              "bmi": number | null,
"created_at": string,
"created_by": string | null,
"diastolic_bp": number | null,
"encounter_id": string | null,
"facility_id": string,
"heart_rate": number | null,
"height": number | null,
"id": string,
"notes": string | null,
"organization_id": string,
"oxygen_saturation": number | null,
"patient_id": string,
"recorded_at": string,
"recorded_by": string,
"respiratory_rate": number | null,
"status": string,
"systolic_bp": number | null,
"temperature": number | null,
"updated_at": string,
"updated_by": string | null,
"weight": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "vital_signs"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_invoice_waiver":
{ Args: { "p_comment": string,"p_encounter_id"?: string,"p_expected_total"?: number,"p_facility_id": string,"p_items": Json,"p_patient_id": string,"p_reason_type": string,"p_request_id"?: string }; Returns: Json
                           },
"request_waiver_for_invoice":
{ Args: { "p_comment": string,"p_invoice_id": string,"p_reason_type": string }; Returns: {
              "amount": number | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"facility_id": string,
"id": string,
"invoice_id": string,
"organization_id": string,
"reason_type": string,
"request_comment": string,
"requested_at": string,
"requested_by": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "invoice_waivers"
        isOneToOne: true
        isSetofReturn: false
      } },
"requeue_ticket":
{ Args: { "p_ticket_id": string }; Returns: {
              "called_at": string | null,
"called_by": string | null,
"completed_at": string | null,
"completed_by": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string,
"enqueued_at": string,
"facility_id": string,
"id": string,
"no_show_count": number,
"organization_id": string,
"patient_id": string,
"previous_ticket_id": string | null,
"priority": string,
"queue_id": string,
"requeued_at": string | null,
"started_at": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "queue_tickets"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_catalog_item":
{ Args: { "p_category": string,"p_code": string,"p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean,"p_name": string,"p_tax_rate"?: number,"p_unit_price": number }; Returns: {
              "category": string,
"code": string,
"created_at": string,
"created_by": string | null,
"id": string,
"is_active": boolean,
"name": string,
"organization_id": string,
"tax_rate": number,
"unit_price": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "service_catalog"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_consultation_draft":
{ Args: { "p_clinical_notes"?: string,"p_consultation_id": string,"p_diagnoses"?: Json,"p_expected_updated_at": string,"p_follow_up_date"?: string,"p_items"?: Json,"p_prescription_instructions"?: string,"p_reason"?: string,"p_treatment_plan"?: string }; Returns: {
              "clinical_notes": string | null,
"consultation_date": string,
"consultation_number": string,
"created_at": string,
"created_by": string | null,
"doctor_id": string,
"encounter_id": string,
"facility_id": string,
"follow_up_date": string | null,
"id": string,
"organization_id": string,
"patient_id": string,
"reason": string | null,
"signed_at": string | null,
"signed_by": string | null,
"status": string,
"takeover_reason": string | null,
"treatment_plan": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "consultations"
        isOneToOne: true
        isSetofReturn: false
      } },
"search_patients":
{ Args: { "p_limit"?: number,"p_query": string }; Returns: {
              "address": string | null,
"birth_date": string,
"birth_date_is_estimated": boolean,
"birth_place": string | null,
"blood_group": string | null,
"created_at": string,
"created_by": string | null,
"email": string | null,
"facility_id": string,
"first_name": string,
"gender": string,
"id": string,
"last_name": string,
"marital_status": string | null,
"middle_name": string | null,
"nationality": string | null,
"occupation": string | null,
"organization_id": string,
"patient_number": string,
"phone": string | null,
"photo_path": string | null,
"search_text": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "patients"
        isOneToOne: false
        isSetofReturn: true
      } },
"sign_consultation":
{ Args: { "p_complete_ticket_id"?: string,"p_consultation_id": string,"p_expected_updated_at": string }; Returns: {
              "clinical_notes": string | null,
"consultation_date": string,
"consultation_number": string,
"created_at": string,
"created_by": string | null,
"doctor_id": string,
"encounter_id": string,
"facility_id": string,
"follow_up_date": string | null,
"id": string,
"organization_id": string,
"patient_id": string,
"reason": string | null,
"signed_at": string | null,
"signed_by": string | null,
"status": string,
"takeover_reason": string | null,
"treatment_plan": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "consultations"
        isOneToOne: true
        isSetofReturn: false
      } },
"start_consultation":
{ Args: { "p_ticket_id": string }; Returns: {
              "clinical_notes": string | null,
"consultation_date": string,
"consultation_number": string,
"created_at": string,
"created_by": string | null,
"doctor_id": string,
"encounter_id": string,
"facility_id": string,
"follow_up_date": string | null,
"id": string,
"organization_id": string,
"patient_id": string,
"reason": string | null,
"signed_at": string | null,
"signed_by": string | null,
"status": string,
"takeover_reason": string | null,
"treatment_plan": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "consultations"
        isOneToOne: true
        isSetofReturn: false
      } },
"start_ticket":
{ Args: { "p_ticket_id": string }; Returns: {
              "called_at": string | null,
"called_by": string | null,
"completed_at": string | null,
"completed_by": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string,
"enqueued_at": string,
"facility_id": string,
"id": string,
"no_show_count": number,
"organization_id": string,
"patient_id": string,
"previous_ticket_id": string | null,
"priority": string,
"queue_id": string,
"requeued_at": string | null,
"started_at": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "queue_tickets"
        isOneToOne: true
        isSetofReturn: false
      } },
"take_over_consultation":
{ Args: { "p_consultation_id": string,"p_reason": string }; Returns: {
              "clinical_notes": string | null,
"consultation_date": string,
"consultation_number": string,
"created_at": string,
"created_by": string | null,
"doctor_id": string,
"encounter_id": string,
"facility_id": string,
"follow_up_date": string | null,
"id": string,
"organization_id": string,
"patient_id": string,
"reason": string | null,
"signed_at": string | null,
"signed_by": string | null,
"status": string,
"takeover_reason": string | null,
"treatment_plan": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "consultations"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_patient":
{ Args: { "p_address"?: string,"p_birth_date": string,"p_birth_date_is_estimated"?: boolean,"p_birth_place"?: string,"p_blood_group"?: string,"p_contact_name"?: string,"p_contact_phone"?: string,"p_contact_relationship"?: string,"p_email"?: string,"p_expected_updated_at": string,"p_first_name": string,"p_gender": string,"p_last_name": string,"p_marital_status"?: string,"p_middle_name"?: string,"p_nationality"?: string,"p_occupation"?: string,"p_patient_id": string,"p_phone"?: string }; Returns: {
              "address": string | null,
"birth_date": string,
"birth_date_is_estimated": boolean,
"birth_place": string | null,
"blood_group": string | null,
"created_at": string,
"created_by": string | null,
"email": string | null,
"facility_id": string,
"first_name": string,
"gender": string,
"id": string,
"last_name": string,
"marital_status": string | null,
"middle_name": string | null,
"nationality": string | null,
"occupation": string | null,
"organization_id": string,
"patient_number": string,
"phone": string | null,
"photo_path": string | null,
"search_text": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "patients"
        isOneToOne: true
        isSetofReturn: false
      } },
"validate_cash_session":
{ Args: { "p_notes"?: string,"p_session_id": string }; Returns: {
              "cash_difference": number | null,
"cash_register_id": string,
"cashier_id": string,
"closed_at": string | null,
"closed_by": string | null,
"closing_notes": string | null,
"counted_cash": number | null,
"created_at": string,
"created_by": string | null,
"expected_cash": number | null,
"facility_id": string,
"id": string,
"opened_at": string,
"opening_float": number,
"organization_id": string,
"status": string,
"updated_at": string,
"updated_by": string | null,
"validated_at": string | null,
"validated_by": string | null,
"validation_notes": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "cash_sessions"
        isOneToOne: true
        isSetofReturn: false
      } },
"withdraw_invoice_waiver":
{ Args: { "p_waiver_id": string }; Returns: {
              "amount": number | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"facility_id": string,
"id": string,
"invoice_id": string,
"organization_id": string,
"reason_type": string,
"request_comment": string,
"requested_at": string,
"requested_by": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "invoice_waivers"
        isOneToOne: true
        isSetofReturn: false
      } }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
