
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "accounting_accounts": {
                  Row: {
                    "account_class": number,"account_name": string,"account_number": string,"allows_posting": boolean,"auxiliary_type": string | null,"created_at": string,"created_by": string | null,"id": string,"is_active": boolean,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_class"?: never,"account_name": string,"account_number": string,"allows_posting"?: boolean,"auxiliary_type"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "account_class"?: never,"account_name"?: string,"account_number"?: string,"allows_posting"?: boolean,"auxiliary_type"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_accounts_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"accounting_cash_shortages": {
                  Row: {
                    "cash_session_id": string,"charged_to_cashier": boolean,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"organization_id": string,"reason": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cash_session_id": string,"charged_to_cashier": boolean,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"reason": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "cash_session_id"?: string,"charged_to_cashier"?: boolean,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"reason"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_cash_shortages_cash_session_id_fkey"
      columns: ["cash_session_id"]
isOneToOne: true
      referencedRelation: "cash_sessions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_cash_shortages_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "accounting_cash_shortages_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"accounting_entries": {
                  Row: {
                    "accounting_period_id": string,"created_at": string,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"description": string,"document_date": string,"document_reference": string,"entry_date": string,"entry_number": string | null,"facility_id": string,"fiscal_year_id": string,"id": string,"journal_id": string,"organization_id": string,"origin": string,"posted_at": string | null,"posted_by": string | null,"recorded_by": string | null,"reversal_of_entry_id": string | null,"reversed_by_entry_id": string | null,"source_event": string | null,"source_id": string | null,"source_type": string | null,"status": string,"submission_hash": string | null,"submission_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accounting_period_id": string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"description": string,"document_date": string,"document_reference": string,"entry_date": string,"entry_number"?: string | null,"facility_id": string,"fiscal_year_id": string,"id"?: string,"journal_id": string,"organization_id": string,"origin": string,"posted_at"?: string | null,"posted_by"?: string | null,"recorded_by"?: string | null,"reversal_of_entry_id"?: string | null,"reversed_by_entry_id"?: string | null,"source_event"?: string | null,"source_id"?: string | null,"source_type"?: string | null,"status": string,"submission_hash"?: string | null,"submission_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "accounting_period_id"?: string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"description"?: string,"document_date"?: string,"document_reference"?: string,"entry_date"?: string,"entry_number"?: string | null,"facility_id"?: string,"fiscal_year_id"?: string,"id"?: string,"journal_id"?: string,"organization_id"?: string,"origin"?: string,"posted_at"?: string | null,"posted_by"?: string | null,"recorded_by"?: string | null,"reversal_of_entry_id"?: string | null,"reversed_by_entry_id"?: string | null,"source_event"?: string | null,"source_id"?: string | null,"source_type"?: string | null,"status"?: string,"submission_hash"?: string | null,"submission_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_entries_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_entries_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "accounting_entries_journal"
      columns: ["journal_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_journals"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "accounting_entries_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_entries_period"
      columns: ["accounting_period_id","fiscal_year_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_periods"
      referencedColumns: ["id","fiscal_year_id","organization_id"]
    },{
      foreignKeyName: "accounting_entries_posted_by_fkey"
      columns: ["posted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_entries_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_entries_reversal_of"
      columns: ["reversal_of_entry_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_entries"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "accounting_entries_reversed_by"
      columns: ["reversed_by_entry_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_entries"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"accounting_entry_lines": {
                  Row: {
                    "account_id": string,"accounting_entry_id": string,"auxiliary_id": string | null,"auxiliary_type": string | null,"created_at": string,"credit": number,"debit": number,"description": string | null,"id": string,"line_number": number,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"accounting_entry_id": string,"auxiliary_id"?: string | null,"auxiliary_type"?: string | null,"created_at"?: string,"credit"?: number,"debit"?: number,"description"?: string | null,"id"?: string,"line_number": number,"organization_id": string
                  }
                  Update: {
                    "account_id"?: string,"accounting_entry_id"?: string,"auxiliary_id"?: string | null,"auxiliary_type"?: string | null,"created_at"?: string,"credit"?: number,"debit"?: number,"description"?: string | null,"id"?: string,"line_number"?: number,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_entry_lines_account"
      columns: ["account_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_accounts"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "accounting_entry_lines_entry"
      columns: ["accounting_entry_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_entries"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"accounting_entry_template_lines": {
                  Row: {
                    "account_id": string,"amount": number | null,"description": string | null,"id": string,"line_number": number,"organization_id": string,"side": string,"template_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"amount"?: number | null,"description"?: string | null,"id"?: string,"line_number": number,"organization_id": string,"side": string,"template_id": string
                  }
                  Update: {
                    "account_id"?: string,"amount"?: number | null,"description"?: string | null,"id"?: string,"line_number"?: number,"organization_id"?: string,"side"?: string,"template_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_entry_template_lines_account"
      columns: ["account_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_accounts"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "accounting_entry_template_lines_template"
      columns: ["template_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_entry_templates"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"accounting_entry_templates": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string,"id": string,"is_active": boolean,"journal_id": string,"name": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description": string,"id"?: string,"is_active"?: boolean,"journal_id": string,"name": string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string,"id"?: string,"is_active"?: boolean,"journal_id"?: string,"name"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_entry_templates_journal"
      columns: ["journal_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_journals"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "accounting_entry_templates_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"accounting_journal_counters": {
                  Row: {
                    "fiscal_year_id": string,"journal_id": string,"last_number": number,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "fiscal_year_id": string,"journal_id": string,"last_number": number,"organization_id": string
                  }
                  Update: {
                    "fiscal_year_id"?: string,"journal_id"?: string,"last_number"?: number,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_journal_counters_journal"
      columns: ["journal_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_journals"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "accounting_journal_counters_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_journal_counters_year"
      columns: ["fiscal_year_id","organization_id"]
isOneToOne: false
      referencedRelation: "fiscal_years"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"accounting_journals": {
                  Row: {
                    "accepts_manual": boolean,"code": string,"display_order": number,"id": string,"name": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepts_manual": boolean,"code": string,"display_order": number,"id"?: string,"name": string,"organization_id": string
                  }
                  Update: {
                    "accepts_manual"?: boolean,"code"?: string,"display_order"?: number,"id"?: string,"name"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_journals_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"accounting_mappings": {
                  Row: {
                    "account_id": string,"code": string,"created_at": string,"created_by": string | null,"id": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"code": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "account_id"?: string,"code"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_mappings_account"
      columns: ["account_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_accounts"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "accounting_mappings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"accounting_netted_waivers": {
                  Row: {
                    "accounting_entry_id": string,"waiver_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accounting_entry_id": string,"waiver_id": string
                  }
                  Update: {
                    "accounting_entry_id"?: string,"waiver_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_netted_waivers_accounting_entry_id_fkey"
      columns: ["accounting_entry_id"]
isOneToOne: false
      referencedRelation: "accounting_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_netted_waivers_waiver_id_fkey"
      columns: ["waiver_id"]
isOneToOne: true
      referencedRelation: "invoice_waivers"
      referencedColumns: ["id"]
    }
                  ]
                },"accounting_opening_documents": {
                  Row: {
                    "created_at": string,"created_by": string | null,"facility_id": string,"id": string,"organization_id": string,"reason": string,"source_event": string,"source_id": string,"source_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"reason": string,"source_event": string,"source_id": string,"source_type": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"reason"?: string,"source_event"?: string,"source_id"?: string,"source_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_opening_documents_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "accounting_opening_documents_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"accounting_period_reopenings": {
                  Row: {
                    "accounting_period_id": string,"closed_at": string | null,"closed_by": string | null,"id": string,"organization_id": string,"reason": string,"reopened_at": string,"reopened_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accounting_period_id": string,"closed_at"?: string | null,"closed_by"?: string | null,"id"?: string,"organization_id": string,"reason": string,"reopened_at": string,"reopened_by": string
                  }
                  Update: {
                    "accounting_period_id"?: string,"closed_at"?: string | null,"closed_by"?: string | null,"id"?: string,"organization_id"?: string,"reason"?: string,"reopened_at"?: string,"reopened_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_period_reopenings_accounting_period_id_fkey"
      columns: ["accounting_period_id"]
isOneToOne: false
      referencedRelation: "accounting_periods"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_period_reopenings_closed_by_fkey"
      columns: ["closed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_period_reopenings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_period_reopenings_reopened_by_fkey"
      columns: ["reopened_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"accounting_periods": {
                  Row: {
                    "closed_at": string | null,"closed_by": string | null,"created_at": string,"created_by": string | null,"end_date": string,"fiscal_year_id": string,"id": string,"locked_at": string | null,"locked_by": string | null,"organization_id": string,"period_number": number,"reopen_reason": string | null,"reopened_at": string | null,"reopened_by": string | null,"start_date": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"end_date": string,"fiscal_year_id": string,"id"?: string,"locked_at"?: string | null,"locked_by"?: string | null,"organization_id": string,"period_number": number,"reopen_reason"?: string | null,"reopened_at"?: string | null,"reopened_by"?: string | null,"start_date": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"end_date"?: string,"fiscal_year_id"?: string,"id"?: string,"locked_at"?: string | null,"locked_by"?: string | null,"organization_id"?: string,"period_number"?: number,"reopen_reason"?: string | null,"reopened_at"?: string | null,"reopened_by"?: string | null,"start_date"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_periods_closed_by_fkey"
      columns: ["closed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_periods_locked_by_fkey"
      columns: ["locked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_periods_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_periods_reopened_by_fkey"
      columns: ["reopened_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_periods_year"
      columns: ["fiscal_year_id","organization_id"]
isOneToOne: false
      referencedRelation: "fiscal_years"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"accounting_posting_errors": {
                  Row: {
                    "attempted_at": string,"message": string,"organization_id": string,"source_event": string,"source_id": string,"source_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempted_at"?: string,"message": string,"organization_id": string,"source_event": string,"source_id": string,"source_type": string
                  }
                  Update: {
                    "attempted_at"?: string,"message"?: string,"organization_id"?: string,"source_event"?: string,"source_id"?: string,"source_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_posting_errors_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"accounting_settings": {
                  Row: {
                    "account_number_length": number | null,"created_at": string,"created_by": string | null,"description_min_length": number,"organization_id": string,"recover_vat": boolean,"reference_min_length": number,"start_date": string,"tax_regime": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_number_length"?: number | null,"created_at"?: string,"created_by"?: string | null,"description_min_length"?: number,"organization_id": string,"recover_vat"?: boolean,"reference_min_length"?: number,"start_date": string,"tax_regime"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "account_number_length"?: number | null,"created_at"?: string,"created_by"?: string | null,"description_min_length"?: number,"organization_id"?: string,"recover_vat"?: boolean,"reference_min_length"?: number,"start_date"?: string,"tax_regime"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_settings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"accounting_third_parties": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"is_active": boolean,"name": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_third_parties_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"admissions": {
                  Row: {
                    "admission_number": string,"admission_type": string,"admitted_at": string | null,"admitted_by": string | null,"allergies": string | null,"allergies_history": NonNullable<Json>,"attending_doctor_id": string,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"created_at": string,"created_by": string | null,"delivery_id": string | null,"discharged_at": string | null,"discharged_by": string | null,"encounter_id": string | null,"expected_discharge_date": string | null,"facility_id": string,"id": string,"notes": string | null,"organization_id": string,"patient_id": string,"reason": string,"requested_at": string,"requested_by": string,"requested_service_id": string | null,"reserved_bed_id": string | null,"service_id": string,"status": string,"surgery_id": string | null,"time_correction_reason": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "admission_number": string,"admission_type": string,"admitted_at"?: string | null,"admitted_by"?: string | null,"allergies"?: string | null,"allergies_history"?: NonNullable<Json>,"attending_doctor_id": string,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery_id"?: string | null,"discharged_at"?: string | null,"discharged_by"?: string | null,"encounter_id"?: string | null,"expected_discharge_date"?: string | null,"facility_id": string,"id"?: string,"notes"?: string | null,"organization_id": string,"patient_id": string,"reason": string,"requested_at"?: string,"requested_by": string,"requested_service_id"?: string | null,"reserved_bed_id"?: string | null,"service_id": string,"status"?: string,"surgery_id"?: string | null,"time_correction_reason"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "admission_number"?: string,"admission_type"?: string,"admitted_at"?: string | null,"admitted_by"?: string | null,"allergies"?: string | null,"allergies_history"?: NonNullable<Json>,"attending_doctor_id"?: string,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery_id"?: string | null,"discharged_at"?: string | null,"discharged_by"?: string | null,"encounter_id"?: string | null,"expected_discharge_date"?: string | null,"facility_id"?: string,"id"?: string,"notes"?: string | null,"organization_id"?: string,"patient_id"?: string,"reason"?: string,"requested_at"?: string,"requested_by"?: string,"requested_service_id"?: string | null,"reserved_bed_id"?: string | null,"service_id"?: string,"status"?: string,"surgery_id"?: string | null,"time_correction_reason"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "admissions_admitted_by_fkey"
      columns: ["admitted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admissions_attending_doctor_id_fkey"
      columns: ["attending_doctor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admissions_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admissions_delivery_id_fkey"
      columns: ["delivery_id"]
isOneToOne: false
      referencedRelation: "deliveries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admissions_discharged_by_fkey"
      columns: ["discharged_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admissions_encounter"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "admissions_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "admissions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admissions_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "admissions_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admissions_requested_service_id_fkey"
      columns: ["requested_service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admissions_reserved_bed"
      columns: ["reserved_bed_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "beds"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "admissions_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admissions_surgery_id_fkey"
      columns: ["surgery_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_settings": {
                  Row: {
                    "consultation_review_enabled": boolean,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "consultation_review_enabled"?: boolean,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "consultation_review_enabled"?: boolean,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_settings_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "ai_settings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"allowance_types": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"is_active": boolean,"name": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "allowance_types_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"anesthesia_assessments": {
                  Row: {
                    "airway_notes": string | null,"allergies": string | null,"anesthetist_id": string,"asa_class": number,"assessed_at": string,"created_at": string,"created_by": string | null,"current_treatments": string | null,"decision": string,"decision_notes": string | null,"facility_id": string,"fasting_confirmed": boolean,"id": string,"mallampati": number | null,"medical_history": string | null,"organization_id": string,"surgery_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "airway_notes"?: string | null,"allergies"?: string | null,"anesthetist_id": string,"asa_class": number,"assessed_at"?: string,"created_at"?: string,"created_by"?: string | null,"current_treatments"?: string | null,"decision": string,"decision_notes"?: string | null,"facility_id": string,"fasting_confirmed": boolean,"id"?: string,"mallampati"?: number | null,"medical_history"?: string | null,"organization_id": string,"surgery_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "airway_notes"?: string | null,"allergies"?: string | null,"anesthetist_id"?: string,"asa_class"?: number,"assessed_at"?: string,"created_at"?: string,"created_by"?: string | null,"current_treatments"?: string | null,"decision"?: string,"decision_notes"?: string | null,"facility_id"?: string,"fasting_confirmed"?: boolean,"id"?: string,"mallampati"?: number | null,"medical_history"?: string | null,"organization_id"?: string,"surgery_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "anesthesia_assessments_anesthetist_id_fkey"
      columns: ["anesthetist_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "anesthesia_assessments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "anesthesia_assessments_surgery"
      columns: ["surgery_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id","facility_id","organization_id"]
    }
                  ]
                },"anesthesia_records": {
                  Row: {
                    "anesthesia_type": string | null,"anesthetist_id": string,"blood_loss_ml": number | null,"created_at": string,"created_by": string | null,"drugs": string | null,"facility_id": string,"fluids": string | null,"id": string,"incidents": string | null,"monitoring_notes": string | null,"organization_id": string,"signed_at": string | null,"signed_by": string | null,"status": string,"surgery_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "anesthesia_type"?: string | null,"anesthetist_id": string,"blood_loss_ml"?: number | null,"created_at"?: string,"created_by"?: string | null,"drugs"?: string | null,"facility_id": string,"fluids"?: string | null,"id"?: string,"incidents"?: string | null,"monitoring_notes"?: string | null,"organization_id": string,"signed_at"?: string | null,"signed_by"?: string | null,"status"?: string,"surgery_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "anesthesia_type"?: string | null,"anesthetist_id"?: string,"blood_loss_ml"?: number | null,"created_at"?: string,"created_by"?: string | null,"drugs"?: string | null,"facility_id"?: string,"fluids"?: string | null,"id"?: string,"incidents"?: string | null,"monitoring_notes"?: string | null,"organization_id"?: string,"signed_at"?: string | null,"signed_by"?: string | null,"status"?: string,"surgery_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "anesthesia_records_anesthetist_id_fkey"
      columns: ["anesthetist_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "anesthesia_records_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "anesthesia_records_signed_by_fkey"
      columns: ["signed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "anesthesia_records_surgery"
      columns: ["surgery_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id","facility_id","organization_id"]
    }
                  ]
                },"antenatal_visits": {
                  Row: {
                    "author_id": string,"created_at": string,"created_by": string | null,"diastolic_bp": number | null,"edema": boolean | null,"encounter_id": string | null,"facility_id": string,"fetal_heart_rate": number | null,"fetal_movements": boolean | null,"fetal_presentation": string | null,"fundal_height_cm": number | null,"gestational_age_days": number | null,"id": string,"next_visit_date": string | null,"notes": string | null,"organization_id": string,"patient_id": string,"pregnancy_id": string,"systolic_bp": number | null,"updated_at": string,"updated_by": string | null,"urine_protein": string | null,"visit_number": number,"visited_at": string,"weight_kg": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"created_at"?: string,"created_by"?: string | null,"diastolic_bp"?: number | null,"edema"?: boolean | null,"encounter_id"?: string | null,"facility_id": string,"fetal_heart_rate"?: number | null,"fetal_movements"?: boolean | null,"fetal_presentation"?: string | null,"fundal_height_cm"?: number | null,"gestational_age_days"?: number | null,"id"?: string,"next_visit_date"?: string | null,"notes"?: string | null,"organization_id": string,"patient_id": string,"pregnancy_id": string,"systolic_bp"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"urine_protein"?: string | null,"visit_number": number,"visited_at": string,"weight_kg"?: number | null
                  }
                  Update: {
                    "author_id"?: string,"created_at"?: string,"created_by"?: string | null,"diastolic_bp"?: number | null,"edema"?: boolean | null,"encounter_id"?: string | null,"facility_id"?: string,"fetal_heart_rate"?: number | null,"fetal_movements"?: boolean | null,"fetal_presentation"?: string | null,"fundal_height_cm"?: number | null,"gestational_age_days"?: number | null,"id"?: string,"next_visit_date"?: string | null,"notes"?: string | null,"organization_id"?: string,"patient_id"?: string,"pregnancy_id"?: string,"systolic_bp"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"urine_protein"?: string | null,"visit_number"?: number,"visited_at"?: string,"weight_kg"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "antenatal_visits_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "antenatal_visits_encounter_coherent"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "antenatal_visits_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "antenatal_visits_pregnancy"
      columns: ["pregnancy_id","organization_id"]
isOneToOne: false
      referencedRelation: "pregnancies"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "antenatal_visits_pregnancy_patient"
      columns: ["pregnancy_id","patient_id"]
isOneToOne: false
      referencedRelation: "pregnancies"
      referencedColumns: ["id","patient_id"]
    }
                  ]
                },"appointment_reminders": {
                  Row: {
                    "appointment_id": string,"channel": string,"claimed_at": string,"error": string | null,"facility_id": string,"failed_message_ids": (string)[],"first_claimed_at": string,"id": string,"next_try_at": string | null,"organization_id": string,"provider_message_id": string | null,"status": string,"status_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "appointment_id": string,"channel": string,"claimed_at"?: string,"error"?: string | null,"facility_id": string,"failed_message_ids"?: (string)[],"first_claimed_at"?: string,"id"?: string,"next_try_at"?: string | null,"organization_id": string,"provider_message_id"?: string | null,"status"?: string,"status_at"?: string
                  }
                  Update: {
                    "appointment_id"?: string,"channel"?: string,"claimed_at"?: string,"error"?: string | null,"facility_id"?: string,"failed_message_ids"?: (string)[],"first_claimed_at"?: string,"id"?: string,"next_try_at"?: string | null,"organization_id"?: string,"provider_message_id"?: string | null,"status"?: string,"status_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "appointment_reminders_appointment_id_fkey"
      columns: ["appointment_id"]
isOneToOne: false
      referencedRelation: "appointments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointment_reminders_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "appointment_reminders_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"appointments": {
                  Row: {
                    "appointment_number": string,"appointment_type": string,"arrived_at": string | null,"cancel_origin": string | null,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"confirmed_at": string | null,"confirmed_by": string | null,"created_at": string,"created_by": string | null,"encounter_id": string | null,"ends_at": string,"facility_id": string,"id": string,"last_call_at": string | null,"no_show_at": string | null,"no_show_by": string | null,"notes": string | null,"organization_id": string,"patient_id": string,"practitioner_id": string,"reason": string,"request_id": string | null,"rescheduled_from_id": string | null,"service_id": string,"starts_at": string,"status": string,"unanswered_calls": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "appointment_number": string,"appointment_type"?: string,"arrived_at"?: string | null,"cancel_origin"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"confirmed_at"?: string | null,"confirmed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"encounter_id"?: string | null,"ends_at": string,"facility_id": string,"id"?: string,"last_call_at"?: string | null,"no_show_at"?: string | null,"no_show_by"?: string | null,"notes"?: string | null,"organization_id": string,"patient_id": string,"practitioner_id": string,"reason": string,"request_id"?: string | null,"rescheduled_from_id"?: string | null,"service_id": string,"starts_at": string,"status"?: string,"unanswered_calls"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "appointment_number"?: string,"appointment_type"?: string,"arrived_at"?: string | null,"cancel_origin"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"confirmed_at"?: string | null,"confirmed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"encounter_id"?: string | null,"ends_at"?: string,"facility_id"?: string,"id"?: string,"last_call_at"?: string | null,"no_show_at"?: string | null,"no_show_by"?: string | null,"notes"?: string | null,"organization_id"?: string,"patient_id"?: string,"practitioner_id"?: string,"reason"?: string,"request_id"?: string | null,"rescheduled_from_id"?: string | null,"service_id"?: string,"starts_at"?: string,"status"?: string,"unanswered_calls"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "appointments_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_confirmed_by_fkey"
      columns: ["confirmed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_encounter_coherent"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "appointments_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "appointments_no_show_by_fkey"
      columns: ["no_show_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "appointments_practitioner_id_fkey"
      columns: ["practitioner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_rescheduled_from"
      columns: ["rescheduled_from_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "appointments"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "appointments_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    }
                  ]
                },"asset_categories": {
                  Row: {
                    "asset_account_id": string,"code": string,"created_at": string,"created_by": string | null,"default_life_months": number | null,"default_method": string,"depreciation_account_id": string | null,"id": string,"is_active": boolean,"name": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "asset_account_id": string,"code": string,"created_at"?: string,"created_by"?: string | null,"default_life_months"?: number | null,"default_method": string,"depreciation_account_id"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "asset_account_id"?: string,"code"?: string,"created_at"?: string,"created_by"?: string | null,"default_life_months"?: number | null,"default_method"?: string,"depreciation_account_id"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "asset_categories_account"
      columns: ["asset_account_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_accounts"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "asset_categories_depreciation_account"
      columns: ["depreciation_account_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_accounts"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "asset_categories_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"asset_depreciation_lines": {
                  Row: {
                    "amount": number,"asset_id": string,"depreciation_id": string,"facility_id": string,"id": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"asset_id": string,"depreciation_id": string,"facility_id": string,"id"?: string,"organization_id": string
                  }
                  Update: {
                    "amount"?: number,"asset_id"?: string,"depreciation_id"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "asset_depreciation_lines_asset"
      columns: ["asset_id","facility_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "asset_depreciation_lines_depreciation"
      columns: ["depreciation_id","facility_id"]
isOneToOne: false
      referencedRelation: "asset_depreciations"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "asset_depreciation_lines_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"asset_depreciations": {
                  Row: {
                    "created_at": string,"depreciated_to": string,"facility_id": string,"id": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"depreciated_to": string,"facility_id": string,"id"?: string,"organization_id": string
                  }
                  Update: {
                    "created_at"?: string,"depreciated_to"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "asset_depreciations_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "asset_depreciations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"asset_disposals": {
                  Row: {
                    "accumulated": number | null,"asset_id": string,"buyer": string | null,"confirmed_at": string | null,"confirmed_by": string | null,"cost": number | null,"created_at": string,"created_by": string | null,"disposal_date": string,"disposal_number": string,"disposal_type": string,"end_reason": string | null,"ended_at": string | null,"ended_by": string | null,"facility_id": string,"id": string,"organization_id": string,"price": number,"reason": string,"recorded_by": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accumulated"?: number | null,"asset_id": string,"buyer"?: string | null,"confirmed_at"?: string | null,"confirmed_by"?: string | null,"cost"?: number | null,"created_at"?: string,"created_by"?: string | null,"disposal_date": string,"disposal_number": string,"disposal_type": string,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"price"?: number,"reason": string,"recorded_by": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "accumulated"?: number | null,"asset_id"?: string,"buyer"?: string | null,"confirmed_at"?: string | null,"confirmed_by"?: string | null,"cost"?: number | null,"created_at"?: string,"created_by"?: string | null,"disposal_date"?: string,"disposal_number"?: string,"disposal_type"?: string,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"price"?: number,"reason"?: string,"recorded_by"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "asset_disposals_asset"
      columns: ["asset_id","facility_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "asset_disposals_confirmed_by_fkey"
      columns: ["confirmed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_disposals_ended_by_fkey"
      columns: ["ended_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_disposals_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "asset_disposals_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_disposals_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"asset_ignored_lines": {
                  Row: {
                    "created_at": string,"created_by": string | null,"entry_line_id": string,"facility_id": string,"organization_id": string,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"entry_line_id": string,"facility_id": string,"organization_id": string,"reason": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"entry_line_id"?: string,"facility_id"?: string,"organization_id"?: string,"reason"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "asset_ignored_lines_entry_line_id_fkey"
      columns: ["entry_line_id"]
isOneToOne: true
      referencedRelation: "accounting_entry_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_ignored_lines_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "asset_ignored_lines_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"asset_inventories": {
                  Row: {
                    "cancel_reason": string | null,"count_date": string,"counters": (string)[],"created_at": string,"created_by": string | null,"decided_at": string | null,"decided_by": string | null,"facility_id": string,"id": string,"inventory_number": string,"opened_by": string,"organization_id": string,"return_reason": string | null,"service_id": string | null,"status": string,"submitted_at": string | null,"submitted_by": string | null,"unassigned": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_reason"?: string | null,"count_date": string,"counters": (string)[],"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"facility_id": string,"id"?: string,"inventory_number": string,"opened_by": string,"organization_id": string,"return_reason"?: string | null,"service_id"?: string | null,"status"?: string,"submitted_at"?: string | null,"submitted_by"?: string | null,"unassigned"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "cancel_reason"?: string | null,"count_date"?: string,"counters"?: (string)[],"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"facility_id"?: string,"id"?: string,"inventory_number"?: string,"opened_by"?: string,"organization_id"?: string,"return_reason"?: string | null,"service_id"?: string | null,"status"?: string,"submitted_at"?: string | null,"submitted_by"?: string | null,"unassigned"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "asset_inventories_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_inventories_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "asset_inventories_opened_by_fkey"
      columns: ["opened_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_inventories_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_inventories_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_inventories_submitted_by_fkey"
      columns: ["submitted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"asset_inventory_extras": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string,"facility_id": string,"id": string,"inventory_id": string,"location": string | null,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description": string,"facility_id": string,"id"?: string,"inventory_id": string,"location"?: string | null,"organization_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string,"facility_id"?: string,"id"?: string,"inventory_id"?: string,"location"?: string | null,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "asset_inventory_extras_inventory"
      columns: ["inventory_id","facility_id"]
isOneToOne: false
      referencedRelation: "asset_inventories"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "asset_inventory_extras_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"asset_inventory_lines": {
                  Row: {
                    "added": boolean,"asset_id": string,"counted_at": string | null,"counted_by": string | null,"expected_condition": string,"expected_location": string | null,"expected_service_id": string | null,"facility_id": string,"found_condition": string | null,"found_location": string | null,"found_service_id": string | null,"id": string,"inventory_id": string,"note": string | null,"organization_id": string,"result": string | null,"skipped": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "added"?: boolean,"asset_id": string,"counted_at"?: string | null,"counted_by"?: string | null,"expected_condition": string,"expected_location"?: string | null,"expected_service_id"?: string | null,"facility_id": string,"found_condition"?: string | null,"found_location"?: string | null,"found_service_id"?: string | null,"id"?: string,"inventory_id": string,"note"?: string | null,"organization_id": string,"result"?: string | null,"skipped"?: boolean
                  }
                  Update: {
                    "added"?: boolean,"asset_id"?: string,"counted_at"?: string | null,"counted_by"?: string | null,"expected_condition"?: string,"expected_location"?: string | null,"expected_service_id"?: string | null,"facility_id"?: string,"found_condition"?: string | null,"found_location"?: string | null,"found_service_id"?: string | null,"id"?: string,"inventory_id"?: string,"note"?: string | null,"organization_id"?: string,"result"?: string | null,"skipped"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "asset_inventory_lines_asset"
      columns: ["asset_id","facility_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "asset_inventory_lines_counted_by_fkey"
      columns: ["counted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_inventory_lines_expected_service_id_fkey"
      columns: ["expected_service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_inventory_lines_found_service_id_fkey"
      columns: ["found_service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_inventory_lines_inventory"
      columns: ["inventory_id","facility_id"]
isOneToOne: false
      referencedRelation: "asset_inventories"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "asset_inventory_lines_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"asset_movements": {
                  Row: {
                    "asset_id": string,"condition": string,"created_at": string,"created_by": string | null,"custodian": string | null,"facility_id": string,"id": string,"location": string | null,"moved_on": string,"note": string | null,"organization_id": string,"service_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "asset_id": string,"condition": string,"created_at"?: string,"created_by"?: string | null,"custodian"?: string | null,"facility_id": string,"id"?: string,"location"?: string | null,"moved_on": string,"note"?: string | null,"organization_id": string,"service_id"?: string | null
                  }
                  Update: {
                    "asset_id"?: string,"condition"?: string,"created_at"?: string,"created_by"?: string | null,"custodian"?: string | null,"facility_id"?: string,"id"?: string,"location"?: string | null,"moved_on"?: string,"note"?: string | null,"organization_id"?: string,"service_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "asset_movements_asset"
      columns: ["asset_id","facility_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "asset_movements_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "asset_movements_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_movements_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    }
                  ]
                },"asset_plans": {
                  Row: {
                    "asset_id": string,"created_at": string,"created_by": string | null,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"depreciable_amount": number | null,"duration_days": number | null,"facility_id": string,"from_date": string | null,"id": string,"life_months": number,"method": string,"opening_accumulated": number | null,"organization_id": string,"plan_number": number,"reason": string | null,"recorded_by": string,"residual_value": number,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "asset_id": string,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"depreciable_amount"?: number | null,"duration_days"?: number | null,"facility_id": string,"from_date"?: string | null,"id"?: string,"life_months": number,"method": string,"opening_accumulated"?: number | null,"organization_id": string,"plan_number": number,"reason"?: string | null,"recorded_by": string,"residual_value": number,"status": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "asset_id"?: string,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"depreciable_amount"?: number | null,"duration_days"?: number | null,"facility_id"?: string,"from_date"?: string | null,"id"?: string,"life_months"?: number,"method"?: string,"opening_accumulated"?: number | null,"organization_id"?: string,"plan_number"?: number,"reason"?: string | null,"recorded_by"?: string,"residual_value"?: number,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "asset_plans_asset"
      columns: ["asset_id","facility_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "asset_plans_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_plans_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "asset_plans_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_plans_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"asset_sources": {
                  Row: {
                    "amount": number,"asset_id": string,"entry_line_id": string,"facility_id": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"asset_id": string,"entry_line_id": string,"facility_id": string,"organization_id": string
                  }
                  Update: {
                    "amount"?: number,"asset_id"?: string,"entry_line_id"?: string,"facility_id"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "asset_sources_asset"
      columns: ["asset_id","facility_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "asset_sources_entry_line_id_fkey"
      columns: ["entry_line_id"]
isOneToOne: false
      referencedRelation: "accounting_entry_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_sources_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "asset_sources_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"assets": {
                  Row: {
                    "acquisition_date": string,"asset_account_id": string,"asset_number": string,"brand": string | null,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"category_id": string,"condition": string,"cost": number,"created_at": string,"created_by": string | null,"custodian": string | null,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"depreciation_account_id": string | null,"editors": (string)[],"facility_id": string,"funding": string,"id": string,"in_service_date": string | null,"life_months": number | null,"location": string | null,"method": string,"model": string | null,"name": string,"notes": string | null,"opening_accumulated": number,"opening_date": string | null,"organization_id": string,"parent_asset_id": string | null,"recorded_at": string,"recorded_by": string,"residual_value": number,"serial_number": string | null,"service_id": string | null,"source_line_id": string,"status": string,"submission_hash": string | null,"submission_id": string | null,"submission_position": number | null,"supplier_id": string | null,"tag": string | null,"updated_at": string,"updated_by": string | null,"warranty_end": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "acquisition_date": string,"asset_account_id": string,"asset_number": string,"brand"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"category_id": string,"condition"?: string,"cost": number,"created_at"?: string,"created_by"?: string | null,"custodian"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"depreciation_account_id"?: string | null,"editors": (string)[],"facility_id": string,"funding"?: string,"id"?: string,"in_service_date"?: string | null,"life_months"?: number | null,"location"?: string | null,"method": string,"model"?: string | null,"name": string,"notes"?: string | null,"opening_accumulated"?: number,"opening_date"?: string | null,"organization_id": string,"parent_asset_id"?: string | null,"recorded_at"?: string,"recorded_by": string,"residual_value"?: number,"serial_number"?: string | null,"service_id"?: string | null,"source_line_id": string,"status"?: string,"submission_hash"?: string | null,"submission_id"?: string | null,"submission_position"?: number | null,"supplier_id"?: string | null,"tag"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"warranty_end"?: string | null
                  }
                  Update: {
                    "acquisition_date"?: string,"asset_account_id"?: string,"asset_number"?: string,"brand"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"category_id"?: string,"condition"?: string,"cost"?: number,"created_at"?: string,"created_by"?: string | null,"custodian"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"depreciation_account_id"?: string | null,"editors"?: (string)[],"facility_id"?: string,"funding"?: string,"id"?: string,"in_service_date"?: string | null,"life_months"?: number | null,"location"?: string | null,"method"?: string,"model"?: string | null,"name"?: string,"notes"?: string | null,"opening_accumulated"?: number,"opening_date"?: string | null,"organization_id"?: string,"parent_asset_id"?: string | null,"recorded_at"?: string,"recorded_by"?: string,"residual_value"?: number,"serial_number"?: string | null,"service_id"?: string | null,"source_line_id"?: string,"status"?: string,"submission_hash"?: string | null,"submission_id"?: string | null,"submission_position"?: number | null,"supplier_id"?: string | null,"tag"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"warranty_end"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "assets_account"
      columns: ["asset_account_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_accounts"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "assets_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assets_category"
      columns: ["category_id","organization_id"]
isOneToOne: false
      referencedRelation: "asset_categories"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "assets_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assets_depreciation_account"
      columns: ["depreciation_account_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_accounts"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "assets_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "assets_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assets_parent"
      columns: ["parent_asset_id","facility_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "assets_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assets_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assets_source_line_id_fkey"
      columns: ["source_line_id"]
isOneToOne: false
      referencedRelation: "accounting_entry_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assets_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "pharmacy_suppliers"
      referencedColumns: ["id"]
    }
                  ]
                },"attendances": {
                  Row: {
                    "clocked_in_at": string,"clocked_out_at": string | null,"corrected_at": string | null,"corrected_by": string | null,"correction_reason": string | null,"created_at": string,"created_by": string | null,"employee_id": string,"facility_id": string,"forgotten_at": string | null,"handed_to_id": string | null,"id": string,"organization_id": string,"shift_id": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "clocked_in_at": string,"clocked_out_at"?: string | null,"corrected_at"?: string | null,"corrected_by"?: string | null,"correction_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"employee_id": string,"facility_id": string,"forgotten_at"?: string | null,"handed_to_id"?: string | null,"id"?: string,"organization_id": string,"shift_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "clocked_in_at"?: string,"clocked_out_at"?: string | null,"corrected_at"?: string | null,"corrected_by"?: string | null,"correction_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"employee_id"?: string,"facility_id"?: string,"forgotten_at"?: string | null,"handed_to_id"?: string | null,"id"?: string,"organization_id"?: string,"shift_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "attendances_corrected_by_fkey"
      columns: ["corrected_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attendances_employee"
      columns: ["employee_id","facility_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "attendances_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "attendances_handover"
      columns: ["handed_to_id","organization_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "attendances_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "attendances_shift"
      columns: ["shift_id","employee_id"]
isOneToOne: false
      referencedRelation: "shifts"
      referencedColumns: ["id","employee_id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"changed_fields": (string)[] | null,"facility_id": string | null,"id": number,"ip_address": string | null,"module": string | null,"new_values": Json | null,"occurred_at": string,"old_values": Json | null,"organization_id": string | null,"reason": string | null,"record_id": string | null,"table_name": string | null,"user_agent": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"changed_fields"?: (string)[] | null,"facility_id"?: string | null,"id"?: never,"ip_address"?: string | null,"module"?: string | null,"new_values"?: Json | null,"occurred_at"?: string,"old_values"?: Json | null,"organization_id"?: string | null,"reason"?: string | null,"record_id"?: string | null,"table_name"?: string | null,"user_agent"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"changed_fields"?: (string)[] | null,"facility_id"?: string | null,"id"?: never,"ip_address"?: string | null,"module"?: string | null,"new_values"?: Json | null,"occurred_at"?: string,"old_values"?: Json | null,"organization_id"?: string | null,"reason"?: string | null,"record_id"?: string | null,"table_name"?: string | null,"user_agent"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"bed_assignments": {
                  Row: {
                    "admission_id": string,"assigned_by": string,"bed_id": string,"cancel_reason": string | null,"created_at": string,"created_by": string | null,"end_at": string | null,"facility_id": string,"id": string,"organization_id": string,"reason": string | null,"room_type": string,"service_id": string,"start_at": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "admission_id": string,"assigned_by": string,"bed_id": string,"cancel_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"end_at"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"reason"?: string | null,"room_type": string,"service_id": string,"start_at": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "admission_id"?: string,"assigned_by"?: string,"bed_id"?: string,"cancel_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"end_at"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"reason"?: string | null,"room_type"?: string,"service_id"?: string,"start_at"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "bed_assignments_admission"
      columns: ["admission_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "admissions"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "bed_assignments_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bed_assignments_bed"
      columns: ["bed_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "beds"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "bed_assignments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bed_assignments_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    }
                  ]
                },"beds": {
                  Row: {
                    "bed_type": string,"code": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"organization_id": string,"room_id": string,"status": string,"status_changed_at": string | null,"status_changed_by": string | null,"status_reason": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bed_type"?: string,"code": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"room_id": string,"status"?: string,"status_changed_at"?: string | null,"status_changed_by"?: string | null,"status_reason"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "bed_type"?: string,"code"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"room_id"?: string,"status"?: string,"status_changed_at"?: string | null,"status_changed_by"?: string | null,"status_reason"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "beds_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "beds_room"
      columns: ["room_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "beds_status_changed_by_fkey"
      columns: ["status_changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"body_release_approvals": {
                  Row: {
                    "amount_due": number,"approved_at": string,"approved_by": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"organization_id": string,"patient_id": string,"reason": string,"unbilled": (string)[],"updated_at": string,"updated_by": string | null,"withdraw_reason": string | null,"withdrawn_at": string | null,"withdrawn_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_due": number,"approved_at"?: string,"approved_by": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"patient_id": string,"reason": string,"unbilled"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"withdraw_reason"?: string | null,"withdrawn_at"?: string | null,"withdrawn_by"?: string | null
                  }
                  Update: {
                    "amount_due"?: number,"approved_at"?: string,"approved_by"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"patient_id"?: string,"reason"?: string,"unbilled"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"withdraw_reason"?: string | null,"withdrawn_at"?: string | null,"withdrawn_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "body_release_approvals_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "body_release_approvals_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "body_release_approvals_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "body_release_approvals_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "body_release_approvals_withdrawn_by_fkey"
      columns: ["withdrawn_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"body_releases": {
                  Row: {
                    "approval_id": string | null,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"identity_document": string,"organization_id": string,"patient_id": string,"received_by": string,"relationship": string,"released_at": string,"released_by": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_id"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"identity_document": string,"organization_id": string,"patient_id": string,"received_by": string,"relationship": string,"released_at": string,"released_by": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "approval_id"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"identity_document"?: string,"organization_id"?: string,"patient_id"?: string,"received_by"?: string,"relationship"?: string,"released_at"?: string,"released_by"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "body_releases_approval_id_fkey"
      columns: ["approval_id"]
isOneToOne: false
      referencedRelation: "body_release_approvals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "body_releases_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "body_releases_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "body_releases_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "body_releases_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "body_releases_released_by_fkey"
      columns: ["released_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"care_orders": {
                  Row: {
                    "admission_id": string,"as_needed_reason": string | null,"care_type": string,"client_request_id": string | null,"created_at": string,"created_by": string | null,"daily_times": (string)[] | null,"dose": string | null,"end_at": string | null,"facility_id": string,"id": string,"instructions": string | null,"interval_minutes": number | null,"label": string,"max_per_24h": number | null,"min_interval_minutes": number | null,"organization_id": string,"prescribed_by": string,"product_id": string | null,"request_hash": string | null,"route": string | null,"schedule_type": string,"start_at": string,"status": string,"stop_reason": string | null,"stopped_at": string | null,"stopped_by": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "admission_id": string,"as_needed_reason"?: string | null,"care_type": string,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"daily_times"?: (string)[] | null,"dose"?: string | null,"end_at"?: string | null,"facility_id": string,"id"?: string,"instructions"?: string | null,"interval_minutes"?: number | null,"label": string,"max_per_24h"?: number | null,"min_interval_minutes"?: number | null,"organization_id": string,"prescribed_by": string,"product_id"?: string | null,"request_hash"?: string | null,"route"?: string | null,"schedule_type": string,"start_at": string,"status"?: string,"stop_reason"?: string | null,"stopped_at"?: string | null,"stopped_by"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "admission_id"?: string,"as_needed_reason"?: string | null,"care_type"?: string,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"daily_times"?: (string)[] | null,"dose"?: string | null,"end_at"?: string | null,"facility_id"?: string,"id"?: string,"instructions"?: string | null,"interval_minutes"?: number | null,"label"?: string,"max_per_24h"?: number | null,"min_interval_minutes"?: number | null,"organization_id"?: string,"prescribed_by"?: string,"product_id"?: string | null,"request_hash"?: string | null,"route"?: string | null,"schedule_type"?: string,"start_at"?: string,"status"?: string,"stop_reason"?: string | null,"stopped_at"?: string | null,"stopped_by"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "care_orders_admission"
      columns: ["admission_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "admissions"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "care_orders_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "care_orders_prescribed_by_fkey"
      columns: ["prescribed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "care_orders_product"
      columns: ["product_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_products"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "care_orders_stopped_by_fkey"
      columns: ["stopped_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"care_performance_products": {
                  Row: {
                    "care_performance_id": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"organization_id": string,"pharmacy_administration_id": string,"was_linked": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "care_performance_id": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"pharmacy_administration_id": string,"was_linked"?: boolean
                  }
                  Update: {
                    "care_performance_id"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"pharmacy_administration_id"?: string,"was_linked"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "care_performance_products_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "care_performance_products_performance"
      columns: ["care_performance_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "care_performances"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "care_performance_products_pharmacy_administration_id_fkey"
      columns: ["pharmacy_administration_id"]
isOneToOne: false
      referencedRelation: "pharmacy_administrations"
      referencedColumns: ["id"]
    }
                  ]
                },"care_performances": {
                  Row: {
                    "care_order_id": string,"client_request_id": string | null,"created_at": string,"created_by": string | null,"dose_given": string | null,"error_at": string | null,"error_reason": string | null,"facility_id": string,"id": string,"not_done_reason": string | null,"note": string | null,"organization_id": string,"outcome": string,"outside_prescription": boolean,"override_reason": string | null,"performed_at": string,"performed_by": string,"planned_at": string | null,"product_source": string | null,"request_hash": string | null,"result": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "care_order_id": string,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"dose_given"?: string | null,"error_at"?: string | null,"error_reason"?: string | null,"facility_id": string,"id"?: string,"not_done_reason"?: string | null,"note"?: string | null,"organization_id": string,"outcome": string,"outside_prescription"?: boolean,"override_reason"?: string | null,"performed_at": string,"performed_by": string,"planned_at"?: string | null,"product_source"?: string | null,"request_hash"?: string | null,"result"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "care_order_id"?: string,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"dose_given"?: string | null,"error_at"?: string | null,"error_reason"?: string | null,"facility_id"?: string,"id"?: string,"not_done_reason"?: string | null,"note"?: string | null,"organization_id"?: string,"outcome"?: string,"outside_prescription"?: boolean,"override_reason"?: string | null,"performed_at"?: string,"performed_by"?: string,"planned_at"?: string | null,"product_source"?: string | null,"request_hash"?: string | null,"result"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "care_performances_order"
      columns: ["care_order_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "care_orders"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "care_performances_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "care_performances_performed_by_fkey"
      columns: ["performed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"care_rates": {
                  Row: {
                    "care_type": string,"created_at": string,"created_by": string | null,"id": string,"organization_id": string,"service_catalog_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "care_type": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"service_catalog_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "care_type"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"service_catalog_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "care_rates_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "care_rates_service"
      columns: ["service_catalog_id","organization_id"]
isOneToOne: false
      referencedRelation: "service_catalog"
      referencedColumns: ["id","organization_id"]
    }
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
                },"consultation_care_products": {
                  Row: {
                    "created_at": string,"created_by": string | null,"facility_id": string,"id": string,"organization_id": string,"pharmacy_administration_id": string,"session_id": string,"was_linked": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"pharmacy_administration_id": string,"session_id": string,"was_linked": boolean
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"pharmacy_administration_id"?: string,"session_id"?: string,"was_linked"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "consultation_care_products_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "consultation_care_products_pharmacy_administration_id_fkey"
      columns: ["pharmacy_administration_id"]
isOneToOne: false
      referencedRelation: "pharmacy_administrations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "consultation_care_products_session"
      columns: ["session_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "consultation_care_sessions"
      referencedColumns: ["id","facility_id","organization_id"]
    }
                  ]
                },"consultation_care_sessions": {
                  Row: {
                    "care_id": string,"client_request_id": string | null,"created_at": string,"created_by": string | null,"dose_given": string | null,"error_at": string | null,"error_reason": string | null,"facility_id": string,"id": string,"not_done_reason": string | null,"note": string | null,"organization_id": string,"outcome": string,"override_reason": string | null,"performed_at": string,"performed_by": string,"product_source": string | null,"request_hash": string | null,"result": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "care_id": string,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"dose_given"?: string | null,"error_at"?: string | null,"error_reason"?: string | null,"facility_id": string,"id"?: string,"not_done_reason"?: string | null,"note"?: string | null,"organization_id": string,"outcome": string,"override_reason"?: string | null,"performed_at": string,"performed_by": string,"product_source"?: string | null,"request_hash"?: string | null,"result"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "care_id"?: string,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"dose_given"?: string | null,"error_at"?: string | null,"error_reason"?: string | null,"facility_id"?: string,"id"?: string,"not_done_reason"?: string | null,"note"?: string | null,"organization_id"?: string,"outcome"?: string,"override_reason"?: string | null,"performed_at"?: string,"performed_by"?: string,"product_source"?: string | null,"request_hash"?: string | null,"result"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "consultation_care_sessions_care"
      columns: ["care_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "consultation_cares"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "consultation_care_sessions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "consultation_care_sessions_performed_by_fkey"
      columns: ["performed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"consultation_cares": {
                  Row: {
                    "activated_at": string | null,"care_type": string,"consultation_id": string,"created_at": string,"created_by": string | null,"dose": string | null,"facility_id": string,"id": string,"instructions": string | null,"interval_hours": number | null,"label": string,"ordered_by": string,"organization_id": string,"patient_id": string,"position": number,"product_id": string | null,"route": string | null,"sessions_planned": number,"starts_on": string | null,"status": string,"stop_reason": string | null,"stopped_at": string | null,"stopped_by": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "activated_at"?: string | null,"care_type": string,"consultation_id": string,"created_at"?: string,"created_by"?: string | null,"dose"?: string | null,"facility_id": string,"id"?: string,"instructions"?: string | null,"interval_hours"?: number | null,"label": string,"ordered_by": string,"organization_id": string,"patient_id": string,"position": number,"product_id"?: string | null,"route"?: string | null,"sessions_planned"?: number,"starts_on"?: string | null,"status"?: string,"stop_reason"?: string | null,"stopped_at"?: string | null,"stopped_by"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "activated_at"?: string | null,"care_type"?: string,"consultation_id"?: string,"created_at"?: string,"created_by"?: string | null,"dose"?: string | null,"facility_id"?: string,"id"?: string,"instructions"?: string | null,"interval_hours"?: number | null,"label"?: string,"ordered_by"?: string,"organization_id"?: string,"patient_id"?: string,"position"?: number,"product_id"?: string | null,"route"?: string | null,"sessions_planned"?: number,"starts_on"?: string | null,"status"?: string,"stop_reason"?: string | null,"stopped_at"?: string | null,"stopped_by"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "consultation_cares_consultation"
      columns: ["consultation_id","facility_id","organization_id","patient_id"]
isOneToOne: false
      referencedRelation: "consultations"
      referencedColumns: ["id","facility_id","organization_id","patient_id"]
    },{
      foreignKeyName: "consultation_cares_ordered_by_fkey"
      columns: ["ordered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "consultation_cares_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "consultation_cares_product"
      columns: ["product_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_products"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "consultation_cares_stopped_by_fkey"
      columns: ["stopped_by"]
isOneToOne: false
      referencedRelation: "profiles"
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
                },"consultation_review_remarks": {
                  Row: {
                    "decided_at": string | null,"decided_by": string | null,"decision": string | null,"explanation": string,"facility_id": string,"id": string,"kind": string,"message": string,"organization_id": string,"position": number,"review_id": string,"section": string
                  }
                  ComputedFields: never
                  Insert: {
                    "decided_at"?: string | null,"decided_by"?: string | null,"decision"?: string | null,"explanation": string,"facility_id": string,"id"?: string,"kind": string,"message": string,"organization_id": string,"position": number,"review_id": string,"section": string
                  }
                  Update: {
                    "decided_at"?: string | null,"decided_by"?: string | null,"decision"?: string | null,"explanation"?: string,"facility_id"?: string,"id"?: string,"kind"?: string,"message"?: string,"organization_id"?: string,"position"?: number,"review_id"?: string,"section"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "consultation_review_remarks_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "consultation_review_remarks_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "consultation_review_remarks_review"
      columns: ["review_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "consultation_reviews"
      referencedColumns: ["id","facility_id","organization_id"]
    }
                  ]
                },"consultation_reviews": {
                  Row: {
                    "completed_at": string | null,"consultation_id": string,"consultation_updated_at": string,"facility_id": string,"id": string,"model": string | null,"organization_id": string,"problem": string | null,"requested_at": string,"requested_by": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"consultation_id": string,"consultation_updated_at": string,"facility_id": string,"id"?: string,"model"?: string | null,"organization_id": string,"problem"?: string | null,"requested_at"?: string,"requested_by": string,"status"?: string
                  }
                  Update: {
                    "completed_at"?: string | null,"consultation_id"?: string,"consultation_updated_at"?: string,"facility_id"?: string,"id"?: string,"model"?: string | null,"organization_id"?: string,"problem"?: string | null,"requested_at"?: string,"requested_by"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "consultation_reviews_consultation"
      columns: ["consultation_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "consultations"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "consultation_reviews_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "consultation_reviews_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"consultations": {
                  Row: {
                    "abandon_reason": string | null,"abandoned_at": string | null,"abandoned_by": string | null,"clinical_notes": string | null,"consultation_date": string,"consultation_number": string,"created_at": string,"created_by": string | null,"doctor_id": string,"encounter_id": string,"facility_id": string,"follow_up_date": string | null,"history_of_illness": string | null,"id": string,"organization_id": string,"patient_id": string,"reason": string | null,"signed_at": string | null,"signed_by": string | null,"status": string,"takeover_reason": string | null,"treatment_plan": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "abandon_reason"?: string | null,"abandoned_at"?: string | null,"abandoned_by"?: string | null,"clinical_notes"?: string | null,"consultation_date"?: string,"consultation_number": string,"created_at"?: string,"created_by"?: string | null,"doctor_id": string,"encounter_id": string,"facility_id": string,"follow_up_date"?: string | null,"history_of_illness"?: string | null,"id"?: string,"organization_id": string,"patient_id": string,"reason"?: string | null,"signed_at"?: string | null,"signed_by"?: string | null,"status"?: string,"takeover_reason"?: string | null,"treatment_plan"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "abandon_reason"?: string | null,"abandoned_at"?: string | null,"abandoned_by"?: string | null,"clinical_notes"?: string | null,"consultation_date"?: string,"consultation_number"?: string,"created_at"?: string,"created_by"?: string | null,"doctor_id"?: string,"encounter_id"?: string,"facility_id"?: string,"follow_up_date"?: string | null,"history_of_illness"?: string | null,"id"?: string,"organization_id"?: string,"patient_id"?: string,"reason"?: string | null,"signed_at"?: string | null,"signed_by"?: string | null,"status"?: string,"takeover_reason"?: string | null,"treatment_plan"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "consultations_abandoned_by_fkey"
      columns: ["abandoned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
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
                },"contract_allowances": {
                  Row: {
                    "allowance_type_id": string,"amount": number,"facility_id": string,"organization_id": string,"term_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allowance_type_id": string,"amount": number,"facility_id": string,"organization_id": string,"term_id": string
                  }
                  Update: {
                    "allowance_type_id"?: string,"amount"?: number,"facility_id"?: string,"organization_id"?: string,"term_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "contract_allowances_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "contract_allowances_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "contract_allowances_term"
      columns: ["term_id","facility_id"]
isOneToOne: false
      referencedRelation: "contract_terms"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "contract_allowances_type"
      columns: ["allowance_type_id","organization_id"]
isOneToOne: false
      referencedRelation: "allowance_types"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"contract_terms": {
                  Row: {
                    "base_salary": number,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"contract_id": string,"created_at": string,"created_by": string | null,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"effective_date": string,"facility_id": string,"id": string,"organization_id": string,"reason": string | null,"recorded_by": string | null,"status": string,"term_number": number,"updated_at": string,"updated_by": string | null,"weekly_hours": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "base_salary": number,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"contract_id": string,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"effective_date": string,"facility_id": string,"id"?: string,"organization_id": string,"reason"?: string | null,"recorded_by"?: string | null,"status"?: string,"term_number": number,"updated_at"?: string,"updated_by"?: string | null,"weekly_hours"?: number | null
                  }
                  Update: {
                    "base_salary"?: number,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"contract_id"?: string,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"effective_date"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"reason"?: string | null,"recorded_by"?: string | null,"status"?: string,"term_number"?: number,"updated_at"?: string,"updated_by"?: string | null,"weekly_hours"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "contract_terms_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "contract_terms_contract"
      columns: ["contract_id","facility_id"]
isOneToOne: false
      referencedRelation: "employment_contracts"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "contract_terms_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "contract_terms_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "contract_terms_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "contract_terms_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"deliveries": {
                  Row: {
                    "admission_notes": string | null,"admitted_at": string,"admitted_by": string,"blood_loss_ml": number | null,"cancel_reason": string | null,"cancel_type": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"complications": string | null,"created_at": string,"created_by": string | null,"death_corrected_at": string | null,"death_corrected_by": string | null,"death_correction_reason": string | null,"delivered_at": string | null,"delivered_by": string | null,"delivery_mode": string | null,"delivery_notes": string | null,"delivery_number": string,"delivery_room_id": string | null,"discharge_destination": string | null,"discharge_notes": string | null,"discharged_at": string | null,"discharged_by": string | null,"facility_id": string,"gestational_age_weeks": number | null,"id": string,"labor_started_at": string | null,"organization_id": string,"oxytocin_given": boolean | null,"patient_id": string,"perineum": string | null,"place_of_birth": string | null,"placenta_complete": boolean | null,"pregnancy_from_facility_id": string | null,"pregnancy_from_referent_id": string | null,"pregnancy_id": string,"recorded_at": string | null,"status": string,"surgery_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "admission_notes"?: string | null,"admitted_at": string,"admitted_by": string,"blood_loss_ml"?: number | null,"cancel_reason"?: string | null,"cancel_type"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"complications"?: string | null,"created_at"?: string,"created_by"?: string | null,"death_corrected_at"?: string | null,"death_corrected_by"?: string | null,"death_correction_reason"?: string | null,"delivered_at"?: string | null,"delivered_by"?: string | null,"delivery_mode"?: string | null,"delivery_notes"?: string | null,"delivery_number": string,"delivery_room_id"?: string | null,"discharge_destination"?: string | null,"discharge_notes"?: string | null,"discharged_at"?: string | null,"discharged_by"?: string | null,"facility_id": string,"gestational_age_weeks"?: number | null,"id"?: string,"labor_started_at"?: string | null,"organization_id": string,"oxytocin_given"?: boolean | null,"patient_id": string,"perineum"?: string | null,"place_of_birth"?: string | null,"placenta_complete"?: boolean | null,"pregnancy_from_facility_id"?: string | null,"pregnancy_from_referent_id"?: string | null,"pregnancy_id": string,"recorded_at"?: string | null,"status"?: string,"surgery_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "admission_notes"?: string | null,"admitted_at"?: string,"admitted_by"?: string,"blood_loss_ml"?: number | null,"cancel_reason"?: string | null,"cancel_type"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"complications"?: string | null,"created_at"?: string,"created_by"?: string | null,"death_corrected_at"?: string | null,"death_corrected_by"?: string | null,"death_correction_reason"?: string | null,"delivered_at"?: string | null,"delivered_by"?: string | null,"delivery_mode"?: string | null,"delivery_notes"?: string | null,"delivery_number"?: string,"delivery_room_id"?: string | null,"discharge_destination"?: string | null,"discharge_notes"?: string | null,"discharged_at"?: string | null,"discharged_by"?: string | null,"facility_id"?: string,"gestational_age_weeks"?: number | null,"id"?: string,"labor_started_at"?: string | null,"organization_id"?: string,"oxytocin_given"?: boolean | null,"patient_id"?: string,"perineum"?: string | null,"place_of_birth"?: string | null,"placenta_complete"?: boolean | null,"pregnancy_from_facility_id"?: string | null,"pregnancy_from_referent_id"?: string | null,"pregnancy_id"?: string,"recorded_at"?: string | null,"status"?: string,"surgery_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "deliveries_admitted_by_fkey"
      columns: ["admitted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deliveries_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deliveries_death_corrected_by_fkey"
      columns: ["death_corrected_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deliveries_delivered_by_fkey"
      columns: ["delivered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deliveries_discharged_by_fkey"
      columns: ["discharged_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deliveries_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deliveries_pregnancy"
      columns: ["pregnancy_id","organization_id"]
isOneToOne: false
      referencedRelation: "pregnancies"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "deliveries_pregnancy_from_facility_id_fkey"
      columns: ["pregnancy_from_facility_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deliveries_pregnancy_from_referent_id_fkey"
      columns: ["pregnancy_from_referent_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deliveries_pregnancy_patient"
      columns: ["pregnancy_id","patient_id"]
isOneToOne: false
      referencedRelation: "pregnancies"
      referencedColumns: ["id","patient_id"]
    },{
      foreignKeyName: "deliveries_room_same_facility"
      columns: ["delivery_room_id","facility_id"]
isOneToOne: false
      referencedRelation: "delivery_rooms"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "deliveries_surgery_same_scope"
      columns: ["surgery_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id","facility_id","organization_id"]
    }
                  ]
                },"delivery_forfaits": {
                  Row: {
                    "baby_count": number,"created_at": string,"delivery_mode": string,"organization_id": string,"service_catalog_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "baby_count"?: number,"created_at"?: string,"delivery_mode": string,"organization_id": string,"service_catalog_id": string
                  }
                  Update: {
                    "baby_count"?: number,"created_at"?: string,"delivery_mode"?: string,"organization_id"?: string,"service_catalog_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "delivery_forfaits_catalog_same_org"
      columns: ["service_catalog_id","organization_id"]
isOneToOne: false
      referencedRelation: "service_catalog"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "delivery_forfaits_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"delivery_rooms": {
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
      foreignKeyName: "delivery_rooms_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "delivery_rooms_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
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
                    "classification_system": string,"code": string,"created_at": string,"created_by": string | null,"description": string | null,"id": string,"is_active": boolean,"name": string,"organization_id": string,"search_text": string | null,"synonyms": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "classification_system"?: string,"code": string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"search_text"?: never,"synonyms"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "classification_system"?: string,"code"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"search_text"?: never,"synonyms"?: string | null,"updated_at"?: string,"updated_by"?: string | null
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
                },"discharge_addenda": {
                  Row: {
                    "author_id": string,"client_request_id": string | null,"content": string,"created_at": string,"created_by": string | null,"discharge_id": string,"facility_id": string,"id": string,"organization_id": string,"request_hash": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"client_request_id"?: string | null,"content": string,"created_at"?: string,"created_by"?: string | null,"discharge_id": string,"facility_id": string,"id"?: string,"organization_id": string,"request_hash"?: string | null
                  }
                  Update: {
                    "author_id"?: string,"client_request_id"?: string | null,"content"?: string,"created_at"?: string,"created_by"?: string | null,"discharge_id"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"request_hash"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "discharge_addenda_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "discharge_addenda_discharge"
      columns: ["discharge_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "discharges"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "discharge_addenda_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"discharges": {
                  Row: {
                    "admission_id": string,"created_at": string,"created_by": string | null,"destination": string | null,"died_at": string | null,"discharge_type": string,"doctor_id": string,"facility_id": string,"final_diagnosis": string,"follow_up_instructions": string | null,"id": string,"organization_id": string,"revoke_reason": string | null,"revoked_at": string | null,"revoked_by": string | null,"signed_at": string,"status": string,"summary": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "admission_id": string,"created_at"?: string,"created_by"?: string | null,"destination"?: string | null,"died_at"?: string | null,"discharge_type": string,"doctor_id": string,"facility_id": string,"final_diagnosis": string,"follow_up_instructions"?: string | null,"id"?: string,"organization_id": string,"revoke_reason"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"signed_at"?: string,"status"?: string,"summary": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "admission_id"?: string,"created_at"?: string,"created_by"?: string | null,"destination"?: string | null,"died_at"?: string | null,"discharge_type"?: string,"doctor_id"?: string,"facility_id"?: string,"final_diagnosis"?: string,"follow_up_instructions"?: string | null,"id"?: string,"organization_id"?: string,"revoke_reason"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"signed_at"?: string,"status"?: string,"summary"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "discharges_admission"
      columns: ["admission_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "admissions"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "discharges_doctor_id_fkey"
      columns: ["doctor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "discharges_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "discharges_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"document_charges": {
                  Row: {
                    "cancelled_at": string | null,"created_at": string,"created_by": string | null,"document_id": string,"facility_id": string,"id": string,"organization_id": string,"patient_id": string,"print_id": string | null,"service_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"document_id": string,"facility_id": string,"id"?: string,"organization_id": string,"patient_id": string,"print_id"?: string | null,"service_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "cancelled_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"document_id"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"patient_id"?: string,"print_id"?: string | null,"service_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "document_charges_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "medical_documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_charges_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "document_charges_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_charges_patient"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "document_charges_print_id_fkey"
      columns: ["print_id"]
isOneToOne: true
      referencedRelation: "medical_document_prints"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_charges_service"
      columns: ["service_id","organization_id"]
isOneToOne: false
      referencedRelation: "service_catalog"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"document_services": {
                  Row: {
                    "document_type": string,"organization_id": string,"service_catalog_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "document_type": string,"organization_id": string,"service_catalog_id": string
                  }
                  Update: {
                    "document_type"?: string,"organization_id"?: string,"service_catalog_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "document_services_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_services_service"
      columns: ["service_catalog_id","organization_id"]
isOneToOne: false
      referencedRelation: "service_catalog"
      referencedColumns: ["id","organization_id"]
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
                },"emergency_care_products": {
                  Row: {
                    "created_at": string,"created_by": string | null,"emergency_care_id": string,"facility_id": string,"id": string,"organization_id": string,"pharmacy_administration_id": string,"was_linked": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"emergency_care_id": string,"facility_id": string,"id"?: string,"organization_id": string,"pharmacy_administration_id": string,"was_linked": boolean
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"emergency_care_id"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"pharmacy_administration_id"?: string,"was_linked"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "emergency_care_products_care"
      columns: ["emergency_care_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "emergency_cares"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "emergency_care_products_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_care_products_pharmacy_administration_id_fkey"
      columns: ["pharmacy_administration_id"]
isOneToOne: false
      referencedRelation: "pharmacy_administrations"
      referencedColumns: ["id"]
    }
                  ]
                },"emergency_cares": {
                  Row: {
                    "care_type": string,"client_request_id": string | null,"closed_at": string | null,"closed_reason": string | null,"created_at": string,"created_by": string | null,"dose": string | null,"dose_given": string | null,"facility_id": string,"id": string,"instructions": string | null,"label": string,"not_done_reason": string | null,"note": string | null,"ordered_at": string,"ordered_by": string,"organization_id": string,"override_reason": string | null,"performed_at": string | null,"performed_by": string | null,"product_id": string | null,"product_source": string | null,"record_hash": string | null,"record_request_id": string | null,"recorded_at": string | null,"replaces_id": string | null,"request_hash": string | null,"result": string | null,"route": string | null,"status": string,"updated_at": string,"updated_by": string | null,"verbal_answered_at": string | null,"verbal_note": string | null,"verbal_status": string | null,"visit_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "care_type": string,"client_request_id"?: string | null,"closed_at"?: string | null,"closed_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"dose"?: string | null,"dose_given"?: string | null,"facility_id": string,"id"?: string,"instructions"?: string | null,"label": string,"not_done_reason"?: string | null,"note"?: string | null,"ordered_at"?: string,"ordered_by": string,"organization_id": string,"override_reason"?: string | null,"performed_at"?: string | null,"performed_by"?: string | null,"product_id"?: string | null,"product_source"?: string | null,"record_hash"?: string | null,"record_request_id"?: string | null,"recorded_at"?: string | null,"replaces_id"?: string | null,"request_hash"?: string | null,"result"?: string | null,"route"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"verbal_answered_at"?: string | null,"verbal_note"?: string | null,"verbal_status"?: string | null,"visit_id": string
                  }
                  Update: {
                    "care_type"?: string,"client_request_id"?: string | null,"closed_at"?: string | null,"closed_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"dose"?: string | null,"dose_given"?: string | null,"facility_id"?: string,"id"?: string,"instructions"?: string | null,"label"?: string,"not_done_reason"?: string | null,"note"?: string | null,"ordered_at"?: string,"ordered_by"?: string,"organization_id"?: string,"override_reason"?: string | null,"performed_at"?: string | null,"performed_by"?: string | null,"product_id"?: string | null,"product_source"?: string | null,"record_hash"?: string | null,"record_request_id"?: string | null,"recorded_at"?: string | null,"replaces_id"?: string | null,"request_hash"?: string | null,"result"?: string | null,"route"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"verbal_answered_at"?: string | null,"verbal_note"?: string | null,"verbal_status"?: string | null,"visit_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "emergency_cares_ordered_by_fkey"
      columns: ["ordered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_cares_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_cares_performed_by_fkey"
      columns: ["performed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_cares_product"
      columns: ["product_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_products"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "emergency_cares_replaces_id_fkey"
      columns: ["replaces_id"]
isOneToOne: false
      referencedRelation: "emergency_cares"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_cares_visit"
      columns: ["visit_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "emergency_visits"
      referencedColumns: ["id","facility_id","organization_id"]
    }
                  ]
                },"emergency_rates": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"organization_id": string,"service_catalog_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"service_catalog_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"service_catalog_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "emergency_rates_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_rates_service"
      columns: ["service_catalog_id","organization_id"]
isOneToOne: false
      referencedRelation: "service_catalog"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"emergency_triage_levels": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string | null,"id": string,"level": number,"max_wait_minutes": number,"name": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"level": number,"max_wait_minutes": number,"name": string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"level"?: number,"max_wait_minutes"?: number,"name"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "emergency_triage_levels_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"emergency_triage_signs": {
                  Row: {
                    "category": string,"created_at": string,"created_by": string | null,"id": string,"is_active": boolean,"level": number,"name": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"level": number,"name": string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "category"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"level"?: number,"name"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "emergency_triage_signs_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"emergency_triages": {
                  Row: {
                    "consciousness": string | null,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"level": number,"notes": string | null,"organization_id": string,"override_reason": string | null,"pain_score": number | null,"sign_ids": (string)[],"suggested_level": number | null,"suggestion": NonNullable<Json>,"triaged_at": string,"triaged_by": string,"visit_id": string,"vital_signs_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "consciousness"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"level": number,"notes"?: string | null,"organization_id": string,"override_reason"?: string | null,"pain_score"?: number | null,"sign_ids"?: (string)[],"suggested_level"?: number | null,"suggestion"?: NonNullable<Json>,"triaged_at"?: string,"triaged_by": string,"visit_id": string,"vital_signs_id"?: string | null
                  }
                  Update: {
                    "consciousness"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"level"?: number,"notes"?: string | null,"organization_id"?: string,"override_reason"?: string | null,"pain_score"?: number | null,"sign_ids"?: (string)[],"suggested_level"?: number | null,"suggestion"?: NonNullable<Json>,"triaged_at"?: string,"triaged_by"?: string,"visit_id"?: string,"vital_signs_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "emergency_triages_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_triages_triaged_by_fkey"
      columns: ["triaged_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_triages_visit"
      columns: ["visit_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "emergency_visits"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "emergency_triages_vital_signs_id_fkey"
      columns: ["vital_signs_id"]
isOneToOne: false
      referencedRelation: "vital_signs"
      referencedColumns: ["id"]
    }
                  ]
                },"emergency_visits": {
                  Row: {
                    "accompanied_by": string | null,"admission_id": string | null,"allergies": string | null,"arrival_mode": string,"arrived_at": string,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"care_started_at": string | null,"care_started_by": string | null,"client_request_id": string | null,"created_at": string,"created_by": string | null,"death_corrected_at": string | null,"death_corrected_by": string | null,"death_correction_reason": string | null,"departed_at": string | null,"departed_by": string | null,"destination": string | null,"died_at": string | null,"encounter_id": string,"facility_id": string,"id": string,"identity_pending": boolean,"location": string | null,"observation_since": string | null,"organization_id": string,"outcome": string | null,"outcome_at": string | null,"outcome_by": string | null,"outcome_notes": string | null,"patient_id": string,"previous_encounter_ids": (string)[],"previous_priority": string | null,"reason": string,"registered_by": string,"resumed_encounter": boolean,"revoke_reason": string | null,"status": string,"triage_level": number | null,"triaged_at": string | null,"updated_at": string,"updated_by": string | null,"visit_number": string,"withdrawn_ticket_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accompanied_by"?: string | null,"admission_id"?: string | null,"allergies"?: string | null,"arrival_mode": string,"arrived_at": string,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"care_started_at"?: string | null,"care_started_by"?: string | null,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"death_corrected_at"?: string | null,"death_corrected_by"?: string | null,"death_correction_reason"?: string | null,"departed_at"?: string | null,"departed_by"?: string | null,"destination"?: string | null,"died_at"?: string | null,"encounter_id": string,"facility_id": string,"id"?: string,"identity_pending"?: boolean,"location"?: string | null,"observation_since"?: string | null,"organization_id": string,"outcome"?: string | null,"outcome_at"?: string | null,"outcome_by"?: string | null,"outcome_notes"?: string | null,"patient_id": string,"previous_encounter_ids"?: (string)[],"previous_priority"?: string | null,"reason": string,"registered_by": string,"resumed_encounter"?: boolean,"revoke_reason"?: string | null,"status"?: string,"triage_level"?: number | null,"triaged_at"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"visit_number": string,"withdrawn_ticket_id"?: string | null
                  }
                  Update: {
                    "accompanied_by"?: string | null,"admission_id"?: string | null,"allergies"?: string | null,"arrival_mode"?: string,"arrived_at"?: string,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"care_started_at"?: string | null,"care_started_by"?: string | null,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"death_corrected_at"?: string | null,"death_corrected_by"?: string | null,"death_correction_reason"?: string | null,"departed_at"?: string | null,"departed_by"?: string | null,"destination"?: string | null,"died_at"?: string | null,"encounter_id"?: string,"facility_id"?: string,"id"?: string,"identity_pending"?: boolean,"location"?: string | null,"observation_since"?: string | null,"organization_id"?: string,"outcome"?: string | null,"outcome_at"?: string | null,"outcome_by"?: string | null,"outcome_notes"?: string | null,"patient_id"?: string,"previous_encounter_ids"?: (string)[],"previous_priority"?: string | null,"reason"?: string,"registered_by"?: string,"resumed_encounter"?: boolean,"revoke_reason"?: string | null,"status"?: string,"triage_level"?: number | null,"triaged_at"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"visit_number"?: string,"withdrawn_ticket_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "emergency_visits_admission"
      columns: ["admission_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "admissions"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "emergency_visits_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_visits_care_started_by_fkey"
      columns: ["care_started_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_visits_death_corrected_by_fkey"
      columns: ["death_corrected_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_visits_departed_by_fkey"
      columns: ["departed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_visits_encounter"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "emergency_visits_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "emergency_visits_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_visits_outcome_by_fkey"
      columns: ["outcome_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_visits_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "emergency_visits_registered_by_fkey"
      columns: ["registered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "emergency_visits_withdrawn_ticket_id_fkey"
      columns: ["withdrawn_ticket_id"]
isOneToOne: false
      referencedRelation: "queue_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"employee_history": {
                  Row: {
                    "created_at": string,"created_by": string | null,"employee_id": string,"event": string,"event_date": string,"facility_id": string,"id": string,"manager_id": string | null,"note": string | null,"organization_id": string,"position_id": string | null,"profile_id": string | null,"service_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"employee_id": string,"event": string,"event_date": string,"facility_id": string,"id"?: string,"manager_id"?: string | null,"note"?: string | null,"organization_id": string,"position_id"?: string | null,"profile_id"?: string | null,"service_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"employee_id"?: string,"event"?: string,"event_date"?: string,"facility_id"?: string,"id"?: string,"manager_id"?: string | null,"note"?: string | null,"organization_id"?: string,"position_id"?: string | null,"profile_id"?: string | null,"service_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "employee_history_employee"
      columns: ["employee_id","facility_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "employee_history_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "employee_history_manager_id_fkey"
      columns: ["manager_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employee_history_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employee_history_position_id_fkey"
      columns: ["position_id"]
isOneToOne: false
      referencedRelation: "positions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employee_history_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employee_history_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    }
                  ]
                },"employee_qualifications": {
                  Row: {
                    "created_at": string,"created_by": string | null,"employee_id": string,"expires_on": string | null,"facility_id": string,"id": string,"is_active": boolean,"issued_on": string | null,"issuer": string | null,"kind": string,"organization_id": string,"reference": string | null,"title": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"employee_id": string,"expires_on"?: string | null,"facility_id": string,"id"?: string,"is_active"?: boolean,"issued_on"?: string | null,"issuer"?: string | null,"kind": string,"organization_id": string,"reference"?: string | null,"title": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"employee_id"?: string,"expires_on"?: string | null,"facility_id"?: string,"id"?: string,"is_active"?: boolean,"issued_on"?: string | null,"issuer"?: string | null,"kind"?: string,"organization_id"?: string,"reference"?: string | null,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "employee_qualifications_employee"
      columns: ["employee_id","facility_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "employee_qualifications_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "employee_qualifications_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"employees": {
                  Row: {
                    "accounting_id": string,"address": string | null,"birth_date": string,"birth_place": string | null,"cnss_number": string | null,"created_at": string,"created_by": string | null,"departure_date": string | null,"departure_reason": string | null,"dependent_children": number,"emergency_contact_name": string | null,"emergency_contact_phone": string | null,"emergency_contact_relation": string | null,"employee_number": string,"facility_id": string,"first_name": string,"hire_date": string,"id": string,"last_name": string,"manager_id": string | null,"marital_status": string | null,"national_id": string | null,"nationality": string | null,"organization_id": string,"pay_profile": string,"personal_email": string | null,"personal_phone": string | null,"position_id": string,"profile_id": string | null,"service_id": string | null,"sex": string,"submission_id": string | null,"tax_id": string | null,"updated_at": string,"updated_by": string | null,"work_email": string | null,"work_phone": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accounting_id"?: string,"address"?: string | null,"birth_date": string,"birth_place"?: string | null,"cnss_number"?: string | null,"created_at"?: string,"created_by"?: string | null,"departure_date"?: string | null,"departure_reason"?: string | null,"dependent_children"?: number,"emergency_contact_name"?: string | null,"emergency_contact_phone"?: string | null,"emergency_contact_relation"?: string | null,"employee_number": string,"facility_id": string,"first_name": string,"hire_date": string,"id"?: string,"last_name": string,"manager_id"?: string | null,"marital_status"?: string | null,"national_id"?: string | null,"nationality"?: string | null,"organization_id": string,"pay_profile"?: string,"personal_email"?: string | null,"personal_phone"?: string | null,"position_id": string,"profile_id"?: string | null,"service_id"?: string | null,"sex": string,"submission_id"?: string | null,"tax_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"work_email"?: string | null,"work_phone"?: string | null
                  }
                  Update: {
                    "accounting_id"?: string,"address"?: string | null,"birth_date"?: string,"birth_place"?: string | null,"cnss_number"?: string | null,"created_at"?: string,"created_by"?: string | null,"departure_date"?: string | null,"departure_reason"?: string | null,"dependent_children"?: number,"emergency_contact_name"?: string | null,"emergency_contact_phone"?: string | null,"emergency_contact_relation"?: string | null,"employee_number"?: string,"facility_id"?: string,"first_name"?: string,"hire_date"?: string,"id"?: string,"last_name"?: string,"manager_id"?: string | null,"marital_status"?: string | null,"national_id"?: string | null,"nationality"?: string | null,"organization_id"?: string,"pay_profile"?: string,"personal_email"?: string | null,"personal_phone"?: string | null,"position_id"?: string,"profile_id"?: string | null,"service_id"?: string | null,"sex"?: string,"submission_id"?: string | null,"tax_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"work_email"?: string | null,"work_phone"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "employees_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "employees_manager"
      columns: ["manager_id","organization_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "employees_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employees_position"
      columns: ["position_id","organization_id"]
isOneToOne: false
      referencedRelation: "positions"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "employees_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employees_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    }
                  ]
                },"employment_contracts": {
                  Row: {
                    "before_departure": Json | null,"contract_number": string,"contract_type": string,"created_at": string,"created_by": string | null,"employee_id": string,"end_date": string | null,"end_reason": string | null,"ended_on": string | null,"facility_id": string,"id": string,"organization_id": string,"pay_profile": string,"replaced_by": string | null,"start_date": string,"status": string,"submission_id": string | null,"trial_end_date": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "before_departure"?: Json | null,"contract_number": string,"contract_type": string,"created_at"?: string,"created_by"?: string | null,"employee_id": string,"end_date"?: string | null,"end_reason"?: string | null,"ended_on"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"pay_profile"?: string,"replaced_by"?: string | null,"start_date": string,"status"?: string,"submission_id"?: string | null,"trial_end_date"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "before_departure"?: Json | null,"contract_number"?: string,"contract_type"?: string,"created_at"?: string,"created_by"?: string | null,"employee_id"?: string,"end_date"?: string | null,"end_reason"?: string | null,"ended_on"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"pay_profile"?: string,"replaced_by"?: string | null,"start_date"?: string,"status"?: string,"submission_id"?: string | null,"trial_end_date"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "employment_contracts_employee"
      columns: ["employee_id","facility_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "employment_contracts_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "employment_contracts_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employment_contracts_replaced_by_fkey"
      columns: ["replaced_by"]
isOneToOne: false
      referencedRelation: "employment_contracts"
      referencedColumns: ["id"]
    }
                  ]
                },"encounters": {
                  Row: {
                    "arrival_date": string,"arrived_at": string,"cancel_reason": string | null,"closed_at": string | null,"created_at": string,"created_by": string | null,"daily_number": number,"encounter_number": string,"facility_id": string,"id": string,"organization_id": string,"patient_id": string,"priority": string,"reason": string | null,"status": string,"updated_at": string,"updated_by": string | null,"visit_type_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "arrival_date": string,"arrived_at"?: string,"cancel_reason"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"daily_number": number,"encounter_number": string,"facility_id": string,"id"?: string,"organization_id": string,"patient_id": string,"priority"?: string,"reason"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"visit_type_id"?: string | null
                  }
                  Update: {
                    "arrival_date"?: string,"arrived_at"?: string,"cancel_reason"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"daily_number"?: number,"encounter_number"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"patient_id"?: string,"priority"?: string,"reason"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"visit_type_id"?: string | null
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
    },{
      foreignKeyName: "encounters_visit_type_same_org"
      columns: ["visit_type_id","organization_id"]
isOneToOne: false
      referencedRelation: "visit_types"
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
                },"fiscal_settings": {
                  Row: {
                    "created_at": string,"created_by": string | null,"environment": string,"is_enabled": boolean,"organization_id": string,"production_since": string | null,"test_since": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"environment"?: string,"is_enabled"?: boolean,"organization_id": string,"production_since"?: string | null,"test_since"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"environment"?: string,"is_enabled"?: boolean,"organization_id"?: string,"production_since"?: string | null,"test_since"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "fiscal_settings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"fiscal_year_results": {
                  Row: {
                    "amount": number,"created_at": string,"facility_id": string,"fiscal_year_id": string,"id": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"facility_id": string,"fiscal_year_id": string,"id"?: string,"organization_id": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"facility_id"?: string,"fiscal_year_id"?: string,"id"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fiscal_year_results_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "fiscal_year_results_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "fiscal_year_results_year"
      columns: ["fiscal_year_id","organization_id"]
isOneToOne: false
      referencedRelation: "fiscal_years"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"fiscal_years": {
                  Row: {
                    "closed_at": string | null,"closed_by": string | null,"code": string,"created_at": string,"created_by": string | null,"end_date": string,"id": string,"organization_id": string,"start_date": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"closed_by"?: string | null,"code": string,"created_at"?: string,"created_by"?: string | null,"end_date": string,"id"?: string,"organization_id": string,"start_date": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "closed_at"?: string | null,"closed_by"?: string | null,"code"?: string,"created_at"?: string,"created_by"?: string | null,"end_date"?: string,"id"?: string,"organization_id"?: string,"start_date"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "fiscal_years_closed_by_fkey"
      columns: ["closed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "fiscal_years_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"funds_transfers": {
                  Row: {
                    "amount": number,"confirmed_at": string | null,"confirmed_by": string | null,"created_at": string,"created_by": string | null,"end_reason": string | null,"ended_at": string | null,"ended_by": string | null,"facility_id": string,"fees": number,"from_account_id": string,"id": string,"notes": string | null,"operation_date": string,"organization_id": string,"recorded_at": string,"recorded_by": string,"reference": string,"status": string,"submission_hash": string | null,"submission_id": string | null,"to_account_id": string,"transfer_number": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"confirmed_at"?: string | null,"confirmed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id": string,"fees"?: number,"from_account_id": string,"id"?: string,"notes"?: string | null,"operation_date": string,"organization_id": string,"recorded_at"?: string,"recorded_by": string,"reference": string,"status"?: string,"submission_hash"?: string | null,"submission_id"?: string | null,"to_account_id": string,"transfer_number": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"confirmed_at"?: string | null,"confirmed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id"?: string,"fees"?: number,"from_account_id"?: string,"id"?: string,"notes"?: string | null,"operation_date"?: string,"organization_id"?: string,"recorded_at"?: string,"recorded_by"?: string,"reference"?: string,"status"?: string,"submission_hash"?: string | null,"submission_id"?: string | null,"to_account_id"?: string,"transfer_number"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "funds_transfers_confirmed_by_fkey"
      columns: ["confirmed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "funds_transfers_ended_by_fkey"
      columns: ["ended_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "funds_transfers_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "funds_transfers_from"
      columns: ["from_account_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_accounts"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "funds_transfers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "funds_transfers_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "funds_transfers_to"
      columns: ["to_account_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_accounts"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"imaging_exams": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"display_order": number,"id": string,"is_active": boolean,"modality": string,"name": string,"off_with_service": boolean,"organization_id": string,"preparation": string | null,"report_conclusion": string | null,"report_findings": string | null,"report_technique": string | null,"requires_side": boolean,"service_catalog_id": string,"updated_at": string,"updated_by": string | null,"uses_contrast": boolean,"uses_radiation": boolean | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"display_order"?: number,"id"?: string,"is_active"?: boolean,"modality": string,"name": string,"off_with_service"?: boolean,"organization_id": string,"preparation"?: string | null,"report_conclusion"?: string | null,"report_findings"?: string | null,"report_technique"?: string | null,"requires_side"?: boolean,"service_catalog_id": string,"updated_at"?: string,"updated_by"?: string | null,"uses_contrast"?: boolean,"uses_radiation"?: never
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"display_order"?: number,"id"?: string,"is_active"?: boolean,"modality"?: string,"name"?: string,"off_with_service"?: boolean,"organization_id"?: string,"preparation"?: string | null,"report_conclusion"?: string | null,"report_findings"?: string | null,"report_technique"?: string | null,"requires_side"?: boolean,"service_catalog_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"uses_contrast"?: boolean,"uses_radiation"?: never
                  }
                  Relationships: [
                    {
      foreignKeyName: "imaging_exams_catalog_same_org"
      columns: ["service_catalog_id","organization_id"]
isOneToOne: false
      referencedRelation: "service_catalog"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "imaging_exams_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"imaging_files": {
                  Row: {
                    "added_at": string,"added_by": string,"created_at": string,"created_by": string | null,"facility_id": string,"file_name": string,"id": string,"imaging_order_item_id": string,"mime_type": string,"organization_id": string,"performance_id": string,"size_bytes": number,"status": string,"storage_path": string,"updated_at": string,"updated_by": string | null,"withdraw_reason": string | null,"withdrawn_at": string | null,"withdrawn_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"added_by": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"file_name": string,"id"?: string,"imaging_order_item_id": string,"mime_type": string,"organization_id": string,"performance_id": string,"size_bytes": number,"status"?: string,"storage_path": string,"updated_at"?: string,"updated_by"?: string | null,"withdraw_reason"?: string | null,"withdrawn_at"?: string | null,"withdrawn_by"?: string | null
                  }
                  Update: {
                    "added_at"?: string,"added_by"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"file_name"?: string,"id"?: string,"imaging_order_item_id"?: string,"mime_type"?: string,"organization_id"?: string,"performance_id"?: string,"size_bytes"?: number,"status"?: string,"storage_path"?: string,"updated_at"?: string,"updated_by"?: string | null,"withdraw_reason"?: string | null,"withdrawn_at"?: string | null,"withdrawn_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "imaging_files_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imaging_files_item"
      columns: ["imaging_order_item_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "imaging_order_items"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "imaging_files_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imaging_files_performance"
      columns: ["performance_id","imaging_order_item_id"]
isOneToOne: false
      referencedRelation: "imaging_performances"
      referencedColumns: ["id","imaging_order_item_id"]
    },{
      foreignKeyName: "imaging_files_withdrawn_by_fkey"
      columns: ["withdrawn_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"imaging_order_items": {
                  Row: {
                    "created_at": string,"created_by": string | null,"facility_id": string,"id": string,"imaging_exam_id": string,"imaging_order_id": string,"not_done_at": string | null,"not_done_by": string | null,"not_done_reason": string | null,"organization_id": string,"performance_id": string | null,"side": string | null,"status": string,"updated_at": string,"updated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"imaging_exam_id": string,"imaging_order_id": string,"not_done_at"?: string | null,"not_done_by"?: string | null,"not_done_reason"?: string | null,"organization_id": string,"performance_id"?: string | null,"side"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"imaging_exam_id"?: string,"imaging_order_id"?: string,"not_done_at"?: string | null,"not_done_by"?: string | null,"not_done_reason"?: string | null,"organization_id"?: string,"performance_id"?: string | null,"side"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "imaging_order_items_exam_same_org"
      columns: ["imaging_exam_id","organization_id"]
isOneToOne: false
      referencedRelation: "imaging_exams"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "imaging_order_items_not_done_by_fkey"
      columns: ["not_done_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imaging_order_items_order"
      columns: ["imaging_order_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "imaging_orders"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "imaging_order_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imaging_order_items_performance_same_item"
      columns: ["performance_id","id"]
isOneToOne: false
      referencedRelation: "imaging_performances"
      referencedColumns: ["id","imaging_order_item_id"]
    }
                  ]
                },"imaging_orders": {
                  Row: {
                    "antenatal_visit_id": string | null,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"clinical_info": string,"completed_at": string | null,"consultation_id": string | null,"created_at": string,"created_by": string | null,"encounter_id": string | null,"external_contact": string | null,"external_origin": string | null,"external_prescriber": string | null,"facility_id": string,"id": string,"order_number": string,"organization_id": string,"patient_id": string,"prescriber_id": string | null,"priority": string,"request_id": string | null,"requested_at": string,"results_seen_at": string | null,"results_seen_by": string | null,"schedule_note": string | null,"scheduled_at": string | null,"status": string,"surgery_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "antenatal_visit_id"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"clinical_info": string,"completed_at"?: string | null,"consultation_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"encounter_id"?: string | null,"external_contact"?: string | null,"external_origin"?: string | null,"external_prescriber"?: string | null,"facility_id": string,"id"?: string,"order_number": string,"organization_id": string,"patient_id": string,"prescriber_id"?: string | null,"priority"?: string,"request_id"?: string | null,"requested_at"?: string,"results_seen_at"?: string | null,"results_seen_by"?: string | null,"schedule_note"?: string | null,"scheduled_at"?: string | null,"status"?: string,"surgery_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "antenatal_visit_id"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"clinical_info"?: string,"completed_at"?: string | null,"consultation_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"encounter_id"?: string | null,"external_contact"?: string | null,"external_origin"?: string | null,"external_prescriber"?: string | null,"facility_id"?: string,"id"?: string,"order_number"?: string,"organization_id"?: string,"patient_id"?: string,"prescriber_id"?: string | null,"priority"?: string,"request_id"?: string | null,"requested_at"?: string,"results_seen_at"?: string | null,"results_seen_by"?: string | null,"schedule_note"?: string | null,"scheduled_at"?: string | null,"status"?: string,"surgery_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "imaging_orders_antenatal_visit_fk"
      columns: ["antenatal_visit_id"]
isOneToOne: false
      referencedRelation: "antenatal_visits"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imaging_orders_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imaging_orders_consultation_coherent"
      columns: ["consultation_id","facility_id","organization_id","patient_id"]
isOneToOne: false
      referencedRelation: "consultations"
      referencedColumns: ["id","facility_id","organization_id","patient_id"]
    },{
      foreignKeyName: "imaging_orders_encounter_coherent"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "imaging_orders_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "imaging_orders_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imaging_orders_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "imaging_orders_prescriber_id_fkey"
      columns: ["prescriber_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imaging_orders_results_seen_by_fkey"
      columns: ["results_seen_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imaging_orders_surgery_fk"
      columns: ["surgery_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id"]
    }
                  ]
                },"imaging_performances": {
                  Row: {
                    "contrast_checked": boolean,"contrast_product": string | null,"created_at": string,"created_by": string | null,"dose": string | null,"facility_id": string,"id": string,"images_count": number | null,"imaging_order_item_id": string,"note": string | null,"organization_id": string,"performed_at": string,"performed_by": string,"pregnancy": string | null,"pregnancy_note": string | null,"reject_reason": string | null,"rejected_at": string | null,"rejected_by": string | null,"side": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "contrast_checked"?: boolean,"contrast_product"?: string | null,"created_at"?: string,"created_by"?: string | null,"dose"?: string | null,"facility_id": string,"id"?: string,"images_count"?: number | null,"imaging_order_item_id": string,"note"?: string | null,"organization_id": string,"performed_at": string,"performed_by": string,"pregnancy"?: string | null,"pregnancy_note"?: string | null,"reject_reason"?: string | null,"rejected_at"?: string | null,"rejected_by"?: string | null,"side"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "contrast_checked"?: boolean,"contrast_product"?: string | null,"created_at"?: string,"created_by"?: string | null,"dose"?: string | null,"facility_id"?: string,"id"?: string,"images_count"?: number | null,"imaging_order_item_id"?: string,"note"?: string | null,"organization_id"?: string,"performed_at"?: string,"performed_by"?: string,"pregnancy"?: string | null,"pregnancy_note"?: string | null,"reject_reason"?: string | null,"rejected_at"?: string | null,"rejected_by"?: string | null,"side"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "imaging_performances_item"
      columns: ["imaging_order_item_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "imaging_order_items"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "imaging_performances_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imaging_performances_performed_by_fkey"
      columns: ["performed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imaging_performances_rejected_by_fkey"
      columns: ["rejected_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"imaging_reports": {
                  Row: {
                    "conclusion": string | null,"correction_reason": string | null,"created_at": string,"created_by": string | null,"critical_notice": string | null,"facility_id": string,"findings": string | null,"id": string,"imaging_order_item_id": string,"is_critical": boolean,"organization_id": string,"performance_id": string,"technique": string | null,"updated_at": string,"updated_by": string | null,"validated_at": string | null,"validated_by": string | null,"version": number,"written_at": string,"written_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conclusion"?: string | null,"correction_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"critical_notice"?: string | null,"facility_id": string,"findings"?: string | null,"id"?: string,"imaging_order_item_id": string,"is_critical"?: boolean,"organization_id": string,"performance_id": string,"technique"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"validated_at"?: string | null,"validated_by"?: string | null,"version": number,"written_at"?: string,"written_by": string
                  }
                  Update: {
                    "conclusion"?: string | null,"correction_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"critical_notice"?: string | null,"facility_id"?: string,"findings"?: string | null,"id"?: string,"imaging_order_item_id"?: string,"is_critical"?: boolean,"organization_id"?: string,"performance_id"?: string,"technique"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"validated_at"?: string | null,"validated_by"?: string | null,"version"?: number,"written_at"?: string,"written_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "imaging_reports_item"
      columns: ["imaging_order_item_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "imaging_order_items"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "imaging_reports_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imaging_reports_performance"
      columns: ["performance_id","imaging_order_item_id"]
isOneToOne: false
      referencedRelation: "imaging_performances"
      referencedColumns: ["id","imaging_order_item_id"]
    },{
      foreignKeyName: "imaging_reports_validated_by_fkey"
      columns: ["validated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imaging_reports_written_by_fkey"
      columns: ["written_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"inpatient_visits": {
                  Row: {
                    "admission_id": string,"client_request_id": string | null,"created_at": string,"created_by": string | null,"doctor_id": string,"error_at": string | null,"error_reason": string | null,"facility_id": string,"id": string,"observations": string,"organization_id": string,"plan": string | null,"request_hash": string | null,"status": string,"updated_at": string,"updated_by": string | null,"visited_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "admission_id": string,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"doctor_id": string,"error_at"?: string | null,"error_reason"?: string | null,"facility_id": string,"id"?: string,"observations": string,"organization_id": string,"plan"?: string | null,"request_hash"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"visited_at": string
                  }
                  Update: {
                    "admission_id"?: string,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"doctor_id"?: string,"error_at"?: string | null,"error_reason"?: string | null,"facility_id"?: string,"id"?: string,"observations"?: string,"organization_id"?: string,"plan"?: string | null,"request_hash"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"visited_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inpatient_visits_admission"
      columns: ["admission_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "admissions"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "inpatient_visits_doctor_id_fkey"
      columns: ["doctor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inpatient_visits_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"insurance_renewal_attestations": {
                  Row: {
                    "attested_on": string,"created_at": string,"created_by": string | null,"grace_until": string,"id": string,"organization_id": string,"patient_insurance_id": string,"reference": string,"status": string,"updated_at": string,"updated_by": string | null,"withdraw_reason": string | null,"withdrawn_at": string | null,"withdrawn_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attested_on": string,"created_at"?: string,"created_by"?: string | null,"grace_until": string,"id"?: string,"organization_id": string,"patient_insurance_id": string,"reference": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"withdraw_reason"?: string | null,"withdrawn_at"?: string | null,"withdrawn_by"?: string | null
                  }
                  Update: {
                    "attested_on"?: string,"created_at"?: string,"created_by"?: string | null,"grace_until"?: string,"id"?: string,"organization_id"?: string,"patient_insurance_id"?: string,"reference"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"withdraw_reason"?: string | null,"withdrawn_at"?: string | null,"withdrawn_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "insurance_renewal_attestations_card_same_org"
      columns: ["patient_insurance_id","organization_id"]
isOneToOne: false
      referencedRelation: "patient_insurances"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "insurance_renewal_attestations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "insurance_renewal_attestations_withdrawn_by_fkey"
      columns: ["withdrawn_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"insurer_default_rates": {
                  Row: {
                    "category": string,"coverage_rate": number,"created_at": string,"created_by": string | null,"insurer_id": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"coverage_rate": number,"created_at"?: string,"created_by"?: string | null,"insurer_id": string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "category"?: string,"coverage_rate"?: number,"created_at"?: string,"created_by"?: string | null,"insurer_id"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "insurer_default_rates_insurer_same_org"
      columns: ["insurer_id","organization_id"]
isOneToOne: false
      referencedRelation: "insurers"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"insurer_settlement_lines": {
                  Row: {
                    "amount": number,"created_at": string,"facility_id": string,"id": string,"insurer_settlement_id": string,"invoice_id": string,"loss_amount": number,"loss_reason": string | null,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"facility_id": string,"id"?: string,"insurer_settlement_id": string,"invoice_id": string,"loss_amount"?: number,"loss_reason"?: string | null,"organization_id": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"facility_id"?: string,"id"?: string,"insurer_settlement_id"?: string,"invoice_id"?: string,"loss_amount"?: number,"loss_reason"?: string | null,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "insurer_settlement_lines_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoice_balances"
      referencedColumns: ["invoice_id","facility_id"]
    },{
      foreignKeyName: "insurer_settlement_lines_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "insurer_settlement_lines_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "insurer_settlement_lines_settlement"
      columns: ["insurer_settlement_id","facility_id"]
isOneToOne: false
      referencedRelation: "insurer_settlements"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"insurer_settlements": {
                  Row: {
                    "amount": number,"confirmed_at": string | null,"confirmed_by": string | null,"created_at": string,"created_by": string | null,"end_reason": string | null,"ended_at": string | null,"ended_by": string | null,"facility_id": string,"fees": number,"id": string,"insurer_id": string,"insurer_name": string,"notes": string | null,"organization_id": string,"other_amount": number,"other_note": string | null,"received_on": string,"recorded_at": string,"recorded_by": string,"reference": string,"settlement_number": string,"status": string,"submission_hash": string | null,"submission_id": string | null,"treasury_account_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"confirmed_at"?: string | null,"confirmed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id": string,"fees"?: number,"id"?: string,"insurer_id": string,"insurer_name": string,"notes"?: string | null,"organization_id": string,"other_amount"?: number,"other_note"?: string | null,"received_on": string,"recorded_at"?: string,"recorded_by": string,"reference": string,"settlement_number": string,"status"?: string,"submission_hash"?: string | null,"submission_id"?: string | null,"treasury_account_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"confirmed_at"?: string | null,"confirmed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id"?: string,"fees"?: number,"id"?: string,"insurer_id"?: string,"insurer_name"?: string,"notes"?: string | null,"organization_id"?: string,"other_amount"?: number,"other_note"?: string | null,"received_on"?: string,"recorded_at"?: string,"recorded_by"?: string,"reference"?: string,"settlement_number"?: string,"status"?: string,"submission_hash"?: string | null,"submission_id"?: string | null,"treasury_account_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "insurer_settlements_account"
      columns: ["treasury_account_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_accounts"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "insurer_settlements_confirmed_by_fkey"
      columns: ["confirmed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "insurer_settlements_ended_by_fkey"
      columns: ["ended_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "insurer_settlements_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "insurer_settlements_insurer_same_org"
      columns: ["insurer_id","organization_id"]
isOneToOne: false
      referencedRelation: "insurers"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "insurer_settlements_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "insurer_settlements_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"insurers": {
                  Row: {
                    "address": string | null,"code": string,"correspondent_email": string | null,"correspondent_name": string | null,"correspondent_phone": string | null,"created_at": string,"created_by": string | null,"email": string | null,"id": string,"is_active": boolean,"name": string,"organization_id": string,"phone": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"code": string,"correspondent_email"?: string | null,"correspondent_name"?: string | null,"correspondent_phone"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"phone"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"code"?: string,"correspondent_email"?: string | null,"correspondent_name"?: string | null,"correspondent_phone"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"phone"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "insurers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"invoice_care_supplies": {
                  Row: {
                    "created_at": string,"created_by": string | null,"facility_id": string,"id": string,"invoice_id": string,"organization_id": string,"quantity": number,"released": boolean,"request_item_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"invoice_id": string,"organization_id": string,"quantity": number,"released"?: boolean,"request_item_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"invoice_id"?: string,"organization_id"?: string,"quantity"?: number,"released"?: boolean,"request_item_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_care_supplies_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoice_balances"
      referencedColumns: ["invoice_id","facility_id"]
    },{
      foreignKeyName: "invoice_care_supplies_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "invoice_care_supplies_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_care_supplies_request_item_id_fkey"
      columns: ["request_item_id"]
isOneToOne: false
      referencedRelation: "pharmacy_request_items"
      referencedColumns: ["id"]
    }
                  ]
                },"invoice_cares": {
                  Row: {
                    "admission_id": string,"care_performance_id": string,"care_type": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"invoice_id": string | null,"organization_id": string,"released": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "admission_id": string,"care_performance_id": string,"care_type": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"invoice_id"?: string | null,"organization_id": string,"released"?: boolean
                  }
                  Update: {
                    "admission_id"?: string,"care_performance_id"?: string,"care_type"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"invoice_id"?: string | null,"organization_id"?: string,"released"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_cares_admission"
      columns: ["admission_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "admissions"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "invoice_cares_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoice_balances"
      referencedColumns: ["invoice_id","facility_id"]
    },{
      foreignKeyName: "invoice_cares_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "invoice_cares_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_cares_performance"
      columns: ["care_performance_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "care_performances"
      referencedColumns: ["id","facility_id","organization_id"]
    }
                  ]
                },"invoice_emergency_items": {
                  Row: {
                    "care_type": string | null,"created_at": string,"created_by": string | null,"emergency_care_id": string | null,"facility_id": string,"id": string,"invoice_id": string | null,"organization_id": string,"released": boolean,"visit_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "care_type"?: string | null,"created_at"?: string,"created_by"?: string | null,"emergency_care_id"?: string | null,"facility_id": string,"id"?: string,"invoice_id"?: string | null,"organization_id": string,"released"?: boolean,"visit_id": string
                  }
                  Update: {
                    "care_type"?: string | null,"created_at"?: string,"created_by"?: string | null,"emergency_care_id"?: string | null,"facility_id"?: string,"id"?: string,"invoice_id"?: string | null,"organization_id"?: string,"released"?: boolean,"visit_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_emergency_items_care"
      columns: ["emergency_care_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "emergency_cares"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "invoice_emergency_items_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoice_balances"
      referencedColumns: ["invoice_id","facility_id"]
    },{
      foreignKeyName: "invoice_emergency_items_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "invoice_emergency_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_emergency_items_visit"
      columns: ["visit_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "emergency_visits"
      referencedColumns: ["id","facility_id","organization_id"]
    }
                  ]
                },"invoice_items": {
                  Row: {
                    "coverage_rate": number,"created_at": string,"created_by": string | null,"description": string,"facility_id": string,"id": string,"insurer_amount": number,"invoice_id": string,"line_number": number,"line_subtotal": number | null,"line_total": number | null,"organization_id": string,"patient_amount": number | null,"price_type": string,"quantity": number,"service_id": string,"tax_amount": number | null,"tax_rate": number,"unit_price": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "coverage_rate"?: number,"created_at"?: string,"created_by"?: string | null,"description": string,"facility_id": string,"id"?: string,"insurer_amount"?: number,"invoice_id": string,"line_number": number,"line_subtotal"?: never,"line_total"?: never,"organization_id": string,"patient_amount"?: never,"price_type"?: string,"quantity": number,"service_id": string,"tax_amount"?: never,"tax_rate"?: number,"unit_price": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "coverage_rate"?: number,"created_at"?: string,"created_by"?: string | null,"description"?: string,"facility_id"?: string,"id"?: string,"insurer_amount"?: number,"invoice_id"?: string,"line_number"?: number,"line_subtotal"?: never,"line_total"?: never,"organization_id"?: string,"patient_amount"?: never,"price_type"?: string,"quantity"?: number,"service_id"?: string,"tax_amount"?: never,"tax_rate"?: number,"unit_price"?: number,"updated_at"?: string,"updated_by"?: string | null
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
                },"invoice_nights": {
                  Row: {
                    "admission_id": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"invoice_id": string | null,"night": string,"organization_id": string,"released": boolean,"room_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "admission_id": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"invoice_id"?: string | null,"night": string,"organization_id": string,"released"?: boolean,"room_type": string
                  }
                  Update: {
                    "admission_id"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"invoice_id"?: string | null,"night"?: string,"organization_id"?: string,"released"?: boolean,"room_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_nights_admission"
      columns: ["admission_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "admissions"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "invoice_nights_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoice_balances"
      referencedColumns: ["invoice_id","facility_id"]
    },{
      foreignKeyName: "invoice_nights_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "invoice_nights_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"invoice_normalizations": {
                  Row: {
                    "amount": number,"completed_at": string | null,"created_at": string,"created_by": string | null,"dgi_code": string | null,"dgi_counters": string | null,"dgi_datetime": string | null,"dgi_nim": string | null,"dgi_qr": string | null,"dgi_uid": string | null,"environment": string,"facility_id": string,"id": string,"invoice_id": string,"kind": string,"organization_id": string,"problem": string | null,"request": NonNullable<Json>,"requested_at": string,"requested_by": string,"resolved_by": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"dgi_code"?: string | null,"dgi_counters"?: string | null,"dgi_datetime"?: string | null,"dgi_nim"?: string | null,"dgi_qr"?: string | null,"dgi_uid"?: string | null,"environment": string,"facility_id": string,"id"?: string,"invoice_id": string,"kind": string,"organization_id": string,"problem"?: string | null,"request": NonNullable<Json>,"requested_at"?: string,"requested_by"?: string,"resolved_by"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"dgi_code"?: string | null,"dgi_counters"?: string | null,"dgi_datetime"?: string | null,"dgi_nim"?: string | null,"dgi_qr"?: string | null,"dgi_uid"?: string | null,"environment"?: string,"facility_id"?: string,"id"?: string,"invoice_id"?: string,"kind"?: string,"organization_id"?: string,"problem"?: string | null,"request"?: NonNullable<Json>,"requested_at"?: string,"requested_by"?: string,"resolved_by"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_normalizations_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "invoice_normalizations_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoice_balances"
      referencedColumns: ["invoice_id","facility_id"]
    },{
      foreignKeyName: "invoice_normalizations_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "invoice_normalizations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_normalizations_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_normalizations_resolved_by_fkey"
      columns: ["resolved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"invoice_sources": {
                  Row: {
                    "created_at": string,"created_by": string | null,"document_charge_id": string | null,"encounter_id": string | null,"facility_id": string,"id": string,"imaging_order_id": string | null,"invoice_id": string,"lab_order_id": string | null,"organization_id": string,"patient_id": string,"released": boolean,"service_id": string | null,"source_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"document_charge_id"?: string | null,"encounter_id"?: string | null,"facility_id": string,"id"?: string,"imaging_order_id"?: string | null,"invoice_id": string,"lab_order_id"?: string | null,"organization_id": string,"patient_id": string,"released"?: boolean,"service_id"?: string | null,"source_id"?: never
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"document_charge_id"?: string | null,"encounter_id"?: string | null,"facility_id"?: string,"id"?: string,"imaging_order_id"?: string | null,"invoice_id"?: string,"lab_order_id"?: string | null,"organization_id"?: string,"patient_id"?: string,"released"?: boolean,"service_id"?: string | null,"source_id"?: never
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_sources_document"
      columns: ["document_charge_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "document_charges"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "invoice_sources_encounter"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "invoice_sources_imaging"
      columns: ["imaging_order_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "imaging_orders"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "invoice_sources_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoice_balances"
      referencedColumns: ["invoice_id","facility_id"]
    },{
      foreignKeyName: "invoice_sources_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "invoice_sources_lab"
      columns: ["lab_order_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "lab_orders"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "invoice_sources_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_sources_service"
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
                    "admission_id": string | null,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"cash_session_id": string,"created_at": string,"created_by": string | null,"currency_code": string,"delivery_id": string | null,"emergency_visit_id": string | null,"encounter_id": string | null,"exchange_rate": number,"facility_id": string,"id": string,"imaging_order_id": string | null,"insurer_amount": number,"insurer_id": string | null,"invoice_date": string,"invoice_number": string,"is_grouped": boolean,"issued_at": string,"issued_by": string,"lab_order_id": string | null,"organization_id": string,"patient_amount": number | null,"patient_id": string,"patient_insurance_id": string | null,"prior_authorization_number": string | null,"request_id": string | null,"status": string,"subtotal": number,"surgery_id": string | null,"tax_amount": number,"total_amount": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "admission_id"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"cash_session_id": string,"created_at"?: string,"created_by"?: string | null,"currency_code"?: string,"delivery_id"?: string | null,"emergency_visit_id"?: string | null,"encounter_id"?: string | null,"exchange_rate"?: number,"facility_id": string,"id"?: string,"imaging_order_id"?: string | null,"insurer_amount"?: number,"insurer_id"?: string | null,"invoice_date": string,"invoice_number": string,"is_grouped"?: boolean,"issued_at"?: string,"issued_by": string,"lab_order_id"?: string | null,"organization_id": string,"patient_amount"?: never,"patient_id": string,"patient_insurance_id"?: string | null,"prior_authorization_number"?: string | null,"request_id"?: string | null,"status"?: string,"subtotal"?: number,"surgery_id"?: string | null,"tax_amount"?: number,"total_amount"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "admission_id"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"cash_session_id"?: string,"created_at"?: string,"created_by"?: string | null,"currency_code"?: string,"delivery_id"?: string | null,"emergency_visit_id"?: string | null,"encounter_id"?: string | null,"exchange_rate"?: number,"facility_id"?: string,"id"?: string,"imaging_order_id"?: string | null,"insurer_amount"?: number,"insurer_id"?: string | null,"invoice_date"?: string,"invoice_number"?: string,"is_grouped"?: boolean,"issued_at"?: string,"issued_by"?: string,"lab_order_id"?: string | null,"organization_id"?: string,"patient_amount"?: never,"patient_id"?: string,"patient_insurance_id"?: string | null,"prior_authorization_number"?: string | null,"request_id"?: string | null,"status"?: string,"subtotal"?: number,"surgery_id"?: string | null,"tax_amount"?: number,"total_amount"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoices_admission_same_facility"
      columns: ["admission_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "admissions"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "invoices_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_delivery_same_facility"
      columns: ["delivery_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "deliveries"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "invoices_emergency_same_facility"
      columns: ["emergency_visit_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "emergency_visits"
      referencedColumns: ["id","facility_id","patient_id"]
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
      foreignKeyName: "invoices_imaging_order_same_facility"
      columns: ["imaging_order_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "imaging_orders"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "invoices_insurance_same_org"
      columns: ["patient_insurance_id","organization_id"]
isOneToOne: false
      referencedRelation: "patient_insurances"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "invoices_insurer_same_org"
      columns: ["insurer_id","organization_id"]
isOneToOne: false
      referencedRelation: "insurers"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "invoices_issued_by_fkey"
      columns: ["issued_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_lab_order_same_facility"
      columns: ["lab_order_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "lab_orders"
      referencedColumns: ["id","facility_id","patient_id"]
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
    },{
      foreignKeyName: "invoices_surgery_same_facility"
      columns: ["surgery_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id","facility_id","organization_id"]
    }
                  ]
                },"lab_critical_calls": {
                  Row: {
                    "called_at": string,"called_by": string,"contact_method": string,"contacted_name": string,"created_at": string,"created_by": string | null,"critical_values": NonNullable<Json>,"facility_id": string,"id": string,"lab_order_item_id": string,"note": string | null,"organization_id": string,"outcome": string,"read_back": boolean,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "called_at": string,"called_by": string,"contact_method": string,"contacted_name": string,"created_at"?: string,"created_by"?: string | null,"critical_values": NonNullable<Json>,"facility_id": string,"id"?: string,"lab_order_item_id": string,"note"?: string | null,"organization_id": string,"outcome": string,"read_back": boolean,"version": number
                  }
                  Update: {
                    "called_at"?: string,"called_by"?: string,"contact_method"?: string,"contacted_name"?: string,"created_at"?: string,"created_by"?: string | null,"critical_values"?: NonNullable<Json>,"facility_id"?: string,"id"?: string,"lab_order_item_id"?: string,"note"?: string | null,"organization_id"?: string,"outcome"?: string,"read_back"?: boolean,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "lab_critical_calls_called_by_fkey"
      columns: ["called_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_critical_calls_item"
      columns: ["lab_order_item_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "lab_order_items"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "lab_critical_calls_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"lab_order_items": {
                  Row: {
                    "correction_reason": string | null,"created_at": string,"created_by": string | null,"entered_at": string | null,"entered_by": string | null,"facility_id": string,"id": string,"interpretation": string | null,"lab_order_id": string,"lab_test_id": string,"method": string | null,"not_done_at": string | null,"not_done_by": string | null,"not_done_reason": string | null,"organization_id": string,"sample_id": string | null,"status": string,"updated_at": string,"updated_by": string | null,"validated_at": string | null,"validated_by": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "correction_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"entered_at"?: string | null,"entered_by"?: string | null,"facility_id": string,"id"?: string,"interpretation"?: string | null,"lab_order_id": string,"lab_test_id": string,"method"?: string | null,"not_done_at"?: string | null,"not_done_by"?: string | null,"not_done_reason"?: string | null,"organization_id": string,"sample_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"validated_at"?: string | null,"validated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "correction_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"entered_at"?: string | null,"entered_by"?: string | null,"facility_id"?: string,"id"?: string,"interpretation"?: string | null,"lab_order_id"?: string,"lab_test_id"?: string,"method"?: string | null,"not_done_at"?: string | null,"not_done_by"?: string | null,"not_done_reason"?: string | null,"organization_id"?: string,"sample_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"validated_at"?: string | null,"validated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "lab_order_items_entered_by_fkey"
      columns: ["entered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_order_items_not_done_by_fkey"
      columns: ["not_done_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_order_items_order"
      columns: ["lab_order_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "lab_orders"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "lab_order_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_order_items_sample_same_order"
      columns: ["sample_id","lab_order_id"]
isOneToOne: false
      referencedRelation: "lab_samples"
      referencedColumns: ["id","lab_order_id"]
    },{
      foreignKeyName: "lab_order_items_test_same_org"
      columns: ["lab_test_id","organization_id"]
isOneToOne: false
      referencedRelation: "lab_tests"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "lab_order_items_validated_by_fkey"
      columns: ["validated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"lab_orders": {
                  Row: {
                    "antenatal_visit_id": string | null,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"clinical_info": string | null,"completed_at": string | null,"consultation_id": string | null,"created_at": string,"created_by": string | null,"encounter_id": string | null,"external_contact": string | null,"external_origin": string | null,"external_prescriber": string | null,"facility_id": string,"id": string,"order_number": string,"organization_id": string,"patient_id": string,"prescriber_id": string | null,"priority": string,"request_id": string | null,"requested_at": string,"results_seen_at": string | null,"results_seen_by": string | null,"status": string,"surgery_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "antenatal_visit_id"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"clinical_info"?: string | null,"completed_at"?: string | null,"consultation_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"encounter_id"?: string | null,"external_contact"?: string | null,"external_origin"?: string | null,"external_prescriber"?: string | null,"facility_id": string,"id"?: string,"order_number": string,"organization_id": string,"patient_id": string,"prescriber_id"?: string | null,"priority"?: string,"request_id"?: string | null,"requested_at"?: string,"results_seen_at"?: string | null,"results_seen_by"?: string | null,"status"?: string,"surgery_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "antenatal_visit_id"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"clinical_info"?: string | null,"completed_at"?: string | null,"consultation_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"encounter_id"?: string | null,"external_contact"?: string | null,"external_origin"?: string | null,"external_prescriber"?: string | null,"facility_id"?: string,"id"?: string,"order_number"?: string,"organization_id"?: string,"patient_id"?: string,"prescriber_id"?: string | null,"priority"?: string,"request_id"?: string | null,"requested_at"?: string,"results_seen_at"?: string | null,"results_seen_by"?: string | null,"status"?: string,"surgery_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "lab_orders_antenatal_visit_fk"
      columns: ["antenatal_visit_id"]
isOneToOne: false
      referencedRelation: "antenatal_visits"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_orders_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_orders_consultation_coherent"
      columns: ["consultation_id","facility_id","organization_id","patient_id"]
isOneToOne: false
      referencedRelation: "consultations"
      referencedColumns: ["id","facility_id","organization_id","patient_id"]
    },{
      foreignKeyName: "lab_orders_encounter_coherent"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "lab_orders_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "lab_orders_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_orders_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "lab_orders_prescriber_id_fkey"
      columns: ["prescriber_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_orders_results_seen_by_fkey"
      columns: ["results_seen_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_orders_surgery_fk"
      columns: ["surgery_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id"]
    }
                  ]
                },"lab_reference_ranges": {
                  Row: {
                    "age_max_days": number | null,"age_min_days": number,"created_at": string,"created_by": string | null,"critical_high": number | null,"critical_low": number | null,"high": number | null,"id": string,"low": number | null,"organization_id": string,"parameter_id": string,"sex": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "age_max_days"?: number | null,"age_min_days"?: number,"created_at"?: string,"created_by"?: string | null,"critical_high"?: number | null,"critical_low"?: number | null,"high"?: number | null,"id"?: string,"low"?: number | null,"organization_id": string,"parameter_id": string,"sex"?: string | null
                  }
                  Update: {
                    "age_max_days"?: number | null,"age_min_days"?: number,"created_at"?: string,"created_by"?: string | null,"critical_high"?: number | null,"critical_low"?: number | null,"high"?: number | null,"id"?: string,"low"?: number | null,"organization_id"?: string,"parameter_id"?: string,"sex"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "lab_reference_ranges_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_reference_ranges_parameter_id_fkey"
      columns: ["parameter_id"]
isOneToOne: false
      referencedRelation: "lab_test_parameters"
      referencedColumns: ["id"]
    }
                  ]
                },"lab_report_handovers": {
                  Row: {
                    "created_at": string,"created_by": string | null,"facility_id": string,"handed_at": string,"handed_by": string,"id": string,"id_checked": boolean,"id_document": string | null,"items": NonNullable<Json>,"lab_order_id": string,"note": string | null,"organization_id": string,"recipient_kind": string,"recipient_name": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id": string,"handed_at"?: string,"handed_by": string,"id"?: string,"id_checked": boolean,"id_document"?: string | null,"items": NonNullable<Json>,"lab_order_id": string,"note"?: string | null,"organization_id": string,"recipient_kind": string,"recipient_name"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"handed_at"?: string,"handed_by"?: string,"id"?: string,"id_checked"?: boolean,"id_document"?: string | null,"items"?: NonNullable<Json>,"lab_order_id"?: string,"note"?: string | null,"organization_id"?: string,"recipient_kind"?: string,"recipient_name"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "lab_report_handovers_handed_by_fkey"
      columns: ["handed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_report_handovers_order"
      columns: ["lab_order_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "lab_orders"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "lab_report_handovers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"lab_result_notes": {
                  Row: {
                    "comment": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"lab_order_item_id": string,"organization_id": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "comment": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"lab_order_item_id": string,"organization_id": string,"version": number
                  }
                  Update: {
                    "comment"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"lab_order_item_id"?: string,"organization_id"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "lab_result_notes_item"
      columns: ["lab_order_item_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "lab_order_items"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "lab_result_notes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"lab_results": {
                  Row: {
                    "created_at": string,"created_by": string | null,"critical_high": number | null,"critical_low": number | null,"entered_at": string,"entered_by": string,"facility_id": string,"flag": string | null,"id": string,"is_abnormal": boolean | null,"lab_order_item_id": string,"organization_id": string,"parameter_id": string,"reference_high": number | null,"reference_low": number | null,"reference_text": string | null,"unit": string | null,"value_numeric": number | null,"value_text": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"critical_high"?: number | null,"critical_low"?: number | null,"entered_at"?: string,"entered_by": string,"facility_id": string,"flag"?: string | null,"id"?: string,"is_abnormal"?: never,"lab_order_item_id": string,"organization_id": string,"parameter_id": string,"reference_high"?: number | null,"reference_low"?: number | null,"reference_text"?: string | null,"unit"?: string | null,"value_numeric"?: number | null,"value_text"?: string | null,"version": number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"critical_high"?: number | null,"critical_low"?: number | null,"entered_at"?: string,"entered_by"?: string,"facility_id"?: string,"flag"?: string | null,"id"?: string,"is_abnormal"?: never,"lab_order_item_id"?: string,"organization_id"?: string,"parameter_id"?: string,"reference_high"?: number | null,"reference_low"?: number | null,"reference_text"?: string | null,"unit"?: string | null,"value_numeric"?: number | null,"value_text"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "lab_results_entered_by_fkey"
      columns: ["entered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_results_item"
      columns: ["lab_order_item_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "lab_order_items"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "lab_results_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_results_parameter_id_fkey"
      columns: ["parameter_id"]
isOneToOne: false
      referencedRelation: "lab_test_parameters"
      referencedColumns: ["id"]
    }
                  ]
                },"lab_samples": {
                  Row: {
                    "collected_at": string,"collected_by": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"lab_order_id": string,"organization_id": string,"reject_reason": string | null,"rejected_at": string | null,"rejected_by": string | null,"sample_number": string,"sample_type": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "collected_at": string,"collected_by": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"lab_order_id": string,"organization_id": string,"reject_reason"?: string | null,"rejected_at"?: string | null,"rejected_by"?: string | null,"sample_number": string,"sample_type": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "collected_at"?: string,"collected_by"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"lab_order_id"?: string,"organization_id"?: string,"reject_reason"?: string | null,"rejected_at"?: string | null,"rejected_by"?: string | null,"sample_number"?: string,"sample_type"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "lab_samples_collected_by_fkey"
      columns: ["collected_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_samples_order"
      columns: ["lab_order_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "lab_orders"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "lab_samples_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_samples_rejected_by_fkey"
      columns: ["rejected_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"lab_test_parameters": {
                  Row: {
                    "choices": (string)[] | null,"code": string,"created_at": string,"created_by": string | null,"decimals": number,"default_choice": string | null,"display_order": number,"id": string,"is_active": boolean,"is_required": boolean,"lab_test_id": string,"loinc_code": string | null,"name": string,"normal_choices": (string)[] | null,"organization_id": string,"plausible_max": number | null,"plausible_min": number | null,"result_type": string,"unit": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "choices"?: (string)[] | null,"code": string,"created_at"?: string,"created_by"?: string | null,"decimals"?: number,"default_choice"?: string | null,"display_order"?: number,"id"?: string,"is_active"?: boolean,"is_required"?: boolean,"lab_test_id": string,"loinc_code"?: string | null,"name": string,"normal_choices"?: (string)[] | null,"organization_id": string,"plausible_max"?: number | null,"plausible_min"?: number | null,"result_type": string,"unit"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "choices"?: (string)[] | null,"code"?: string,"created_at"?: string,"created_by"?: string | null,"decimals"?: number,"default_choice"?: string | null,"display_order"?: number,"id"?: string,"is_active"?: boolean,"is_required"?: boolean,"lab_test_id"?: string,"loinc_code"?: string | null,"name"?: string,"normal_choices"?: (string)[] | null,"organization_id"?: string,"plausible_max"?: number | null,"plausible_min"?: number | null,"result_type"?: string,"unit"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "lab_test_parameters_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lab_test_parameters_test_same_org"
      columns: ["lab_test_id","organization_id"]
isOneToOne: false
      referencedRelation: "lab_tests"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"lab_tests": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"display_order": number,"id": string,"interpretation": string | null,"is_active": boolean,"loinc_code": string | null,"method": string | null,"name": string,"off_with_service": boolean,"organization_id": string,"sample_type": string,"section": string,"service_catalog_id": string,"turnaround_minutes": number | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"display_order"?: number,"id"?: string,"interpretation"?: string | null,"is_active"?: boolean,"loinc_code"?: string | null,"method"?: string | null,"name": string,"off_with_service"?: boolean,"organization_id": string,"sample_type": string,"section": string,"service_catalog_id": string,"turnaround_minutes"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"display_order"?: number,"id"?: string,"interpretation"?: string | null,"is_active"?: boolean,"loinc_code"?: string | null,"method"?: string | null,"name"?: string,"off_with_service"?: boolean,"organization_id"?: string,"sample_type"?: string,"section"?: string,"service_catalog_id"?: string,"turnaround_minutes"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "lab_tests_catalog_same_org"
      columns: ["service_catalog_id","organization_id"]
isOneToOne: false
      referencedRelation: "service_catalog"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "lab_tests_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"leave_balances": {
                  Row: {
                    "as_of": string,"created_at": string,"created_by": string | null,"days": number,"employee_id": string,"facility_id": string,"id": string,"organization_id": string,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "as_of": string,"created_at"?: string,"created_by"?: string | null,"days": number,"employee_id": string,"facility_id": string,"id"?: string,"organization_id": string,"reason": string
                  }
                  Update: {
                    "as_of"?: string,"created_at"?: string,"created_by"?: string | null,"days"?: number,"employee_id"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"reason"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "leave_balances_employee"
      columns: ["employee_id","facility_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "leave_balances_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "leave_balances_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"leave_requests": {
                  Row: {
                    "cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"created_at": string,"created_by": string | null,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"departure_cancelled": string | null,"departure_end": string | null,"employee_id": string,"end_date": string,"facility_id": string,"id": string,"leave_type_id": string,"manager_at": string | null,"manager_by": string | null,"note": string | null,"organization_id": string,"proof_received_on": string | null,"start_date": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"departure_cancelled"?: string | null,"departure_end"?: string | null,"employee_id": string,"end_date": string,"facility_id": string,"id"?: string,"leave_type_id": string,"manager_at"?: string | null,"manager_by"?: string | null,"note"?: string | null,"organization_id": string,"proof_received_on"?: string | null,"start_date": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"departure_cancelled"?: string | null,"departure_end"?: string | null,"employee_id"?: string,"end_date"?: string,"facility_id"?: string,"id"?: string,"leave_type_id"?: string,"manager_at"?: string | null,"manager_by"?: string | null,"note"?: string | null,"organization_id"?: string,"proof_received_on"?: string | null,"start_date"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "leave_requests_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leave_requests_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leave_requests_employee"
      columns: ["employee_id","facility_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "leave_requests_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "leave_requests_manager_by_fkey"
      columns: ["manager_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leave_requests_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leave_requests_type"
      columns: ["leave_type_id","organization_id"]
isOneToOne: false
      referencedRelation: "leave_types"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"leave_types": {
                  Row: {
                    "category": string,"created_at": string,"created_by": string | null,"day_unit": string,"id": string,"is_active": boolean,"max_days": number | null,"name": string,"needs_proof": boolean,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"created_at"?: string,"created_by"?: string | null,"day_unit": string,"id"?: string,"is_active"?: boolean,"max_days"?: number | null,"name": string,"needs_proof"?: boolean,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "category"?: string,"created_at"?: string,"created_by"?: string | null,"day_unit"?: string,"id"?: string,"is_active"?: boolean,"max_days"?: number | null,"name"?: string,"needs_proof"?: boolean,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "leave_types_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"maternity_addenda": {
                  Row: {
                    "author_id": string,"content": string,"created_at": string,"created_by": string | null,"document": string,"document_id": string,"facility_id": string,"id": string,"organization_id": string,"pregnancy_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"content": string,"created_at"?: string,"created_by"?: string | null,"document": string,"document_id": string,"facility_id": string,"id"?: string,"organization_id": string,"pregnancy_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "author_id"?: string,"content"?: string,"created_at"?: string,"created_by"?: string | null,"document"?: string,"document_id"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"pregnancy_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "maternity_addenda_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maternity_addenda_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maternity_addenda_pregnancy"
      columns: ["pregnancy_id","organization_id"]
isOneToOne: false
      referencedRelation: "pregnancies"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"medical_document_prints": {
                  Row: {
                    "document_id": string,"facility_id": string,"id": string,"kind": string,"organization_id": string,"printed_at": string,"printed_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "document_id": string,"facility_id": string,"id"?: string,"kind": string,"organization_id": string,"printed_at"?: string,"printed_by": string
                  }
                  Update: {
                    "document_id"?: string,"facility_id"?: string,"id"?: string,"kind"?: string,"organization_id"?: string,"printed_at"?: string,"printed_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "medical_document_prints_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "medical_documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "medical_document_prints_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "medical_document_prints_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "medical_document_prints_printed_by_fkey"
      columns: ["printed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"medical_documents": {
                  Row: {
                    "admission_id": string | null,"antenatal_visit_id": string | null,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"client_request_id": string,"consultation_id": string | null,"content": NonNullable<Json>,"created_at": string,"created_by": string | null,"delivery_id": string | null,"document_number": string,"encounter_id": string | null,"extends_document_id": string | null,"facility_id": string,"id": string,"kind": string,"organization_id": string,"patient_id": string,"pregnancy_id": string | null,"replaces_id": string | null,"rest_from": string | null,"rest_until": string | null,"signed_at": string,"signed_by": string,"status": string,"surgery_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "admission_id"?: string | null,"antenatal_visit_id"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"client_request_id": string,"consultation_id"?: string | null,"content": NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"delivery_id"?: string | null,"document_number": string,"encounter_id"?: string | null,"extends_document_id"?: string | null,"facility_id": string,"id"?: string,"kind": string,"organization_id": string,"patient_id": string,"pregnancy_id"?: string | null,"replaces_id"?: string | null,"rest_from"?: string | null,"rest_until"?: string | null,"signed_at"?: string,"signed_by": string,"status"?: string,"surgery_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "admission_id"?: string | null,"antenatal_visit_id"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"client_request_id"?: string,"consultation_id"?: string | null,"content"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"delivery_id"?: string | null,"document_number"?: string,"encounter_id"?: string | null,"extends_document_id"?: string | null,"facility_id"?: string,"id"?: string,"kind"?: string,"organization_id"?: string,"patient_id"?: string,"pregnancy_id"?: string | null,"replaces_id"?: string | null,"rest_from"?: string | null,"rest_until"?: string | null,"signed_at"?: string,"signed_by"?: string,"status"?: string,"surgery_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "medical_documents_admission_id_fkey"
      columns: ["admission_id"]
isOneToOne: false
      referencedRelation: "admissions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "medical_documents_antenatal_visit_id_fkey"
      columns: ["antenatal_visit_id"]
isOneToOne: false
      referencedRelation: "antenatal_visits"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "medical_documents_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "medical_documents_consultation_id_fkey"
      columns: ["consultation_id"]
isOneToOne: false
      referencedRelation: "consultations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "medical_documents_delivery_id_fkey"
      columns: ["delivery_id"]
isOneToOne: false
      referencedRelation: "deliveries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "medical_documents_encounter_id_fkey"
      columns: ["encounter_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "medical_documents_extends_document_id_fkey"
      columns: ["extends_document_id"]
isOneToOne: false
      referencedRelation: "medical_documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "medical_documents_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "medical_documents_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "medical_documents_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "medical_documents_pregnancy_id_fkey"
      columns: ["pregnancy_id"]
isOneToOne: false
      referencedRelation: "pregnancies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "medical_documents_replaces_id_fkey"
      columns: ["replaces_id"]
isOneToOne: true
      referencedRelation: "medical_documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "medical_documents_signed_by_fkey"
      columns: ["signed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "medical_documents_surgery_id_fkey"
      columns: ["surgery_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id"]
    }
                  ]
                },"medication_known_names": {
                  Row: {
                    "atc_code": string,"term": string
                  }
                  ComputedFields: never
                  Insert: {
                    "atc_code": string,"term": string
                  }
                  Update: {
                    "atc_code"?: string,"term"?: string
                  }
                  Relationships: [
                    
                  ]
                },"medication_safety_rules": {
                  Row: {
                    "atc_a": (string)[],"atc_b": (string)[] | null,"code": string,"icd": (string)[] | null,"kind": string,"lookback_days": number,"message": string,"range_from": number | null,"range_to": number | null,"severity": string,"source": string | null,"terms": (string)[] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "atc_a": (string)[],"atc_b"?: (string)[] | null,"code": string,"icd"?: (string)[] | null,"kind": string,"lookback_days"?: number,"message": string,"range_from"?: number | null,"range_to"?: number | null,"severity": string,"source"?: string | null,"terms"?: (string)[] | null
                  }
                  Update: {
                    "atc_a"?: (string)[],"atc_b"?: (string)[] | null,"code"?: string,"icd"?: (string)[] | null,"kind"?: string,"lookback_days"?: number,"message"?: string,"range_from"?: number | null,"range_to"?: number | null,"severity"?: string,"source"?: string | null,"terms"?: (string)[] | null
                  }
                  Relationships: [
                    
                  ]
                },"medications": {
                  Row: {
                    "atc_code": string | null,"code": string,"created_at": string,"created_by": string | null,"form": string,"generic_name": string,"id": string,"ingredients": (string)[],"is_active": boolean,"name": string,"organization_id": string,"requires_prescription": boolean,"search_text": string | null,"source": string | null,"strength": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "atc_code"?: string | null,"code": string,"created_at"?: string,"created_by"?: string | null,"form": string,"generic_name": string,"id"?: string,"ingredients"?: (string)[],"is_active"?: boolean,"name": string,"organization_id": string,"requires_prescription"?: boolean,"search_text"?: never,"source"?: string | null,"strength"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "atc_code"?: string | null,"code"?: string,"created_at"?: string,"created_by"?: string | null,"form"?: string,"generic_name"?: string,"id"?: string,"ingredients"?: (string)[],"is_active"?: boolean,"name"?: string,"organization_id"?: string,"requires_prescription"?: boolean,"search_text"?: never,"source"?: string | null,"strength"?: string | null,"updated_at"?: string,"updated_by"?: string | null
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
                },"national_product_imports": {
                  Row: {
                    "added_count": number,"changed_count": number,"extracted_on": string,"id": string,"imported_at": string,"imported_by": string,"organization_id": string,"removed_count": number,"row_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "added_count": number,"changed_count": number,"extracted_on": string,"id"?: string,"imported_at"?: string,"imported_by": string,"organization_id": string,"removed_count": number,"row_count": number
                  }
                  Update: {
                    "added_count"?: number,"changed_count"?: number,"extracted_on"?: string,"id"?: string,"imported_at"?: string,"imported_by"?: string,"organization_id"?: string,"removed_count"?: number,"row_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "national_product_imports_imported_by_fkey"
      columns: ["imported_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "national_product_imports_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"national_products": {
                  Row: {
                    "authorization_number": string,"country": string | null,"created_at": string,"designation": string,"expires_on": string | null,"holder": string | null,"id": string,"inn": string | null,"is_vaccine": boolean,"organization_id": string,"removed_on": string | null,"search_text": string | null,"updated_at": string,"wholesale_price": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "authorization_number": string,"country"?: string | null,"created_at"?: string,"designation": string,"expires_on"?: string | null,"holder"?: string | null,"id"?: string,"inn"?: string | null,"is_vaccine"?: boolean,"organization_id": string,"removed_on"?: string | null,"search_text"?: never,"updated_at"?: string,"wholesale_price"?: number | null
                  }
                  Update: {
                    "authorization_number"?: string,"country"?: string | null,"created_at"?: string,"designation"?: string,"expires_on"?: string | null,"holder"?: string | null,"id"?: string,"inn"?: string | null,"is_vaccine"?: boolean,"organization_id"?: string,"removed_on"?: string | null,"search_text"?: never,"updated_at"?: string,"wholesale_price"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "national_products_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"newborns": {
                  Row: {
                    "apgar_1": number | null,"apgar_10": number | null,"apgar_5": number | null,"birth_order": number,"birth_weight_g": number | null,"born_at": string,"created_at": string,"created_by": string | null,"death_corrected_at": string | null,"death_corrected_by": string | null,"death_correction_reason": string | null,"delivery_id": string,"discharge_at": string | null,"discharge_outcome": string | null,"facility_id": string,"head_circumference_cm": number | null,"id": string,"length_cm": number | null,"notes": string | null,"organization_id": string,"outcome": string,"patient_id": string | null,"presentation": string | null,"resuscitation": boolean,"sex": string,"stillbirth_type": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "apgar_1"?: number | null,"apgar_10"?: number | null,"apgar_5"?: number | null,"birth_order": number,"birth_weight_g"?: number | null,"born_at": string,"created_at"?: string,"created_by"?: string | null,"death_corrected_at"?: string | null,"death_corrected_by"?: string | null,"death_correction_reason"?: string | null,"delivery_id": string,"discharge_at"?: string | null,"discharge_outcome"?: string | null,"facility_id": string,"head_circumference_cm"?: number | null,"id"?: string,"length_cm"?: number | null,"notes"?: string | null,"organization_id": string,"outcome": string,"patient_id"?: string | null,"presentation"?: string | null,"resuscitation"?: boolean,"sex": string,"stillbirth_type"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "apgar_1"?: number | null,"apgar_10"?: number | null,"apgar_5"?: number | null,"birth_order"?: number,"birth_weight_g"?: number | null,"born_at"?: string,"created_at"?: string,"created_by"?: string | null,"death_corrected_at"?: string | null,"death_corrected_by"?: string | null,"death_correction_reason"?: string | null,"delivery_id"?: string,"discharge_at"?: string | null,"discharge_outcome"?: string | null,"facility_id"?: string,"head_circumference_cm"?: number | null,"id"?: string,"length_cm"?: number | null,"notes"?: string | null,"organization_id"?: string,"outcome"?: string,"patient_id"?: string | null,"presentation"?: string | null,"resuscitation"?: boolean,"sex"?: string,"stillbirth_type"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "newborns_death_corrected_by_fkey"
      columns: ["death_corrected_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "newborns_delivery"
      columns: ["delivery_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "deliveries"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "newborns_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "newborns_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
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
                },"nursing_notes": {
                  Row: {
                    "admission_id": string,"author_id": string,"client_request_id": string | null,"content": string,"created_at": string,"created_by": string | null,"error_at": string | null,"error_reason": string | null,"facility_id": string,"id": string,"is_important": boolean,"noted_at": string,"organization_id": string,"request_hash": string | null,"status": string,"topic": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "admission_id": string,"author_id": string,"client_request_id"?: string | null,"content": string,"created_at"?: string,"created_by"?: string | null,"error_at"?: string | null,"error_reason"?: string | null,"facility_id": string,"id"?: string,"is_important"?: boolean,"noted_at": string,"organization_id": string,"request_hash"?: string | null,"status"?: string,"topic"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "admission_id"?: string,"author_id"?: string,"client_request_id"?: string | null,"content"?: string,"created_at"?: string,"created_by"?: string | null,"error_at"?: string | null,"error_reason"?: string | null,"facility_id"?: string,"id"?: string,"is_important"?: boolean,"noted_at"?: string,"organization_id"?: string,"request_hash"?: string | null,"status"?: string,"topic"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "nursing_notes_admission"
      columns: ["admission_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "admissions"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "nursing_notes_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "nursing_notes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"operating_rooms": {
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
      foreignKeyName: "operating_rooms_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "operating_rooms_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"operative_reports": {
                  Row: {
                    "complications": string | null,"created_at": string,"created_by": string | null,"facility_id": string,"findings": string | null,"id": string,"organization_id": string,"postoperative_orders": string | null,"procedure_performed": string | null,"signed_at": string | null,"signed_by": string | null,"specimens": string | null,"status": string,"surgeon_id": string,"surgery_id": string,"technique": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "complications"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"findings"?: string | null,"id"?: string,"organization_id": string,"postoperative_orders"?: string | null,"procedure_performed"?: string | null,"signed_at"?: string | null,"signed_by"?: string | null,"specimens"?: string | null,"status"?: string,"surgeon_id": string,"surgery_id": string,"technique"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "complications"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"findings"?: string | null,"id"?: string,"organization_id"?: string,"postoperative_orders"?: string | null,"procedure_performed"?: string | null,"signed_at"?: string | null,"signed_by"?: string | null,"specimens"?: string | null,"status"?: string,"surgeon_id"?: string,"surgery_id"?: string,"technique"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "operative_reports_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "operative_reports_signed_by_fkey"
      columns: ["signed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "operative_reports_surgeon_id_fkey"
      columns: ["surgeon_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "operative_reports_surgery"
      columns: ["surgery_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id","facility_id","organization_id"]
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
                },"overtime_weeks": {
                  Row: {
                    "created_at": string,"created_by": string | null,"decided_at": string,"decided_by": string,"decision_note": string | null,"employee_id": string,"facility_id": string,"id": string,"minutes_100": number,"minutes_12": number,"minutes_35": number,"minutes_50_day": number,"minutes_50_night": number,"organization_id": string,"status": string,"updated_at": string,"updated_by": string | null,"week_start": string,"worked_minutes": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"decided_at"?: string,"decided_by": string,"decision_note"?: string | null,"employee_id": string,"facility_id": string,"id"?: string,"minutes_100": number,"minutes_12": number,"minutes_35": number,"minutes_50_day": number,"minutes_50_night": number,"organization_id": string,"status": string,"updated_at"?: string,"updated_by"?: string | null,"week_start": string,"worked_minutes": number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"decided_at"?: string,"decided_by"?: string,"decision_note"?: string | null,"employee_id"?: string,"facility_id"?: string,"id"?: string,"minutes_100"?: number,"minutes_12"?: number,"minutes_35"?: number,"minutes_50_day"?: number,"minutes_50_night"?: number,"organization_id"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"week_start"?: string,"worked_minutes"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "overtime_weeks_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "overtime_weeks_employee"
      columns: ["employee_id","facility_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "overtime_weeks_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "overtime_weeks_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"patient_allergies": {
                  Row: {
                    "atc_code": string | null,"category": string,"close_reason": string | null,"closed_at": string | null,"closed_by": string | null,"created_at": string,"created_by": string | null,"id": string,"organization_id": string,"patient_id": string,"reaction": string | null,"recorded_at": string,"recorded_by": string,"severity": string | null,"status": string,"substance": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "atc_code"?: string | null,"category": string,"close_reason"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"patient_id": string,"reaction"?: string | null,"recorded_at"?: string,"recorded_by": string,"severity"?: string | null,"status"?: string,"substance": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "atc_code"?: string | null,"category"?: string,"close_reason"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"patient_id"?: string,"reaction"?: string | null,"recorded_at"?: string,"recorded_by"?: string,"severity"?: string | null,"status"?: string,"substance"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "patient_allergies_closed_by_fkey"
      columns: ["closed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_allergies_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_allergies_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "patient_allergies_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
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
                },"patient_history_items": {
                  Row: {
                    "category": string,"close_reason": string | null,"closed_at": string | null,"closed_by": string | null,"created_at": string,"created_by": string | null,"diagnosis_id": string | null,"id": string,"label": string,"notes": string | null,"onset_year": number | null,"organization_id": string,"patient_id": string,"recorded_at": string,"recorded_by": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"close_reason"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"diagnosis_id"?: string | null,"id"?: string,"label": string,"notes"?: string | null,"onset_year"?: number | null,"organization_id": string,"patient_id": string,"recorded_at"?: string,"recorded_by": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "category"?: string,"close_reason"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"diagnosis_id"?: string | null,"id"?: string,"label"?: string,"notes"?: string | null,"onset_year"?: number | null,"organization_id"?: string,"patient_id"?: string,"recorded_at"?: string,"recorded_by"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "patient_history_items_closed_by_fkey"
      columns: ["closed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_history_items_diagnosis_same_org"
      columns: ["diagnosis_id","organization_id"]
isOneToOne: false
      referencedRelation: "diagnoses"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "patient_history_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_history_items_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "patient_history_items_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"patient_insurance_rates": {
                  Row: {
                    "category": string,"coverage_rate": number,"created_at": string,"created_by": string | null,"organization_id": string,"patient_insurance_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"coverage_rate": number,"created_at"?: string,"created_by"?: string | null,"organization_id": string,"patient_insurance_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "category"?: string,"coverage_rate"?: number,"created_at"?: string,"created_by"?: string | null,"organization_id"?: string,"patient_insurance_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "patient_insurance_rates_card_same_org"
      columns: ["patient_insurance_id","organization_id"]
isOneToOne: false
      referencedRelation: "patient_insurances"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"patient_insurances": {
                  Row: {
                    "cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"card_number": string,"created_at": string,"created_by": string | null,"id": string,"insurer_id": string,"organization_id": string,"patient_id": string,"policy_number": string | null,"replaced_at": string | null,"replaced_by": string | null,"replaces_id": string | null,"status": string,"subscriber_name": string | null,"updated_at": string,"updated_by": string | null,"valid_from": string,"valid_to": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"card_number": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"insurer_id": string,"organization_id": string,"patient_id": string,"policy_number"?: string | null,"replaced_at"?: string | null,"replaced_by"?: string | null,"replaces_id"?: string | null,"status"?: string,"subscriber_name"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"valid_from": string,"valid_to": string
                  }
                  Update: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"card_number"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"insurer_id"?: string,"organization_id"?: string,"patient_id"?: string,"policy_number"?: string | null,"replaced_at"?: string | null,"replaced_by"?: string | null,"replaces_id"?: string | null,"status"?: string,"subscriber_name"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"valid_from"?: string,"valid_to"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "patient_insurances_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_insurances_insurer_same_org"
      columns: ["insurer_id","organization_id"]
isOneToOne: false
      referencedRelation: "insurers"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "patient_insurances_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_insurances_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "patient_insurances_replaced_by_fkey"
      columns: ["replaced_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_insurances_replaces_same_org"
      columns: ["replaces_id","organization_id"]
isOneToOne: false
      referencedRelation: "patient_insurances"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"patient_medical_summaries": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string | null,"no_current_treatments_at": string | null,"no_current_treatments_by": string | null,"no_known_allergies_at": string | null,"no_known_allergies_by": string | null,"no_known_history_at": string | null,"no_known_history_by": string | null,"organization_id": string,"patient_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: never,"no_current_treatments_at"?: string | null,"no_current_treatments_by"?: string | null,"no_known_allergies_at"?: string | null,"no_known_allergies_by"?: string | null,"no_known_history_at"?: string | null,"no_known_history_by"?: string | null,"organization_id": string,"patient_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: never,"no_current_treatments_at"?: string | null,"no_current_treatments_by"?: string | null,"no_known_allergies_at"?: string | null,"no_known_allergies_by"?: string | null,"no_known_history_at"?: string | null,"no_known_history_by"?: string | null,"organization_id"?: string,"patient_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "patient_medical_summaries_no_current_treatments_by_fkey"
      columns: ["no_current_treatments_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_medical_summaries_no_known_allergies_by_fkey"
      columns: ["no_known_allergies_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_medical_summaries_no_known_history_by_fkey"
      columns: ["no_known_history_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_medical_summaries_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_medical_summaries_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"patient_record_exports": {
                  Row: {
                    "exported_at": string,"exported_by": string,"format": string,"id": string,"organization_id": string,"patient_id": string,"reason": string,"recipient": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "exported_at"?: string,"exported_by": string,"format": string,"id"?: string,"organization_id": string,"patient_id": string,"reason": string,"recipient"?: string | null
                  }
                  Update: {
                    "exported_at"?: string,"exported_by"?: string,"format"?: string,"id"?: string,"organization_id"?: string,"patient_id"?: string,"reason"?: string,"recipient"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "patient_record_exports_exported_by_fkey"
      columns: ["exported_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_record_exports_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_record_exports_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"patient_reminder_consents": {
                  Row: {
                    "accepts": boolean,"created_at": string,"created_by": string | null,"id": string,"organization_id": string,"patient_id": string,"phone": string | null,"source": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepts": boolean,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"patient_id": string,"phone"?: string | null,"source"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "accepts"?: boolean,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"patient_id"?: string,"phone"?: string | null,"source"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "patient_reminder_consents_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_reminder_consents_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"patient_treatments": {
                  Row: {
                    "close_reason": string | null,"closed_at": string | null,"closed_by": string | null,"created_at": string,"created_by": string | null,"ended_on": string | null,"free_text": string | null,"id": string,"medication_id": string | null,"organization_id": string,"patient_id": string,"posology": string | null,"reason": string | null,"recorded_at": string,"recorded_by": string,"started_on": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "close_reason"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"ended_on"?: string | null,"free_text"?: string | null,"id"?: string,"medication_id"?: string | null,"organization_id": string,"patient_id": string,"posology"?: string | null,"reason"?: string | null,"recorded_at"?: string,"recorded_by": string,"started_on"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "close_reason"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"ended_on"?: string | null,"free_text"?: string | null,"id"?: string,"medication_id"?: string | null,"organization_id"?: string,"patient_id"?: string,"posology"?: string | null,"reason"?: string | null,"recorded_at"?: string,"recorded_by"?: string,"started_on"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "patient_treatments_closed_by_fkey"
      columns: ["closed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_treatments_medication_same_org"
      columns: ["medication_id","organization_id"]
isOneToOne: false
      referencedRelation: "medications"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "patient_treatments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "patient_treatments_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "patient_treatments_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"patients": {
                  Row: {
                    "address": string | null,"birth_date": string,"birth_date_is_estimated": boolean,"birth_place": string | null,"blood_group": string | null,"created_at": string,"created_by": string | null,"email": string | null,"facility_id": string,"first_name": string,"gender": string,"id": string,"insurance_type": string,"last_name": string,"marital_status": string | null,"middle_name": string | null,"national_id": string | null,"nationality": string | null,"occupation": string | null,"organization_id": string,"patient_number": string,"phone": string | null,"photo_path": string | null,"search_text": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"birth_date": string,"birth_date_is_estimated"?: boolean,"birth_place"?: string | null,"blood_group"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"facility_id": string,"first_name": string,"gender": string,"id"?: string,"insurance_type"?: string,"last_name": string,"marital_status"?: string | null,"middle_name"?: string | null,"national_id"?: string | null,"nationality"?: string | null,"occupation"?: string | null,"organization_id": string,"patient_number": string,"phone"?: string | null,"photo_path"?: string | null,"search_text"?: never,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"birth_date"?: string,"birth_date_is_estimated"?: boolean,"birth_place"?: string | null,"blood_group"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"facility_id"?: string,"first_name"?: string,"gender"?: string,"id"?: string,"insurance_type"?: string,"last_name"?: string,"marital_status"?: string | null,"middle_name"?: string | null,"national_id"?: string | null,"nationality"?: string | null,"occupation"?: string | null,"organization_id"?: string,"patient_number"?: string,"phone"?: string | null,"photo_path"?: string | null,"search_text"?: never,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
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
                },"payment_deferrals": {
                  Row: {
                    "cancelled_at": string | null,"cancelled_by": string | null,"created_at": string,"created_by": string | null,"deferred_at": string,"deferred_by": string,"encounter_id": string | null,"facility_id": string,"id": string,"imaging_order_id": string | null,"lab_order_id": string | null,"organization_id": string,"patient_id": string,"pharmacy_request_id": string | null,"source_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"deferred_at"?: string,"deferred_by": string,"encounter_id"?: string | null,"facility_id": string,"id"?: string,"imaging_order_id"?: string | null,"lab_order_id"?: string | null,"organization_id": string,"patient_id": string,"pharmacy_request_id"?: string | null,"source_id"?: never,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"deferred_at"?: string,"deferred_by"?: string,"encounter_id"?: string | null,"facility_id"?: string,"id"?: string,"imaging_order_id"?: string | null,"lab_order_id"?: string | null,"organization_id"?: string,"patient_id"?: string,"pharmacy_request_id"?: string | null,"source_id"?: never,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_deferrals_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_deferrals_deferred_by_fkey"
      columns: ["deferred_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_deferrals_encounter"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "payment_deferrals_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "payment_deferrals_imaging"
      columns: ["imaging_order_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "imaging_orders"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "payment_deferrals_lab"
      columns: ["lab_order_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "lab_orders"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "payment_deferrals_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_deferrals_patient"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "payment_deferrals_supplies"
      columns: ["pharmacy_request_id","facility_id"]
isOneToOne: false
      referencedRelation: "pharmacy_requests"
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
                    "advance_delivery_id": string | null,"amount": number,"amount_received": number | null,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"cash_session_id": string,"change_given": number | null,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"organization_id": string,"paid_at": string,"patient_id": string,"payment_method_id": string,"payment_number": string,"received_by": string,"reference": string | null,"request_id": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "advance_delivery_id"?: string | null,"amount": number,"amount_received"?: number | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"cash_session_id": string,"change_given"?: never,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"paid_at"?: string,"patient_id": string,"payment_method_id": string,"payment_number": string,"received_by": string,"reference"?: string | null,"request_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "advance_delivery_id"?: string | null,"amount"?: number,"amount_received"?: number | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"cash_session_id"?: string,"change_given"?: never,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"paid_at"?: string,"patient_id"?: string,"payment_method_id"?: string,"payment_number"?: string,"received_by"?: string,"reference"?: string | null,"request_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_advance_delivery"
      columns: ["advance_delivery_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "deliveries"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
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
                },"payroll_employer": {
                  Row: {
                    "cnss_number": string,"created_at": string,"created_by": string | null,"id": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cnss_number": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "cnss_number"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payroll_employer_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"payroll_inputs": {
                  Row: {
                    "amount": number,"created_at": string,"created_by": string | null,"employee_id": string,"facility_id": string,"id": string,"kind": string,"label": string,"organization_id": string,"removed_at": string | null,"run_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"created_by"?: string | null,"employee_id": string,"facility_id": string,"id"?: string,"kind": string,"label": string,"organization_id": string,"removed_at"?: string | null,"run_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"created_by"?: string | null,"employee_id"?: string,"facility_id"?: string,"id"?: string,"kind"?: string,"label"?: string,"organization_id"?: string,"removed_at"?: string | null,"run_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payroll_inputs_employee"
      columns: ["employee_id","facility_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "payroll_inputs_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "payroll_inputs_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payroll_inputs_run"
      columns: ["run_id","facility_id"]
isOneToOne: false
      referencedRelation: "payroll_runs"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"payroll_rates": {
                  Row: {
                    "cnss_accident": number | null,"cnss_employee": number,"cnss_employer": number,"cnss_family": number,"created_at": string,"created_by": string | null,"effective_month": string,"id": string,"its_brackets": NonNullable<Json>,"organization_id": string,"tv_fee_above": number,"tv_fee_june": number,"tv_fee_march": number,"updated_at": string,"updated_by": string | null,"vps": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cnss_accident"?: number | null,"cnss_employee": number,"cnss_employer": number,"cnss_family": number,"created_at"?: string,"created_by"?: string | null,"effective_month": string,"id"?: string,"its_brackets": NonNullable<Json>,"organization_id": string,"tv_fee_above": number,"tv_fee_june": number,"tv_fee_march": number,"updated_at"?: string,"updated_by"?: string | null,"vps": number
                  }
                  Update: {
                    "cnss_accident"?: number | null,"cnss_employee"?: number,"cnss_employer"?: number,"cnss_family"?: number,"created_at"?: string,"created_by"?: string | null,"effective_month"?: string,"id"?: string,"its_brackets"?: NonNullable<Json>,"organization_id"?: string,"tv_fee_above"?: number,"tv_fee_june"?: number,"tv_fee_march"?: number,"updated_at"?: string,"updated_by"?: string | null,"vps"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "payroll_rates_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"payroll_runs": {
                  Row: {
                    "calculated_at": string | null,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"month": string,"organization_id": string,"prepared_by": (string)[],"return_note": string | null,"status": string,"submitted_at": string | null,"submitted_by": string | null,"updated_at": string,"updated_by": string | null,"validated_at": string | null,"validated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "calculated_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"month": string,"organization_id": string,"prepared_by"?: (string)[],"return_note"?: string | null,"status"?: string,"submitted_at"?: string | null,"submitted_by"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"validated_at"?: string | null,"validated_by"?: string | null
                  }
                  Update: {
                    "calculated_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"month"?: string,"organization_id"?: string,"prepared_by"?: (string)[],"return_note"?: string | null,"status"?: string,"submitted_at"?: string | null,"submitted_by"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"validated_at"?: string | null,"validated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payroll_runs_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "payroll_runs_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payroll_runs_submitted_by_fkey"
      columns: ["submitted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payroll_runs_validated_by_fkey"
      columns: ["validated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"payslips": {
                  Row: {
                    "created_at": string,"created_by": string | null,"data": NonNullable<Json>,"employee_id": string,"employer_cost": number,"facility_id": string,"gross": number,"id": string,"issues": NonNullable<Json>,"month": string,"net": number,"organization_id": string,"payslip_number": string | null,"run_id": string,"updated_at": string,"updated_by": string | null,"validated_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"data": NonNullable<Json>,"employee_id": string,"employer_cost"?: never,"facility_id": string,"gross"?: never,"id"?: string,"issues"?: NonNullable<Json>,"month": string,"net"?: never,"organization_id": string,"payslip_number"?: string | null,"run_id": string,"updated_at"?: string,"updated_by"?: string | null,"validated_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"data"?: NonNullable<Json>,"employee_id"?: string,"employer_cost"?: never,"facility_id"?: string,"gross"?: never,"id"?: string,"issues"?: NonNullable<Json>,"month"?: string,"net"?: never,"organization_id"?: string,"payslip_number"?: string | null,"run_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"validated_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payslips_employee"
      columns: ["employee_id","facility_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "payslips_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "payslips_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payslips_run"
      columns: ["run_id","facility_id"]
isOneToOne: false
      referencedRelation: "payroll_runs"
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
                },"pharmacy_administrations": {
                  Row: {
                    "administered_at": string,"administered_by": string,"batch_id": string,"client_request_id": string | null,"created_at": string,"created_by": string | null,"delivery_id": string | null,"encounter_id": string | null,"error_at": string | null,"error_by": string | null,"error_reason": string | null,"facility_id": string,"id": string,"note": string | null,"organization_id": string,"patient_id": string,"product_id": string,"quantity": number,"request_item_id": string,"status": string,"surgery_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "administered_at": string,"administered_by": string,"batch_id": string,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery_id"?: string | null,"encounter_id"?: string | null,"error_at"?: string | null,"error_by"?: string | null,"error_reason"?: string | null,"facility_id": string,"id"?: string,"note"?: string | null,"organization_id": string,"patient_id": string,"product_id": string,"quantity": number,"request_item_id": string,"status"?: string,"surgery_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "administered_at"?: string,"administered_by"?: string,"batch_id"?: string,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery_id"?: string | null,"encounter_id"?: string | null,"error_at"?: string | null,"error_by"?: string | null,"error_reason"?: string | null,"facility_id"?: string,"id"?: string,"note"?: string | null,"organization_id"?: string,"patient_id"?: string,"product_id"?: string,"quantity"?: number,"request_item_id"?: string,"status"?: string,"surgery_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_administrations_administered_by_fkey"
      columns: ["administered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_administrations_batch"
      columns: ["batch_id","facility_id","product_id"]
isOneToOne: false
      referencedRelation: "pharmacy_batches"
      referencedColumns: ["id","facility_id","product_id"]
    },{
      foreignKeyName: "pharmacy_administrations_delivery_id_fkey"
      columns: ["delivery_id"]
isOneToOne: false
      referencedRelation: "deliveries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_administrations_encounter"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "pharmacy_administrations_error_by_fkey"
      columns: ["error_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_administrations_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_administrations_item"
      columns: ["request_item_id","product_id"]
isOneToOne: false
      referencedRelation: "pharmacy_request_items"
      referencedColumns: ["id","product_id"]
    },{
      foreignKeyName: "pharmacy_administrations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_administrations_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_administrations_product"
      columns: ["product_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_products"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_administrations_surgery_id_fkey"
      columns: ["surgery_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id"]
    }
                  ]
                },"pharmacy_batches": {
                  Row: {
                    "batch_number": string,"correction_reason": string | null,"created_at": string,"created_by": string | null,"expiry_date": string,"facility_id": string,"id": string,"manufactured_on": string | null,"organization_id": string,"product_id": string,"quantity_available": number,"quantity_received": number,"receipt_id": string,"status": string,"status_changed_at": string | null,"status_changed_by": string | null,"status_reason": string | null,"supplier_id": string,"unit_cost": number | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_number": string,"correction_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"expiry_date": string,"facility_id": string,"id"?: string,"manufactured_on"?: string | null,"organization_id": string,"product_id": string,"quantity_available"?: number,"quantity_received"?: number,"receipt_id": string,"status"?: string,"status_changed_at"?: string | null,"status_changed_by"?: string | null,"status_reason"?: string | null,"supplier_id": string,"unit_cost"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "batch_number"?: string,"correction_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"expiry_date"?: string,"facility_id"?: string,"id"?: string,"manufactured_on"?: string | null,"organization_id"?: string,"product_id"?: string,"quantity_available"?: number,"quantity_received"?: number,"receipt_id"?: string,"status"?: string,"status_changed_at"?: string | null,"status_changed_by"?: string | null,"status_reason"?: string | null,"supplier_id"?: string,"unit_cost"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_batches_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_batches_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_batches_product_same_org"
      columns: ["product_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_products"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_batches_receipt"
      columns: ["receipt_id","facility_id"]
isOneToOne: false
      referencedRelation: "pharmacy_receipts"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "pharmacy_batches_status_changed_by_fkey"
      columns: ["status_changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_batches_supplier_same_org"
      columns: ["supplier_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_suppliers"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"pharmacy_handovers": {
                  Row: {
                    "client_request_id": string | null,"created_at": string,"created_by": string | null,"facility_id": string,"handed_at": string,"handed_by": string,"handover_number": string,"id": string,"organization_id": string,"received_by": string,"request_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"handed_at"?: string,"handed_by": string,"handover_number": string,"id"?: string,"organization_id": string,"received_by": string,"request_id": string
                  }
                  Update: {
                    "client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"handed_at"?: string,"handed_by"?: string,"handover_number"?: string,"id"?: string,"organization_id"?: string,"received_by"?: string,"request_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_handovers_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_handovers_handed_by_fkey"
      columns: ["handed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_handovers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_handovers_received_by_fkey"
      columns: ["received_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_handovers_request"
      columns: ["request_id","facility_id"]
isOneToOne: false
      referencedRelation: "pharmacy_requests"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"pharmacy_inventories": {
                  Row: {
                    "approval_note": string | null,"approved_at": string | null,"approved_by": string | null,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"counted_on": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"inventory_number": string,"note": string | null,"organization_id": string,"participant_ids": (string)[],"request_id": string | null,"return_note": string | null,"returned_at": string | null,"returned_by": string | null,"scope": string,"started_at": string,"started_by": string,"status": string,"submitted_at": string | null,"submitted_by": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_note"?: string | null,"approved_at"?: string | null,"approved_by"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"counted_on": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"inventory_number": string,"note"?: string | null,"organization_id": string,"participant_ids"?: (string)[],"request_id"?: string | null,"return_note"?: string | null,"returned_at"?: string | null,"returned_by"?: string | null,"scope": string,"started_at"?: string,"started_by": string,"status"?: string,"submitted_at"?: string | null,"submitted_by"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "approval_note"?: string | null,"approved_at"?: string | null,"approved_by"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"counted_on"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"inventory_number"?: string,"note"?: string | null,"organization_id"?: string,"participant_ids"?: (string)[],"request_id"?: string | null,"return_note"?: string | null,"returned_at"?: string | null,"returned_by"?: string | null,"scope"?: string,"started_at"?: string,"started_by"?: string,"status"?: string,"submitted_at"?: string | null,"submitted_by"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_inventories_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_inventories_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_inventories_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_inventories_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_inventories_returned_by_fkey"
      columns: ["returned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_inventories_started_by_fkey"
      columns: ["started_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_inventories_submitted_by_fkey"
      columns: ["submitted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"pharmacy_inventory_lines": {
                  Row: {
                    "batch_id": string,"counted_at": string | null,"counted_by": string | null,"counted_quantity": number | null,"created_at": string,"created_by": string | null,"difference": number | null,"difference_value": number | null,"facility_id": string,"id": string,"inventory_id": string,"organization_id": string,"product_id": string,"reason": string | null,"theoretical_quantity": number | null,"unit_cost": number | null,"updated_at": string,"updated_by": string | null,"variance_category": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id": string,"counted_at"?: string | null,"counted_by"?: string | null,"counted_quantity"?: number | null,"created_at"?: string,"created_by"?: string | null,"difference"?: never,"difference_value"?: never,"facility_id": string,"id"?: string,"inventory_id": string,"organization_id": string,"product_id": string,"reason"?: string | null,"theoretical_quantity"?: number | null,"unit_cost"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"variance_category"?: string | null
                  }
                  Update: {
                    "batch_id"?: string,"counted_at"?: string | null,"counted_by"?: string | null,"counted_quantity"?: number | null,"created_at"?: string,"created_by"?: string | null,"difference"?: never,"difference_value"?: never,"facility_id"?: string,"id"?: string,"inventory_id"?: string,"organization_id"?: string,"product_id"?: string,"reason"?: string | null,"theoretical_quantity"?: number | null,"unit_cost"?: number | null,"updated_at"?: string,"updated_by"?: string | null,"variance_category"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_inventory_lines_batch"
      columns: ["batch_id","facility_id","product_id"]
isOneToOne: false
      referencedRelation: "pharmacy_batches"
      referencedColumns: ["id","facility_id","product_id"]
    },{
      foreignKeyName: "pharmacy_inventory_lines_counted_by_fkey"
      columns: ["counted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_inventory_lines_inventory"
      columns: ["inventory_id","facility_id"]
isOneToOne: false
      referencedRelation: "pharmacy_inventories"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "pharmacy_inventory_lines_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"pharmacy_products": {
                  Row: {
                    "brand_name": string | null,"category": string,"code": string,"created_at": string,"created_by": string | null,"dispensing_unit": string,"form": string | null,"id": string,"inn": string | null,"maximum_stock": number | null,"medication_id": string | null,"minimum_stock": number,"name": string,"national_product_id": string | null,"organization_id": string,"purchase_unit": string | null,"requires_prescription": boolean,"service_catalog_id": string | null,"status": string,"status_reason": string | null,"storage_conditions": string | null,"strength": string | null,"units_per_purchase_unit": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "brand_name"?: string | null,"category": string,"code": string,"created_at"?: string,"created_by"?: string | null,"dispensing_unit": string,"form"?: string | null,"id"?: string,"inn"?: string | null,"maximum_stock"?: number | null,"medication_id"?: string | null,"minimum_stock"?: number,"name": string,"national_product_id"?: string | null,"organization_id": string,"purchase_unit"?: string | null,"requires_prescription"?: boolean,"service_catalog_id"?: string | null,"status"?: string,"status_reason"?: string | null,"storage_conditions"?: string | null,"strength"?: string | null,"units_per_purchase_unit"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "brand_name"?: string | null,"category"?: string,"code"?: string,"created_at"?: string,"created_by"?: string | null,"dispensing_unit"?: string,"form"?: string | null,"id"?: string,"inn"?: string | null,"maximum_stock"?: number | null,"medication_id"?: string | null,"minimum_stock"?: number,"name"?: string,"national_product_id"?: string | null,"organization_id"?: string,"purchase_unit"?: string | null,"requires_prescription"?: boolean,"service_catalog_id"?: string | null,"status"?: string,"status_reason"?: string | null,"storage_conditions"?: string | null,"strength"?: string | null,"units_per_purchase_unit"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_products_medication_same_org"
      columns: ["medication_id","organization_id"]
isOneToOne: false
      referencedRelation: "medications"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_products_national_product"
      columns: ["national_product_id","organization_id"]
isOneToOne: false
      referencedRelation: "national_products"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_products_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_products_service_catalog"
      columns: ["service_catalog_id","organization_id"]
isOneToOne: false
      referencedRelation: "service_catalog"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"pharmacy_receipts": {
                  Row: {
                    "cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"created_at": string,"created_by": string | null,"delivery_note_number": string | null,"facility_id": string,"id": string,"invoice_number": string | null,"notes": string | null,"order_reference": string | null,"organization_id": string,"receipt_number": string,"received_by": string,"received_on": string,"request_id": string | null,"store_handover_id": string | null,"supplier_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery_note_number"?: string | null,"facility_id": string,"id"?: string,"invoice_number"?: string | null,"notes"?: string | null,"order_reference"?: string | null,"organization_id": string,"receipt_number": string,"received_by": string,"received_on": string,"request_id"?: string | null,"store_handover_id"?: string | null,"supplier_id": string
                  }
                  Update: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery_note_number"?: string | null,"facility_id"?: string,"id"?: string,"invoice_number"?: string | null,"notes"?: string | null,"order_reference"?: string | null,"organization_id"?: string,"receipt_number"?: string,"received_by"?: string,"received_on"?: string,"request_id"?: string | null,"store_handover_id"?: string | null,"supplier_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_receipts_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_receipts_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_receipts_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_receipts_received_by_fkey"
      columns: ["received_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_receipts_store_handover"
      columns: ["store_handover_id","facility_id"]
isOneToOne: false
      referencedRelation: "store_handovers"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "pharmacy_receipts_supplier_same_org"
      columns: ["supplier_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_suppliers"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"pharmacy_request_items": {
                  Row: {
                    "created_at": string,"created_by": string | null,"decision": string,"decision_note": string | null,"id": string,"line_no": number,"note": string | null,"organization_id": string,"product_id": string,"quantity_authorized": number | null,"quantity_requested": number,"quantity_served": number,"request_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"decision"?: string,"decision_note"?: string | null,"id"?: string,"line_no": number,"note"?: string | null,"organization_id": string,"product_id": string,"quantity_authorized"?: number | null,"quantity_requested": number,"quantity_served"?: number,"request_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"decision"?: string,"decision_note"?: string | null,"id"?: string,"line_no"?: number,"note"?: string | null,"organization_id"?: string,"product_id"?: string,"quantity_authorized"?: number | null,"quantity_requested"?: number,"quantity_served"?: number,"request_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_request_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_request_items_product_same_org"
      columns: ["product_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_products"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_request_items_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "pharmacy_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"pharmacy_requests": {
                  Row: {
                    "care_id": string | null,"close_reason": string | null,"closed_at": string | null,"closed_by": string | null,"created_at": string,"created_by": string | null,"delivery_id": string | null,"encounter_id": string | null,"facility_id": string,"id": string,"organization_id": string,"patient_id": string | null,"priority": string,"reason": string,"request_id": string | null,"request_number": string,"requested_at": string,"requested_by": string,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"service_id": string,"status": string,"surgery_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "care_id"?: string | null,"close_reason"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery_id"?: string | null,"encounter_id"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"patient_id"?: string | null,"priority"?: string,"reason": string,"request_id"?: string | null,"request_number": string,"requested_at"?: string,"requested_by": string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"service_id": string,"status"?: string,"surgery_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "care_id"?: string | null,"close_reason"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery_id"?: string | null,"encounter_id"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"patient_id"?: string | null,"priority"?: string,"reason"?: string,"request_id"?: string | null,"request_number"?: string,"requested_at"?: string,"requested_by"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"service_id"?: string,"status"?: string,"surgery_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_requests_care"
      columns: ["care_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "consultation_cares"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "pharmacy_requests_closed_by_fkey"
      columns: ["closed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_requests_delivery_id_fkey"
      columns: ["delivery_id"]
isOneToOne: false
      referencedRelation: "deliveries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_requests_encounter"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "pharmacy_requests_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_requests_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_requests_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_requests_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_requests_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_requests_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_requests_surgery_id_fkey"
      columns: ["surgery_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id"]
    }
                  ]
                },"pharmacy_responsibles": {
                  Row: {
                    "created_at": string,"created_by": string | null,"designated_by": string,"end_reason": string | null,"ends_on": string | null,"facility_id": string,"id": string,"license_number": string,"notes": string | null,"organization_id": string,"pharmacist_id": string,"qualification": string | null,"starts_on": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"designated_by": string,"end_reason"?: string | null,"ends_on"?: string | null,"facility_id": string,"id"?: string,"license_number": string,"notes"?: string | null,"organization_id": string,"pharmacist_id": string,"qualification"?: string | null,"starts_on": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"designated_by"?: string,"end_reason"?: string | null,"ends_on"?: string | null,"facility_id"?: string,"id"?: string,"license_number"?: string,"notes"?: string | null,"organization_id"?: string,"pharmacist_id"?: string,"qualification"?: string | null,"starts_on"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_responsibles_designated_by_fkey"
      columns: ["designated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_responsibles_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_responsibles_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_responsibles_pharmacist_id_fkey"
      columns: ["pharmacist_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"pharmacy_returns": {
                  Row: {
                    "batch_id": string,"client_request_id": string | null,"created_at": string,"created_by": string | null,"decision": string,"facility_id": string,"id": string,"organization_id": string,"product_id": string,"quantity": number,"reason": string | null,"received_by": string,"request_item_id": string,"return_number": string,"returned_at": string,"returned_by": string,"storage_confirmed": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id": string,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"decision": string,"facility_id": string,"id"?: string,"organization_id": string,"product_id": string,"quantity": number,"reason"?: string | null,"received_by": string,"request_item_id": string,"return_number": string,"returned_at"?: string,"returned_by": string,"storage_confirmed"?: boolean
                  }
                  Update: {
                    "batch_id"?: string,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"decision"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"product_id"?: string,"quantity"?: number,"reason"?: string | null,"received_by"?: string,"request_item_id"?: string,"return_number"?: string,"returned_at"?: string,"returned_by"?: string,"storage_confirmed"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_returns_batch"
      columns: ["batch_id","facility_id","product_id"]
isOneToOne: false
      referencedRelation: "pharmacy_batches"
      referencedColumns: ["id","facility_id","product_id"]
    },{
      foreignKeyName: "pharmacy_returns_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_returns_item"
      columns: ["request_item_id","product_id"]
isOneToOne: false
      referencedRelation: "pharmacy_request_items"
      referencedColumns: ["id","product_id"]
    },{
      foreignKeyName: "pharmacy_returns_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_returns_received_by_fkey"
      columns: ["received_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_returns_returned_by_fkey"
      columns: ["returned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"pharmacy_settings": {
                  Row: {
                    "expiry_alert_days": number,"id": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "expiry_alert_days"?: number,"id"?: string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "expiry_alert_days"?: number,"id"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_settings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"pharmacy_stock_movements": {
                  Row: {
                    "batch_id": string,"created_at": string,"created_by": string | null,"document_reference": string | null,"facility_id": string,"handover_id": string | null,"id": string,"inventory_line_id": string | null,"movement_type": string,"occurred_on": string | null,"organization_id": string,"performed_at": string,"performed_by": string,"product_id": string,"quantity": number,"reason": string | null,"receipt_id": string | null,"request_id": string | null,"request_item_id": string | null,"return_id": string | null,"unit_cost": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id": string,"created_at"?: string,"created_by"?: string | null,"document_reference"?: string | null,"facility_id": string,"handover_id"?: string | null,"id"?: string,"inventory_line_id"?: string | null,"movement_type": string,"occurred_on"?: string | null,"organization_id": string,"performed_at"?: string,"performed_by": string,"product_id": string,"quantity": number,"reason"?: string | null,"receipt_id"?: string | null,"request_id"?: string | null,"request_item_id"?: string | null,"return_id"?: string | null,"unit_cost"?: number | null
                  }
                  Update: {
                    "batch_id"?: string,"created_at"?: string,"created_by"?: string | null,"document_reference"?: string | null,"facility_id"?: string,"handover_id"?: string | null,"id"?: string,"inventory_line_id"?: string | null,"movement_type"?: string,"occurred_on"?: string | null,"organization_id"?: string,"performed_at"?: string,"performed_by"?: string,"product_id"?: string,"quantity"?: number,"reason"?: string | null,"receipt_id"?: string | null,"request_id"?: string | null,"request_item_id"?: string | null,"return_id"?: string | null,"unit_cost"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_stock_movements_batch"
      columns: ["batch_id","facility_id","product_id"]
isOneToOne: false
      referencedRelation: "pharmacy_batches"
      referencedColumns: ["id","facility_id","product_id"]
    },{
      foreignKeyName: "pharmacy_stock_movements_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pharmacy_stock_movements_handover"
      columns: ["handover_id","facility_id"]
isOneToOne: false
      referencedRelation: "pharmacy_handovers"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "pharmacy_stock_movements_inventory_line_id_fkey"
      columns: ["inventory_line_id"]
isOneToOne: false
      referencedRelation: "pharmacy_inventory_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_stock_movements_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_stock_movements_performed_by_fkey"
      columns: ["performed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_stock_movements_receipt"
      columns: ["receipt_id","facility_id"]
isOneToOne: false
      referencedRelation: "pharmacy_receipts"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "pharmacy_stock_movements_request_item"
      columns: ["request_item_id","product_id"]
isOneToOne: false
      referencedRelation: "pharmacy_request_items"
      referencedColumns: ["id","product_id"]
    },{
      foreignKeyName: "pharmacy_stock_movements_return"
      columns: ["return_id","facility_id"]
isOneToOne: false
      referencedRelation: "pharmacy_returns"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"pharmacy_suppliers": {
                  Row: {
                    "address": string | null,"approved_at": string | null,"approved_by": string | null,"authorization_expires_on": string | null,"authorization_reference": string | null,"contact_name": string | null,"contact_phone": string | null,"created_at": string,"created_by": string | null,"email": string | null,"first_approved_at": string | null,"first_approved_by": string | null,"id": string,"name": string,"notes": string | null,"organization_id": string,"payment_days": number | null,"phone": string | null,"status": string,"status_reason": string | null,"supplier_type": string,"supplies_health_products": boolean,"tax_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"approved_at"?: string | null,"approved_by"?: string | null,"authorization_expires_on"?: string | null,"authorization_reference"?: string | null,"contact_name"?: string | null,"contact_phone"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"first_approved_at"?: string | null,"first_approved_by"?: string | null,"id"?: string,"name": string,"notes"?: string | null,"organization_id": string,"payment_days"?: number | null,"phone"?: string | null,"status"?: string,"status_reason"?: string | null,"supplier_type": string,"supplies_health_products"?: boolean,"tax_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"approved_at"?: string | null,"approved_by"?: string | null,"authorization_expires_on"?: string | null,"authorization_reference"?: string | null,"contact_name"?: string | null,"contact_phone"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"first_approved_at"?: string | null,"first_approved_by"?: string | null,"id"?: string,"name"?: string,"notes"?: string | null,"organization_id"?: string,"payment_days"?: number | null,"phone"?: string | null,"status"?: string,"status_reason"?: string | null,"supplier_type"?: string,"supplies_health_products"?: boolean,"tax_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pharmacy_suppliers_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_suppliers_first_approved_by_fkey"
      columns: ["first_approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pharmacy_suppliers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"positions": {
                  Row: {
                    "category": string,"created_at": string,"created_by": string | null,"id": string,"is_active": boolean,"name": string,"organization_id": string,"requires_license": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"requires_license"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "category"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"requires_license"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "positions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"practitioner_absences": {
                  Row: {
                    "created_at": string,"created_by": string | null,"ends_at": string,"facility_id": string,"id": string,"organization_id": string,"practitioner_id": string,"reason": string | null,"starts_at": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"ends_at": string,"facility_id": string,"id"?: string,"organization_id": string,"practitioner_id": string,"reason"?: string | null,"starts_at": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"ends_at"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"practitioner_id"?: string,"reason"?: string | null,"starts_at"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "practitioner_absences_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "practitioner_absences_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "practitioner_absences_practitioner_id_fkey"
      columns: ["practitioner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"practitioner_agendas": {
                  Row: {
                    "created_at": string,"created_by": string | null,"facility_id": string,"id": string,"is_active": boolean,"organization_id": string,"practitioner_id": string,"service_id": string,"slot_minutes": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"is_active"?: boolean,"organization_id": string,"practitioner_id": string,"service_id": string,"slot_minutes": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"is_active"?: boolean,"organization_id"?: string,"practitioner_id"?: string,"service_id"?: string,"slot_minutes"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "practitioner_agendas_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "practitioner_agendas_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "practitioner_agendas_practitioner_id_fkey"
      columns: ["practitioner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "practitioner_agendas_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    }
                  ]
                },"practitioner_hours": {
                  Row: {
                    "agenda_id": string,"created_at": string,"created_by": string | null,"end_time": string,"facility_id": string,"id": string,"organization_id": string,"start_time": string,"updated_at": string,"updated_by": string | null,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "agenda_id": string,"created_at"?: string,"created_by"?: string | null,"end_time": string,"facility_id": string,"id"?: string,"organization_id": string,"start_time": string,"updated_at"?: string,"updated_by"?: string | null,"weekday": number
                  }
                  Update: {
                    "agenda_id"?: string,"created_at"?: string,"created_by"?: string | null,"end_time"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"start_time"?: string,"updated_at"?: string,"updated_by"?: string | null,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "practitioner_hours_agenda"
      columns: ["agenda_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "practitioner_agendas"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "practitioner_hours_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"pregnancies": {
                  Row: {
                    "created_at": string,"created_by": string | null,"due_date_is_estimated": boolean,"end_reason": string | null,"end_type": string | null,"ended_at": string | null,"ended_by": string | null,"expected_due_date": string | null,"facility_id": string,"gravida": number | null,"hbsag_status": string | null,"hbsag_tested_on": string | null,"hiv_status": string | null,"hiv_tested_on": string | null,"id": string,"lmp_date": string | null,"notes": string | null,"opened_at_admission": boolean,"organization_id": string,"parity": number | null,"patient_id": string,"pregnancy_number": string,"prior_visits_elsewhere": number,"referent_id": string,"registered_by": string,"risk_factors": string | null,"risk_level": string,"status": string,"syphilis_status": string | null,"syphilis_tested_on": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"due_date_is_estimated"?: boolean,"end_reason"?: string | null,"end_type"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"expected_due_date"?: string | null,"facility_id": string,"gravida"?: number | null,"hbsag_status"?: string | null,"hbsag_tested_on"?: string | null,"hiv_status"?: string | null,"hiv_tested_on"?: string | null,"id"?: string,"lmp_date"?: string | null,"notes"?: string | null,"opened_at_admission"?: boolean,"organization_id": string,"parity"?: number | null,"patient_id": string,"pregnancy_number": string,"prior_visits_elsewhere"?: number,"referent_id": string,"registered_by": string,"risk_factors"?: string | null,"risk_level"?: string,"status"?: string,"syphilis_status"?: string | null,"syphilis_tested_on"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"due_date_is_estimated"?: boolean,"end_reason"?: string | null,"end_type"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"expected_due_date"?: string | null,"facility_id"?: string,"gravida"?: number | null,"hbsag_status"?: string | null,"hbsag_tested_on"?: string | null,"hiv_status"?: string | null,"hiv_tested_on"?: string | null,"id"?: string,"lmp_date"?: string | null,"notes"?: string | null,"opened_at_admission"?: boolean,"organization_id"?: string,"parity"?: number | null,"patient_id"?: string,"pregnancy_number"?: string,"prior_visits_elsewhere"?: number,"referent_id"?: string,"registered_by"?: string,"risk_factors"?: string | null,"risk_level"?: string,"status"?: string,"syphilis_status"?: string | null,"syphilis_tested_on"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pregnancies_ended_by_fkey"
      columns: ["ended_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pregnancies_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pregnancies_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pregnancies_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "pregnancies_referent_id_fkey"
      columns: ["referent_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pregnancies_registered_by_fkey"
      columns: ["registered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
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
                },"prescription_safety_checks": {
                  Row: {
                    "alerts": NonNullable<Json>,"checked_at": string,"checked_by": string,"consultation_id": string,"facility_id": string,"id": string,"organization_id": string,"override_reason": string | null,"patient_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "alerts": NonNullable<Json>,"checked_at"?: string,"checked_by": string,"consultation_id": string,"facility_id": string,"id"?: string,"organization_id": string,"override_reason"?: string | null,"patient_id": string
                  }
                  Update: {
                    "alerts"?: NonNullable<Json>,"checked_at"?: string,"checked_by"?: string,"consultation_id"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"override_reason"?: string | null,"patient_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "prescription_safety_checks_checked_by_fkey"
      columns: ["checked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "prescription_safety_checks_consultation"
      columns: ["consultation_id","facility_id","organization_id","patient_id"]
isOneToOne: false
      referencedRelation: "consultations"
      referencedColumns: ["id","facility_id","organization_id","patient_id"]
    },{
      foreignKeyName: "prescription_safety_checks_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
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
                },"provider_invoices": {
                  Row: {
                    "created_at": string,"created_by": string | null,"employee_id": string,"facility_id": string,"id": string,"month": string,"organization_id": string,"sessions": number,"supplier_invoice_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"employee_id": string,"facility_id": string,"id"?: string,"month": string,"organization_id": string,"sessions": number,"supplier_invoice_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"employee_id"?: string,"facility_id"?: string,"id"?: string,"month"?: string,"organization_id"?: string,"sessions"?: number,"supplier_invoice_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "provider_invoices_employee"
      columns: ["employee_id","facility_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "provider_invoices_invoice"
      columns: ["supplier_invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "supplier_invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "provider_invoices_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"provider_suppliers": {
                  Row: {
                    "created_at": string,"created_by": string | null,"employee_id": string,"id": string,"organization_id": string,"supplier_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"employee_id": string,"id"?: string,"organization_id": string,"supplier_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"employee_id"?: string,"id"?: string,"organization_id"?: string,"supplier_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "provider_suppliers_employee"
      columns: ["employee_id","organization_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "provider_suppliers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "provider_suppliers_supplier"
      columns: ["supplier_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_suppliers"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"public_holidays": {
                  Row: {
                    "created_at": string,"created_by": string | null,"holiday_date": string,"id": string,"is_active": boolean,"name": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"holiday_date": string,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"holiday_date"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "public_holidays_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"purchase_approvals": {
                  Row: {
                    "amount": number,"capacity": string,"created_at": string,"decided_at": string,"decided_by": string,"decision": string,"facility_id": string,"id": string,"organization_id": string,"purchase_order_id": string | null,"purchase_request_id": string,"reason": string | null,"round": number
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"capacity": string,"created_at"?: string,"decided_at"?: string,"decided_by": string,"decision": string,"facility_id": string,"id"?: string,"organization_id": string,"purchase_order_id"?: string | null,"purchase_request_id": string,"reason"?: string | null,"round": number
                  }
                  Update: {
                    "amount"?: number,"capacity"?: string,"created_at"?: string,"decided_at"?: string,"decided_by"?: string,"decision"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"purchase_order_id"?: string | null,"purchase_request_id"?: string,"reason"?: string | null,"round"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_approvals_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_approvals_order"
      columns: ["purchase_order_id","purchase_request_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id","purchase_request_id"]
    },{
      foreignKeyName: "purchase_approvals_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_approvals_request"
      columns: ["purchase_request_id","facility_id"]
isOneToOne: false
      referencedRelation: "purchase_requests"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"purchase_order_items": {
                  Row: {
                    "created_at": string,"description": string,"facility_id": string,"id": string,"line_number": number,"line_subtotal": number | null,"line_tax": number | null,"organization_id": string,"product_id": string | null,"purchase_order_id": string,"purchase_request_id": string,"purchase_request_item_id": string,"quantity": number,"store_item_id": string | null,"tax_rate": number,"unit_label": string,"unit_price": number,"units_per_unit": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"facility_id": string,"id"?: string,"line_number": number,"line_subtotal"?: never,"line_tax"?: never,"organization_id": string,"product_id"?: string | null,"purchase_order_id": string,"purchase_request_id": string,"purchase_request_item_id": string,"quantity": number,"store_item_id"?: string | null,"tax_rate"?: number,"unit_label": string,"unit_price": number,"units_per_unit": number
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"facility_id"?: string,"id"?: string,"line_number"?: number,"line_subtotal"?: never,"line_tax"?: never,"organization_id"?: string,"product_id"?: string | null,"purchase_order_id"?: string,"purchase_request_id"?: string,"purchase_request_item_id"?: string,"quantity"?: number,"store_item_id"?: string | null,"tax_rate"?: number,"unit_label"?: string,"unit_price"?: number,"units_per_unit"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_order_items_facility"
      columns: ["purchase_order_id","facility_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "purchase_order_items_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "purchase_order_items_order"
      columns: ["purchase_order_id","purchase_request_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id","purchase_request_id"]
    },{
      foreignKeyName: "purchase_order_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_order_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "pharmacy_products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_order_items_request_item"
      columns: ["purchase_request_item_id","purchase_request_id"]
isOneToOne: false
      referencedRelation: "purchase_request_items"
      referencedColumns: ["id","purchase_request_id"]
    },{
      foreignKeyName: "purchase_order_items_store_item"
      columns: ["store_item_id","organization_id"]
isOneToOne: false
      referencedRelation: "store_items"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"purchase_order_pharmacy_receipts": {
                  Row: {
                    "created_at": string,"created_by": string | null,"facility_id": string,"id": string,"organization_id": string,"pharmacy_receipt_id": string,"purchase_order_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"pharmacy_receipt_id": string,"purchase_order_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"pharmacy_receipt_id"?: string,"purchase_order_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_order_pharmacy_receipts_order"
      columns: ["purchase_order_id","facility_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "purchase_order_pharmacy_receipts_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_order_pharmacy_receipts_receipt"
      columns: ["pharmacy_receipt_id","facility_id"]
isOneToOne: false
      referencedRelation: "pharmacy_receipts"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"purchase_orders": {
                  Row: {
                    "approval_amount": number | null,"approval_order_ids": (string)[],"created_at": string,"created_by": string | null,"delivery_fee": number,"end_reason": string | null,"ended_at": string | null,"ended_by": string | null,"expected_on": string | null,"facility_id": string,"id": string,"issued_at": string | null,"kind": string,"notes": string | null,"order_date": string,"order_number": string,"ordered_at": string,"ordered_by": string,"organization_id": string,"payment_days": number | null,"purchase_request_id": string,"quote_id": string | null,"reopen_reason": string | null,"reopened_at": string | null,"reopened_by": string | null,"requested_by": string,"selection_reason": string | null,"signed_at": string | null,"signed_by": string | null,"status": string,"submission_id": string | null,"subtotal": number,"supplier_id": string,"supplier_name": string,"tax_amount": number,"total_amount": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_amount"?: number | null,"approval_order_ids"?: (string)[],"created_at"?: string,"created_by"?: string | null,"delivery_fee"?: number,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"expected_on"?: string | null,"facility_id": string,"id"?: string,"issued_at"?: string | null,"kind": string,"notes"?: string | null,"order_date": string,"order_number": string,"ordered_at"?: string,"ordered_by": string,"organization_id": string,"payment_days"?: number | null,"purchase_request_id": string,"quote_id"?: string | null,"reopen_reason"?: string | null,"reopened_at"?: string | null,"reopened_by"?: string | null,"requested_by": string,"selection_reason"?: string | null,"signed_at"?: string | null,"signed_by"?: string | null,"status": string,"submission_id"?: string | null,"subtotal": number,"supplier_id": string,"supplier_name": string,"tax_amount": number,"total_amount": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "approval_amount"?: number | null,"approval_order_ids"?: (string)[],"created_at"?: string,"created_by"?: string | null,"delivery_fee"?: number,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"expected_on"?: string | null,"facility_id"?: string,"id"?: string,"issued_at"?: string | null,"kind"?: string,"notes"?: string | null,"order_date"?: string,"order_number"?: string,"ordered_at"?: string,"ordered_by"?: string,"organization_id"?: string,"payment_days"?: number | null,"purchase_request_id"?: string,"quote_id"?: string | null,"reopen_reason"?: string | null,"reopened_at"?: string | null,"reopened_by"?: string | null,"requested_by"?: string,"selection_reason"?: string | null,"signed_at"?: string | null,"signed_by"?: string | null,"status"?: string,"submission_id"?: string | null,"subtotal"?: number,"supplier_id"?: string,"supplier_name"?: string,"tax_amount"?: number,"total_amount"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_orders_ended_by_fkey"
      columns: ["ended_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_orders_ordered_by_fkey"
      columns: ["ordered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_orders_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_orders_quote"
      columns: ["quote_id","purchase_request_id","supplier_id"]
isOneToOne: false
      referencedRelation: "purchase_quotes"
      referencedColumns: ["id","purchase_request_id","supplier_id"]
    },{
      foreignKeyName: "purchase_orders_reopened_by_fkey"
      columns: ["reopened_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_orders_request"
      columns: ["purchase_request_id","facility_id"]
isOneToOne: false
      referencedRelation: "purchase_requests"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "purchase_orders_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_orders_signed_by_fkey"
      columns: ["signed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_orders_supplier_same_org"
      columns: ["supplier_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_suppliers"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"purchase_quotes": {
                  Row: {
                    "created_at": string,"created_by": string | null,"delivery_days": number | null,"facility_id": string,"id": string,"notes": string | null,"organization_id": string,"purchase_request_id": string,"quote_reference": string | null,"quoted_on": string,"recorded_by": string,"status": string,"supplier_id": string,"supplier_name": string,"total_amount": number,"updated_at": string,"updated_by": string | null,"valid_until": string | null,"withdraw_reason": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"delivery_days"?: number | null,"facility_id": string,"id"?: string,"notes"?: string | null,"organization_id": string,"purchase_request_id": string,"quote_reference"?: string | null,"quoted_on": string,"recorded_by": string,"status"?: string,"supplier_id": string,"supplier_name": string,"total_amount": number,"updated_at"?: string,"updated_by"?: string | null,"valid_until"?: string | null,"withdraw_reason"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"delivery_days"?: number | null,"facility_id"?: string,"id"?: string,"notes"?: string | null,"organization_id"?: string,"purchase_request_id"?: string,"quote_reference"?: string | null,"quoted_on"?: string,"recorded_by"?: string,"status"?: string,"supplier_id"?: string,"supplier_name"?: string,"total_amount"?: number,"updated_at"?: string,"updated_by"?: string | null,"valid_until"?: string | null,"withdraw_reason"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_quotes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_quotes_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_quotes_request"
      columns: ["purchase_request_id","facility_id"]
isOneToOne: false
      referencedRelation: "purchase_requests"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "purchase_quotes_supplier_same_org"
      columns: ["supplier_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_suppliers"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"purchase_receipt_items": {
                  Row: {
                    "created_at": string,"facility_id": string,"id": string,"organization_id": string,"purchase_order_id": string,"purchase_order_item_id": string,"purchase_receipt_id": string,"quantity_received": number,"quantity_rejected": number,"reject_reason": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"facility_id": string,"id"?: string,"organization_id": string,"purchase_order_id": string,"purchase_order_item_id": string,"purchase_receipt_id": string,"quantity_received": number,"quantity_rejected"?: number,"reject_reason"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"purchase_order_id"?: string,"purchase_order_item_id"?: string,"purchase_receipt_id"?: string,"quantity_received"?: number,"quantity_rejected"?: number,"reject_reason"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_receipt_items_facility"
      columns: ["purchase_receipt_id","facility_id"]
isOneToOne: false
      referencedRelation: "purchase_receipts"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "purchase_receipt_items_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "purchase_receipt_items_order_item"
      columns: ["purchase_order_item_id","purchase_order_id"]
isOneToOne: false
      referencedRelation: "purchase_order_items"
      referencedColumns: ["id","purchase_order_id"]
    },{
      foreignKeyName: "purchase_receipt_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_receipt_items_receipt"
      columns: ["purchase_receipt_id","purchase_order_id"]
isOneToOne: false
      referencedRelation: "purchase_receipts"
      referencedColumns: ["id","purchase_order_id"]
    }
                  ]
                },"purchase_receipts": {
                  Row: {
                    "cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"created_at": string,"created_by": string | null,"delivery_note_number": string | null,"facility_id": string,"id": string,"notes": string | null,"organization_id": string,"purchase_order_id": string,"receipt_number": string,"received_by": string,"received_on": string,"submission_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery_note_number"?: string | null,"facility_id": string,"id"?: string,"notes"?: string | null,"organization_id": string,"purchase_order_id": string,"receipt_number": string,"received_by": string,"received_on": string,"submission_id"?: string | null
                  }
                  Update: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery_note_number"?: string | null,"facility_id"?: string,"id"?: string,"notes"?: string | null,"organization_id"?: string,"purchase_order_id"?: string,"receipt_number"?: string,"received_by"?: string,"received_on"?: string,"submission_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_receipts_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_receipts_order"
      columns: ["purchase_order_id","facility_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "purchase_receipts_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_receipts_received_by_fkey"
      columns: ["received_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"purchase_request_items": {
                  Row: {
                    "created_at": string,"description": string,"estimated_total": number | null,"estimated_unit_price": number | null,"facility_id": string,"id": string,"line_number": number,"notes": string | null,"organization_id": string,"product_id": string | null,"purchase_request_id": string,"quantity": number,"store_item_id": string | null,"unit_label": string,"units_per_unit": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"estimated_total"?: never,"estimated_unit_price"?: number | null,"facility_id": string,"id"?: string,"line_number": number,"notes"?: string | null,"organization_id": string,"product_id"?: string | null,"purchase_request_id": string,"quantity": number,"store_item_id"?: string | null,"unit_label": string,"units_per_unit"?: number
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"estimated_total"?: never,"estimated_unit_price"?: number | null,"facility_id"?: string,"id"?: string,"line_number"?: number,"notes"?: string | null,"organization_id"?: string,"product_id"?: string | null,"purchase_request_id"?: string,"quantity"?: number,"store_item_id"?: string | null,"unit_label"?: string,"units_per_unit"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_request_items_facility"
      columns: ["purchase_request_id","facility_id"]
isOneToOne: false
      referencedRelation: "purchase_requests"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "purchase_request_items_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "purchase_request_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_request_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "pharmacy_products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_request_items_purchase_request_id_fkey"
      columns: ["purchase_request_id"]
isOneToOne: false
      referencedRelation: "purchase_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_request_items_store_item"
      columns: ["store_item_id","organization_id"]
isOneToOne: false
      referencedRelation: "store_items"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"purchase_requests": {
                  Row: {
                    "approval_threshold": number,"approved_at": string | null,"content_round": number,"created_at": string,"created_by": string | null,"end_reason": string | null,"ended_at": string | null,"ended_by": string | null,"estimated_total": number,"facility_id": string,"id": string,"kind": string,"medical": boolean,"needed_by": string | null,"organization_id": string,"priced_at": string | null,"priced_by": string | null,"pricers": (string)[],"priority": string,"reason": string,"request_number": string,"requested_at": string,"requested_by": string,"round": number,"service_id": string | null,"status": string,"submission_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_threshold": number,"approved_at"?: string | null,"content_round"?: number,"created_at"?: string,"created_by"?: string | null,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"estimated_total": number,"facility_id": string,"id"?: string,"kind": string,"medical"?: boolean,"needed_by"?: string | null,"organization_id": string,"priced_at"?: string | null,"priced_by"?: string | null,"pricers"?: (string)[],"priority"?: string,"reason": string,"request_number": string,"requested_at"?: string,"requested_by": string,"round"?: number,"service_id"?: string | null,"status"?: string,"submission_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "approval_threshold"?: number,"approved_at"?: string | null,"content_round"?: number,"created_at"?: string,"created_by"?: string | null,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"estimated_total"?: number,"facility_id"?: string,"id"?: string,"kind"?: string,"medical"?: boolean,"needed_by"?: string | null,"organization_id"?: string,"priced_at"?: string | null,"priced_by"?: string | null,"pricers"?: (string)[],"priority"?: string,"reason"?: string,"request_number"?: string,"requested_at"?: string,"requested_by"?: string,"round"?: number,"service_id"?: string | null,"status"?: string,"submission_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_requests_ended_by_fkey"
      columns: ["ended_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_requests_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "purchase_requests_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_requests_priced_by_fkey"
      columns: ["priced_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_requests_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_requests_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    }
                  ]
                },"purchasing_settings": {
                  Row: {
                    "high_value_threshold": number,"id": string,"order_tolerance_percent": number,"organization_id": string,"quotes_required": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "high_value_threshold"?: number,"id"?: string,"order_tolerance_percent"?: number,"organization_id": string,"quotes_required"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "high_value_threshold"?: number,"id"?: string,"order_tolerance_percent"?: number,"organization_id"?: string,"quotes_required"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchasing_settings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"queue_tickets": {
                  Row: {
                    "absent_at": string | null,"called_at": string | null,"called_by": string | null,"completed_at": string | null,"completed_by": string | null,"created_at": string,"created_by": string | null,"encounter_id": string,"enqueued_at": string,"facility_id": string,"id": string,"no_show_count": number,"organization_id": string,"patient_id": string,"previous_ticket_id": string | null,"priority": string,"queue_id": string,"requeued_at": string | null,"returned_by": NonNullable<Json>,"started_at": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "absent_at"?: string | null,"called_at"?: string | null,"called_by"?: string | null,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"encounter_id": string,"enqueued_at"?: string,"facility_id": string,"id"?: string,"no_show_count"?: number,"organization_id": string,"patient_id": string,"previous_ticket_id"?: string | null,"priority"?: string,"queue_id": string,"requeued_at"?: string | null,"returned_by"?: NonNullable<Json>,"started_at"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "absent_at"?: string | null,"called_at"?: string | null,"called_by"?: string | null,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"encounter_id"?: string,"enqueued_at"?: string,"facility_id"?: string,"id"?: string,"no_show_count"?: number,"organization_id"?: string,"patient_id"?: string,"previous_ticket_id"?: string | null,"priority"?: string,"queue_id"?: string,"requeued_at"?: string | null,"returned_by"?: NonNullable<Json>,"started_at"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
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
                },"refunds": {
                  Row: {
                    "amount": number,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"cash_session_id": string | null,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"invoice_id": string | null,"ordered_at": string,"ordered_by": string,"organization_id": string,"paid_at": string | null,"paid_by": string | null,"patient_id": string,"payment_id": string | null,"payment_method_id": string | null,"reason": string,"received_by": string | null,"reference": string | null,"refund_number": string,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"cash_session_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"invoice_id"?: string | null,"ordered_at"?: string,"ordered_by": string,"organization_id": string,"paid_at"?: string | null,"paid_by"?: string | null,"patient_id": string,"payment_id"?: string | null,"payment_method_id"?: string | null,"reason": string,"received_by"?: string | null,"reference"?: string | null,"refund_number": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"cash_session_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"invoice_id"?: string | null,"ordered_at"?: string,"ordered_by"?: string,"organization_id"?: string,"paid_at"?: string | null,"paid_by"?: string | null,"patient_id"?: string,"payment_id"?: string | null,"payment_method_id"?: string | null,"reason"?: string,"received_by"?: string | null,"reference"?: string | null,"refund_number"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "refunds_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "refunds_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "refunds_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoice_balances"
      referencedColumns: ["invoice_id","facility_id"]
    },{
      foreignKeyName: "refunds_invoice"
      columns: ["invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "refunds_method"
      columns: ["payment_method_id","organization_id"]
isOneToOne: false
      referencedRelation: "payment_methods"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "refunds_ordered_by_fkey"
      columns: ["ordered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "refunds_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "refunds_paid_by_fkey"
      columns: ["paid_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "refunds_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "refunds_payment"
      columns: ["payment_id","facility_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "refunds_session"
      columns: ["cash_session_id","facility_id"]
isOneToOne: false
      referencedRelation: "cash_sessions"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"reminder_channel_health": {
                  Row: {
                    "channel": string,"last_run_at": string,"problem": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "channel": string,"last_run_at"?: string,"problem"?: string | null
                  }
                  Update: {
                    "channel"?: string,"last_run_at"?: string,"problem"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"reminder_settings": {
                  Row: {
                    "created_at": string,"created_by": string | null,"facility_id": string,"id": string,"is_enabled": boolean,"organization_id": string,"send_from": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"is_enabled"?: boolean,"organization_id": string,"send_from"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"is_enabled"?: boolean,"organization_id"?: string,"send_from"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "reminder_settings_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "reminder_settings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"reminder_stopped_phones": {
                  Row: {
                    "phone": string,"stopped_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "phone": string,"stopped_at"?: string
                  }
                  Update: {
                    "phone"?: string,"stopped_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"role_permissions": {
                  Row: {
                    "permission_id": string,"role_id": string,"withheld_by_role_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "permission_id": string,"role_id": string,"withheld_by_role_id"?: string | null
                  }
                  Update: {
                    "permission_id"?: string,"role_id"?: string,"withheld_by_role_id"?: string | null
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
    },{
      foreignKeyName: "role_permissions_withheld_by_role_id_fkey"
      columns: ["withheld_by_role_id"]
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
                },"room_night_rates": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"organization_id": string,"room_type": string,"service_catalog_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"room_type": string,"service_catalog_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"room_type"?: string,"service_catalog_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "room_night_rates_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "room_night_rates_service"
      columns: ["service_catalog_id","organization_id"]
isOneToOne: false
      referencedRelation: "service_catalog"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"rooms": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"facility_id": string,"floor": string | null,"id": string,"is_active": boolean,"name": string,"organization_id": string,"room_type": string,"service_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"floor"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"room_type": string,"service_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"floor"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"room_type"?: string,"service_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "rooms_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "rooms_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rooms_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    }
                  ]
                },"salary_advance_rules": {
                  Row: {
                    "created_at": string,"created_by": string | null,"max_months": number,"max_percent": number,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"max_months"?: number,"max_percent"?: number,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"max_months"?: number,"max_percent"?: number,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "salary_advance_rules_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"salary_advances": {
                  Row: {
                    "amount": number,"cancelled_at": string | null,"cancelled_by": string | null,"created_at": string,"created_by": string | null,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"employee_id": string,"facility_id": string,"id": string,"months": number,"organization_id": string,"reason": string | null,"requested_at": string,"requested_by": string,"status": string,"submission_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"employee_id": string,"facility_id": string,"id"?: string,"months": number,"organization_id": string,"reason"?: string | null,"requested_at"?: string,"requested_by": string,"status"?: string,"submission_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"employee_id"?: string,"facility_id"?: string,"id"?: string,"months"?: number,"organization_id"?: string,"reason"?: string | null,"requested_at"?: string,"requested_by"?: string,"status"?: string,"submission_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "salary_advances_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "salary_advances_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "salary_advances_employee"
      columns: ["employee_id","facility_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "salary_advances_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "salary_advances_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "salary_advances_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"service_catalog": {
                  Row: {
                    "category": string,"code": string,"created_at": string,"created_by": string | null,"family_code": string | null,"id": string,"insured_price": number,"is_active": boolean,"name": string,"organization_id": string,"price_to_set": boolean,"tax_rate": number,"unit_price": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: string,"code": string,"created_at"?: string,"created_by"?: string | null,"family_code"?: string | null,"id"?: string,"insured_price": number,"is_active"?: boolean,"name": string,"organization_id": string,"price_to_set"?: boolean,"tax_rate"?: number,"unit_price": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "category"?: string,"code"?: string,"created_at"?: string,"created_by"?: string | null,"family_code"?: string | null,"id"?: string,"insured_price"?: number,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"price_to_set"?: boolean,"tax_rate"?: number,"unit_price"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "service_catalog_family_code_fkey"
      columns: ["family_code"]
isOneToOne: false
      referencedRelation: "service_families"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "service_catalog_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"service_families": {
                  Row: {
                    "code": string,"group_code": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"group_code": string,"name": string
                  }
                  Update: {
                    "code"?: string,"group_code"?: string,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "service_families_group_code_fkey"
      columns: ["group_code"]
isOneToOne: false
      referencedRelation: "service_groups"
      referencedColumns: ["code"]
    }
                  ]
                },"service_groups": {
                  Row: {
                    "code": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"name": string
                  }
                  Update: {
                    "code"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"services": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"department_id": string | null,"description": string | null,"facility_id": string,"id": string,"is_active": boolean,"manager_id": string | null,"name": string,"service_type": string,"store_destination": boolean,"store_managed": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"department_id"?: string | null,"description"?: string | null,"facility_id": string,"id"?: string,"is_active"?: boolean,"manager_id"?: string | null,"name": string,"service_type": string,"store_destination"?: boolean,"store_managed"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"department_id"?: string | null,"description"?: string | null,"facility_id"?: string,"id"?: string,"is_active"?: boolean,"manager_id"?: string | null,"name"?: string,"service_type"?: string,"store_destination"?: boolean,"store_managed"?: boolean,"updated_at"?: string,"updated_by"?: string | null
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
    },{
      foreignKeyName: "services_manager_id_fkey"
      columns: ["manager_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"shift_types": {
                  Row: {
                    "break_minutes": number,"code": string,"created_at": string,"created_by": string | null,"end_time": string,"id": string,"is_active": boolean,"name": string,"organization_id": string,"start_time": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "break_minutes"?: number,"code": string,"created_at"?: string,"created_by"?: string | null,"end_time": string,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"start_time": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "break_minutes"?: number,"code"?: string,"created_at"?: string,"created_by"?: string | null,"end_time"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"start_time"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "shift_types_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"shifts": {
                  Row: {
                    "break_minutes": number,"cancel_reason": string | null,"created_at": string,"created_by": string | null,"departure_cancelled": boolean,"employee_id": string,"ends_at": string,"facility_id": string,"id": string,"leave_id": string | null,"organization_id": string,"shift_type_id": string,"starts_at": string,"status": string,"updated_at": string,"updated_by": string | null,"work_date": string
                  }
                  ComputedFields: never
                  Insert: {
                    "break_minutes"?: number,"cancel_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"departure_cancelled"?: boolean,"employee_id": string,"ends_at": string,"facility_id": string,"id"?: string,"leave_id"?: string | null,"organization_id": string,"shift_type_id": string,"starts_at": string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"work_date": string
                  }
                  Update: {
                    "break_minutes"?: number,"cancel_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"departure_cancelled"?: boolean,"employee_id"?: string,"ends_at"?: string,"facility_id"?: string,"id"?: string,"leave_id"?: string | null,"organization_id"?: string,"shift_type_id"?: string,"starts_at"?: string,"status"?: string,"updated_at"?: string,"updated_by"?: string | null,"work_date"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shifts_employee"
      columns: ["employee_id","facility_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "shifts_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "shifts_leave_id_fkey"
      columns: ["leave_id"]
isOneToOne: false
      referencedRelation: "leave_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shifts_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shifts_type"
      columns: ["shift_type_id","organization_id"]
isOneToOne: false
      referencedRelation: "shift_types"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"staff_dues_settled": {
                  Row: {
                    "created_at": string,"created_by": string | null,"facility_id": string,"id": string,"kind": string,"organization_id": string,"paid_on": string,"payslip_id": string | null,"reason": string,"run_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"kind": string,"organization_id": string,"paid_on": string,"payslip_id"?: string | null,"reason": string,"run_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"kind"?: string,"organization_id"?: string,"paid_on"?: string,"payslip_id"?: string | null,"reason"?: string,"run_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_dues_settled_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "staff_dues_settled_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_dues_settled_payslip_id_fkey"
      columns: ["payslip_id"]
isOneToOne: false
      referencedRelation: "payslips"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_dues_settled_run"
      columns: ["run_id","facility_id"]
isOneToOne: false
      referencedRelation: "payroll_runs"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"staff_payment_lines": {
                  Row: {
                    "advance_id": string | null,"amount": number,"created_at": string,"employee_id": string | null,"facility_id": string,"id": string,"organization_id": string,"payslip_id": string | null,"run_id": string | null,"staff_payment_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "advance_id"?: string | null,"amount": number,"created_at"?: string,"employee_id"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"payslip_id"?: string | null,"run_id"?: string | null,"staff_payment_id": string
                  }
                  Update: {
                    "advance_id"?: string | null,"amount"?: number,"created_at"?: string,"employee_id"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"payslip_id"?: string | null,"run_id"?: string | null,"staff_payment_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_payment_lines_advance"
      columns: ["advance_id","facility_id"]
isOneToOne: false
      referencedRelation: "salary_advances"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "staff_payment_lines_employee"
      columns: ["employee_id","facility_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "staff_payment_lines_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_payment_lines_payment"
      columns: ["staff_payment_id","facility_id"]
isOneToOne: false
      referencedRelation: "staff_payments"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "staff_payment_lines_payslip_id_fkey"
      columns: ["payslip_id"]
isOneToOne: false
      referencedRelation: "payslips"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_payment_lines_run"
      columns: ["run_id","facility_id"]
isOneToOne: false
      referencedRelation: "payroll_runs"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"staff_payment_returns": {
                  Row: {
                    "facility_id": string,"id": string,"line_id": string,"organization_id": string,"reason": string,"recorded_at": string,"recorded_by": string,"returned_on": string,"staff_payment_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "facility_id": string,"id"?: string,"line_id": string,"organization_id": string,"reason": string,"recorded_at"?: string,"recorded_by": string,"returned_on": string,"staff_payment_id": string
                  }
                  Update: {
                    "facility_id"?: string,"id"?: string,"line_id"?: string,"organization_id"?: string,"reason"?: string,"recorded_at"?: string,"recorded_by"?: string,"returned_on"?: string,"staff_payment_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_payment_returns_line_id_fkey"
      columns: ["line_id"]
isOneToOne: true
      referencedRelation: "staff_payment_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_payment_returns_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_payment_returns_payment"
      columns: ["staff_payment_id","facility_id"]
isOneToOne: false
      referencedRelation: "staff_payments"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "staff_payment_returns_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_payments": {
                  Row: {
                    "amount": number,"cash_session_id": string | null,"created_at": string,"created_by": string | null,"direction_at": string | null,"direction_by": string | null,"direction_required": boolean,"end_reason": string | null,"ended_at": string | null,"ended_by": string | null,"facility_id": string,"fees": number,"finance_at": string | null,"finance_by": string | null,"id": string,"kind": string,"method": string,"notes": string | null,"organization_id": string,"paid_at": string | null,"paid_by": string | null,"paid_on": string | null,"payment_number": string,"received_by": string | null,"recorded_at": string,"recorded_by": string,"reference": string | null,"status": string,"subject": string,"submission_hash": string | null,"submission_id": string | null,"treasury_account_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"cash_session_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"direction_at"?: string | null,"direction_by"?: string | null,"direction_required": boolean,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id": string,"fees"?: number,"finance_at"?: string | null,"finance_by"?: string | null,"id"?: string,"kind": string,"method": string,"notes"?: string | null,"organization_id": string,"paid_at"?: string | null,"paid_by"?: string | null,"paid_on"?: string | null,"payment_number": string,"received_by"?: string | null,"recorded_at"?: string,"recorded_by": string,"reference"?: string | null,"status": string,"subject": string,"submission_hash"?: string | null,"submission_id"?: string | null,"treasury_account_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"cash_session_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"direction_at"?: string | null,"direction_by"?: string | null,"direction_required"?: boolean,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id"?: string,"fees"?: number,"finance_at"?: string | null,"finance_by"?: string | null,"id"?: string,"kind"?: string,"method"?: string,"notes"?: string | null,"organization_id"?: string,"paid_at"?: string | null,"paid_by"?: string | null,"paid_on"?: string | null,"payment_number"?: string,"received_by"?: string | null,"recorded_at"?: string,"recorded_by"?: string,"reference"?: string | null,"status"?: string,"subject"?: string,"submission_hash"?: string | null,"submission_id"?: string | null,"treasury_account_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_payments_account"
      columns: ["treasury_account_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_accounts"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "staff_payments_direction_by_fkey"
      columns: ["direction_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_payments_ended_by_fkey"
      columns: ["ended_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_payments_facility"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "staff_payments_finance_by_fkey"
      columns: ["finance_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_payments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_payments_paid_by_fkey"
      columns: ["paid_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_payments_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_payments_session"
      columns: ["cash_session_id","facility_id"]
isOneToOne: false
      referencedRelation: "cash_sessions"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"store_alert_settings": {
                  Row: {
                    "alert_key": string,"created_at": string,"created_by": string | null,"delays": (number)[],"facility_id": string,"id": string,"is_active": boolean,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "alert_key": string,"created_at"?: string,"created_by"?: string | null,"delays"?: (number)[],"facility_id": string,"id"?: string,"is_active"?: boolean,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "alert_key"?: string,"created_at"?: string,"created_by"?: string | null,"delays"?: (number)[],"facility_id"?: string,"id"?: string,"is_active"?: boolean,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_alert_settings_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_alert_settings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"store_categories": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"description": string | null,"id": string,"is_active": boolean,"kind": string,"name": string,"organization_id": string,"parent_id": string | null,"product_category": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_active"?: boolean,"kind": string,"name": string,"organization_id": string,"parent_id"?: string | null,"product_category"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_active"?: boolean,"kind"?: string,"name"?: string,"organization_id"?: string,"parent_id"?: string | null,"product_category"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_categories_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_categories_parent"
      columns: ["parent_id","organization_id","kind"]
isOneToOne: false
      referencedRelation: "store_categories"
      referencedColumns: ["id","organization_id","kind"]
    }
                  ]
                },"store_category_rules": {
                  Row: {
                    "category_id": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"instructions": string | null,"location_id": string | null,"lot_tracking": string | null,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"instructions"?: string | null,"location_id"?: string | null,"lot_tracking"?: string | null,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "category_id"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"instructions"?: string | null,"location_id"?: string | null,"lot_tracking"?: string | null,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_category_rules_category"
      columns: ["category_id","organization_id"]
isOneToOne: false
      referencedRelation: "store_categories"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_category_rules_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_category_rules_location"
      columns: ["location_id","facility_id"]
isOneToOne: false
      referencedRelation: "store_locations"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "store_category_rules_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"store_code_rules": {
                  Row: {
                    "created_at": string,"created_by": string | null,"digits": number,"facility_id": string,"id": string,"level": number,"organization_id": string,"prefix": string,"separator": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"digits": number,"facility_id": string,"id"?: string,"level": number,"organization_id": string,"prefix": string,"separator"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"digits"?: number,"facility_id"?: string,"id"?: string,"level"?: number,"organization_id"?: string,"prefix"?: string,"separator"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_code_rules_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_code_rules_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"store_handovers": {
                  Row: {
                    "cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"client_request_id": string | null,"created_at": string,"created_by": string | null,"facility_id": string,"handed_at": string,"handed_by": string,"handover_number": string,"id": string,"organization_id": string,"received_at": string | null,"received_by": string | null,"status": string,"store_request_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"handed_at"?: string,"handed_by": string,"handover_number": string,"id"?: string,"organization_id": string,"received_at"?: string | null,"received_by"?: string | null,"status": string,"store_request_id": string
                  }
                  Update: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"client_request_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"handed_at"?: string,"handed_by"?: string,"handover_number"?: string,"id"?: string,"organization_id"?: string,"received_at"?: string | null,"received_by"?: string | null,"status"?: string,"store_request_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_handovers_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_handovers_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_handovers_handed_by_fkey"
      columns: ["handed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_handovers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_handovers_received_by_fkey"
      columns: ["received_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_handovers_store_request"
      columns: ["store_request_id","facility_id"]
isOneToOne: false
      referencedRelation: "store_requests"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"store_item_locations": {
                  Row: {
                    "created_at": string,"created_by": string | null,"facility_id": string,"id": string,"is_primary": boolean,"item_id": string,"location_id": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"is_primary"?: boolean,"item_id": string,"location_id": string,"organization_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"is_primary"?: boolean,"item_id"?: string,"location_id"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_item_locations_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_item_locations_item"
      columns: ["item_id","organization_id"]
isOneToOne: false
      referencedRelation: "store_items"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_item_locations_location"
      columns: ["location_id","facility_id"]
isOneToOne: false
      referencedRelation: "store_locations"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "store_item_locations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"store_item_rules": {
                  Row: {
                    "created_at": string,"created_by": string | null,"critical_level": number,"facility_id": string,"id": string,"is_watched": boolean,"item_id": string,"lead_days": number | null,"lot_tracking": string | null,"maximum_level": number | null,"minimum_level": number | null,"organization_id": string,"reorder_quantity": number | null,"safety_level": number | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"critical_level"?: number,"facility_id": string,"id"?: string,"is_watched"?: boolean,"item_id": string,"lead_days"?: number | null,"lot_tracking"?: string | null,"maximum_level"?: number | null,"minimum_level"?: number | null,"organization_id": string,"reorder_quantity"?: number | null,"safety_level"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"critical_level"?: number,"facility_id"?: string,"id"?: string,"is_watched"?: boolean,"item_id"?: string,"lead_days"?: number | null,"lot_tracking"?: string | null,"maximum_level"?: number | null,"minimum_level"?: number | null,"organization_id"?: string,"reorder_quantity"?: number | null,"safety_level"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_item_rules_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_item_rules_item"
      columns: ["item_id","organization_id"]
isOneToOne: false
      referencedRelation: "store_items"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_item_rules_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"store_item_units": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"item_id": string,"organization_id": string,"replaces_id": string | null,"smaller": boolean,"stock_unit": string,"unit_label": string,"units": number,"valid_from": string,"valid_to": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"item_id": string,"organization_id": string,"replaces_id"?: string | null,"smaller"?: boolean,"stock_unit": string,"unit_label": string,"units": number,"valid_from"?: string,"valid_to"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"item_id"?: string,"organization_id"?: string,"replaces_id"?: string | null,"smaller"?: boolean,"stock_unit"?: string,"unit_label"?: string,"units"?: number,"valid_from"?: string,"valid_to"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_item_units_item"
      columns: ["item_id","organization_id"]
isOneToOne: false
      referencedRelation: "store_items"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_item_units_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_item_units_replaces_id_fkey"
      columns: ["replaces_id"]
isOneToOne: true
      referencedRelation: "store_item_units"
      referencedColumns: ["id"]
    }
                  ]
                },"store_items": {
                  Row: {
                    "category_id": string,"consumption_unit": string | null,"created_at": string,"created_by": string | null,"id": string,"issue_unit": string | null,"kind": string,"name": string,"notes": string | null,"organization_id": string,"product_id": string | null,"purchase_unit": string | null,"status": string,"status_reason": string | null,"unit_label": string,"units_per_purchase_unit": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": string,"consumption_unit"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"issue_unit"?: string | null,"kind": string,"name": string,"notes"?: string | null,"organization_id": string,"product_id"?: string | null,"purchase_unit"?: string | null,"status"?: string,"status_reason"?: string | null,"unit_label": string,"units_per_purchase_unit"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "category_id"?: string,"consumption_unit"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"issue_unit"?: string | null,"kind"?: string,"name"?: string,"notes"?: string | null,"organization_id"?: string,"product_id"?: string | null,"purchase_unit"?: string | null,"status"?: string,"status_reason"?: string | null,"unit_label"?: string,"units_per_purchase_unit"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_items_category"
      columns: ["category_id","organization_id","kind"]
isOneToOne: false
      referencedRelation: "store_categories"
      referencedColumns: ["id","organization_id","kind"]
    },{
      foreignKeyName: "store_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_items_product_same_org"
      columns: ["product_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_products"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"store_locations": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"description": string | null,"facility_id": string,"full_code": string,"id": string,"is_active": boolean,"level": number,"name": string,"organization_id": string,"parent_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"facility_id": string,"full_code": string,"id"?: string,"is_active"?: boolean,"level": number,"name": string,"organization_id": string,"parent_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"facility_id"?: string,"full_code"?: string,"id"?: string,"is_active"?: boolean,"level"?: number,"name"?: string,"organization_id"?: string,"parent_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_locations_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_locations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_locations_parent"
      columns: ["parent_id","facility_id"]
isOneToOne: false
      referencedRelation: "store_locations"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"store_lot_holds": {
                  Row: {
                    "end_reason": string | null,"ended_at": string | null,"ended_by": string | null,"facility_id": string,"hold_type": string,"id": string,"item_id": string,"lot_id": string,"organization_id": string,"reason": string,"reason_id": string | null,"reason_label": string | null,"started_at": string,"started_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id": string,"hold_type": string,"id"?: string,"item_id": string,"lot_id": string,"organization_id": string,"reason": string,"reason_id"?: string | null,"reason_label"?: string | null,"started_at"?: string,"started_by": string
                  }
                  Update: {
                    "end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id"?: string,"hold_type"?: string,"id"?: string,"item_id"?: string,"lot_id"?: string,"organization_id"?: string,"reason"?: string,"reason_id"?: string | null,"reason_label"?: string | null,"started_at"?: string,"started_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_lot_holds_ended_by_fkey"
      columns: ["ended_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_lot_holds_lot"
      columns: ["lot_id","facility_id","item_id"]
isOneToOne: false
      referencedRelation: "store_lots"
      referencedColumns: ["id","facility_id","item_id"]
    },{
      foreignKeyName: "store_lot_holds_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_lot_holds_reason_same_org"
      columns: ["reason_id","organization_id"]
isOneToOne: false
      referencedRelation: "store_movement_reasons"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_lot_holds_started_by_fkey"
      columns: ["started_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"store_lots": {
                  Row: {
                    "batch_number": string | null,"correction_reason": string | null,"counted_factor": number | null,"counted_unit": string | null,"created_at": string,"created_by": string | null,"expiry_date": string | null,"facility_id": string,"id": string,"item_id": string,"line_no": number,"organization_id": string,"quantity_available": number,"quantity_received": number,"receipt_id": string,"unit_cost": number | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_number"?: string | null,"correction_reason"?: string | null,"counted_factor"?: number | null,"counted_unit"?: string | null,"created_at"?: string,"created_by"?: string | null,"expiry_date"?: string | null,"facility_id": string,"id"?: string,"item_id": string,"line_no": number,"organization_id": string,"quantity_available"?: number,"quantity_received"?: number,"receipt_id": string,"unit_cost"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "batch_number"?: string | null,"correction_reason"?: string | null,"counted_factor"?: number | null,"counted_unit"?: string | null,"created_at"?: string,"created_by"?: string | null,"expiry_date"?: string | null,"facility_id"?: string,"id"?: string,"item_id"?: string,"line_no"?: number,"organization_id"?: string,"quantity_available"?: number,"quantity_received"?: number,"receipt_id"?: string,"unit_cost"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_lots_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_lots_item_same_org"
      columns: ["item_id","organization_id"]
isOneToOne: false
      referencedRelation: "store_items"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_lots_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_lots_receipt"
      columns: ["receipt_id","facility_id"]
isOneToOne: false
      referencedRelation: "store_receipts"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"store_movement_reasons": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string | null,"id": string,"is_active": boolean,"is_default": boolean,"movement_type": string,"name": string,"organization_id": string,"requires_note": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_active"?: boolean,"is_default"?: boolean,"movement_type": string,"name": string,"organization_id": string,"requires_note"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_active"?: boolean,"is_default"?: boolean,"movement_type"?: string,"name"?: string,"organization_id"?: string,"requires_note"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_movement_reasons_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"store_movements": {
                  Row: {
                    "corrected_movement_id": string | null,"created_at": string,"created_by": string | null,"facility_id": string,"handover_id": string | null,"id": string,"item_id": string,"location_id": string | null,"lot_id": string,"moved_from_id": string | null,"movement_type": string,"occurred_on": string | null,"organization_id": string,"performed_at": string,"performed_by": string,"quantity": number,"reason": string | null,"reason_id": string | null,"reason_label": string | null,"request_id": string | null,"request_item_id": string | null,"returned_by": string | null,"returned_movement_id": string | null,"unit_cost": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "corrected_movement_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"handover_id"?: string | null,"id"?: string,"item_id": string,"location_id"?: string | null,"lot_id": string,"moved_from_id"?: string | null,"movement_type": string,"occurred_on"?: string | null,"organization_id": string,"performed_at"?: string,"performed_by": string,"quantity": number,"reason"?: string | null,"reason_id"?: string | null,"reason_label"?: string | null,"request_id"?: string | null,"request_item_id"?: string | null,"returned_by"?: string | null,"returned_movement_id"?: string | null,"unit_cost"?: number | null
                  }
                  Update: {
                    "corrected_movement_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"handover_id"?: string | null,"id"?: string,"item_id"?: string,"location_id"?: string | null,"lot_id"?: string,"moved_from_id"?: string | null,"movement_type"?: string,"occurred_on"?: string | null,"organization_id"?: string,"performed_at"?: string,"performed_by"?: string,"quantity"?: number,"reason"?: string | null,"reason_id"?: string | null,"reason_label"?: string | null,"request_id"?: string | null,"request_item_id"?: string | null,"returned_by"?: string | null,"returned_movement_id"?: string | null,"unit_cost"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_movements_corrected_movement_id_fkey"
      columns: ["corrected_movement_id"]
isOneToOne: true
      referencedRelation: "store_movements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_movements_handover"
      columns: ["handover_id","facility_id"]
isOneToOne: false
      referencedRelation: "store_handovers"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "store_movements_location"
      columns: ["location_id","facility_id"]
isOneToOne: false
      referencedRelation: "store_locations"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "store_movements_lot"
      columns: ["lot_id","facility_id","item_id"]
isOneToOne: false
      referencedRelation: "store_lots"
      referencedColumns: ["id","facility_id","item_id"]
    },{
      foreignKeyName: "store_movements_moved_from_id_fkey"
      columns: ["moved_from_id"]
isOneToOne: true
      referencedRelation: "store_movements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_movements_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_movements_performed_by_fkey"
      columns: ["performed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_movements_reason_same_org"
      columns: ["reason_id","organization_id"]
isOneToOne: false
      referencedRelation: "store_movement_reasons"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_movements_request_item"
      columns: ["request_item_id","item_id"]
isOneToOne: false
      referencedRelation: "store_request_items"
      referencedColumns: ["id","item_id"]
    },{
      foreignKeyName: "store_movements_returned_by_fkey"
      columns: ["returned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_movements_returned_movement_id_fkey"
      columns: ["returned_movement_id"]
isOneToOne: false
      referencedRelation: "store_movements"
      referencedColumns: ["id"]
    }
                  ]
                },"store_receipts": {
                  Row: {
                    "cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"created_at": string,"created_by": string | null,"delivery_note_number": string | null,"facility_id": string,"id": string,"invoice_number": string | null,"kind": string,"notes": string | null,"organization_id": string,"purchase_order_id": string | null,"receipt_number": string,"received_by": string,"received_on": string,"request_id": string | null,"supplier_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery_note_number"?: string | null,"facility_id": string,"id"?: string,"invoice_number"?: string | null,"kind": string,"notes"?: string | null,"organization_id": string,"purchase_order_id"?: string | null,"receipt_number": string,"received_by": string,"received_on": string,"request_id"?: string | null,"supplier_id"?: string | null
                  }
                  Update: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivery_note_number"?: string | null,"facility_id"?: string,"id"?: string,"invoice_number"?: string | null,"kind"?: string,"notes"?: string | null,"organization_id"?: string,"purchase_order_id"?: string | null,"receipt_number"?: string,"received_by"?: string,"received_on"?: string,"request_id"?: string | null,"supplier_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_receipts_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_receipts_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_receipts_order"
      columns: ["purchase_order_id","facility_id","supplier_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id","facility_id","supplier_id"]
    },{
      foreignKeyName: "store_receipts_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_receipts_received_by_fkey"
      columns: ["received_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_receipts_supplier_same_org"
      columns: ["supplier_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_suppliers"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"store_request_items": {
                  Row: {
                    "asked_factor": number | null,"asked_unit": string | null,"created_at": string,"created_by": string | null,"description": string,"id": string,"item_id": string | null,"line_no": number,"note": string | null,"organization_id": string,"quantity_requested": number,"quantity_served": number,"store_request_id": string,"unit_label": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "asked_factor"?: number | null,"asked_unit"?: string | null,"created_at"?: string,"created_by"?: string | null,"description": string,"id"?: string,"item_id"?: string | null,"line_no": number,"note"?: string | null,"organization_id": string,"quantity_requested": number,"quantity_served"?: number,"store_request_id": string,"unit_label": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "asked_factor"?: number | null,"asked_unit"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string,"id"?: string,"item_id"?: string | null,"line_no"?: number,"note"?: string | null,"organization_id"?: string,"quantity_requested"?: number,"quantity_served"?: number,"store_request_id"?: string,"unit_label"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_request_items_item_same_org"
      columns: ["item_id","organization_id"]
isOneToOne: false
      referencedRelation: "store_items"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_request_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_request_items_store_request_id_fkey"
      columns: ["store_request_id"]
isOneToOne: false
      referencedRelation: "store_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"store_requests": {
                  Row: {
                    "created_at": string,"created_by": string | null,"destination": string,"end_reason": string | null,"ended_at": string | null,"ended_by": string | null,"facility_id": string,"id": string,"organization_id": string,"priority": string,"reason": string,"request_id": string | null,"request_number": string,"requested_at": string,"requested_by": string,"service_id": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"destination": string,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"priority"?: string,"reason": string,"request_id"?: string | null,"request_number": string,"requested_at"?: string,"requested_by": string,"service_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"destination"?: string,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"priority"?: string,"reason"?: string,"request_id"?: string | null,"request_number"?: string,"requested_at"?: string,"requested_by"?: string,"service_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_requests_ended_by_fkey"
      columns: ["ended_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_requests_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "store_requests_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_requests_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_requests_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    }
                  ]
                },"store_units": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string | null,"id": string,"is_active": boolean,"name": string,"organization_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_units_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"supplier_invoice_asset_dues": {
                  Row: {
                    "account_id": string,"amount": number,"id": string,"organization_id": string,"supplier_invoice_id": string,"supplier_payment_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"amount": number,"id"?: string,"organization_id": string,"supplier_invoice_id": string,"supplier_payment_id"?: string | null
                  }
                  Update: {
                    "account_id"?: string,"amount"?: number,"id"?: string,"organization_id"?: string,"supplier_invoice_id"?: string,"supplier_payment_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "supplier_invoice_asset_dues_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounting_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_invoice_asset_dues_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_invoice_asset_dues_supplier_invoice_id_fkey"
      columns: ["supplier_invoice_id"]
isOneToOne: false
      referencedRelation: "supplier_invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_invoice_asset_dues_supplier_payment_id_fkey"
      columns: ["supplier_payment_id"]
isOneToOne: false
      referencedRelation: "supplier_payments"
      referencedColumns: ["id"]
    }
                  ]
                },"supplier_invoice_items": {
                  Row: {
                    "created_at": string,"description": string,"facility_id": string,"id": string,"line_number": number,"line_subtotal": number,"line_tax": number,"organization_id": string,"price_includes_tax": boolean,"purchase_order_item_id": string | null,"quantity": number,"supplier_invoice_id": string,"tax_rate": number,"unit_label": string | null,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"facility_id": string,"id"?: string,"line_number": number,"line_subtotal"?: never,"line_tax"?: never,"organization_id": string,"price_includes_tax"?: boolean,"purchase_order_item_id"?: string | null,"quantity": number,"supplier_invoice_id": string,"tax_rate"?: number,"unit_label"?: string | null,"unit_price": number
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"facility_id"?: string,"id"?: string,"line_number"?: number,"line_subtotal"?: never,"line_tax"?: never,"organization_id"?: string,"price_includes_tax"?: boolean,"purchase_order_item_id"?: string | null,"quantity"?: number,"supplier_invoice_id"?: string,"tax_rate"?: number,"unit_label"?: string | null,"unit_price"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "supplier_invoice_items_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "supplier_invoice_items_invoice"
      columns: ["supplier_invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "supplier_invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "supplier_invoice_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_invoice_items_purchase_order_item_id_fkey"
      columns: ["purchase_order_item_id"]
isOneToOne: false
      referencedRelation: "purchase_order_items"
      referencedColumns: ["id"]
    }
                  ]
                },"supplier_invoices": {
                  Row: {
                    "aib_amount": number,"approval_threshold": number,"approved_at": string | null,"created_at": string,"created_by": string | null,"decision_issues": Json | null,"deduction": number,"delivery_fee": number,"direction_at": string | null,"direction_by": string | null,"direction_note": string | null,"direction_required": boolean,"due_date": string,"end_reason": string | null,"ended_at": string | null,"ended_by": string | null,"facility_id": string,"finance_at": string | null,"finance_by": string | null,"finance_note": string | null,"id": string,"invoice_date": string,"invoice_number": string,"notes": string | null,"organization_id": string,"purchase_order_id": string | null,"recorded_at": string,"recorded_by": string,"reference_key": string,"replaces_id": string | null,"rounding": number,"status": string,"subject": string | null,"submission_hash": string | null,"submission_id": string | null,"subtotal": number,"supplier_id": string,"supplier_name": string,"supplier_reference": string,"tax_amount": number,"total_amount": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "aib_amount"?: number,"approval_threshold": number,"approved_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"decision_issues"?: Json | null,"deduction"?: number,"delivery_fee"?: number,"direction_at"?: string | null,"direction_by"?: string | null,"direction_note"?: string | null,"direction_required"?: boolean,"due_date": string,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id": string,"finance_at"?: string | null,"finance_by"?: string | null,"finance_note"?: string | null,"id"?: string,"invoice_date": string,"invoice_number": string,"notes"?: string | null,"organization_id": string,"purchase_order_id"?: string | null,"recorded_at"?: string,"recorded_by": string,"reference_key"?: never,"replaces_id"?: string | null,"rounding"?: number,"status"?: string,"subject"?: string | null,"submission_hash"?: string | null,"submission_id"?: string | null,"subtotal": number,"supplier_id": string,"supplier_name": string,"supplier_reference": string,"tax_amount": number,"total_amount": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "aib_amount"?: number,"approval_threshold"?: number,"approved_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"decision_issues"?: Json | null,"deduction"?: number,"delivery_fee"?: number,"direction_at"?: string | null,"direction_by"?: string | null,"direction_note"?: string | null,"direction_required"?: boolean,"due_date"?: string,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id"?: string,"finance_at"?: string | null,"finance_by"?: string | null,"finance_note"?: string | null,"id"?: string,"invoice_date"?: string,"invoice_number"?: string,"notes"?: string | null,"organization_id"?: string,"purchase_order_id"?: string | null,"recorded_at"?: string,"recorded_by"?: string,"reference_key"?: never,"replaces_id"?: string | null,"rounding"?: number,"status"?: string,"subject"?: string | null,"submission_hash"?: string | null,"submission_id"?: string | null,"subtotal"?: number,"supplier_id"?: string,"supplier_name"?: string,"supplier_reference"?: string,"tax_amount"?: number,"total_amount"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "supplier_invoices_direction_by_fkey"
      columns: ["direction_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_invoices_ended_by_fkey"
      columns: ["ended_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_invoices_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "supplier_invoices_finance_by_fkey"
      columns: ["finance_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_invoices_order"
      columns: ["purchase_order_id","facility_id","supplier_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id","facility_id","supplier_id"]
    },{
      foreignKeyName: "supplier_invoices_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_invoices_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_invoices_replaces"
      columns: ["replaces_id","facility_id"]
isOneToOne: false
      referencedRelation: "supplier_invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "supplier_invoices_supplier_same_org"
      columns: ["supplier_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_suppliers"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"supplier_payment_lines": {
                  Row: {
                    "amount": number,"created_at": string,"facility_id": string,"id": string,"organization_id": string,"supplier_invoice_id": string,"supplier_payment_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"facility_id": string,"id"?: string,"organization_id": string,"supplier_invoice_id": string,"supplier_payment_id": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"supplier_invoice_id"?: string,"supplier_payment_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "supplier_payment_lines_invoice"
      columns: ["supplier_invoice_id","facility_id"]
isOneToOne: false
      referencedRelation: "supplier_invoices"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "supplier_payment_lines_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_payment_lines_payment"
      columns: ["supplier_payment_id","facility_id"]
isOneToOne: false
      referencedRelation: "supplier_payments"
      referencedColumns: ["id","facility_id"]
    }
                  ]
                },"supplier_payments": {
                  Row: {
                    "amount": number,"beneficiary": string | null,"cash_session_id": string | null,"created_at": string,"created_by": string | null,"direction_at": string | null,"direction_by": string | null,"direction_required": boolean,"end_reason": string | null,"ended_at": string | null,"ended_by": string | null,"facility_id": string,"fees": number,"finance_at": string | null,"finance_by": string | null,"id": string,"method": string,"notes": string | null,"organization_id": string,"paid_at": string | null,"paid_by": string | null,"paid_on": string | null,"payment_number": string,"recorded_at": string,"recorded_by": string,"reference": string | null,"status": string,"submission_hash": string | null,"submission_id": string | null,"supplier_id": string,"supplier_name": string,"treasury_account_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"beneficiary"?: string | null,"cash_session_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"direction_at"?: string | null,"direction_by"?: string | null,"direction_required": boolean,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id": string,"fees"?: number,"finance_at"?: string | null,"finance_by"?: string | null,"id"?: string,"method": string,"notes"?: string | null,"organization_id": string,"paid_at"?: string | null,"paid_by"?: string | null,"paid_on"?: string | null,"payment_number": string,"recorded_at"?: string,"recorded_by": string,"reference"?: string | null,"status": string,"submission_hash"?: string | null,"submission_id"?: string | null,"supplier_id": string,"supplier_name": string,"treasury_account_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"beneficiary"?: string | null,"cash_session_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"direction_at"?: string | null,"direction_by"?: string | null,"direction_required"?: boolean,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"facility_id"?: string,"fees"?: number,"finance_at"?: string | null,"finance_by"?: string | null,"id"?: string,"method"?: string,"notes"?: string | null,"organization_id"?: string,"paid_at"?: string | null,"paid_by"?: string | null,"paid_on"?: string | null,"payment_number"?: string,"recorded_at"?: string,"recorded_by"?: string,"reference"?: string | null,"status"?: string,"submission_hash"?: string | null,"submission_id"?: string | null,"supplier_id"?: string,"supplier_name"?: string,"treasury_account_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "supplier_payments_account"
      columns: ["treasury_account_id","organization_id"]
isOneToOne: false
      referencedRelation: "accounting_accounts"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "supplier_payments_direction_by_fkey"
      columns: ["direction_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_payments_ended_by_fkey"
      columns: ["ended_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_payments_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "supplier_payments_finance_by_fkey"
      columns: ["finance_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_payments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_payments_paid_by_fkey"
      columns: ["paid_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_payments_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_payments_session"
      columns: ["cash_session_id","facility_id"]
isOneToOne: false
      referencedRelation: "cash_sessions"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "supplier_payments_supplier_same_org"
      columns: ["supplier_id","organization_id"]
isOneToOne: false
      referencedRelation: "pharmacy_suppliers"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"surgeries": {
                  Row: {
                    "aborted_reason": string | null,"anesthesia_start_at": string | null,"anesthetist_id": string | null,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"closed_at": string | null,"closure_at": string | null,"created_at": string,"created_by": string | null,"death_corrected_at": string | null,"death_corrected_by": string | null,"death_correction_reason": string | null,"encounter_id": string | null,"facility_id": string,"id": string,"incision_at": string | null,"indication": string,"operating_room_id": string | null,"organization_id": string,"outcome_destination": string | null,"patient_id": string,"patient_in_room_at": string | null,"patient_out_room_at": string | null,"planned_duration_minutes": number | null,"planned_start_at": string | null,"procedure_id": string,"request_notes": string | null,"requested_at": string,"requested_by": string,"scheduled_at": string | null,"scheduled_by": string | null,"status": string,"surgeon_id": string | null,"surgery_number": string,"updated_at": string,"updated_by": string | null,"urgency": string
                  }
                  ComputedFields: never
                  Insert: {
                    "aborted_reason"?: string | null,"anesthesia_start_at"?: string | null,"anesthetist_id"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"closed_at"?: string | null,"closure_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"death_corrected_at"?: string | null,"death_corrected_by"?: string | null,"death_correction_reason"?: string | null,"encounter_id"?: string | null,"facility_id": string,"id"?: string,"incision_at"?: string | null,"indication": string,"operating_room_id"?: string | null,"organization_id": string,"outcome_destination"?: string | null,"patient_id": string,"patient_in_room_at"?: string | null,"patient_out_room_at"?: string | null,"planned_duration_minutes"?: number | null,"planned_start_at"?: string | null,"procedure_id": string,"request_notes"?: string | null,"requested_at"?: string,"requested_by": string,"scheduled_at"?: string | null,"scheduled_by"?: string | null,"status"?: string,"surgeon_id"?: string | null,"surgery_number": string,"updated_at"?: string,"updated_by"?: string | null,"urgency": string
                  }
                  Update: {
                    "aborted_reason"?: string | null,"anesthesia_start_at"?: string | null,"anesthetist_id"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"closed_at"?: string | null,"closure_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"death_corrected_at"?: string | null,"death_corrected_by"?: string | null,"death_correction_reason"?: string | null,"encounter_id"?: string | null,"facility_id"?: string,"id"?: string,"incision_at"?: string | null,"indication"?: string,"operating_room_id"?: string | null,"organization_id"?: string,"outcome_destination"?: string | null,"patient_id"?: string,"patient_in_room_at"?: string | null,"patient_out_room_at"?: string | null,"planned_duration_minutes"?: number | null,"planned_start_at"?: string | null,"procedure_id"?: string,"request_notes"?: string | null,"requested_at"?: string,"requested_by"?: string,"scheduled_at"?: string | null,"scheduled_by"?: string | null,"status"?: string,"surgeon_id"?: string | null,"surgery_number"?: string,"updated_at"?: string,"updated_by"?: string | null,"urgency"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "surgeries_anesthetist_id_fkey"
      columns: ["anesthetist_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "surgeries_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "surgeries_death_corrected_by_fkey"
      columns: ["death_corrected_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "surgeries_encounter_coherent"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "surgeries_facility_same_org"
      columns: ["facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "surgeries_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "surgeries_patient_same_org"
      columns: ["patient_id","organization_id"]
isOneToOne: false
      referencedRelation: "patients"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "surgeries_procedure_same_org"
      columns: ["procedure_id","organization_id"]
isOneToOne: false
      referencedRelation: "surgical_procedures"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "surgeries_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "surgeries_room_same_facility"
      columns: ["operating_room_id","facility_id"]
isOneToOne: false
      referencedRelation: "operating_rooms"
      referencedColumns: ["id","facility_id"]
    },{
      foreignKeyName: "surgeries_scheduled_by_fkey"
      columns: ["scheduled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "surgeries_surgeon_id_fkey"
      columns: ["surgeon_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"surgery_addenda": {
                  Row: {
                    "author_id": string,"content": string,"created_at": string,"created_by": string | null,"document": string,"facility_id": string,"id": string,"organization_id": string,"surgery_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"content": string,"created_at"?: string,"created_by"?: string | null,"document": string,"facility_id": string,"id"?: string,"organization_id": string,"surgery_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "author_id"?: string,"content"?: string,"created_at"?: string,"created_by"?: string | null,"document"?: string,"facility_id"?: string,"id"?: string,"organization_id"?: string,"surgery_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "surgery_addenda_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "surgery_addenda_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "surgery_addenda_surgery"
      columns: ["surgery_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id","facility_id","organization_id"]
    }
                  ]
                },"surgery_team_members": {
                  Row: {
                    "created_at": string,"created_by": string | null,"external_name": string | null,"facility_id": string,"id": string,"organization_id": string,"surgery_id": string,"team_role": string,"updated_at": string,"updated_by": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"external_name"?: string | null,"facility_id": string,"id"?: string,"organization_id": string,"surgery_id": string,"team_role": string,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"external_name"?: string | null,"facility_id"?: string,"id"?: string,"organization_id"?: string,"surgery_id"?: string,"team_role"?: string,"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "surgery_team_members_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "surgery_team_members_surgery"
      columns: ["surgery_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id","facility_id","organization_id"]
    },{
      foreignKeyName: "surgery_team_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"surgical_procedures": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"default_duration_minutes": number,"id": string,"is_active": boolean,"is_caesarean": boolean,"name": string,"off_with_service": boolean,"organization_id": string,"service_catalog_id": string | null,"specialty": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"default_duration_minutes"?: number,"id"?: string,"is_active"?: boolean,"is_caesarean"?: boolean,"name": string,"off_with_service"?: boolean,"organization_id": string,"service_catalog_id"?: string | null,"specialty": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"default_duration_minutes"?: number,"id"?: string,"is_active"?: boolean,"is_caesarean"?: boolean,"name"?: string,"off_with_service"?: boolean,"organization_id"?: string,"service_catalog_id"?: string | null,"specialty"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "surgical_procedures_catalog_same_org"
      columns: ["service_catalog_id","organization_id"]
isOneToOne: false
      referencedRelation: "service_catalog"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "surgical_procedures_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"surgical_safety_checks": {
                  Row: {
                    "completed_at": string,"completed_by": string,"created_at": string,"created_by": string | null,"facility_id": string,"id": string,"items": NonNullable<Json>,"notes": string | null,"organization_id": string,"phase": string,"surgery_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string,"completed_by": string,"created_at"?: string,"created_by"?: string | null,"facility_id": string,"id"?: string,"items": NonNullable<Json>,"notes"?: string | null,"organization_id": string,"phase": string,"surgery_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "completed_at"?: string,"completed_by"?: string,"created_at"?: string,"created_by"?: string | null,"facility_id"?: string,"id"?: string,"items"?: NonNullable<Json>,"notes"?: string | null,"organization_id"?: string,"phase"?: string,"surgery_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "surgical_safety_checks_completed_by_fkey"
      columns: ["completed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "surgical_safety_checks_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "surgical_safety_checks_surgery"
      columns: ["surgery_id","facility_id","organization_id"]
isOneToOne: false
      referencedRelation: "surgeries"
      referencedColumns: ["id","facility_id","organization_id"]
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
                },"visit_type_changes": {
                  Row: {
                    "changed_at": string,"changed_by": string,"created_at": string,"created_by": string | null,"encounter_id": string,"facility_id": string,"from_type_id": string | null,"id": string,"invoice_id": string | null,"organization_id": string,"paid_amount": number,"patient_id": string,"price_gap": number,"service_catalog_id": string,"to_type_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string,"changed_by": string,"created_at"?: string,"created_by"?: string | null,"encounter_id": string,"facility_id": string,"from_type_id"?: string | null,"id"?: string,"invoice_id"?: string | null,"organization_id": string,"paid_amount"?: number,"patient_id": string,"price_gap"?: number,"service_catalog_id": string,"to_type_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "changed_at"?: string,"changed_by"?: string,"created_at"?: string,"created_by"?: string | null,"encounter_id"?: string,"facility_id"?: string,"from_type_id"?: string | null,"id"?: string,"invoice_id"?: string | null,"organization_id"?: string,"paid_amount"?: number,"patient_id"?: string,"price_gap"?: number,"service_catalog_id"?: string,"to_type_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "visit_type_changes_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "visit_type_changes_encounter"
      columns: ["encounter_id","facility_id","patient_id"]
isOneToOne: false
      referencedRelation: "encounters"
      referencedColumns: ["id","facility_id","patient_id"]
    },{
      foreignKeyName: "visit_type_changes_from_type_id_fkey"
      columns: ["from_type_id"]
isOneToOne: false
      referencedRelation: "visit_types"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "visit_type_changes_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoice_balances"
      referencedColumns: ["invoice_id"]
    },{
      foreignKeyName: "visit_type_changes_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "visit_type_changes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "visit_type_changes_service_catalog_id_fkey"
      columns: ["service_catalog_id"]
isOneToOne: false
      referencedRelation: "service_catalog"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "visit_type_changes_to_type_id_fkey"
      columns: ["to_type_id"]
isOneToOne: false
      referencedRelation: "visit_types"
      referencedColumns: ["id"]
    }
                  ]
                },"visit_type_receivers": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"organization_id": string,"practitioner_id": string | null,"role_id": string | null,"visit_type_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"practitioner_id"?: string | null,"role_id"?: string | null,"visit_type_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"practitioner_id"?: string | null,"role_id"?: string | null,"visit_type_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "visit_type_receivers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "visit_type_receivers_practitioner_id_fkey"
      columns: ["practitioner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "visit_type_receivers_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "visit_type_receivers_type_same_org"
      columns: ["visit_type_id","organization_id"]
isOneToOne: false
      referencedRelation: "visit_types"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"visit_types": {
                  Row: {
                    "created_at": string,"created_by": string | null,"display_order": number,"id": string,"is_active": boolean,"kind": string,"name": string,"organization_id": string,"service_catalog_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"display_order"?: number,"id"?: string,"is_active"?: boolean,"kind"?: string,"name": string,"organization_id": string,"service_catalog_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"display_order"?: number,"id"?: string,"is_active"?: boolean,"kind"?: string,"name"?: string,"organization_id"?: string,"service_catalog_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "visit_types_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "visit_types_service_same_org"
      columns: ["service_catalog_id","organization_id"]
isOneToOne: false
      referencedRelation: "service_catalog"
      referencedColumns: ["id","organization_id"]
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
    },{
      foreignKeyName: "vital_signs_updated_by_fkey"
      columns: ["updated_by"]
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
                    "amount_paid": number | null,"amount_waived": number | null,"balance_due": number | null,"facility_id": string,"insurer_amount": number,"invoice_id": string,"patient_amount": number | null,"status": string,"total_amount": number
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "abandon_consultation":
{ Args: { "p_consultation_id": string,"p_expected_updated_at": string,"p_next": string,"p_reason": string }; Returns: {
              "abandon_reason": string | null,
"abandoned_at": string | null,
"abandoned_by": string | null,
"clinical_notes": string | null,
"consultation_date": string,
"consultation_number": string,
"created_at": string,
"created_by": string | null,
"doctor_id": string,
"encounter_id": string,
"facility_id": string,
"follow_up_date": string | null,
"history_of_illness": string | null,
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
"abort_surgery":
{ Args: { "p_at"?: string,"p_destination": string,"p_reason": string,"p_surgery_id": string }; Returns: {
              "aborted_reason": string | null,
"anesthesia_start_at": string | null,
"anesthetist_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"closed_at": string | null,
"closure_at": string | null,
"created_at": string,
"created_by": string | null,
"death_corrected_at": string | null,
"death_corrected_by": string | null,
"death_correction_reason": string | null,
"encounter_id": string | null,
"facility_id": string,
"id": string,
"incision_at": string | null,
"indication": string,
"operating_room_id": string | null,
"organization_id": string,
"outcome_destination": string | null,
"patient_id": string,
"patient_in_room_at": string | null,
"patient_out_room_at": string | null,
"planned_duration_minutes": number | null,
"planned_start_at": string | null,
"procedure_id": string,
"request_notes": string | null,
"requested_at": string,
"requested_by": string,
"scheduled_at": string | null,
"scheduled_by": string | null,
"status": string,
"surgeon_id": string | null,
"surgery_number": string,
"updated_at": string,
"updated_by": string | null,
"urgency": string
            }
                          SetofOptions: {
        from: "*"
        to: "surgeries"
        isOneToOne: true
        isSetofReturn: false
      } },
"absences":
{ Args: { "p_facility_id": string,"p_from": string,"p_to": string }; Returns: {
              "employee_id": string,"end_date": string,"start_date": string
            }[]
                           },
"accounting_entry_details":
{ Args: { "p_entry_ids": (string)[] }; Returns: {
              "account_id": string,"account_name": string,"account_number": string,"auxiliary_id": string,"auxiliary_name": string,"credit": number,"debit": number,"description": string,"entry_id": string,"line_number": number
            }[]
                           },
"accounting_period_checks":
{ Args: { "p_period_id": string }; Returns: {
              "code": string,"detail": string,"is_blocking": boolean,"items": number
            }[]
                           },
"accounting_to_post":
{ Args: { "p_facility_id": string }; Returns: {
              "amount": number,"cost_amount": number,"detail": string,"message": string,"operation_date": string,"party": string,"reason": string,"reference": string,"source_event": string,"source_id": string,"source_type": string,"suggested_account_id": string
            }[]
                           },
"accounting_usages":
{ Args: Record<PropertyKey, never>; Returns: {
              "account_class": number,"account_id": string,"auxiliary_type": string,"code": string,"default_code": string,"is_optional": boolean,"method_name": string
            }[]
                           },
"add_asset_inventory_extra":
{ Args: { "p_description": string,"p_inventory_id": string,"p_location"?: string }; Returns: {
              "created_at": string,
"created_by": string | null,
"description": string,
"facility_id": string,
"id": string,
"inventory_id": string,
"location": string | null,
"organization_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "asset_inventory_extras"
        isOneToOne: true
        isSetofReturn: false
      } },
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
"add_discharge_addendum":
{ Args: { "p_content": string,"p_discharge_id": string,"p_request_id"?: string }; Returns: {
              "author_id": string,
"client_request_id": string | null,
"content": string,
"created_at": string,
"created_by": string | null,
"discharge_id": string,
"facility_id": string,
"id": string,
"organization_id": string,
"request_hash": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "discharge_addenda"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_health_supplier":
{ Args: { "p_supplier_id": string }; Returns: {
              "address": string | null,
"approved_at": string | null,
"approved_by": string | null,
"authorization_expires_on": string | null,
"authorization_reference": string | null,
"contact_name": string | null,
"contact_phone": string | null,
"created_at": string,
"created_by": string | null,
"email": string | null,
"first_approved_at": string | null,
"first_approved_by": string | null,
"id": string,
"name": string,
"notes": string | null,
"organization_id": string,
"payment_days": number | null,
"phone": string | null,
"status": string,
"status_reason": string | null,
"supplier_type": string,
"supplies_health_products": boolean,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_suppliers"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_maternity_addendum":
{ Args: { "p_content": string,"p_document": string,"p_document_id": string }; Returns: {
              "author_id": string,
"content": string,
"created_at": string,
"created_by": string | null,
"document": string,
"document_id": string,
"facility_id": string,
"id": string,
"organization_id": string,
"pregnancy_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "maternity_addenda"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_patient_allergy":
{ Args: { "p_atc_code"?: string,"p_category": string,"p_patient_id": string,"p_reaction"?: string,"p_severity"?: string,"p_substance": string }; Returns: {
              "atc_code": string | null,
"category": string,
"close_reason": string | null,
"closed_at": string | null,
"closed_by": string | null,
"created_at": string,
"created_by": string | null,
"id": string,
"organization_id": string,
"patient_id": string,
"reaction": string | null,
"recorded_at": string,
"recorded_by": string,
"severity": string | null,
"status": string,
"substance": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "patient_allergies"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_patient_history_item":
{ Args: { "p_category": string,"p_diagnosis_id"?: string,"p_label"?: string,"p_notes"?: string,"p_onset_year"?: number,"p_patient_id": string }; Returns: {
              "category": string,
"close_reason": string | null,
"closed_at": string | null,
"closed_by": string | null,
"created_at": string,
"created_by": string | null,
"diagnosis_id": string | null,
"id": string,
"label": string,
"notes": string | null,
"onset_year": number | null,
"organization_id": string,
"patient_id": string,
"recorded_at": string,
"recorded_by": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "patient_history_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_patient_insurance":
{ Args: { "p_card_number": string,"p_insurer_id": string,"p_patient_id": string,"p_policy_number"?: string,"p_rates"?: Json,"p_replaces_id"?: string,"p_subscriber_name"?: string,"p_valid_from": string,"p_valid_to": string }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"card_number": string,
"created_at": string,
"created_by": string | null,
"id": string,
"insurer_id": string,
"organization_id": string,
"patient_id": string,
"policy_number": string | null,
"replaced_at": string | null,
"replaced_by": string | null,
"replaces_id": string | null,
"status": string,
"subscriber_name": string | null,
"updated_at": string,
"updated_by": string | null,
"valid_from": string,
"valid_to": string
            }
                          SetofOptions: {
        from: "*"
        to: "patient_insurances"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_patient_treatment":
{ Args: { "p_free_text"?: string,"p_medication_id"?: string,"p_patient_id": string,"p_posology"?: string,"p_reason"?: string,"p_started_on"?: string }; Returns: {
              "close_reason": string | null,
"closed_at": string | null,
"closed_by": string | null,
"created_at": string,
"created_by": string | null,
"ended_on": string | null,
"free_text": string | null,
"id": string,
"medication_id": string | null,
"organization_id": string,
"patient_id": string,
"posology": string | null,
"reason": string | null,
"recorded_at": string,
"recorded_by": string,
"started_on": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "patient_treatments"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_payroll_input":
{ Args: { "p_amount": number,"p_employee_id": string,"p_kind": string,"p_label": string,"p_run_id": string }; Returns: undefined
                           },
"add_pharmacy_inventory_batch":
{ Args: { "p_batch_id": string,"p_id": string }; Returns: {
              "batch_id": string,
"counted_at": string | null,
"counted_by": string | null,
"counted_quantity": number | null,
"created_at": string,
"created_by": string | null,
"difference": number | null,
"difference_value": number | null,
"facility_id": string,
"id": string,
"inventory_id": string,
"organization_id": string,
"product_id": string,
"reason": string | null,
"theoretical_quantity": number | null,
"unit_cost": number | null,
"updated_at": string,
"updated_by": string | null,
"variance_category": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_inventory_lines"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_practitioner_absence":
{ Args: { "p_ends_at": string,"p_facility_id": string,"p_practitioner_id": string,"p_reason"?: string,"p_starts_at": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"ends_at": string,
"facility_id": string,
"id": string,
"organization_id": string,
"practitioner_id": string,
"reason": string | null,
"starts_at": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "practitioner_absences"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_surgery_addendum":
{ Args: { "p_content": string,"p_document": string,"p_surgery_id": string }; Returns: {
              "author_id": string,
"content": string,
"created_at": string,
"created_by": string | null,
"document": string,
"facility_id": string,
"id": string,
"organization_id": string,
"surgery_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "surgery_addenda"
        isOneToOne: true
        isSetofReturn: false
      } },
"admission_billing":
{ Args: { "p_admission_id": string }; Returns: Json
                           },
"admissions_to_bill":
{ Args: { "p_facility_id": string }; Returns: {
              "admission_id": string,"admission_number": string,"admitted_at": string,"as_of": string,"discharged_at": string,"items": Json,"patient_id": string,"patient_name": string,"patient_number": string,"remaining": number,"service_name": string,"status": string
            }[]
                           },
"admissions_waiting":
{ Args: { "p_facility_id": string }; Returns: {
              "admission_id": string,"admission_number": string,"admission_type": string,"attending_doctor_name": string,"patient_birth_date": string,"patient_birth_estimated": boolean,"patient_deceased": boolean,"patient_first_name": string,"patient_gender": string,"patient_id": string,"patient_last_name": string,"patient_middle_name": string,"patient_number": string,"requested_at": string,"reserved_bed_code": string,"reserved_bed_id": string,"service_id": string,"service_name": string,"updated_at": string
            }[]
                           },
"admit_for_delivery":
{ Args: { "p_admitted_at"?: string,"p_estimated_weeks"?: number,"p_expected_due_date"?: string,"p_facility_id": string,"p_gravida"?: number,"p_labor_started_at"?: string,"p_lmp_date"?: string,"p_notes"?: string,"p_parity"?: number,"p_patient_id": string,"p_room_id"?: string }; Returns: {
              "admission_notes": string | null,
"admitted_at": string,
"admitted_by": string,
"blood_loss_ml": number | null,
"cancel_reason": string | null,
"cancel_type": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"complications": string | null,
"created_at": string,
"created_by": string | null,
"death_corrected_at": string | null,
"death_corrected_by": string | null,
"death_correction_reason": string | null,
"delivered_at": string | null,
"delivered_by": string | null,
"delivery_mode": string | null,
"delivery_notes": string | null,
"delivery_number": string,
"delivery_room_id": string | null,
"discharge_destination": string | null,
"discharge_notes": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"facility_id": string,
"gestational_age_weeks": number | null,
"id": string,
"labor_started_at": string | null,
"organization_id": string,
"oxytocin_given": boolean | null,
"patient_id": string,
"perineum": string | null,
"place_of_birth": string | null,
"placenta_complete": boolean | null,
"pregnancy_from_facility_id": string | null,
"pregnancy_from_referent_id": string | null,
"pregnancy_id": string,
"recorded_at": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "deliveries"
        isOneToOne: true
        isSetofReturn: false
      } },
"admit_patient":
{ Args: { "p_admission_id": string,"p_admitted_at"?: string,"p_bed_id": string,"p_expected_updated_at": string }; Returns: Json
                           },
"advise_purchase_request":
{ Args: { "p_expected_round": number,"p_id": string,"p_opinion": string,"p_reason": string }; Returns: undefined
                           },
"answer_verbal_emergency_care":
{ Args: { "p_care_id": string,"p_confirmed": boolean,"p_expected_updated_at": string,"p_note"?: string }; Returns: {
              "care_type": string,
"client_request_id": string | null,
"closed_at": string | null,
"closed_reason": string | null,
"created_at": string,
"created_by": string | null,
"dose": string | null,
"dose_given": string | null,
"facility_id": string,
"id": string,
"instructions": string | null,
"label": string,
"not_done_reason": string | null,
"note": string | null,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"override_reason": string | null,
"performed_at": string | null,
"performed_by": string | null,
"product_id": string | null,
"product_source": string | null,
"record_hash": string | null,
"record_request_id": string | null,
"recorded_at": string | null,
"replaces_id": string | null,
"request_hash": string | null,
"result": string | null,
"route": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"verbal_answered_at": string | null,
"verbal_note": string | null,
"verbal_status": string | null,
"visit_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "emergency_cares"
        isOneToOne: true
        isSetofReturn: false
      } },
"appointment_slots":
{ Args: { "p_facility_id": string,"p_from": string,"p_practitioner_id": string,"p_to": string }; Returns: {
              "absent": boolean,"ends_at": string,"starts_at": string,"taken": boolean
            }[]
                           },
"approve_body_release":
{ Args: { "p_facility_id": string,"p_patient_id": string,"p_reason": string }; Returns: string
                           },
"approve_pharmacy_supplier":
{ Args: { "p_authorization_expires_on": string,"p_authorization_reference": string,"p_expected_updated_at": string,"p_id": string }; Returns: {
              "address": string | null,
"approved_at": string | null,
"approved_by": string | null,
"authorization_expires_on": string | null,
"authorization_reference": string | null,
"contact_name": string | null,
"contact_phone": string | null,
"created_at": string,
"created_by": string | null,
"email": string | null,
"first_approved_at": string | null,
"first_approved_by": string | null,
"id": string,
"name": string,
"notes": string | null,
"organization_id": string,
"payment_days": number | null,
"phone": string | null,
"status": string,
"status_reason": string | null,
"supplier_type": string,
"supplies_health_products": boolean,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_suppliers"
        isOneToOne: true
        isSetofReturn: false
      } },
"asset_account_check":
{ Args: { "p_facility_id": string }; Returns: {
              "account_id": string,"account_name": string,"account_number": string,"difference": number,"ledger_balance": number,"register_balance": number
            }[]
                           },
"asset_cancelled_purchases":
{ Args: { "p_facility_id": string }; Returns: {
              "asset_id": string,"asset_name": string,"asset_number": string,"asset_status": string,"document_reference": string
            }[]
                           },
"asset_disposal_preview":
{ Args: { "p_date": string,"p_id": string }; Returns: {
              "accumulated": number,"cost": number,"net_value": number
            }[]
                           },
"asset_last_counts":
{ Args: { "p_facility_id": string }; Returns: Json
                           },
"asset_period_report":
{ Args: { "p_facility_id": string,"p_from": string,"p_to": string }; Returns: Json
                           },
"asset_sale_receivable":
{ Args: { "p_facility_id": string }; Returns: number
                           },
"asset_schedule":
{ Args: { "p_id": string,"p_year"?: number }; Returns: {
              "accumulated": number,"booked": number,"closing_net": number,"depreciation": number,"end_date": string,"opening_net": number,"start_date": string
            }[]
                           },
"assets_to_register":
{ Args: { "p_facility_id": string,"p_include_ignored"?: boolean }; Returns: {
              "account_id": string,"account_name": string,"account_number": string,"amount": number,"description": string,"document_date": string,"document_reference": string,"entry_id": string,"entry_line_id": string,"entry_number": string,"ignored_reason": string,"is_opening": boolean,"items": Json,"registered_amount": number,"remaining_amount": number,"supplier_id": string,"supplier_name": string
            }[]
                           },
"attach_imaging_file":
{ Args: { "p_file_name": string,"p_item_id": string,"p_path": string }; Returns: {
              "added_at": string,
"added_by": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"file_name": string,
"id": string,
"imaging_order_item_id": string,
"mime_type": string,
"organization_id": string,
"performance_id": string,
"size_bytes": number,
"status": string,
"storage_path": string,
"updated_at": string,
"updated_by": string | null,
"withdraw_reason": string | null,
"withdrawn_at": string | null,
"withdrawn_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_files"
        isOneToOne: true
        isSetofReturn: false
      } },
"auxiliary_aging":
{ Args: { "p_auxiliary_type": string,"p_date": string,"p_facility_id"?: string }; Returns: {
              "account_number": string,"auxiliary_id": string,"auxiliary_name": string,"balance": number,"from_opening": boolean,"oldest_date": string,"over_90": number,"up_to_30": number,"up_to_60": number,"up_to_90": number
            }[]
                           },
"auxiliary_balance":
{ Args: { "p_auxiliary_type": string,"p_date": string,"p_facility_id"?: string }; Returns: {
              "account_number": string,"auxiliary_id": string,"auxiliary_name": string,"balance": number,"credit": number,"debit": number
            }[]
                           },
"balance_sheet":
{ Args: { "p_date": string,"p_facility_id"?: string }; Returns: {
              "code": string,"gross": number,"is_total": boolean,"label": string,"net": number,"previous_net": number,"reduction": number,"side": string
            }[]
                           },
"bed_board":
{ Args: { "p_facility_id": string }; Returns: {
              "admission_id": string,"admission_number": string,"admission_status": string,"admitted_at": string,"attending_doctor_name": string,"bed_code": string,"bed_id": string,"bed_status": string,"bed_status_reason": string,"bed_type": string,"bed_updated_at": string,"expected_discharge_date": string,"occupancy": string,"occupied_since": string,"patient_birth_date": string,"patient_birth_estimated": boolean,"patient_deceased": boolean,"patient_first_name": string,"patient_gender": string,"patient_id": string,"patient_last_name": string,"patient_middle_name": string,"patient_number": string,"room_code": string,"room_floor": string,"room_id": string,"room_name": string,"room_type": string,"service_id": string,"service_name": string
            }[]
                           },
"bill_admission":
{ Args: { "p_admission_id": string,"p_amount_received"?: number,"p_cares_until"?: string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_last_night"?: string,"p_payment_method_id": string,"p_reference"?: string,"p_request_id"?: string }; Returns: Json
                           },
"bill_care_supplies":
{ Args: { "p_amount_received"?: number,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_payment_method_id": string,"p_pharmacy_request_id": string,"p_reference"?: string,"p_request_id"?: string }; Returns: Json
                           },
"bill_delivery":
{ Args: { "p_amount_received"?: number,"p_delivery_id": string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_payment_method_id": string,"p_reference"?: string,"p_request_id"?: string }; Returns: Json
                           },
"bill_document":
{ Args: { "p_amount_received"?: number,"p_charge_id": string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_payment_method_id": string,"p_reference"?: string,"p_request_id"?: string }; Returns: Json
                           },
"bill_emergency":
{ Args: { "p_amount_received"?: number,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_payment_method_id": string,"p_reference"?: string,"p_request_id"?: string,"p_until"?: string,"p_visit_id": string }; Returns: Json
                           },
"bill_forfait":
{ Args: { "p_amount_received"?: number,"p_delivery_id": string,"p_expected_advance": number,"p_expected_patient_amount": number,"p_expected_total": number,"p_installment"?: number,"p_payment_method_id"?: string,"p_reference"?: string,"p_request_id": string,"p_surgery_id": string }; Returns: Json
                           },
"bill_imaging_order":
{ Args: { "p_amount_received"?: number,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_order_id": string,"p_payment_method_id": string,"p_reference"?: string,"p_request_id"?: string }; Returns: Json
                           },
"bill_lab_order":
{ Args: { "p_amount_received"?: number,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_order_id": string,"p_payment_method_id": string,"p_reference"?: string,"p_request_id"?: string }; Returns: Json
                           },
"bill_surgery":
{ Args: { "p_amount_received"?: number,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_payment_method_id": string,"p_reference"?: string,"p_request_id"?: string,"p_surgery_id": string }; Returns: Json
                           },
"bill_together":
{ Args: { "p_amount_received"?: number,"p_expected_patient_amount"?: number,"p_expected_total": number,"p_facility_id": string,"p_patient_id": string,"p_payment_method_id": string,"p_reference"?: string,"p_request_id"?: string,"p_sources": Json }; Returns: Json
                           },
"bill_visit_complement":
{ Args: { "p_amount_received"?: number,"p_complete_ticket_id"?: string,"p_encounter_id": string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_payment_method_id": string,"p_reference"?: string,"p_request_id"?: string }; Returns: Json
                           },
"body_release_status":
{ Args: { "p_facility_id": string,"p_patient_id": string }; Returns: Json
                           },
"book_appointment":
{ Args: { "p_confirmed"?: (string)[],"p_duration_minutes"?: number,"p_facility_id": string,"p_notes"?: string,"p_patient_id": string,"p_practitioner_id": string,"p_reason": string,"p_request_id"?: string,"p_starts_at": string,"p_type"?: string }; Returns: {
              "appointment_number": string,
"appointment_type": string,
"arrived_at": string | null,
"cancel_origin": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"confirmed_at": string | null,
"confirmed_by": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"ends_at": string,
"facility_id": string,
"id": string,
"last_call_at": string | null,
"no_show_at": string | null,
"no_show_by": string | null,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"practitioner_id": string,
"reason": string,
"request_id": string | null,
"rescheduled_from_id": string | null,
"service_id": string,
"starts_at": string,
"status": string,
"unanswered_calls": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "appointments"
        isOneToOne: true
        isSetofReturn: false
      } },
"bookable_practitioners":
{ Args: { "p_facility_id": string }; Returns: {
              "agenda_id": string,"can_manage": boolean,"display_name": string,"hours": Json,"is_active": boolean,"practitioner_id": string,"receives": boolean,"service_id": string,"service_name": string,"slot_minutes": number,"updated_at": string
            }[]
                           },
"caesareans_for_delivery":
{ Args: { "p_delivery_id": string }; Returns: {
              "patient_in_room_at": string,"status": string,"surgery_id": string,"surgery_number": string
            }[]
                           },
"calculate_payroll":
{ Args: { "p_run_id": string }; Returns: undefined
                           },
"call_next_ticket":
{ Args: { "p_queue_id": string }; Returns: {
              "absent_at": string | null,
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
"returned_by": NonNullable<Json>,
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
              "absent_at": string | null,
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
"returned_by": NonNullable<Json>,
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
"cancel_admission":
{ Args: { "p_admission_id": string,"p_expected_updated_at": string,"p_reason": string }; Returns: {
              "admission_number": string,
"admission_type": string,
"admitted_at": string | null,
"admitted_by": string | null,
"allergies": string | null,
"allergies_history": NonNullable<Json>,
"attending_doctor_id": string,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"encounter_id": string | null,
"expected_discharge_date": string | null,
"facility_id": string,
"id": string,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"reason": string,
"requested_at": string,
"requested_by": string,
"requested_service_id": string | null,
"reserved_bed_id": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"time_correction_reason": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "admissions"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_appointment":
{ Args: { "p_appointment_id": string,"p_expected_updated_at": string,"p_origin": string,"p_reason": string }; Returns: {
              "appointment_number": string,
"appointment_type": string,
"arrived_at": string | null,
"cancel_origin": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"confirmed_at": string | null,
"confirmed_by": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"ends_at": string,
"facility_id": string,
"id": string,
"last_call_at": string | null,
"no_show_at": string | null,
"no_show_by": string | null,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"practitioner_id": string,
"reason": string,
"request_id": string | null,
"rescheduled_from_id": string | null,
"service_id": string,
"starts_at": string,
"status": string,
"unanswered_calls": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "appointments"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_asset":
{ Args: { "p_id": string,"p_reason": string }; Returns: {
              "acquisition_date": string,
"asset_account_id": string,
"asset_number": string,
"brand": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"category_id": string,
"condition": string,
"cost": number,
"created_at": string,
"created_by": string | null,
"custodian": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"depreciation_account_id": string | null,
"editors": (string)[],
"facility_id": string,
"funding": string,
"id": string,
"in_service_date": string | null,
"life_months": number | null,
"location": string | null,
"method": string,
"model": string | null,
"name": string,
"notes": string | null,
"opening_accumulated": number,
"opening_date": string | null,
"organization_id": string,
"parent_asset_id": string | null,
"recorded_at": string,
"recorded_by": string,
"residual_value": number,
"serial_number": string | null,
"service_id": string | null,
"source_line_id": string,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"submission_position": number | null,
"supplier_id": string | null,
"tag": string | null,
"updated_at": string,
"updated_by": string | null,
"warranty_end": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "assets"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_attendance":
{ Args: { "p_id": string,"p_reason": string }; Returns: undefined
                           },
"cancel_body_release":
{ Args: { "p_facility_id": string,"p_patient_id": string,"p_reason": string }; Returns: undefined
                           },
"cancel_contract_term":
{ Args: { "p_reason": string,"p_term_id": string }; Returns: undefined
                           },
"cancel_delivery_admission":
{ Args: { "p_delivery_id": string,"p_reason": string,"p_type": string }; Returns: {
              "admission_notes": string | null,
"admitted_at": string,
"admitted_by": string,
"blood_loss_ml": number | null,
"cancel_reason": string | null,
"cancel_type": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"complications": string | null,
"created_at": string,
"created_by": string | null,
"death_corrected_at": string | null,
"death_corrected_by": string | null,
"death_correction_reason": string | null,
"delivered_at": string | null,
"delivered_by": string | null,
"delivery_mode": string | null,
"delivery_notes": string | null,
"delivery_number": string,
"delivery_room_id": string | null,
"discharge_destination": string | null,
"discharge_notes": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"facility_id": string,
"gestational_age_weeks": number | null,
"id": string,
"labor_started_at": string | null,
"organization_id": string,
"oxytocin_given": boolean | null,
"patient_id": string,
"perineum": string | null,
"place_of_birth": string | null,
"placenta_complete": boolean | null,
"pregnancy_from_facility_id": string | null,
"pregnancy_from_referent_id": string | null,
"pregnancy_id": string,
"recorded_at": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "deliveries"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_departure":
{ Args: { "p_id": string,"p_reason": string }; Returns: {
              "accounting_id": string,
"address": string | null,
"birth_date": string,
"birth_place": string | null,
"cnss_number": string | null,
"created_at": string,
"created_by": string | null,
"departure_date": string | null,
"departure_reason": string | null,
"dependent_children": number,
"emergency_contact_name": string | null,
"emergency_contact_phone": string | null,
"emergency_contact_relation": string | null,
"employee_number": string,
"facility_id": string,
"first_name": string,
"hire_date": string,
"id": string,
"last_name": string,
"manager_id": string | null,
"marital_status": string | null,
"national_id": string | null,
"nationality": string | null,
"organization_id": string,
"pay_profile": string,
"personal_email": string | null,
"personal_phone": string | null,
"position_id": string,
"profile_id": string | null,
"service_id": string | null,
"sex": string,
"submission_id": string | null,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null,
"work_email": string | null,
"work_phone": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "employees"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_emergency_care":
{ Args: { "p_care_id": string,"p_expected_updated_at": string,"p_reason": string }; Returns: {
              "care_type": string,
"client_request_id": string | null,
"closed_at": string | null,
"closed_reason": string | null,
"created_at": string,
"created_by": string | null,
"dose": string | null,
"dose_given": string | null,
"facility_id": string,
"id": string,
"instructions": string | null,
"label": string,
"not_done_reason": string | null,
"note": string | null,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"override_reason": string | null,
"performed_at": string | null,
"performed_by": string | null,
"product_id": string | null,
"product_source": string | null,
"record_hash": string | null,
"record_request_id": string | null,
"recorded_at": string | null,
"replaces_id": string | null,
"request_hash": string | null,
"result": string | null,
"route": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"verbal_answered_at": string | null,
"verbal_note": string | null,
"verbal_status": string | null,
"visit_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "emergency_cares"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_emergency_visit":
{ Args: { "p_expected_updated_at": string,"p_reason": string,"p_visit_id": string }; Returns: Json
                           },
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
"updated_by": string | null,
"visit_type_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "encounters"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_imaging_order":
{ Args: { "p_order_id": string,"p_reason": string }; Returns: {
              "antenatal_visit_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"clinical_info": string,
"completed_at": string | null,
"consultation_id": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"external_contact": string | null,
"external_origin": string | null,
"external_prescriber": string | null,
"facility_id": string,
"id": string,
"order_number": string,
"organization_id": string,
"patient_id": string,
"prescriber_id": string | null,
"priority": string,
"request_id": string | null,
"requested_at": string,
"results_seen_at": string | null,
"results_seen_by": string | null,
"schedule_note": string | null,
"scheduled_at": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_invoice":
{ Args: { "p_invoice_id": string,"p_reason": string }; Returns: {
              "admission_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"cash_session_id": string,
"created_at": string,
"created_by": string | null,
"currency_code": string,
"delivery_id": string | null,
"emergency_visit_id": string | null,
"encounter_id": string | null,
"exchange_rate": number,
"facility_id": string,
"id": string,
"imaging_order_id": string | null,
"insurer_amount": number,
"insurer_id": string | null,
"invoice_date": string,
"invoice_number": string,
"is_grouped": boolean,
"issued_at": string,
"issued_by": string,
"lab_order_id": string | null,
"organization_id": string,
"patient_amount": number | null,
"patient_id": string,
"patient_insurance_id": string | null,
"prior_authorization_number": string | null,
"request_id": string | null,
"status": string,
"subtotal": number,
"surgery_id": string | null,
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
"cancel_lab_order":
{ Args: { "p_order_id": string,"p_reason": string }; Returns: {
              "antenatal_visit_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"clinical_info": string | null,
"completed_at": string | null,
"consultation_id": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"external_contact": string | null,
"external_origin": string | null,
"external_prescriber": string | null,
"facility_id": string,
"id": string,
"order_number": string,
"organization_id": string,
"patient_id": string,
"prescriber_id": string | null,
"priority": string,
"request_id": string | null,
"requested_at": string,
"results_seen_at": string | null,
"results_seen_by": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "lab_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_leave":
{ Args: { "p_expected_updated_at"?: string,"p_id": string,"p_reason": string }; Returns: undefined
                           },
"cancel_manual_entry":
{ Args: { "p_id": string,"p_reason": string }; Returns: {
              "accounting_period_id": string,
"created_at": string,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"description": string,
"document_date": string,
"document_reference": string,
"entry_date": string,
"entry_number": string | null,
"facility_id": string,
"fiscal_year_id": string,
"id": string,
"journal_id": string,
"organization_id": string,
"origin": string,
"posted_at": string | null,
"posted_by": string | null,
"recorded_by": string | null,
"reversal_of_entry_id": string | null,
"reversed_by_entry_id": string | null,
"source_event": string | null,
"source_id": string | null,
"source_type": string | null,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_entries"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_medical_document":
{ Args: { "p_document_id": string,"p_reason": string }; Returns: {
              "admission_id": string | null,
"antenatal_visit_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"client_request_id": string,
"consultation_id": string | null,
"content": NonNullable<Json>,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"document_number": string,
"encounter_id": string | null,
"extends_document_id": string | null,
"facility_id": string,
"id": string,
"kind": string,
"organization_id": string,
"patient_id": string,
"pregnancy_id": string | null,
"replaces_id": string | null,
"rest_from": string | null,
"rest_until": string | null,
"signed_at": string,
"signed_by": string,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "medical_documents"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_patient_insurance":
{ Args: { "p_expected_updated_at": string,"p_insurance_id": string,"p_reason": string }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"card_number": string,
"created_at": string,
"created_by": string | null,
"id": string,
"insurer_id": string,
"organization_id": string,
"patient_id": string,
"policy_number": string | null,
"replaced_at": string | null,
"replaced_by": string | null,
"replaces_id": string | null,
"status": string,
"subscriber_name": string | null,
"updated_at": string,
"updated_by": string | null,
"valid_from": string,
"valid_to": string
            }
                          SetofOptions: {
        from: "*"
        to: "patient_insurances"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_payment_deferral":
{ Args: { "p_deferral_id": string }; Returns: undefined
                           },
"cancel_payroll":
{ Args: { "p_run_id": string }; Returns: undefined
                           },
"cancel_pharmacy_inventory":
{ Args: { "p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "approval_note": string | null,
"approved_at": string | null,
"approved_by": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"counted_on": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"inventory_number": string,
"note": string | null,
"organization_id": string,
"participant_ids": (string)[],
"request_id": string | null,
"return_note": string | null,
"returned_at": string | null,
"returned_by": string | null,
"scope": string,
"started_at": string,
"started_by": string,
"status": string,
"submitted_at": string | null,
"submitted_by": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_inventories"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_pharmacy_receipt":
{ Args: { "p_reason": string,"p_receipt_id": string }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_note_number": string | null,
"facility_id": string,
"id": string,
"invoice_number": string | null,
"notes": string | null,
"order_reference": string | null,
"organization_id": string,
"receipt_number": string,
"received_by": string,
"received_on": string,
"request_id": string | null,
"store_handover_id": string | null,
"supplier_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_receipts"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_pharmacy_request":
{ Args: { "p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "care_id": string | null,
"close_reason": string | null,
"closed_at": string | null,
"closed_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"encounter_id": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"patient_id": string | null,
"priority": string,
"reason": string,
"request_id": string | null,
"request_number": string,
"requested_at": string,
"requested_by": string,
"review_note": string | null,
"reviewed_at": string | null,
"reviewed_by": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_practitioner_absence":
{ Args: { "p_absence_id": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"ends_at": string,
"facility_id": string,
"id": string,
"organization_id": string,
"practitioner_id": string,
"reason": string | null,
"starts_at": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "practitioner_absences"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_purchase_receipt":
{ Args: { "p_reason": string,"p_receipt_id": string }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_note_number": string | null,
"facility_id": string,
"id": string,
"notes": string | null,
"organization_id": string,
"purchase_order_id": string,
"receipt_number": string,
"received_by": string,
"received_on": string,
"submission_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_receipts"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_purchase_request":
{ Args: { "p_id": string,"p_reason": string }; Returns: {
              "approval_threshold": number,
"approved_at": string | null,
"content_round": number,
"created_at": string,
"created_by": string | null,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"estimated_total": number,
"facility_id": string,
"id": string,
"kind": string,
"medical": boolean,
"needed_by": string | null,
"organization_id": string,
"priced_at": string | null,
"priced_by": string | null,
"pricers": (string)[],
"priority": string,
"reason": string,
"request_number": string,
"requested_at": string,
"requested_by": string,
"round": number,
"service_id": string | null,
"status": string,
"submission_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_refund":
{ Args: { "p_reason": string,"p_refund_id": string }; Returns: {
              "amount": number,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"cash_session_id": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"invoice_id": string | null,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"paid_at": string | null,
"paid_by": string | null,
"patient_id": string,
"payment_id": string | null,
"payment_method_id": string | null,
"reason": string,
"received_by": string | null,
"reference": string | null,
"refund_number": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "refunds"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_salary_advance":
{ Args: { "p_id": string }; Returns: undefined
                           },
"cancel_staff_payment":
{ Args: { "p_id": string,"p_reason": string }; Returns: undefined
                           },
"cancel_store_exit":
{ Args: { "p_movement_id": string,"p_reason": string }; Returns: {
              "corrected_movement_id": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"handover_id": string | null,
"id": string,
"item_id": string,
"location_id": string | null,
"lot_id": string,
"moved_from_id": string | null,
"movement_type": string,
"occurred_on": string | null,
"organization_id": string,
"performed_at": string,
"performed_by": string,
"quantity": number,
"reason": string | null,
"reason_id": string | null,
"reason_label": string | null,
"request_id": string | null,
"request_item_id": string | null,
"returned_by": string | null,
"returned_movement_id": string | null,
"unit_cost": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_movements"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_store_handover":
{ Args: { "p_handover_id": string,"p_reason": string }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"client_request_id": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"handed_at": string,
"handed_by": string,
"handover_number": string,
"id": string,
"organization_id": string,
"received_at": string | null,
"received_by": string | null,
"status": string,
"store_request_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "store_handovers"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_store_receipt":
{ Args: { "p_id": string,"p_reason": string }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_note_number": string | null,
"facility_id": string,
"id": string,
"invoice_number": string | null,
"kind": string,
"notes": string | null,
"organization_id": string,
"purchase_order_id": string | null,
"receipt_number": string,
"received_by": string,
"received_on": string,
"request_id": string | null,
"supplier_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_receipts"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_store_return":
{ Args: { "p_movement_id": string,"p_reason": string }; Returns: {
              "corrected_movement_id": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"handover_id": string | null,
"id": string,
"item_id": string,
"location_id": string | null,
"lot_id": string,
"moved_from_id": string | null,
"movement_type": string,
"occurred_on": string | null,
"organization_id": string,
"performed_at": string,
"performed_by": string,
"quantity": number,
"reason": string | null,
"reason_id": string | null,
"reason_label": string | null,
"request_id": string | null,
"request_item_id": string | null,
"returned_by": string | null,
"returned_movement_id": string | null,
"unit_cost": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_movements"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_supplier_invoice":
{ Args: { "p_id": string,"p_reason": string }; Returns: {
              "aib_amount": number,
"approval_threshold": number,
"approved_at": string | null,
"created_at": string,
"created_by": string | null,
"decision_issues": Json | null,
"deduction": number,
"delivery_fee": number,
"direction_at": string | null,
"direction_by": string | null,
"direction_note": string | null,
"direction_required": boolean,
"due_date": string,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"finance_at": string | null,
"finance_by": string | null,
"finance_note": string | null,
"id": string,
"invoice_date": string,
"invoice_number": string,
"notes": string | null,
"organization_id": string,
"purchase_order_id": string | null,
"recorded_at": string,
"recorded_by": string,
"reference_key": string,
"replaces_id": string | null,
"rounding": number,
"status": string,
"subject": string | null,
"submission_hash": string | null,
"submission_id": string | null,
"subtotal": number,
"supplier_id": string,
"supplier_name": string,
"supplier_reference": string,
"tax_amount": number,
"total_amount": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "supplier_invoices"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_supplier_payment":
{ Args: { "p_id": string,"p_reason": string }; Returns: {
              "amount": number,
"beneficiary": string | null,
"cash_session_id": string | null,
"created_at": string,
"created_by": string | null,
"direction_at": string | null,
"direction_by": string | null,
"direction_required": boolean,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"fees": number,
"finance_at": string | null,
"finance_by": string | null,
"id": string,
"method": string,
"notes": string | null,
"organization_id": string,
"paid_at": string | null,
"paid_by": string | null,
"paid_on": string | null,
"payment_number": string,
"recorded_at": string,
"recorded_by": string,
"reference": string | null,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"supplier_id": string,
"supplier_name": string,
"treasury_account_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "supplier_payments"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_surgery":
{ Args: { "p_reason": string,"p_surgery_id": string }; Returns: {
              "aborted_reason": string | null,
"anesthesia_start_at": string | null,
"anesthetist_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"closed_at": string | null,
"closure_at": string | null,
"created_at": string,
"created_by": string | null,
"death_corrected_at": string | null,
"death_corrected_by": string | null,
"death_correction_reason": string | null,
"encounter_id": string | null,
"facility_id": string,
"id": string,
"incision_at": string | null,
"indication": string,
"operating_room_id": string | null,
"organization_id": string,
"outcome_destination": string | null,
"patient_id": string,
"patient_in_room_at": string | null,
"patient_out_room_at": string | null,
"planned_duration_minutes": number | null,
"planned_start_at": string | null,
"procedure_id": string,
"request_notes": string | null,
"requested_at": string,
"requested_by": string,
"scheduled_at": string | null,
"scheduled_by": string | null,
"status": string,
"surgeon_id": string | null,
"surgery_number": string,
"updated_at": string,
"updated_by": string | null,
"urgency": string
            }
                          SetofOptions: {
        from: "*"
        to: "surgeries"
        isOneToOne: true
        isSetofReturn: false
      } },
"care_plan":
{ Args: { "p_admission_id"?: string,"p_facility_id": string,"p_from": string,"p_service_id"?: string,"p_to": string }; Returns: {
              "admission_id": string,"admission_number": string,"allergies": string,"as_needed_reason": string,"bed_code": string,"care_order_id": string,"care_type": string,"done_last_24h": number,"dose": string,"dose_given": string,"earlier_not_done_reason": string,"given_products": Json,"instructions": string,"is_after_death": boolean,"is_closed": boolean,"is_overdue": boolean,"label": string,"last_done_at": string,"max_per_24h": number,"min_interval_minutes": number,"not_done_reason": string,"note": string,"order_status": string,"outcome": string,"outside_prescription": boolean,"override_reason": string,"patient_birth_date": string,"patient_birth_estimated": boolean,"patient_deceased": boolean,"patient_first_name": string,"patient_gender": string,"patient_id": string,"patient_last_name": string,"patient_middle_name": string,"patient_number": string,"performance_id": string,"performance_updated_at": string,"performed_at": string,"performed_by": string,"performer_name": string,"planned_at": string,"prescriber_name": string,"product_id": string,"product_name": string,"product_source": string,"result": string,"room_code": string,"route": string,"schedule_type": string,"start_at": string,"total_count": number
            }[]
                           },
"care_supplies_bill_lines":
{ Args: { "p_request_id": string }; Returns: {
              "dispensing_unit": string,"insured_price": number,"product_id": string,"product_name": string,"quantity": number,"request_item_id": string,"service_id": string,"unit_price": number
            }[]
                           },
"care_supplies_to_bill":
{ Args: { "p_facility_id": string }; Returns: {
              "item_count": number,"patient_id": string,"patient_name": string,"patient_number": string,"priced_total": number,"priority": string,"reason": string,"request_id": string,"request_number": string,"requested_at": string,"status": string,"unpriced_count": number
            }[]
                           },
"cash_payments_to_make":
{ Args: { "p_facility_id": string }; Returns: {
              "amount": number,"beneficiary": string,"id": string,"invoices": string,"kind": string,"payment_number": string,"recorded_at": string,"recorded_by_name": string,"supplier_name": string
            }[]
                           },
"cash_session_payouts":
{ Args: { "p_session_id": string }; Returns: {
              "amount": number,"beneficiary": string,"end_reason": string,"id": string,"invoices": string,"kind": string,"method_name": string,"method_type": string,"paid_at": string,"paid_by_name": string,"payment_number": string,"reference": string,"status": string,"supplier_name": string
            }[]
                           },
"catalog_item_history":
{ Args: { "p_service_id": string }; Returns: {
              "action": string,"changed_fields": (string)[],"new_values": Json,"occurred_at": string,"old_values": Json,"user_name": string
            }[]
                           },
"change_employee_assignment":
{ Args: { "p_date": string,"p_expected_updated_at": string,"p_id": string,"p_note": string,"p_values": Json }; Returns: {
              "accounting_id": string,
"address": string | null,
"birth_date": string,
"birth_place": string | null,
"cnss_number": string | null,
"created_at": string,
"created_by": string | null,
"departure_date": string | null,
"departure_reason": string | null,
"dependent_children": number,
"emergency_contact_name": string | null,
"emergency_contact_phone": string | null,
"emergency_contact_relation": string | null,
"employee_number": string,
"facility_id": string,
"first_name": string,
"hire_date": string,
"id": string,
"last_name": string,
"manager_id": string | null,
"marital_status": string | null,
"national_id": string | null,
"nationality": string | null,
"organization_id": string,
"pay_profile": string,
"personal_email": string | null,
"personal_phone": string | null,
"position_id": string,
"profile_id": string | null,
"service_id": string | null,
"sex": string,
"submission_id": string | null,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null,
"work_email": string | null,
"work_phone": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "employees"
        isOneToOne: true
        isSetofReturn: false
      } },
"change_leave_end":
{ Args: { "p_end": string,"p_expected_updated_at"?: string,"p_id": string,"p_reason": string }; Returns: undefined
                           },
"change_visit_type":
{ Args: { "p_current_type_id": string,"p_encounter_id": string,"p_visit_type_id": string }; Returns: Json
                           },
"check_in_appointment":
{ Args: { "p_appointment_id": string,"p_expected_updated_at": string }; Returns: {
              "appointment_number": string,
"appointment_type": string,
"arrived_at": string | null,
"cancel_origin": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"confirmed_at": string | null,
"confirmed_by": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"ends_at": string,
"facility_id": string,
"id": string,
"last_call_at": string | null,
"no_show_at": string | null,
"no_show_by": string | null,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"practitioner_id": string,
"reason": string,
"request_id": string | null,
"rescheduled_from_id": string | null,
"service_id": string,
"starts_at": string,
"status": string,
"unanswered_calls": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "appointments"
        isOneToOne: true
        isSetofReturn: false
      } },
"check_prescription":
{ Args: { "p_cares"?: Json,"p_consultation_id": string,"p_diagnoses"?: Json,"p_items"?: Json }; Returns: Json
                           },
"claim_appointment_reminders":
{ Args: { "p_channel": string,"p_limit"?: number,"p_now"?: string }; Returns: {
              "at_time": string,"day": string,"facility_name": string,"facility_phone": string,"phone": string,"reminder_id": string
            }[]
                           },
"clock_in":
{ Args: { "p_forgot_departure"?: boolean }; Returns: {
              "clocked_in_at": string,
"clocked_out_at": string | null,
"corrected_at": string | null,
"corrected_by": string | null,
"correction_reason": string | null,
"created_at": string,
"created_by": string | null,
"employee_id": string,
"facility_id": string,
"forgotten_at": string | null,
"handed_to_id": string | null,
"id": string,
"organization_id": string,
"shift_id": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "attendances"
        isOneToOne: true
        isSetofReturn: false
      } },
"clock_out":
{ Args: { "p_handed_to_id"?: string }; Returns: {
              "clocked_in_at": string,
"clocked_out_at": string | null,
"corrected_at": string | null,
"corrected_by": string | null,
"correction_reason": string | null,
"created_at": string,
"created_by": string | null,
"employee_id": string,
"facility_id": string,
"forgotten_at": string | null,
"handed_to_id": string | null,
"id": string,
"organization_id": string,
"shift_id": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "attendances"
        isOneToOne: true
        isSetofReturn: false
      } },
"close_accounting_period":
{ Args: { "p_period_id": string }; Returns: {
              "closed_at": string | null,
"closed_by": string | null,
"created_at": string,
"created_by": string | null,
"end_date": string,
"fiscal_year_id": string,
"id": string,
"locked_at": string | null,
"locked_by": string | null,
"organization_id": string,
"period_number": number,
"reopen_reason": string | null,
"reopened_at": string | null,
"reopened_by": string | null,
"start_date": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_periods"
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
"close_fiscal_year":
{ Args: { "p_expected_result": number,"p_fiscal_year_id": string }; Returns: {
              "closed_at": string | null,
"closed_by": string | null,
"code": string,
"created_at": string,
"created_by": string | null,
"end_date": string,
"id": string,
"organization_id": string,
"start_date": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "fiscal_years"
        isOneToOne: true
        isSetofReturn: false
      } },
"close_patient_medical_item":
{ Args: { "p_item_id": string,"p_kind": string,"p_reason": string,"p_status": string }; Returns: undefined
                           },
"close_pharmacy_request":
{ Args: { "p_id": string,"p_reason": string }; Returns: {
              "care_id": string | null,
"close_reason": string | null,
"closed_at": string | null,
"closed_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"encounter_id": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"patient_id": string | null,
"priority": string,
"reason": string,
"request_id": string | null,
"request_number": string,
"requested_at": string,
"requested_by": string,
"review_note": string | null,
"reviewed_at": string | null,
"reviewed_by": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"close_pregnancy":
{ Args: { "p_end_type"?: string,"p_outcome": string,"p_pregnancy_id": string,"p_reason": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"due_date_is_estimated": boolean,
"end_reason": string | null,
"end_type": string | null,
"ended_at": string | null,
"ended_by": string | null,
"expected_due_date": string | null,
"facility_id": string,
"gravida": number | null,
"hbsag_status": string | null,
"hbsag_tested_on": string | null,
"hiv_status": string | null,
"hiv_tested_on": string | null,
"id": string,
"lmp_date": string | null,
"notes": string | null,
"opened_at_admission": boolean,
"organization_id": string,
"parity": number | null,
"patient_id": string,
"pregnancy_number": string,
"prior_visits_elsewhere": number,
"referent_id": string,
"registered_by": string,
"risk_factors": string | null,
"risk_level": string,
"status": string,
"syphilis_status": string | null,
"syphilis_tested_on": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pregnancies"
        isOneToOne: true
        isSetofReturn: false
      } },
"close_purchase_request":
{ Args: { "p_id": string,"p_reason": string }; Returns: {
              "approval_threshold": number,
"approved_at": string | null,
"content_round": number,
"created_at": string,
"created_by": string | null,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"estimated_total": number,
"facility_id": string,
"id": string,
"kind": string,
"medical": boolean,
"needed_by": string | null,
"organization_id": string,
"priced_at": string | null,
"priced_by": string | null,
"pricers": (string)[],
"priority": string,
"reason": string,
"request_number": string,
"requested_at": string,
"requested_by": string,
"round": number,
"service_id": string | null,
"status": string,
"submission_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"close_unseen_emergency":
{ Args: { "p_expected_updated_at": string,"p_notes"?: string,"p_visit_id": string }; Returns: Json
                           },
"collect_lab_samples":
{ Args: { "p_order_id": string,"p_samples": Json }; Returns: {
              "collected_at": string,
"collected_by": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"lab_order_id": string,
"organization_id": string,
"reject_reason": string | null,
"rejected_at": string | null,
"rejected_by": string | null,
"sample_number": string,
"sample_type": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "lab_samples"
        isOneToOne: false
        isSetofReturn: true
      } },
"complete_consultation_review":
{ Args: { "p_model": string,"p_problem"?: string,"p_remarks"?: Json,"p_review_id": string }; Returns: undefined
                           },
"complete_invoice_normalization":
{ Args: { "p_id": string,"p_problem"?: string,"p_result"?: Json,"p_status": string }; Returns: undefined
                           },
"complete_safety_check":
{ Args: { "p_completed_at"?: string,"p_items": Json,"p_notes"?: string,"p_phase": string,"p_surgery_id": string }; Returns: {
              "completed_at": string,
"completed_by": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"items": NonNullable<Json>,
"notes": string | null,
"organization_id": string,
"phase": string,
"surgery_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "surgical_safety_checks"
        isOneToOne: true
        isSetofReturn: false
      } },
"complete_staff_payment":
{ Args: { "p_fees"?: number,"p_id": string,"p_paid_on": string,"p_reference": string }; Returns: undefined
                           },
"complete_supplier_payment":
{ Args: { "p_fees"?: number,"p_id": string,"p_paid_on": string,"p_reference": string }; Returns: {
              "amount": number,
"beneficiary": string | null,
"cash_session_id": string | null,
"created_at": string,
"created_by": string | null,
"direction_at": string | null,
"direction_by": string | null,
"direction_required": boolean,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"fees": number,
"finance_at": string | null,
"finance_by": string | null,
"id": string,
"method": string,
"notes": string | null,
"organization_id": string,
"paid_at": string | null,
"paid_by": string | null,
"paid_on": string | null,
"payment_number": string,
"recorded_at": string,
"recorded_by": string,
"reference": string | null,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"supplier_id": string,
"supplier_name": string,
"treasury_account_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "supplier_payments"
        isOneToOne: true
        isSetofReturn: false
      } },
"complete_ticket":
{ Args: { "p_ticket_id": string }; Returns: {
              "absent_at": string | null,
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
"returned_by": NonNullable<Json>,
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
"confirm_appointment":
{ Args: { "p_appointment_id": string,"p_confirmed"?: boolean,"p_expected_updated_at": string }; Returns: {
              "appointment_number": string,
"appointment_type": string,
"arrived_at": string | null,
"cancel_origin": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"confirmed_at": string | null,
"confirmed_by": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"ends_at": string,
"facility_id": string,
"id": string,
"last_call_at": string | null,
"no_show_at": string | null,
"no_show_by": string | null,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"practitioner_id": string,
"reason": string,
"request_id": string | null,
"rescheduled_from_id": string | null,
"service_id": string,
"starts_at": string,
"status": string,
"unanswered_calls": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "appointments"
        isOneToOne: true
        isSetofReturn: false
      } },
"confirm_departure":
{ Args: { "p_admission_id": string,"p_expected_updated_at": string,"p_left_at"?: string }; Returns: {
              "admission_number": string,
"admission_type": string,
"admitted_at": string | null,
"admitted_by": string | null,
"allergies": string | null,
"allergies_history": NonNullable<Json>,
"attending_doctor_id": string,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"encounter_id": string | null,
"expected_discharge_date": string | null,
"facility_id": string,
"id": string,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"reason": string,
"requested_at": string,
"requested_by": string,
"requested_service_id": string | null,
"reserved_bed_id": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"time_correction_reason": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "admissions"
        isOneToOne: true
        isSetofReturn: false
      } },
"confirm_emergency_departure":
{ Args: { "p_departed_at"?: string,"p_expected_updated_at": string,"p_visit_id": string }; Returns: Json
                           },
"consultation_care_board":
{ Args: { "p_facility_id": string }; Returns: {
              "activated_at": string,"birth_date": string,"care_id": string,"care_type": string,"consultation_id": string,"doctor_name": string,"dose": string,"due_at": string,"first_name": string,"gender": string,"instructions": string,"interval_hours": number,"label": string,"last_done_at": string,"last_name": string,"last_not_done_at": string,"last_not_done_reason": string,"patient_id": string,"patient_number": string,"phone": string,"product_id": string,"route": string,"sessions_done": number,"sessions_planned": number,"ward_name": string
            }[]
                           },
"consultation_journal":
{ Args: { "p_before"?: string,"p_facility_id": string,"p_from": string,"p_search"?: string,"p_to": string }; Returns: {
              "action": string,"consultation_number": string,"occurred_at": string,"patient_number": string,"user_name": string
            }[]
                           },
"consultation_unlinked_administrations":
{ Args: { "p_facility_id": string,"p_patient_id": string }; Returns: {
              "administered_at": string,"administered_by_name": string,"administration_id": string,"batch_number": string,"note": string,"product_id": string,"product_name": string,"quantity": number
            }[]
                           },
"contract_proposals":
{ Args: { "p_facility_id": string }; Returns: {
              "allowances": Json,"base_salary": number,"below_minimum": boolean,"contract_id": string,"contract_number": string,"contract_type": string,"effective_date": string,"employee_id": string,"employee_name": string,"employee_number": string,"end_date": string,"is_mine": boolean,"pay_profile": string,"position_name": string,"previous_allowances": number,"previous_salary": number,"previous_type": string,"reason": string,"recorded_at": string,"recorded_by": string,"recorded_by_name": string,"start_date": string,"term_id": string,"term_number": number,"trial_end_date": string,"weekly_hours": number
            }[]
                           },
"copy_schedule_week":
{ Args: { "p_facility_id": string,"p_from": string,"p_to": string }; Returns: {
              "copied": number,"skipped": number
            }[]
                           },
"correct_admission_time":
{ Args: { "p_admission_id": string,"p_admitted_at": string,"p_expected_updated_at": string,"p_reason": string }; Returns: {
              "admission_number": string,
"admission_type": string,
"admitted_at": string | null,
"admitted_by": string | null,
"allergies": string | null,
"allergies_history": NonNullable<Json>,
"attending_doctor_id": string,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"encounter_id": string | null,
"expected_discharge_date": string | null,
"facility_id": string,
"id": string,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"reason": string,
"requested_at": string,
"requested_by": string,
"requested_service_id": string | null,
"reserved_bed_id": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"time_correction_reason": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "admissions"
        isOneToOne: true
        isSetofReturn: false
      } },
"correct_delivery_death":
{ Args: { "p_delivery_id": string,"p_expected_updated_at": string,"p_newborn_id"?: string,"p_outcome": string,"p_reason": string }; Returns: Json
                           },
"correct_delivery_mode":
{ Args: { "p_delivery_id": string,"p_delivery_mode": string,"p_expected_updated_at": string,"p_reason": string }; Returns: {
              "admission_notes": string | null,
"admitted_at": string,
"admitted_by": string,
"blood_loss_ml": number | null,
"cancel_reason": string | null,
"cancel_type": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"complications": string | null,
"created_at": string,
"created_by": string | null,
"death_corrected_at": string | null,
"death_corrected_by": string | null,
"death_correction_reason": string | null,
"delivered_at": string | null,
"delivered_by": string | null,
"delivery_mode": string | null,
"delivery_notes": string | null,
"delivery_number": string,
"delivery_room_id": string | null,
"discharge_destination": string | null,
"discharge_notes": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"facility_id": string,
"gestational_age_weeks": number | null,
"id": string,
"labor_started_at": string | null,
"organization_id": string,
"oxytocin_given": boolean | null,
"patient_id": string,
"perineum": string | null,
"place_of_birth": string | null,
"placenta_complete": boolean | null,
"pregnancy_from_facility_id": string | null,
"pregnancy_from_referent_id": string | null,
"pregnancy_id": string,
"recorded_at": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "deliveries"
        isOneToOne: true
        isSetofReturn: false
      } },
"correct_discharge_death":
{ Args: { "p_admission_id": string,"p_destination"?: string,"p_discharge_type"?: string,"p_expected_updated_at": string,"p_final_diagnosis"?: string,"p_follow_up_instructions"?: string,"p_reason": string,"p_summary"?: string }; Returns: Json
                           },
"correct_emergency_death":
{ Args: { "p_destination"?: string,"p_expected_updated_at": string,"p_outcome"?: string,"p_reason": string,"p_visit_id": string }; Returns: Json
                           },
"correct_hire_date":
{ Args: { "p_date": string,"p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "accounting_id": string,
"address": string | null,
"birth_date": string,
"birth_place": string | null,
"cnss_number": string | null,
"created_at": string,
"created_by": string | null,
"departure_date": string | null,
"departure_reason": string | null,
"dependent_children": number,
"emergency_contact_name": string | null,
"emergency_contact_phone": string | null,
"emergency_contact_relation": string | null,
"employee_number": string,
"facility_id": string,
"first_name": string,
"hire_date": string,
"id": string,
"last_name": string,
"manager_id": string | null,
"marital_status": string | null,
"national_id": string | null,
"nationality": string | null,
"organization_id": string,
"pay_profile": string,
"personal_email": string | null,
"personal_phone": string | null,
"position_id": string,
"profile_id": string | null,
"service_id": string | null,
"sex": string,
"submission_id": string | null,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null,
"work_email": string | null,
"work_phone": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "employees"
        isOneToOne: true
        isSetofReturn: false
      } },
"correct_imaging_report":
{ Args: { "p_conclusion": string,"p_critical_notice": string,"p_expected_updated_at": string,"p_findings": string,"p_is_critical": boolean,"p_item_id": string,"p_reason": string,"p_technique": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"imaging_exam_id": string,
"imaging_order_id": string,
"not_done_at": string | null,
"not_done_by": string | null,
"not_done_reason": string | null,
"organization_id": string,
"performance_id": string | null,
"side": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_order_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"correct_lab_results":
{ Args: { "p_comment": string,"p_expected_updated_at": string,"p_item_id": string,"p_reason": string,"p_values": Json }; Returns: {
              "correction_reason": string | null,
"created_at": string,
"created_by": string | null,
"entered_at": string | null,
"entered_by": string | null,
"facility_id": string,
"id": string,
"interpretation": string | null,
"lab_order_id": string,
"lab_test_id": string,
"method": string | null,
"not_done_at": string | null,
"not_done_by": string | null,
"not_done_reason": string | null,
"organization_id": string,
"sample_id": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"validated_at": string | null,
"validated_by": string | null,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "lab_order_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"correct_pharmacy_batch":
{ Args: { "p_batch_id": string,"p_batch_number": string,"p_expected_updated_at": string,"p_expiry_date": string,"p_manufactured_on"?: string,"p_reason": string }; Returns: {
              "batch_number": string,
"correction_reason": string | null,
"created_at": string,
"created_by": string | null,
"expiry_date": string,
"facility_id": string,
"id": string,
"manufactured_on": string | null,
"organization_id": string,
"product_id": string,
"quantity_available": number,
"quantity_received": number,
"receipt_id": string,
"status": string,
"status_changed_at": string | null,
"status_changed_by": string | null,
"status_reason": string | null,
"supplier_id": string,
"unit_cost": number | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_batches"
        isOneToOne: true
        isSetofReturn: false
      } },
"correct_store_lot":
{ Args: { "p_batch_number": string,"p_expiry_date": string,"p_lot_id": string,"p_reason": string }; Returns: {
              "batch_number": string | null,
"correction_reason": string | null,
"counted_factor": number | null,
"counted_unit": string | null,
"created_at": string,
"created_by": string | null,
"expiry_date": string | null,
"facility_id": string,
"id": string,
"item_id": string,
"line_no": number,
"organization_id": string,
"quantity_available": number,
"quantity_received": number,
"receipt_id": string,
"unit_cost": number | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_lots"
        isOneToOne: true
        isSetofReturn: false
      } },
"correct_surgery_death":
{ Args: { "p_destination": string,"p_reason": string,"p_surgery_id": string }; Returns: Json
                           },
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
"count_assets":
{ Args: { "p_inventory_id": string,"p_lines": Json }; Returns: number
                           },
"create_invoice_and_pay":
{ Args: { "p_amount_received"?: number,"p_complete_ticket_id"?: string,"p_encounter_id"?: string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_facility_id": string,"p_items": Json,"p_patient_id": string,"p_payment_method_id": string,"p_reference"?: string,"p_request_id"?: string }; Returns: Json
                           },
"create_patient":
{ Args: { "p_address"?: string,"p_birth_date": string,"p_birth_date_is_estimated"?: boolean,"p_birth_place"?: string,"p_blood_group"?: string,"p_contact_name"?: string,"p_contact_phone"?: string,"p_contact_relationship"?: string,"p_email"?: string,"p_facility_id": string,"p_first_name": string,"p_gender": string,"p_last_name": string,"p_marital_status"?: string,"p_middle_name"?: string,"p_national_id"?: string,"p_nationality"?: string,"p_occupation"?: string,"p_phone"?: string }; Returns: {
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
"insurance_type": string,
"last_name": string,
"marital_status": string | null,
"middle_name": string | null,
"national_id": string | null,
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
"create_purchase_order":
{ Args: { "p_delivery_fee"?: number,"p_expected_on"?: string,"p_expected_total": number,"p_lines": Json,"p_notes"?: string,"p_purchase_request_id": string,"p_selection_reason"?: string,"p_submission_id"?: string,"p_supplier_id": string }; Returns: {
              "approval_amount": number | null,
"approval_order_ids": (string)[],
"created_at": string,
"created_by": string | null,
"delivery_fee": number,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"expected_on": string | null,
"facility_id": string,
"id": string,
"issued_at": string | null,
"kind": string,
"notes": string | null,
"order_date": string,
"order_number": string,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"payment_days": number | null,
"purchase_request_id": string,
"quote_id": string | null,
"reopen_reason": string | null,
"reopened_at": string | null,
"reopened_by": string | null,
"requested_by": string,
"selection_reason": string | null,
"signed_at": string | null,
"signed_by": string | null,
"status": string,
"submission_id": string | null,
"subtotal": number,
"supplier_id": string,
"supplier_name": string,
"tax_amount": number,
"total_amount": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"dashboard":
{ Args: { "p_facility_id": string,"p_role"?: string }; Returns: Json
                           },
"decide_asset_disposal":
{ Args: { "p_decision": string,"p_disposal_id": string,"p_reason"?: string }; Returns: {
              "accumulated": number | null,
"asset_id": string,
"buyer": string | null,
"confirmed_at": string | null,
"confirmed_by": string | null,
"cost": number | null,
"created_at": string,
"created_by": string | null,
"disposal_date": string,
"disposal_number": string,
"disposal_type": string,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"price": number,
"reason": string,
"recorded_by": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "asset_disposals"
        isOneToOne: true
        isSetofReturn: false
      } },
"decide_asset_inventory":
{ Args: { "p_decision": string,"p_expected_updated_at": string,"p_id": string,"p_reason"?: string }; Returns: {
              "cancel_reason": string | null,
"count_date": string,
"counters": (string)[],
"created_at": string,
"created_by": string | null,
"decided_at": string | null,
"decided_by": string | null,
"facility_id": string,
"id": string,
"inventory_number": string,
"opened_by": string,
"organization_id": string,
"return_reason": string | null,
"service_id": string | null,
"status": string,
"submitted_at": string | null,
"submitted_by": string | null,
"unassigned": boolean,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "asset_inventories"
        isOneToOne: true
        isSetofReturn: false
      } },
"decide_asset_plan":
{ Args: { "p_decision": string,"p_plan_id": string,"p_reason"?: string }; Returns: {
              "asset_id": string,
"created_at": string,
"created_by": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"depreciable_amount": number | null,
"duration_days": number | null,
"facility_id": string,
"from_date": string | null,
"id": string,
"life_months": number,
"method": string,
"opening_accumulated": number | null,
"organization_id": string,
"plan_number": number,
"reason": string | null,
"recorded_by": string,
"residual_value": number,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "asset_plans"
        isOneToOne: true
        isSetofReturn: false
      } },
"decide_asset_requests":
{ Args: { "p_accept": boolean,"p_disposal_ids": (string)[],"p_plan_ids": (string)[],"p_reason"?: string }; Returns: number
                           },
"decide_assets":
{ Args: { "p_assets": Json,"p_decision": string,"p_reason"?: string }; Returns: {
              "acquisition_date": string,
"asset_account_id": string,
"asset_number": string,
"brand": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"category_id": string,
"condition": string,
"cost": number,
"created_at": string,
"created_by": string | null,
"custodian": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"depreciation_account_id": string | null,
"editors": (string)[],
"facility_id": string,
"funding": string,
"id": string,
"in_service_date": string | null,
"life_months": number | null,
"location": string | null,
"method": string,
"model": string | null,
"name": string,
"notes": string | null,
"opening_accumulated": number,
"opening_date": string | null,
"organization_id": string,
"parent_asset_id": string | null,
"recorded_at": string,
"recorded_by": string,
"residual_value": number,
"serial_number": string | null,
"service_id": string | null,
"source_line_id": string,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"submission_position": number | null,
"supplier_id": string | null,
"tag": string | null,
"updated_at": string,
"updated_by": string | null,
"warranty_end": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "assets"
        isOneToOne: false
        isSetofReturn: true
      } },
"decide_cash_shortage":
{ Args: { "p_cash_session_id": string,"p_charged_to_cashier": boolean,"p_reason": string }; Returns: {
              "cash_session_id": string,
"charged_to_cashier": boolean,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"reason": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_cash_shortages"
        isOneToOne: true
        isSetofReturn: false
      } },
"decide_contract_term":
{ Args: { "p_decision": string,"p_reason"?: string,"p_term_id": string }; Returns: {
              "base_salary": number,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"contract_id": string,
"created_at": string,
"created_by": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"effective_date": string,
"facility_id": string,
"id": string,
"organization_id": string,
"reason": string | null,
"recorded_by": string | null,
"status": string,
"term_number": number,
"updated_at": string,
"updated_by": string | null,
"weekly_hours": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "contract_terms"
        isOneToOne: true
        isSetofReturn: false
      } },
"decide_emergency_outcome":
{ Args: { "p_admission_reason"?: string,"p_attending_doctor_id"?: string,"p_destination"?: string,"p_died_at"?: string,"p_expected_updated_at": string,"p_notes"?: string,"p_outcome": string,"p_service_id"?: string,"p_visit_id": string }; Returns: Json
                           },
"decide_funds_transfer":
{ Args: { "p_decision": string,"p_id": string,"p_reason"?: string }; Returns: {
              "amount": number,
"confirmed_at": string | null,
"confirmed_by": string | null,
"created_at": string,
"created_by": string | null,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"fees": number,
"from_account_id": string,
"id": string,
"notes": string | null,
"operation_date": string,
"organization_id": string,
"recorded_at": string,
"recorded_by": string,
"reference": string,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"to_account_id": string,
"transfer_number": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "funds_transfers"
        isOneToOne: true
        isSetofReturn: false
      } },
"decide_insurer_settlement":
{ Args: { "p_decision": string,"p_id": string,"p_reason"?: string }; Returns: {
              "amount": number,
"confirmed_at": string | null,
"confirmed_by": string | null,
"created_at": string,
"created_by": string | null,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"fees": number,
"id": string,
"insurer_id": string,
"insurer_name": string,
"notes": string | null,
"organization_id": string,
"other_amount": number,
"other_note": string | null,
"received_on": string,
"recorded_at": string,
"recorded_by": string,
"reference": string,
"settlement_number": string,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"treasury_account_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "insurer_settlements"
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
"decide_leave":
{ Args: { "p_confirm_balance"?: boolean,"p_decision": string,"p_expected_updated_at"?: string,"p_id": string,"p_note"?: string }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"departure_cancelled": string | null,
"departure_end": string | null,
"employee_id": string,
"end_date": string,
"facility_id": string,
"id": string,
"leave_type_id": string,
"manager_at": string | null,
"manager_by": string | null,
"note": string | null,
"organization_id": string,
"proof_received_on": string | null,
"start_date": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "leave_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"decide_manual_entry":
{ Args: { "p_decision": string,"p_id": string,"p_reason"?: string }; Returns: {
              "accounting_period_id": string,
"created_at": string,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"description": string,
"document_date": string,
"document_reference": string,
"entry_date": string,
"entry_number": string | null,
"facility_id": string,
"fiscal_year_id": string,
"id": string,
"journal_id": string,
"organization_id": string,
"origin": string,
"posted_at": string | null,
"posted_by": string | null,
"recorded_by": string | null,
"reversal_of_entry_id": string | null,
"reversed_by_entry_id": string | null,
"source_event": string | null,
"source_id": string | null,
"source_type": string | null,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_entries"
        isOneToOne: true
        isSetofReturn: false
      } },
"decide_overtime":
{ Args: { "p_decision": string,"p_employee_id": string,"p_expected_updated_at"?: string,"p_minutes": (number)[],"p_monday": string,"p_note": string }; Returns: undefined
                           },
"decide_payroll":
{ Args: { "p_decision": string,"p_net_total"?: number,"p_note"?: string,"p_run_id": string,"p_submitted_at"?: string }; Returns: undefined
                           },
"decide_pharmacy_supplier":
{ Args: { "p_confirm": boolean,"p_expected_updated_at"?: string,"p_id": string,"p_reason"?: string }; Returns: {
              "address": string | null,
"approved_at": string | null,
"approved_by": string | null,
"authorization_expires_on": string | null,
"authorization_reference": string | null,
"contact_name": string | null,
"contact_phone": string | null,
"created_at": string,
"created_by": string | null,
"email": string | null,
"first_approved_at": string | null,
"first_approved_by": string | null,
"id": string,
"name": string,
"notes": string | null,
"organization_id": string,
"payment_days": number | null,
"phone": string | null,
"status": string,
"status_reason": string | null,
"supplier_type": string,
"supplies_health_products": boolean,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_suppliers"
        isOneToOne: true
        isSetofReturn: false
      } },
"decide_purchase_order":
{ Args: { "p_decision": string,"p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "approval_amount": number | null,
"approval_order_ids": (string)[],
"created_at": string,
"created_by": string | null,
"delivery_fee": number,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"expected_on": string | null,
"facility_id": string,
"id": string,
"issued_at": string | null,
"kind": string,
"notes": string | null,
"order_date": string,
"order_number": string,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"payment_days": number | null,
"purchase_request_id": string,
"quote_id": string | null,
"reopen_reason": string | null,
"reopened_at": string | null,
"reopened_by": string | null,
"requested_by": string,
"selection_reason": string | null,
"signed_at": string | null,
"signed_by": string | null,
"status": string,
"submission_id": string | null,
"subtotal": number,
"supplier_id": string,
"supplier_name": string,
"tax_amount": number,
"total_amount": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"decide_purchase_request":
{ Args: { "p_decision": string,"p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "approval_threshold": number,
"approved_at": string | null,
"content_round": number,
"created_at": string,
"created_by": string | null,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"estimated_total": number,
"facility_id": string,
"id": string,
"kind": string,
"medical": boolean,
"needed_by": string | null,
"organization_id": string,
"priced_at": string | null,
"priced_by": string | null,
"pricers": (string)[],
"priority": string,
"reason": string,
"request_number": string,
"requested_at": string,
"requested_by": string,
"round": number,
"service_id": string | null,
"status": string,
"submission_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"decide_review_remark":
{ Args: { "p_decision": string,"p_remark_id": string }; Returns: {
              "decided_at": string | null,
"decided_by": string | null,
"decision": string | null,
"explanation": string,
"facility_id": string,
"id": string,
"kind": string,
"message": string,
"organization_id": string,
"position": number,
"review_id": string,
"section": string
            }
                          SetofOptions: {
        from: "*"
        to: "consultation_review_remarks"
        isOneToOne: true
        isSetofReturn: false
      } },
"decide_salary_advance":
{ Args: { "p_decision": string,"p_id": string,"p_note"?: string }; Returns: undefined
                           },
"decide_supplier_invoice":
{ Args: { "p_decision": string,"p_expected_issues"?: Json,"p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "aib_amount": number,
"approval_threshold": number,
"approved_at": string | null,
"created_at": string,
"created_by": string | null,
"decision_issues": Json | null,
"deduction": number,
"delivery_fee": number,
"direction_at": string | null,
"direction_by": string | null,
"direction_note": string | null,
"direction_required": boolean,
"due_date": string,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"finance_at": string | null,
"finance_by": string | null,
"finance_note": string | null,
"id": string,
"invoice_date": string,
"invoice_number": string,
"notes": string | null,
"organization_id": string,
"purchase_order_id": string | null,
"recorded_at": string,
"recorded_by": string,
"reference_key": string,
"replaces_id": string | null,
"rounding": number,
"status": string,
"subject": string | null,
"submission_hash": string | null,
"submission_id": string | null,
"subtotal": number,
"supplier_id": string,
"supplier_name": string,
"supplier_reference": string,
"tax_amount": number,
"total_amount": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "supplier_invoices"
        isOneToOne: true
        isSetofReturn: false
      } },
"defer_item_payment":
{ Args: { "p_kind": string,"p_source_id": string }; Returns: string
                           },
"defer_visit_payment":
{ Args: { "p_ticket_id": string }; Returns: {
              "absent_at": string | null,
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
"returned_by": NonNullable<Json>,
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
"deferred_payments":
{ Args: { "p_facility_id": string }; Returns: {
              "deferral_id": string,"deferred_at": string,"deferred_by_name": string,"own": boolean,"source_id": string
            }[]
                           },
"deliveries_to_bill":
{ Args: { "p_facility_id": string }; Returns: {
              "baby_count": number,"delivered_at": string,"delivery_id": string,"delivery_mode": string,"delivery_number": string,"discharge_destination": string,"discharged_at": string,"patient_id": string,"patient_name": string,"patient_number": string,"service_active": boolean,"service_id": string,"service_name": string,"tax_rate": number,"unit_price": number
            }[]
                           },
"delivery_advances":
{ Args: { "p_facility_id": string }; Returns: {
              "admitted_at": string,"advance_limit": number,"advance_paid": number,"delivery_id": string,"delivery_number": string,"patient_id": string,"patient_name": string,"patient_number": string,"payments": Json,"status": string
            }[]
                           },
"delivery_billing":
{ Args: { "p_delivery_id": string }; Returns: Json
                           },
"designate_pharmacy_responsible":
{ Args: { "p_facility_id": string,"p_license_number": string,"p_notes"?: string,"p_pharmacist_id": string,"p_qualification"?: string,"p_starts_on": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"designated_by": string,
"end_reason": string | null,
"ends_on": string | null,
"facility_id": string,
"id": string,
"license_number": string,
"notes": string | null,
"organization_id": string,
"pharmacist_id": string,
"qualification": string | null,
"starts_on": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_responsibles"
        isOneToOne: true
        isSetofReturn: false
      } },
"discharge_delivery":
{ Args: { "p_delivery_id": string,"p_destination": string,"p_discharged_at"?: string,"p_expected_updated_at": string,"p_newborn_outcomes"?: Json,"p_notes"?: string }; Returns: {
              "admission_notes": string | null,
"admitted_at": string,
"admitted_by": string,
"blood_loss_ml": number | null,
"cancel_reason": string | null,
"cancel_type": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"complications": string | null,
"created_at": string,
"created_by": string | null,
"death_corrected_at": string | null,
"death_corrected_by": string | null,
"death_correction_reason": string | null,
"delivered_at": string | null,
"delivered_by": string | null,
"delivery_mode": string | null,
"delivery_notes": string | null,
"delivery_number": string,
"delivery_room_id": string | null,
"discharge_destination": string | null,
"discharge_notes": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"facility_id": string,
"gestational_age_weeks": number | null,
"id": string,
"labor_started_at": string | null,
"organization_id": string,
"oxytocin_given": boolean | null,
"patient_id": string,
"perineum": string | null,
"place_of_birth": string | null,
"placenta_complete": boolean | null,
"pregnancy_from_facility_id": string | null,
"pregnancy_from_referent_id": string | null,
"pregnancy_id": string,
"recorded_at": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "deliveries"
        isOneToOne: true
        isSetofReturn: false
      } },
"document_billing":
{ Args: { "p_document_id": string }; Returns: Json
                           },
"document_register":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "can_open": boolean,"document_number": string,"facility_name": string,"id": string,"kind": string,"patient_name": string,"prints": number,"signed_at": string,"signer_name": string,"status": string
            }[]
                           },
"document_sources":
{ Args: { "p_patient_id": string }; Returns: Json
                           },
"documents_to_bill":
{ Args: { "p_facility_id": string }; Returns: {
              "charge_id": string,"deceased": boolean,"document_number": string,"insured_price": number,"is_duplicate": boolean,"issued_at": string,"patient_id": string,"patient_name": string,"patient_number": string,"service_id": string,"service_name": string,"tax_rate": number,"unit_price": number
            }[]
                           },
"emergencies_to_bill":
{ Args: { "p_facility_id": string }; Returns: {
              "arrived_at": string,"as_of": string,"deceased": boolean,"departed_at": string,"items": Json,"patient_id": string,"patient_name": string,"patient_number": string,"remaining": number,"status": string,"visit_id": string,"visit_number": string
            }[]
                           },
"emergencies_to_check":
{ Args: { "p_facility_id": string }; Returns: {
              "invoices": Json,"mismatched_cares": number,"patient_id": string,"patient_name": string,"patient_number": string,"visit_id": string,"visit_number": string
            }[]
                           },
"emergency_billing":
{ Args: { "p_visit_id": string }; Returns: Json
                           },
"emergency_board":
{ Args: { "p_facility_id": string }; Returns: {
              "allergies": string,"arrival_mode": string,"arrived_at": string,"birth_date": string,"birth_date_is_estimated": boolean,"care_started_at": string,"daily_number": number,"doctor_name": string,"encounter_id": string,"first_name": string,"gender": string,"identity_pending": boolean,"last_name": string,"location": string,"middle_name": string,"observation_since": string,"outcome": string,"patient_id": string,"patient_number": string,"reason": string,"reserved_bed": string,"see_before": string,"status": string,"triage_level": number,"triage_name": string,"triaged_at": string,"updated_at": string,"visit_id": string,"visit_number": string
            }[]
                           },
"emergency_doctors":
{ Args: { "p_facility_id": string }; Returns: {
              "display_name": string,"user_id": string
            }[]
                           },
"emergency_unlinked_administrations":
{ Args: { "p_visit_id": string }; Returns: {
              "administered_at": string,"administered_by_name": string,"administration_id": string,"batch_number": string,"note": string,"product_id": string,"product_name": string,"quantity": number
            }[]
                           },
"end_pharmacy_responsibility":
{ Args: { "p_ends_on": string,"p_id": string,"p_reason": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"designated_by": string,
"end_reason": string | null,
"ends_on": string | null,
"facility_id": string,
"id": string,
"license_number": string,
"notes": string | null,
"organization_id": string,
"pharmacist_id": string,
"qualification": string | null,
"starts_on": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_responsibles"
        isOneToOne: true
        isSetofReturn: false
      } },
"end_purchase_order":
{ Args: { "p_id": string,"p_reason": string }; Returns: {
              "approval_amount": number | null,
"approval_order_ids": (string)[],
"created_at": string,
"created_by": string | null,
"delivery_fee": number,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"expected_on": string | null,
"facility_id": string,
"id": string,
"issued_at": string | null,
"kind": string,
"notes": string | null,
"order_date": string,
"order_number": string,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"payment_days": number | null,
"purchase_request_id": string,
"quote_id": string | null,
"reopen_reason": string | null,
"reopened_at": string | null,
"reopened_by": string | null,
"requested_by": string,
"selection_reason": string | null,
"signed_at": string | null,
"signed_by": string | null,
"status": string,
"submission_id": string | null,
"subtotal": number,
"supplier_id": string,
"supplier_name": string,
"tax_amount": number,
"total_amount": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"end_store_request":
{ Args: { "p_id": string,"p_reason": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"destination": string,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"priority": string,
"reason": string,
"request_id": string | null,
"request_number": string,
"requested_at": string,
"requested_by": string,
"service_id": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"enter_lab_results":
{ Args: { "p_comment": string,"p_expected_updated_at": string,"p_item_id": string,"p_values": Json }; Returns: {
              "correction_reason": string | null,
"created_at": string,
"created_by": string | null,
"entered_at": string | null,
"entered_by": string | null,
"facility_id": string,
"id": string,
"interpretation": string | null,
"lab_order_id": string,
"lab_test_id": string,
"method": string | null,
"not_done_at": string | null,
"not_done_by": string | null,
"not_done_reason": string | null,
"organization_id": string,
"sample_id": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"validated_at": string | null,
"validated_by": string | null,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "lab_order_items"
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
"insurance_type": string,
"last_name": string,
"marital_status": string | null,
"middle_name": string | null,
"national_id": string | null,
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
"fiscal_year_checks":
{ Args: { "p_fiscal_year_id": string }; Returns: {
              "code": string,"detail": string,"is_blocking": boolean,"items": number
            }[]
                           },
"follow_ups_to_book":
{ Args: { "p_facility_id": string }; Returns: {
              "due_date": string,"first_name": string,"last_name": string,"patient_id": string,"patient_number": string,"phone": string,"practitioner_bookable": boolean,"practitioner_id": string,"practitioner_name": string,"requested_on": string
            }[]
                           },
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
"forfait_advance":
{ Args: { "p_delivery_id"?: string,"p_surgery_id"?: string }; Returns: number
                           },
"forfaits_to_complete":
{ Args: { "p_facility_id": string }; Returns: {
              "balance_due": number,"invoice_date": string,"invoice_id": string,"invoice_number": string,"patient_amount": number,"patient_id": string,"patient_name": string,"patient_number": string,"service_name": string,"surgery_cancelled": boolean
            }[]
                           },
"general_ledger":
{ Args: { "p_account_id": string,"p_auxiliary_id"?: string,"p_facility_id"?: string,"p_from": string,"p_to": string }; Returns: {
              "auxiliary_name": string,"balance": number,"credit": number,"debit": number,"description": string,"document_reference": string,"entry_date": string,"entry_id": string,"entry_number": string,"journal_code": string
            }[]
                           },
"get_asset_inventory":
{ Args: { "p_id": string }; Returns: Json
                           },
"get_reminder_consent":
{ Args: { "p_patient_id": string }; Returns: {
              "accepts": boolean,"phone_ok": boolean,"stopped_at": string
            }[]
                           },
"get_reminder_settings":
{ Args: { "p_facility_id": string }; Returns: {
              "connected": boolean,"facility_phone": string,"is_enabled": boolean,"last_sent_at": string,"problem": string,"send_from": string,"sms_available": boolean,"updated_at": string,"working": boolean
            }[]
                           },
"hand_over_emergency_visit":
{ Args: { "p_expected_updated_at": string,"p_visit_id": string }; Returns: Json
                           },
"hold_store_lot":
{ Args: { "p_current_hold_id"?: string,"p_hold_type": string,"p_lot_id": string,"p_reason": string,"p_reason_id"?: string }; Returns: {
              "end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"hold_type": string,
"id": string,
"item_id": string,
"lot_id": string,
"organization_id": string,
"reason": string,
"reason_id": string | null,
"reason_label": string | null,
"started_at": string,
"started_by": string
            }
                          SetofOptions: {
        from: "*"
        to: "store_lot_holds"
        isOneToOne: true
        isSetofReturn: false
      } },
"hospitalization_doctors":
{ Args: { "p_facility_id": string }; Returns: {
              "display_name": string,"user_id": string
            }[]
                           },
"hr_alerts":
{ Args: { "p_facility_id": string }; Returns: {
              "code": string,"detail": string,"due_date": string,"employee_id": string,"employee_name": string,"employee_number": string
            }[]
                           },
"identify_emergency_patient":
{ Args: { "p_birth_date": string,"p_birth_date_is_estimated"?: boolean,"p_contact_name"?: string,"p_contact_phone"?: string,"p_contact_relationship"?: string,"p_expected_updated_at": string,"p_first_name": string,"p_gender": string,"p_last_name": string,"p_phone"?: string,"p_visit_id": string }; Returns: Json
                           },
"ignore_asset_line":
{ Args: { "p_entry_line_id": string,"p_reason": string }; Returns: undefined
                           },
"imaging_order_billing":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"imaging_orders_to_bill":
{ Args: { "p_facility_id": string }; Returns: {
              "imaging_order_id": string,"items": Json,"order_number": string,"patient_id": string,"patient_name": string,"patient_number": string,"prescriber_name": string,"priority": string,"requested_at": string,"status": string
            }[]
                           },
"imaging_pending_exams":
{ Args: { "p_exam_ids": (string)[],"p_facility_id": string,"p_patient_id": string }; Returns: {
              "imaging_exam_id": string,"order_number": string
            }[]
                           },
"imaging_pregnancy_check":
{ Args: { "p_facility_id": string,"p_patient_id": string }; Returns: Json
                           },
"imaging_worklist":
{ Args: { "p_facility_id": string,"p_since"?: string }; Returns: {
              "can_perform": boolean,"completed_at": string,"imaging_order_id": string,"items": Json,"order_number": string,"patient_birth_date": string,"patient_gender": string,"patient_id": string,"patient_name": string,"patient_number": string,"payment": string,"prescriber_name": string,"priority": string,"requested_at": string,"scheduled_at": string,"status": string
            }[]
                           },
"import_national_products":
{ Args: { "p_extracted_on": string,"p_rows": Json }; Returns: {
              "added_count": number,
"changed_count": number,
"extracted_on": string,
"id": string,
"imported_at": string,
"imported_by": string,
"organization_id": string,
"removed_count": number,
"row_count": number
            }
                          SetofOptions: {
        from: "*"
        to: "national_product_imports"
        isOneToOne: true
        isSetofReturn: false
      } },
"income_statement":
{ Args: { "p_facility_id"?: string,"p_from": string,"p_to": string }; Returns: {
              "amount": number,"code": string,"is_total": boolean,"label": string,"previous_amount": number
            }[]
                           },
"insurer_history":
{ Args: { "p_insurer_id": string }; Returns: {
              "action": string,"changed_fields": (string)[],"new_values": Json,"occurred_at": string,"old_values": Json,"table_name": string,"user_name": string
            }[]
                           },
"insurer_open_invoices":
{ Args: { "p_facility_id": string,"p_insurer_id": string }; Returns: {
              "in_progress_amount": number,"insurer_amount": number,"invoice_date": string,"invoice_id": string,"invoice_number": string,"patient_name": string,"prior_authorization_number": string,"remaining_amount": number,"settled_amount": number
            }[]
                           },
"insurer_receivables":
{ Args: { "p_from"?: string,"p_to"?: string }; Returns: {
              "insurer_amount": number,"insurer_code": string,"insurer_id": string,"insurer_name": string,"invoice_count": number,"patient_amount": number,"remaining_amount": number,"settled_amount": number,"total_amount": number
            }[]
                           },
"invoice_normalization":
{ Args: { "p_invoice_id": string }; Returns: Json
                           },
"is_maternal_death":
{ Args: { "p_patient_id": string }; Returns: boolean
                           },
"issue_medical_document":
{ Args: { "p_admission_id"?: string,"p_antenatal_visit_id"?: string,"p_body"?: string,"p_care_from"?: string,"p_care_to"?: string,"p_confirm_long"?: boolean,"p_consultation_id"?: string,"p_delivery_id"?: string,"p_details"?: Json,"p_diagnosis"?: string,"p_diagnosis_requested"?: boolean,"p_died_at"?: string,"p_encounter_id"?: string,"p_examined_at"?: string,"p_extends_id"?: string,"p_kind": string,"p_legal_obstacle"?: boolean,"p_patient_id": string,"p_preview"?: boolean,"p_replace_reason"?: string,"p_replaces_id"?: string,"p_request_id": string,"p_rest_days"?: number,"p_rest_from"?: string,"p_still_present"?: boolean,"p_surgery_id"?: string }; Returns: {
              "admission_id": string | null,
"antenatal_visit_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"client_request_id": string,
"consultation_id": string | null,
"content": NonNullable<Json>,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"document_number": string,
"encounter_id": string | null,
"extends_document_id": string | null,
"facility_id": string,
"id": string,
"kind": string,
"organization_id": string,
"patient_id": string,
"pregnancy_id": string | null,
"replaces_id": string | null,
"rest_from": string | null,
"rest_until": string | null,
"signed_at": string,
"signed_by": string,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "medical_documents"
        isOneToOne: true
        isSetofReturn: false
      } },
"journal_lines":
{ Args: { "p_facility_id"?: string,"p_from": string,"p_journal_id"?: string,"p_limit"?: number,"p_offset"?: number,"p_to": string }; Returns: {
              "account_name": string,"account_number": string,"auxiliary_name": string,"credit": number,"debit": number,"description": string,"document_date": string,"document_reference": string,"entry_date": string,"entry_id": string,"entry_number": string,"is_closing": boolean,"journal_code": string,"line_number": number,"posted_at": string
            }[]
                           },
"journal_totals":
{ Args: { "p_facility_id"?: string,"p_from": string,"p_to": string }; Returns: {
              "credit": number,"debit": number,"entries": number,"journal_code": string,"journal_name": string,"month": string
            }[]
                           },
"lab_catalog_history":
{ Args: { "p_test_id": string }; Returns: {
              "action": string,"changed_fields": (string)[],"new_values": Json,"occurred_at": string,"old_values": Json,"parameter_name": string,"table_name": string,"user_name": string
            }[]
                           },
"lab_order_billing":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"lab_orders_to_bill":
{ Args: { "p_facility_id": string }; Returns: {
              "items": Json,"lab_order_id": string,"order_number": string,"patient_id": string,"patient_name": string,"patient_number": string,"prescriber_name": string,"priority": string,"requested_at": string,"status": string
            }[]
                           },
"lab_pending_tests":
{ Args: { "p_facility_id": string,"p_patient_id": string,"p_test_ids": (string)[] }; Returns: {
              "lab_test_id": string,"order_number": string
            }[]
                           },
"lab_test_open_orders":
{ Args: { "p_test_id": string }; Returns: number
                           },
"lab_worklist":
{ Args: { "p_facility_id": string,"p_since"?: string }; Returns: {
              "can_collect": boolean,"collected_count": number,"completed_at": string,"entered_count": number,"lab_order_id": string,"not_done_count": number,"order_number": string,"patient_birth_date": string,"patient_gender": string,"patient_id": string,"patient_name": string,"patient_number": string,"payment": string,"pending_count": number,"prescriber_name": string,"priority": string,"requested_at": string,"status": string,"validated_count": number
            }[]
                           },
"leave_balances_today":
{ Args: { "p_facility_id": string,"p_own"?: boolean }; Returns: {
              "as_of": string,"balance": number,"can_set": boolean,"employee_id": string,"employee_name": string,"hire_date": string,"reason": string,"reserved": number,"service_name": string,"set_by_name": string
            }[]
                           },
"leave_preview":
{ Args: { "p_employee_id": string,"p_end": string,"p_start": string,"p_type_id": string }; Returns: {
              "back_on": string,"balance": number,"days": number
            }[]
                           },
"leaves":
{ Args: { "p_facility_id": string,"p_from": string,"p_own"?: boolean,"p_to": string }; Returns: {
              "balance": number,"can_answer": boolean,"can_cancel": boolean,"can_record_proof": boolean,"cancel_reason": string,"category": string,"created_at": string,"created_by_name": string,"day_unit": string,"days": number,"decided_by_name": string,"decision_note": string,"employee_id": string,"employee_name": string,"end_date": string,"for_direction": boolean,"id": string,"is_final": boolean,"is_mine": boolean,"manager_by_name": string,"manager_is_me": boolean,"manager_name": string,"needs_proof": boolean,"note": string,"proof_received_on": string,"service_name": string,"start_date": string,"status": string,"type_name": string,"updated_at": string,"worked_days": number
            }[]
                           },
"link_employee_account":
{ Args: { "p_id": string,"p_profile_id": string }; Returns: {
              "accounting_id": string,
"address": string | null,
"birth_date": string,
"birth_place": string | null,
"cnss_number": string | null,
"created_at": string,
"created_by": string | null,
"departure_date": string | null,
"departure_reason": string | null,
"dependent_children": number,
"emergency_contact_name": string | null,
"emergency_contact_phone": string | null,
"emergency_contact_relation": string | null,
"employee_number": string,
"facility_id": string,
"first_name": string,
"hire_date": string,
"id": string,
"last_name": string,
"manager_id": string | null,
"marital_status": string | null,
"national_id": string | null,
"nationality": string | null,
"organization_id": string,
"pay_profile": string,
"personal_email": string | null,
"personal_phone": string | null,
"position_id": string,
"profile_id": string | null,
"service_id": string | null,
"sex": string,
"submission_id": string | null,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null,
"work_email": string | null,
"work_phone": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "employees"
        isOneToOne: true
        isSetofReturn: false
      } },
"link_store_request_item":
{ Args: { "p_item_id": string,"p_quantity": number,"p_request_item_id": string }; Returns: {
              "asked_factor": number | null,
"asked_unit": string | null,
"created_at": string,
"created_by": string | null,
"description": string,
"id": string,
"item_id": string | null,
"line_no": number,
"note": string | null,
"organization_id": string,
"quantity_requested": number,
"quantity_served": number,
"store_request_id": string,
"unit_label": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_request_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"linkable_accounts":
{ Args: { "p_facility_id": string }; Returns: {
              "display_name": string,"profile_id": string,"username": string
            }[]
                           },
"list_appointment_reminders":
{ Args: { "p_facility_id": string,"p_from": string,"p_to": string }; Returns: {
              "appointment_id": string,"channel": string,"plan": string,"status": string,"status_at": string
            }[]
                           },
"list_appointments":
{ Args: { "p_appointment_id"?: string,"p_facility_id": string,"p_from"?: string,"p_patient_id"?: string,"p_practitioner_id"?: string,"p_to"?: string }; Returns: {
              "appointment_number": string,"appointment_type": string,"arrived_at": string,"birth_date": string,"birth_date_is_estimated": boolean,"can_manage": boolean,"cancel_origin": string,"cancel_reason": string,"cancelled_at": string,"confirmed_at": string,"created_at": string,"created_by_name": string,"encounter_id": string,"ends_at": string,"first_name": string,"gender": string,"id": string,"last_call_at": string,"last_name": string,"notes": string,"patient_id": string,"patient_number": string,"patient_status": string,"phone": string,"practitioner_absent": boolean,"practitioner_id": string,"practitioner_name": string,"previous_starts_at": string,"reason": string,"replaced_by_id": string,"replaced_starts_at": string,"rescheduled_from_id": string,"seen_by_name": string,"service_id": string,"service_name": string,"starts_at": string,"status": string,"unanswered_calls": number,"updated_at": string
            }[]
                           },
"list_asset_inventories":
{ Args: { "p_facility_id": string }; Returns: {
              "changed": number,"count_date": string,"counted": number,"decided_at": string,"decided_by_name": string,"extras": number,"inventory_id": string,"inventory_number": string,"missing": number,"opened_by_name": string,"service_name": string,"status": string,"total": number
            }[]
                           },
"list_assets":
{ Args: { "p_asset_id"?: string,"p_facility_id": string,"p_status"?: string }; Returns: {
              "account_number": string,"accumulated": number,"acquisition_date": string,"asset_id": string,"asset_number": string,"booked_to": string,"category_name": string,"condition": string,"cost": number,"decided_by_name": string,"has_pending_disposal": boolean,"has_pending_plan": boolean,"in_service_date": string,"life_months": number,"location": string,"method": string,"name": string,"net_value": number,"parent_asset_number": string,"recorded_by_name": string,"service_name": string,"status": string,"supplier_name": string,"tag": string,"updated_at": string
            }[]
                           },
"list_employees":
{ Args: { "p_employee_id"?: string,"p_facility_id": string }; Returns: {
              "base_salary": number,"category": string,"contract_end_date": string,"contract_id": string,"contract_type": string,"departure_date": string,"employee_id": string,"employee_number": string,"first_name": string,"has_account": boolean,"has_pending_term": boolean,"hire_date": string,"is_gone": boolean,"last_name": string,"manager_name": string,"pay_profile": string,"position_name": string,"service_name": string
            }[]
                           },
"list_funds_transfers":
{ Args: { "p_facility_id": string }; Returns: {
              "amount": number,"confirmed_at": string,"confirmed_by_name": string,"end_reason": string,"ended_at": string,"ended_by_name": string,"fees": number,"from_name": string,"id": string,"notes": string,"operation_date": string,"recorded_at": string,"recorded_by": string,"recorded_by_name": string,"reference": string,"status": string,"to_name": string,"transfer_number": string
            }[]
                           },
"list_insurer_settlements":
{ Args: { "p_facility_id": string }; Returns: {
              "account_name": string,"amount": number,"confirmed_at": string,"confirmed_by_name": string,"end_reason": string,"ended_at": string,"ended_by_name": string,"fees": number,"id": string,"insurer_name": string,"lines": Json,"loss_amount": number,"notes": string,"other_amount": number,"other_note": string,"received_on": string,"recorded_at": string,"recorded_by": string,"recorded_by_name": string,"reference": string,"settlement_number": string,"status": string
            }[]
                           },
"list_refunds":
{ Args: { "p_facility_id": string,"p_pending_only"?: boolean }; Returns: {
              "amount": number,"cancel_reason": string,"cancelled_at": string,"cancelled_by_name": string,"cash_session_id": string,"id": string,"invoice_id": string,"invoice_number": string,"method_name": string,"ordered_at": string,"ordered_by": string,"ordered_by_name": string,"paid_at": string,"paid_by_name": string,"paid_with": string,"patient_id": string,"patient_name": string,"patient_number": string,"payment_number": string,"reason": string,"received_by": string,"reference": string,"refund_number": string,"status": string
            }[]
                           },
"list_salary_advances":
{ Args: { "p_facility_id"?: string }; Returns: {
              "amount": number,"can_cancel": boolean,"can_decide": boolean,"decided_at": string,"decided_by_name": string,"decision_note": string,"employee_id": string,"employee_name": string,"employee_number": string,"id": string,"is_stopped": boolean,"months": number,"paid_on": string,"payment_number": string,"payment_status": string,"reason": string,"repaid": number,"requested_at": string,"requested_by_name": string,"status": string
            }[]
                           },
"list_settled_staff_dues":
{ Args: { "p_facility_id": string }; Returns: {
              "amount": number,"can_undo": boolean,"employee_name": string,"employee_number": string,"id": string,"kind": string,"month": string,"paid_on": string,"reason": string,"recorded_at": string,"recorded_by_name": string
            }[]
                           },
"list_staff_payments":
{ Args: { "p_facility_id": string }; Returns: {
              "account_name": string,"amount": number,"can_cancel": boolean,"can_complete": boolean,"can_sign": boolean,"direction_at": string,"direction_name": string,"direction_required": boolean,"end_reason": string,"ended_at": string,"ended_by_name": string,"fees": number,"finance_at": string,"finance_name": string,"id": string,"kind": string,"lines": Json,"method": string,"notes": string,"paid_by_name": string,"paid_on": string,"payment_number": string,"received_by": string,"recorded_at": string,"recorded_by_name": string,"reference": string,"status": string,"subject": string
            }[]
                           },
"list_supplier_payments":
{ Args: { "p_facility_id": string,"p_invoice_id"?: string,"p_payment_id"?: string,"p_view"?: string }; Returns: {
              "account_name": string,"amount": number,"beneficiary": string,"can_sign": boolean,"direction_at": string,"direction_by_name": string,"direction_required": boolean,"end_reason": string,"ended_at": string,"ended_by_name": string,"fees": number,"finance_at": string,"finance_by_name": string,"id": string,"lines": Json,"method": string,"notes": string,"paid_by_name": string,"paid_on": string,"payment_number": string,"recorded_at": string,"recorded_by": string,"recorded_by_name": string,"reference": string,"session_open": boolean,"status": string,"supplier_id": string,"supplier_name": string
            }[]
                           },
"lock_accounting_quarter":
{ Args: { "p_fiscal_year_id": string,"p_quarter": number }; Returns: number
                           },
"mark_appointment_no_show":
{ Args: { "p_appointment_id": string,"p_expected_updated_at": string }; Returns: {
              "appointment_number": string,
"appointment_type": string,
"arrived_at": string | null,
"cancel_origin": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"confirmed_at": string | null,
"confirmed_by": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"ends_at": string,
"facility_id": string,
"id": string,
"last_call_at": string | null,
"no_show_at": string | null,
"no_show_by": string | null,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"practitioner_id": string,
"reason": string,
"request_id": string | null,
"rescheduled_from_id": string | null,
"service_id": string,
"starts_at": string,
"status": string,
"unanswered_calls": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "appointments"
        isOneToOne: true
        isSetofReturn: false
      } },
"mark_care_error":
{ Args: { "p_expected_updated_at": string,"p_id": string,"p_kind": string,"p_reason": string }; Returns: undefined
                           },
"mark_consultation_care_error":
{ Args: { "p_expected_updated_at": string,"p_reason": string,"p_session_id": string }; Returns: {
              "care_id": string,
"client_request_id": string | null,
"created_at": string,
"created_by": string | null,
"dose_given": string | null,
"error_at": string | null,
"error_reason": string | null,
"facility_id": string,
"id": string,
"not_done_reason": string | null,
"note": string | null,
"organization_id": string,
"outcome": string,
"override_reason": string | null,
"performed_at": string,
"performed_by": string,
"product_source": string | null,
"request_hash": string | null,
"result": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "consultation_care_sessions"
        isOneToOne: true
        isSetofReturn: false
      } },
"mark_emergency_care_error":
{ Args: { "p_care_id": string,"p_expected_updated_at": string,"p_reason": string }; Returns: {
              "care_type": string,
"client_request_id": string | null,
"closed_at": string | null,
"closed_reason": string | null,
"created_at": string,
"created_by": string | null,
"dose": string | null,
"dose_given": string | null,
"facility_id": string,
"id": string,
"instructions": string | null,
"label": string,
"not_done_reason": string | null,
"note": string | null,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"override_reason": string | null,
"performed_at": string | null,
"performed_by": string | null,
"product_id": string | null,
"product_source": string | null,
"record_hash": string | null,
"record_request_id": string | null,
"recorded_at": string | null,
"replaces_id": string | null,
"request_hash": string | null,
"result": string | null,
"route": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"verbal_answered_at": string | null,
"verbal_note": string | null,
"verbal_status": string | null,
"visit_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "emergency_cares"
        isOneToOne: true
        isSetofReturn: false
      } },
"mark_imaging_item_not_done":
{ Args: { "p_expected_updated_at": string,"p_item_id": string,"p_reason": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"imaging_exam_id": string,
"imaging_order_id": string,
"not_done_at": string | null,
"not_done_by": string | null,
"not_done_reason": string | null,
"organization_id": string,
"performance_id": string | null,
"side": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_order_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"mark_imaging_results_seen":
{ Args: { "p_order_id": string,"p_seen": Json }; Returns: {
              "antenatal_visit_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"clinical_info": string,
"completed_at": string | null,
"consultation_id": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"external_contact": string | null,
"external_origin": string | null,
"external_prescriber": string | null,
"facility_id": string,
"id": string,
"order_number": string,
"organization_id": string,
"patient_id": string,
"prescriber_id": string | null,
"priority": string,
"request_id": string | null,
"requested_at": string,
"results_seen_at": string | null,
"results_seen_by": string | null,
"schedule_note": string | null,
"scheduled_at": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"mark_lab_item_not_done":
{ Args: { "p_item_id": string,"p_reason": string }; Returns: {
              "correction_reason": string | null,
"created_at": string,
"created_by": string | null,
"entered_at": string | null,
"entered_by": string | null,
"facility_id": string,
"id": string,
"interpretation": string | null,
"lab_order_id": string,
"lab_test_id": string,
"method": string | null,
"not_done_at": string | null,
"not_done_by": string | null,
"not_done_reason": string | null,
"organization_id": string,
"sample_id": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"validated_at": string | null,
"validated_by": string | null,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "lab_order_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"mark_lab_results_seen":
{ Args: { "p_order_id": string,"p_seen": Json }; Returns: {
              "antenatal_visit_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"clinical_info": string | null,
"completed_at": string | null,
"consultation_id": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"external_contact": string | null,
"external_origin": string | null,
"external_prescriber": string | null,
"facility_id": string,
"id": string,
"order_number": string,
"organization_id": string,
"patient_id": string,
"prescriber_id": string | null,
"priority": string,
"request_id": string | null,
"requested_at": string,
"results_seen_at": string | null,
"results_seen_by": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "lab_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"mark_pharmacy_administration_error":
{ Args: { "p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "administered_at": string,
"administered_by": string,
"batch_id": string,
"client_request_id": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"encounter_id": string | null,
"error_at": string | null,
"error_by": string | null,
"error_reason": string | null,
"facility_id": string,
"id": string,
"note": string | null,
"organization_id": string,
"patient_id": string,
"product_id": string,
"quantity": number,
"request_item_id": string,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_administrations"
        isOneToOne: true
        isSetofReturn: false
      } },
"maternity_staff":
{ Args: { "p_facility_id": string,"p_permission"?: string }; Returns: {
              "display_name": string,"user_id": string
            }[]
                           },
"move_asset":
{ Args: { "p_expected_updated_at": string,"p_id": string,"p_moved_on": string,"p_note": string,"p_values": Json }; Returns: {
              "acquisition_date": string,
"asset_account_id": string,
"asset_number": string,
"brand": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"category_id": string,
"condition": string,
"cost": number,
"created_at": string,
"created_by": string | null,
"custodian": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"depreciation_account_id": string | null,
"editors": (string)[],
"facility_id": string,
"funding": string,
"id": string,
"in_service_date": string | null,
"life_months": number | null,
"location": string | null,
"method": string,
"model": string | null,
"name": string,
"notes": string | null,
"opening_accumulated": number,
"opening_date": string | null,
"organization_id": string,
"parent_asset_id": string | null,
"recorded_at": string,
"recorded_by": string,
"residual_value": number,
"serial_number": string | null,
"service_id": string | null,
"source_line_id": string,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"submission_position": number | null,
"supplier_id": string | null,
"tag": string | null,
"updated_at": string,
"updated_by": string | null,
"warranty_end": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "assets"
        isOneToOne: true
        isSetofReturn: false
      } },
"move_assets":
{ Args: { "p_assets": Json,"p_changes": Json,"p_moved_on": string,"p_note"?: string }; Returns: number
                           },
"move_store_lot":
{ Args: { "p_from_location_id": string,"p_lot_id": string,"p_quantity": number,"p_reason"?: string,"p_reason_id"?: string,"p_request_id"?: string,"p_to_location_id": string }; Returns: {
              "corrected_movement_id": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"handover_id": string | null,
"id": string,
"item_id": string,
"location_id": string | null,
"lot_id": string,
"moved_from_id": string | null,
"movement_type": string,
"occurred_on": string | null,
"organization_id": string,
"performed_at": string,
"performed_by": string,
"quantity": number,
"reason": string | null,
"reason_id": string | null,
"reason_label": string | null,
"request_id": string | null,
"request_item_id": string | null,
"returned_by": string | null,
"returned_movement_id": string | null,
"unit_cost": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_movements"
        isOneToOne: true
        isSetofReturn: false
      } },
"my_permissions":
{ Args: { "p_facility_id"?: string }; Returns: string[]
                           },
"my_team":
{ Args: { "p_facility_id": string }; Returns: {
              "employee_id": string,"employee_name": string,"has_account": boolean
            }[]
                           },
"next_store_location_code":
{ Args: { "p_facility_id": string,"p_level": number,"p_parent_id": string }; Returns: string
                           },
"normalizations_to_do":
{ Args: { "p_facility_id": string }; Returns: {
              "invoice_id": string,"invoice_number": string,"issued_at": string,"kind": string,"normalization_id": string,"patient_name": string,"problem": string,"status": string,"total_amount": number
            }[]
                           },
"ongoing_pregnancy_elsewhere":
{ Args: { "p_facility_id": string,"p_patient_id": string }; Returns: {
              "facility_name": string,"pregnancy_number": string
            }[]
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
{ Args: { "p_facility_id": string,"p_first_queue_id"?: string,"p_patient_id": string,"p_priority"?: string,"p_reason"?: string,"p_visit_type_id"?: string }; Returns: {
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
"updated_by": string | null,
"visit_type_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "encounters"
        isOneToOne: true
        isSetofReturn: false
      } },
"open_fiscal_year":
{ Args: Record<PropertyKey, never>; Returns: {
              "closed_at": string | null,
"closed_by": string | null,
"code": string,
"created_at": string,
"created_by": string | null,
"end_date": string,
"id": string,
"organization_id": string,
"start_date": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "fiscal_years"
        isOneToOne: true
        isSetofReturn: false
      } },
"open_payroll":
{ Args: { "p_facility_id": string,"p_month": string }; Returns: string
                           },
"order_advance_refund":
{ Args: { "p_payment_id": string,"p_reason": string }; Returns: {
              "amount": number,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"cash_session_id": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"invoice_id": string | null,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"paid_at": string | null,
"paid_by": string | null,
"patient_id": string,
"payment_id": string | null,
"payment_method_id": string | null,
"reason": string,
"received_by": string | null,
"reference": string | null,
"refund_number": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "refunds"
        isOneToOne: true
        isSetofReturn: false
      } },
"order_discharge":
{ Args: { "p_admission_id": string,"p_destination"?: string,"p_died_at"?: string,"p_discharge_type": string,"p_expected_updated_at": string,"p_final_diagnosis": string,"p_follow_up_instructions"?: string,"p_summary": string }; Returns: {
              "admission_id": string,
"created_at": string,
"created_by": string | null,
"destination": string | null,
"died_at": string | null,
"discharge_type": string,
"doctor_id": string,
"facility_id": string,
"final_diagnosis": string,
"follow_up_instructions": string | null,
"id": string,
"organization_id": string,
"revoke_reason": string | null,
"revoked_at": string | null,
"revoked_by": string | null,
"signed_at": string,
"status": string,
"summary": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "discharges"
        isOneToOne: true
        isSetofReturn: false
      } },
"order_emergency_care":
{ Args: { "p_care_type": string,"p_confirm_duplicate"?: boolean,"p_dose"?: string,"p_instructions"?: string,"p_label": string,"p_product_id"?: string,"p_request_id"?: string,"p_route"?: string,"p_visit_id": string }; Returns: {
              "care_type": string,
"client_request_id": string | null,
"closed_at": string | null,
"closed_reason": string | null,
"created_at": string,
"created_by": string | null,
"dose": string | null,
"dose_given": string | null,
"facility_id": string,
"id": string,
"instructions": string | null,
"label": string,
"not_done_reason": string | null,
"note": string | null,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"override_reason": string | null,
"performed_at": string | null,
"performed_by": string | null,
"product_id": string | null,
"product_source": string | null,
"record_hash": string | null,
"record_request_id": string | null,
"recorded_at": string | null,
"replaces_id": string | null,
"request_hash": string | null,
"result": string | null,
"route": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"verbal_answered_at": string | null,
"verbal_note": string | null,
"verbal_status": string | null,
"visit_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "emergency_cares"
        isOneToOne: true
        isSetofReturn: false
      } },
"order_refund":
{ Args: { "p_invoice_id": string,"p_reason": string }; Returns: {
              "amount": number,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"cash_session_id": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"invoice_id": string | null,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"paid_at": string | null,
"paid_by": string | null,
"patient_id": string,
"payment_id": string | null,
"payment_method_id": string | null,
"reason": string,
"received_by": string | null,
"reference": string | null,
"refund_number": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "refunds"
        isOneToOne: true
        isSetofReturn: false
      } },
"own_attendance":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "attendance_id": string,"clocked_in_at": string,"clocked_out_at": string,"continued": boolean,"corrected_by_name": string,"correction_reason": string,"early_minutes": number,"employee_id": string,"employee_name": string,"ends_at": string,"handed_to_id": string,"handed_to_name": string,"late_minutes": number,"planned_minutes": number,"service_name": string,"shift_id": string,"shift_name": string,"starts_at": string,"state": string,"updated_at": string,"work_date": string,"worked_minutes": number
            }[]
                           },
"patient_documents":
{ Args: { "p_patient_id": string }; Returns: {
              "can_open": boolean,"cancel_reason": string,"document_number": string,"id": string,"kind": string,"prints": number,"replaced_by_number": string,"signed_at": string,"signer_name": string,"status": string
            }[]
                           },
"patient_export_data":
{ Args: { "p_patient_id": string }; Returns: Json
                           },
"patient_insurance_status":
{ Args: { "p_patient_id": string }; Returns: {
              "attestation_id": string,"attestation_reference": string,"attestation_withdrawn": boolean,"card_number": string,"days_left": number,"grace_until": string,"insurance_type": string,"insurer_code": string,"insurer_id": string,"insurer_name": string,"next_valid_from": string,"patient_insurance_id": string,"state": string,"valid_from": string,"valid_to": string
            }[]
                           },
"patient_medical_mentions":
{ Args: { "p_patient_id": string }; Returns: {
              "content": string,"document_number": string,"noted_at": string,"says_none": boolean,"source": string,"topic": string
            }[]
                           },
"patient_timeline":
{ Args: { "p_before"?: string,"p_kinds"?: (string)[],"p_limit"?: number,"p_patient_id": string }; Returns: {
              "author_name": string,"details": Json,"kind": string,"occurred_at": string,"ref_id": string,"ref_number": string,"status": string
            }[]
                           },
"pay_invoice_balance":
{ Args: { "p_amount_received"?: number,"p_complete_ticket_id"?: string,"p_expected_balance"?: number,"p_installment"?: number,"p_invoice_id": string,"p_payment_method_id": string,"p_reference"?: string,"p_request_id"?: string }; Returns: Json
                           },
"pay_out_cash":
{ Args: { "p_id": string,"p_received_by": string }; Returns: {
              "amount": number,
"beneficiary": string | null,
"cash_session_id": string | null,
"created_at": string,
"created_by": string | null,
"direction_at": string | null,
"direction_by": string | null,
"direction_required": boolean,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"fees": number,
"finance_at": string | null,
"finance_by": string | null,
"id": string,
"method": string,
"notes": string | null,
"organization_id": string,
"paid_at": string | null,
"paid_by": string | null,
"paid_on": string | null,
"payment_number": string,
"recorded_at": string,
"recorded_by": string,
"reference": string | null,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"supplier_id": string,
"supplier_name": string,
"treasury_account_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "supplier_payments"
        isOneToOne: true
        isSetofReturn: false
      } },
"pay_out_staff_cash":
{ Args: { "p_id": string,"p_received_by": string }; Returns: undefined
                           },
"pay_refund":
{ Args: { "p_payment_method_id": string,"p_received_by": string,"p_reference"?: string,"p_refund_id": string }; Returns: {
              "amount": number,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"cash_session_id": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"invoice_id": string | null,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"paid_at": string | null,
"paid_by": string | null,
"patient_id": string,
"payment_id": string | null,
"payment_method_id": string | null,
"reason": string,
"received_by": string | null,
"reference": string | null,
"refund_number": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "refunds"
        isOneToOne: true
        isSetofReturn: false
      } },
"payroll_gaps":
{ Args: { "p_run_id": string }; Returns: {
              "employee_id": string,"employee_name": string,"reason": string
            }[]
                           },
"payroll_list":
{ Args: { "p_facility_id": string }; Returns: {
              "calculated_at": string,"can_validate": boolean,"employees": number,"employer_cost": number,"gross": number,"id": string,"month": string,"net": number,"return_note": string,"status": string,"submitted_at": string,"submitted_by_name": string,"to_check": number,"to_fix": number,"validated_at": string,"validated_by_name": string
            }[]
                           },
"payroll_statement":
{ Args: { "p_facility_id": string,"p_from": string,"p_to": string }; Returns: Json
                           },
"perform_care":
{ Args: { "p_dose_given"?: string,"p_not_done_reason"?: string,"p_note"?: string,"p_order_id": string,"p_outcome": string,"p_override_reason"?: string,"p_performed_at"?: string,"p_planned_at"?: string,"p_product_source"?: string,"p_products"?: Json,"p_request_id"?: string,"p_result"?: string }; Returns: {
              "care_order_id": string,
"client_request_id": string | null,
"created_at": string,
"created_by": string | null,
"dose_given": string | null,
"error_at": string | null,
"error_reason": string | null,
"facility_id": string,
"id": string,
"not_done_reason": string | null,
"note": string | null,
"organization_id": string,
"outcome": string,
"outside_prescription": boolean,
"override_reason": string | null,
"performed_at": string,
"performed_by": string,
"planned_at": string | null,
"product_source": string | null,
"request_hash": string | null,
"result": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "care_performances"
        isOneToOne: true
        isSetofReturn: false
      } },
"perform_imaging_exam":
{ Args: { "p_contrast_checked"?: boolean,"p_contrast_product"?: string,"p_dose"?: string,"p_expected_updated_at": string,"p_images_count"?: number,"p_item_id": string,"p_note"?: string,"p_performed_at"?: string,"p_pregnancy"?: string,"p_pregnancy_note"?: string,"p_side"?: string }; Returns: {
              "created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"imaging_exam_id": string,
"imaging_order_id": string,
"not_done_at": string | null,
"not_done_by": string | null,
"not_done_reason": string | null,
"organization_id": string,
"performance_id": string | null,
"side": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_order_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"pharmacy_act_consumption_report":
{ Args: { "p_facility_id": string,"p_from": string,"p_to": string }; Returns: {
              "act_count": number,"act_kind": string,"consumption_value": number,"dispensing_unit": string,"procedure_id": string,"procedure_name": string,"product_code": string,"product_id": string,"product_name": string,"quantity": number
            }[]
                           },
"pharmacy_availability":
{ Args: { "p_facility_id": string }; Returns: {
              "category": string,"code": string,"dispensing_unit": string,"form": string,"inn": string,"name": string,"product_id": string,"quantity_available": number,"requires_prescription": boolean,"strength": string
            }[]
                           },
"pharmacy_batch_report":
{ Args: { "p_facility_id": string,"p_filter"?: string,"p_limit"?: number }; Returns: {
              "batch_id": string,"batch_number": string,"cost_missing": boolean,"days_to_expiry": number,"dispensing_unit": string,"expiry_date": string,"product_code": string,"product_id": string,"product_name": string,"quantity": number,"receipt_number": string,"received_on": string,"status": string,"stock_value": number,"supplier_name": string,"total_count": number,"unit_cost": number
            }[]
                           },
"pharmacy_dashboard":
{ Args: { "p_facility_id": string,"p_from": string,"p_to": string }; Returns: {
              "active_product_count": number,"adjustment_value": number,"below_minimum_count": number,"blocked_batch_count": number,"blocked_value": number,"expired_batch_count": number,"expired_value": number,"expiring_batch_count": number,"loss_value": number,"open_inventory_count": number,"out_of_stock_count": number,"receipt_value": number,"service_issues": Json,"stock_value": number,"submitted_request_count": number,"to_serve_request_count": number,"uncosted_batch_count": number
            }[]
                           },
"pharmacy_inventory_report":
{ Args: { "p_differences_only"?: boolean,"p_facility_id": string,"p_from": string,"p_limit"?: number,"p_to": string }; Returns: {
              "approved_at": string,"approved_by_name": string,"batch_number": string,"counted_at": string,"counted_by_name": string,"counted_on": string,"counted_quantity": number,"difference": number,"difference_value": number,"expiry_date": string,"inventory_id": string,"inventory_number": string,"line_id": string,"product_code": string,"product_name": string,"reason": string,"scope": string,"started_by_name": string,"theoretical_quantity": number,"total_count": number,"unit_cost": number,"variance_category": string
            }[]
                           },
"pharmacy_item_batches":
{ Args: { "p_request_item_id": string }; Returns: {
              "batch_id": string,"batch_number": string,"expiry_date": string,"remaining": number
            }[]
                           },
"pharmacy_movement_report":
{ Args: { "p_facility_id": string,"p_from": string,"p_limit"?: number,"p_product_id"?: string,"p_to": string,"p_types"?: (string)[],"p_user_id"?: string }; Returns: {
              "batch_number": string,"cost_missing": boolean,"document_reference": string,"expiry_date": string,"handover_number": string,"inventory_number": string,"movement_id": string,"movement_type": string,"movement_value": number,"occurred_on": string,"performed_at": string,"performed_by": string,"performed_by_name": string,"product_code": string,"product_id": string,"product_name": string,"quantity": number,"reason": string,"receipt_number": string,"request_number": string,"return_number": string,"service_name": string,"supplier_name": string,"total_count": number,"unit_cost": number
            }[]
                           },
"pharmacy_patient_administrations":
{ Args: { "p_facility_id": string,"p_patient_id": string }; Returns: {
              "administered_at": string,"administered_by": string,"administered_by_name": string,"batch_number": string,"delivery_id": string,"dispensing_unit": string,"error_reason": string,"expiry_date": string,"id": string,"note": string,"product_name": string,"quantity": number,"request_item_id": string,"status": string,"surgery_id": string,"updated_at": string
            }[]
                           },
"pharmacy_patient_consumption_report":
{ Args: { "p_facility_id": string,"p_from": string,"p_limit"?: number,"p_patient_id"?: string,"p_to": string }; Returns: {
              "act_kind": string,"act_number": string,"administered_at": string,"administered_by": string,"administered_by_name": string,"administration_id": string,"batch_number": string,"consumption_value": number,"dispensing_unit": string,"patient_id": string,"patient_name": string,"patient_number": string,"product_code": string,"product_id": string,"product_name": string,"quantity": number,"service_name": string,"total_count": number,"unit_cost": number
            }[]
                           },
"pharmacy_patient_items":
{ Args: { "p_facility_id": string,"p_patient_id": string }; Returns: {
              "delivery_id": string,"dispensing_unit": string,"encounter_id": string,"last_handed_at": string,"product_id": string,"product_name": string,"quantity_served": number,"remaining": number,"request_item_id": string,"request_number": string,"service_id": string,"surgery_id": string
            }[]
                           },
"pharmacy_product_prices":
{ Args: Record<PropertyKey, never>; Returns: {
              "category": string,"code": string,"dispensing_unit": string,"insured_price": number,"name": string,"price_updated_at": string,"product_id": string,"service_code": string,"service_id": string,"status": string,"unit_price": number
            }[]
                           },
"pharmacy_receipt_report":
{ Args: { "p_facility_id": string,"p_from": string,"p_limit"?: number,"p_supplier_id"?: string,"p_to": string }; Returns: {
              "batch_count": number,"cancel_reason": string,"cancelled": boolean,"delivery_note_number": string,"invoice_number": string,"lines_without_cost": number,"order_reference": string,"quantity": number,"receipt_id": string,"receipt_number": string,"receipt_value": number,"received_by_name": string,"received_on": string,"supplier_id": string,"supplier_name": string,"total_count": number
            }[]
                           },
"pharmacy_receivers":
{ Args: { "p_facility_id": string }; Returns: {
              "display_name": string,"roles": string,"user_id": string
            }[]
                           },
"pharmacy_service_issue_report":
{ Args: { "p_facility_id": string,"p_from": string,"p_to": string }; Returns: {
              "dispensing_unit": string,"net_value": number,"product_code": string,"product_id": string,"product_name": string,"quantity_issued": number,"quantity_net": number,"quantity_returned": number,"service_id": string,"service_name": string
            }[]
                           },
"pharmacy_service_items":
{ Args: { "p_service_id": string }; Returns: {
              "dispensing_unit": string,"last_handed_at": string,"product_id": string,"product_name": string,"quantity_served": number,"remaining": number,"request_item_id": string,"request_number": string
            }[]
                           },
"pharmacy_stock":
{ Args: { "p_facility_id": string }; Returns: {
              "above_maximum": boolean,"below_minimum": boolean,"category": string,"code": string,"dispensing_unit": string,"expiring_soon": boolean,"form": string,"has_expired_stock": boolean,"has_quarantine": boolean,"has_recalled": boolean,"inn": string,"maximum_stock": number,"minimum_stock": number,"name": string,"next_expiry": string,"out_of_stock": boolean,"product_id": string,"quantity_available": number,"quantity_blocked": number,"quantity_expired": number,"requires_prescription": boolean,"status": string,"stock_value": number,"strength": string,"usable_batch_count": number
            }[]
                           },
"pharmacy_store_needs":
{ Args: { "p_facility_id": string }; Returns: {
              "item_id": string,"minimum_stock": number,"name": string,"quantity_available": number,"quantity_awaited": number,"suggested_quantity": number,"unit_label": string
            }[]
                           },
"plan_shifts":
{ Args: { "p_dates": (string)[],"p_employee_id": string,"p_shift_type_id": string }; Returns: number
                           },
"policy_rates":
{ Args: { "p_insurer_id": string,"p_policy_number": string }; Returns: {
              "patient_count": number,"rates": Json,"subscriber_name": string
            }[]
                           },
"post_pending_entries":
{ Args: { "p_facility_id": string }; Returns: Json
                           },
"post_supplier_invoice":
{ Args: { "p_invoice_id": string,"p_lines": Json }; Returns: {
              "accounting_period_id": string,
"created_at": string,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"description": string,
"document_date": string,
"document_reference": string,
"entry_date": string,
"entry_number": string | null,
"facility_id": string,
"fiscal_year_id": string,
"id": string,
"journal_id": string,
"organization_id": string,
"origin": string,
"posted_at": string | null,
"posted_by": string | null,
"recorded_by": string | null,
"reversal_of_entry_id": string | null,
"reversed_by_entry_id": string | null,
"source_event": string | null,
"source_id": string | null,
"source_type": string | null,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_entries"
        isOneToOne: true
        isSetofReturn: false
      } },
"prepare_holidays":
{ Args: { "p_year": number }; Returns: undefined
                           },
"prescribe_care":
{ Args: { "p_admission_id": string,"p_as_needed_reason"?: string,"p_care_type": string,"p_confirm_duplicate"?: boolean,"p_daily_times"?: (string)[],"p_dose"?: string,"p_end_at"?: string,"p_instructions"?: string,"p_interval_minutes"?: number,"p_label": string,"p_max_per_24h"?: number,"p_min_interval_minutes"?: number,"p_product_id"?: string,"p_request_id"?: string,"p_route"?: string,"p_schedule_type": string,"p_start_at"?: string }; Returns: {
              "admission_id": string,
"as_needed_reason": string | null,
"care_type": string,
"client_request_id": string | null,
"created_at": string,
"created_by": string | null,
"daily_times": (string)[] | null,
"dose": string | null,
"end_at": string | null,
"facility_id": string,
"id": string,
"instructions": string | null,
"interval_minutes": number | null,
"label": string,
"max_per_24h": number | null,
"min_interval_minutes": number | null,
"organization_id": string,
"prescribed_by": string,
"product_id": string | null,
"request_hash": string | null,
"route": string | null,
"schedule_type": string,
"start_at": string,
"status": string,
"stop_reason": string | null,
"stopped_at": string | null,
"stopped_by": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "care_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"price_purchase_request":
{ Args: { "p_expected_updated_at": string,"p_id": string,"p_prices": Json }; Returns: {
              "approval_threshold": number,
"approved_at": string | null,
"content_round": number,
"created_at": string,
"created_by": string | null,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"estimated_total": number,
"facility_id": string,
"id": string,
"kind": string,
"medical": boolean,
"needed_by": string | null,
"organization_id": string,
"priced_at": string | null,
"priced_by": string | null,
"pricers": (string)[],
"priority": string,
"reason": string,
"request_number": string,
"requested_at": string,
"requested_by": string,
"round": number,
"service_id": string | null,
"status": string,
"submission_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"propose_contract":
{ Args: { "p_employee_id": string,"p_submission_id": string,"p_values": Json }; Returns: {
              "before_departure": Json | null,
"contract_number": string,
"contract_type": string,
"created_at": string,
"created_by": string | null,
"employee_id": string,
"end_date": string | null,
"end_reason": string | null,
"ended_on": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"pay_profile": string,
"replaced_by": string | null,
"start_date": string,
"status": string,
"submission_id": string | null,
"trial_end_date": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "employment_contracts"
        isOneToOne: true
        isSetofReturn: false
      } },
"propose_contract_change":
{ Args: { "p_contract_id": string,"p_effective_date": string,"p_reason": string,"p_values": Json }; Returns: {
              "base_salary": number,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"contract_id": string,
"created_at": string,
"created_by": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"effective_date": string,
"facility_id": string,
"id": string,
"organization_id": string,
"reason": string | null,
"recorded_by": string | null,
"status": string,
"term_number": number,
"updated_at": string,
"updated_by": string | null,
"weekly_hours": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "contract_terms"
        isOneToOne: true
        isSetofReturn: false
      } },
"provider_months":
{ Args: { "p_facility_id": string }; Returns: {
              "amount": number,"employee_id": string,"employee_name": string,"employee_number": string,"has_supplier": boolean,"has_tax_id": boolean,"invoices": Json,"month": string,"same_name": boolean,"sessions": number,"unfinished": number
            }[]
                           },
"provider_session_list":
{ Args: { "p_employee_id": string,"p_month": string }; Returns: Json
                           },
"purchase_deliveries":
{ Args: { "p_facility_id": string }; Returns: {
              "can_receive": boolean,"description": string,"expected_on": string,"line_number": number,"order_date": string,"order_id": string,"order_item_id": string,"order_number": string,"quantity_left": number,"quantity_ordered": number,"quantity_received": number,"requester_name": string,"supplier_name": string,"unit_label": string
            }[]
                           },
"purchase_last_prices":
{ Args: { "p_request_id": string }; Returns: {
              "order_date": string,"request_item_id": string,"supplier_name": string,"unit_price": number
            }[]
                           },
"purchase_medical_advice":
{ Args: { "p_facility_id": string,"p_pending"?: boolean,"p_since"?: string }; Returns: {
              "advised_at": string,"advised_by_name": string,"can_advise": boolean,"content_round": number,"items": Json,"kind": string,"needed_by": string,"opinion": string,"opinion_reason": string,"priority": string,"reason": string,"request_id": string,"request_number": string,"requested_at": string,"requested_by_name": string,"service_name": string,"status": string
            }[]
                           },
"purchase_missing_approvals":
{ Args: { "p_request_ids": (string)[] }; Returns: {
              "action": string,"missing": (string)[],"request_id": string,"requested_by_direction": boolean
            }[]
                           },
"purchase_open_orders":
{ Args: { "p_facility_id": string,"p_kind"?: string }; Returns: string[]
                           },
"purchase_order_follow_up":
{ Args: { "p_order_ids": (string)[] }; Returns: {
              "can_decide": boolean,"can_sign": boolean,"correctable": boolean,"delivery": string,"missing": (string)[],"order_id": string
            }[]
                           },
"purchase_order_invoicing":
{ Args: { "p_order_id": string }; Returns: {
              "order_item_id": string,"quantity_invoiced": number,"quantity_received": number
            }[]
                           },
"purchase_order_progress":
{ Args: { "p_order_id": string }; Returns: {
              "line_number": number,"order_item_id": string,"units_left": number,"units_ordered": number,"units_received": number
            }[]
                           },
"purchase_orders_to_invoice":
{ Args: { "p_facility_id": string }; Returns: {
              "amount_to_invoice": number,"delivered": boolean,"order_date": string,"order_id": string,"order_number": string,"supplier_id": string,"supplier_name": string
            }[]
                           },
"purchase_recent_receipts":
{ Args: { "p_facility_id": string,"p_since": string }; Returns: {
              "can_cancel": boolean,"cancel_reason": string,"cancelled_at": string,"created_at": string,"delivery_note_number": string,"lines": Json,"notes": string,"order_id": string,"order_number": string,"receipt_id": string,"receipt_number": string,"received_by_name": string,"received_on": string,"supplier_name": string
            }[]
                           },
"purchase_request_budget":
{ Args: { "p_request_id": string }; Returns: {
              "authorized_amount": number,"committed_amount": number
            }[]
                           },
"purchase_request_progress":
{ Args: { "p_request_id": string }; Returns: {
              "line_number": number,"quantity": number,"quantity_left": number,"quantity_ordered": number,"request_item_id": string
            }[]
                           },
"put_away_store_stock":
{ Args: { "p_facility_id": string,"p_item_ids"?: (string)[] }; Returns: number
                           },
"queue_board":
{ Args: { "p_facility_id": string }; Returns: {
              "appointment_at": string,"appointment_practitioner_id": string,"appointment_practitioner_name": string,"arrived_at": string,"birth_date": string,"birth_date_is_estimated": boolean,"called_at": string,"called_by": string,"called_by_name": string,"daily_number": number,"encounter_id": string,"encounter_number": string,"enqueued_at": string,"first_name": string,"for_me": boolean,"gender": string,"last_name": string,"no_show_count": number,"patient_id": string,"patient_number": string,"priority": string,"queue_id": string,"reason": string,"requeued_at": string,"started_at": string,"status": string,"ticket_id": string,"visit_type_id": string,"visit_type_name": string
            }[]
                           },
"quote_invoice":
{ Args: { "p_facility_id": string,"p_items": Json,"p_patient_id": string }; Returns: Json
                           },
"quote_visit_complement":
{ Args: { "p_encounter_id": string }; Returns: Json
                           },
"receive_store_order":
{ Args: { "p_delivery_note_number"?: string,"p_invoice_number"?: string,"p_lines": Json,"p_notes"?: string,"p_order_id": string,"p_received_on"?: string,"p_submission_id"?: string }; Returns: {
              "receipt_id": string,"receipt_number": string,"store_receipt_id": string,"store_receipt_number": string
            }[]
                           },
"receive_store_transfer":
{ Args: { "p_handover_id": string,"p_lines": Json }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"client_request_id": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"handed_at": string,
"handed_by": string,
"handover_number": string,
"id": string,
"organization_id": string,
"received_at": string | null,
"received_by": string | null,
"status": string,
"store_request_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "store_handovers"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_anesthesia_assessment":
{ Args: { "p_airway_notes"?: string,"p_allergies"?: string,"p_asa_class": number,"p_current_treatments"?: string,"p_decision": string,"p_decision_notes"?: string,"p_fasting_confirmed": boolean,"p_mallampati": number,"p_medical_history"?: string,"p_surgery_id": string }; Returns: {
              "airway_notes": string | null,
"allergies": string | null,
"anesthetist_id": string,
"asa_class": number,
"assessed_at": string,
"created_at": string,
"created_by": string | null,
"current_treatments": string | null,
"decision": string,
"decision_notes": string | null,
"facility_id": string,
"fasting_confirmed": boolean,
"id": string,
"mallampati": number | null,
"medical_history": string | null,
"organization_id": string,
"surgery_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "anesthesia_assessments"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_antenatal_visit":
{ Args: { "p_diastolic_bp"?: number,"p_edema"?: boolean,"p_encounter_id"?: string,"p_fetal_heart_rate"?: number,"p_fetal_movements"?: boolean,"p_fetal_presentation"?: string,"p_fundal_height_cm"?: number,"p_next_visit_date"?: string,"p_notes"?: string,"p_pregnancy_id": string,"p_risk_level"?: string,"p_systolic_bp"?: number,"p_urine_protein"?: string,"p_visited_at"?: string,"p_weight_kg"?: number }; Returns: {
              "author_id": string,
"created_at": string,
"created_by": string | null,
"diastolic_bp": number | null,
"edema": boolean | null,
"encounter_id": string | null,
"facility_id": string,
"fetal_heart_rate": number | null,
"fetal_movements": boolean | null,
"fetal_presentation": string | null,
"fundal_height_cm": number | null,
"gestational_age_days": number | null,
"id": string,
"next_visit_date": string | null,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"pregnancy_id": string,
"systolic_bp": number | null,
"updated_at": string,
"updated_by": string | null,
"urine_protein": string | null,
"visit_number": number,
"visited_at": string,
"weight_kg": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "antenatal_visits"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_body_release":
{ Args: { "p_facility_id": string,"p_identity_document": string,"p_patient_id": string,"p_received_by": string,"p_relationship": string }; Returns: string
                           },
"record_consultation_care":
{ Args: { "p_care_id": string,"p_dose_given"?: string,"p_not_done_reason"?: string,"p_note"?: string,"p_outcome": string,"p_override_reason"?: string,"p_performed_at"?: string,"p_product_source"?: string,"p_products"?: Json,"p_request_id"?: string,"p_result"?: string }; Returns: {
              "care_id": string,
"client_request_id": string | null,
"created_at": string,
"created_by": string | null,
"dose_given": string | null,
"error_at": string | null,
"error_reason": string | null,
"facility_id": string,
"id": string,
"not_done_reason": string | null,
"note": string | null,
"organization_id": string,
"outcome": string,
"override_reason": string | null,
"performed_at": string,
"performed_by": string,
"product_source": string | null,
"request_hash": string | null,
"result": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "consultation_care_sessions"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_delivery":
{ Args: { "p_blood_loss_ml"?: number,"p_complications"?: string,"p_delivered_by"?: string,"p_delivery_id": string,"p_delivery_mode": string,"p_expected_updated_at": string,"p_gestational_age_weeks": number,"p_newborns": Json,"p_notes"?: string,"p_oxytocin_given"?: boolean,"p_perineum"?: string,"p_place_of_birth"?: string,"p_placenta_complete"?: boolean,"p_surgery_id"?: string }; Returns: {
              "admission_notes": string | null,
"admitted_at": string,
"admitted_by": string,
"blood_loss_ml": number | null,
"cancel_reason": string | null,
"cancel_type": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"complications": string | null,
"created_at": string,
"created_by": string | null,
"death_corrected_at": string | null,
"death_corrected_by": string | null,
"death_correction_reason": string | null,
"delivered_at": string | null,
"delivered_by": string | null,
"delivery_mode": string | null,
"delivery_notes": string | null,
"delivery_number": string,
"delivery_room_id": string | null,
"discharge_destination": string | null,
"discharge_notes": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"facility_id": string,
"gestational_age_weeks": number | null,
"id": string,
"labor_started_at": string | null,
"organization_id": string,
"oxytocin_given": boolean | null,
"patient_id": string,
"perineum": string | null,
"place_of_birth": string | null,
"placenta_complete": boolean | null,
"pregnancy_from_facility_id": string | null,
"pregnancy_from_referent_id": string | null,
"pregnancy_id": string,
"recorded_at": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "deliveries"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_departure":
{ Args: { "p_date": string,"p_expected_updated_at": string,"p_id": string,"p_note": string,"p_reason": string }; Returns: {
              "accounting_id": string,
"address": string | null,
"birth_date": string,
"birth_place": string | null,
"cnss_number": string | null,
"created_at": string,
"created_by": string | null,
"departure_date": string | null,
"departure_reason": string | null,
"dependent_children": number,
"emergency_contact_name": string | null,
"emergency_contact_phone": string | null,
"emergency_contact_relation": string | null,
"employee_number": string,
"facility_id": string,
"first_name": string,
"hire_date": string,
"id": string,
"last_name": string,
"manager_id": string | null,
"marital_status": string | null,
"national_id": string | null,
"nationality": string | null,
"organization_id": string,
"pay_profile": string,
"personal_email": string | null,
"personal_phone": string | null,
"position_id": string,
"profile_id": string | null,
"service_id": string | null,
"sex": string,
"submission_id": string | null,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null,
"work_email": string | null,
"work_phone": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "employees"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_document_print":
{ Args: { "p_document_id": string,"p_spoiled"?: boolean }; Returns: {
              "document_id": string,
"facility_id": string,
"id": string,
"kind": string,
"organization_id": string,
"printed_at": string,
"printed_by": string
            }
                          SetofOptions: {
        from: "*"
        to: "medical_document_prints"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_emergency_care":
{ Args: { "p_care_id": string,"p_dose_given"?: string,"p_not_done_reason"?: string,"p_note"?: string,"p_outcome": string,"p_override_reason"?: string,"p_performed_at"?: string,"p_product_source"?: string,"p_products"?: Json,"p_request_id"?: string,"p_result"?: string }; Returns: {
              "care_type": string,
"client_request_id": string | null,
"closed_at": string | null,
"closed_reason": string | null,
"created_at": string,
"created_by": string | null,
"dose": string | null,
"dose_given": string | null,
"facility_id": string,
"id": string,
"instructions": string | null,
"label": string,
"not_done_reason": string | null,
"note": string | null,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"override_reason": string | null,
"performed_at": string | null,
"performed_by": string | null,
"product_id": string | null,
"product_source": string | null,
"record_hash": string | null,
"record_request_id": string | null,
"recorded_at": string | null,
"replaces_id": string | null,
"request_hash": string | null,
"result": string | null,
"route": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"verbal_answered_at": string | null,
"verbal_note": string | null,
"verbal_status": string | null,
"visit_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "emergency_cares"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_funds_transfer":
{ Args: { "p_amount": number,"p_facility_id": string,"p_fees": number,"p_from_account_id": string,"p_notes"?: string,"p_operation_date": string,"p_reference": string,"p_submission_id"?: string,"p_to_account_id": string }; Returns: {
              "amount": number,
"confirmed_at": string | null,
"confirmed_by": string | null,
"created_at": string,
"created_by": string | null,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"fees": number,
"from_account_id": string,
"id": string,
"notes": string | null,
"operation_date": string,
"organization_id": string,
"recorded_at": string,
"recorded_by": string,
"reference": string,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"to_account_id": string,
"transfer_number": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "funds_transfers"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_inpatient_visit":
{ Args: { "p_admission_id": string,"p_observations": string,"p_plan"?: string,"p_request_id"?: string,"p_visited_at"?: string }; Returns: {
              "admission_id": string,
"client_request_id": string | null,
"created_at": string,
"created_by": string | null,
"doctor_id": string,
"error_at": string | null,
"error_reason": string | null,
"facility_id": string,
"id": string,
"observations": string,
"organization_id": string,
"plan": string | null,
"request_hash": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"visited_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "inpatient_visits"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_insurer_settlement":
{ Args: { "p_amount": number,"p_facility_id": string,"p_fees"?: number,"p_insurer_id": string,"p_lines": Json,"p_notes"?: string,"p_other_amount"?: number,"p_other_note"?: string,"p_received_on": string,"p_reference": string,"p_submission_id"?: string,"p_treasury_account_id": string }; Returns: {
              "amount": number,
"confirmed_at": string | null,
"confirmed_by": string | null,
"created_at": string,
"created_by": string | null,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"fees": number,
"id": string,
"insurer_id": string,
"insurer_name": string,
"notes": string | null,
"organization_id": string,
"other_amount": number,
"other_note": string | null,
"received_on": string,
"recorded_at": string,
"recorded_by": string,
"reference": string,
"settlement_number": string,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"treasury_account_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "insurer_settlements"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_lab_critical_call":
{ Args: { "p_called_at"?: string,"p_contact_method": string,"p_contacted_name": string,"p_item_id": string,"p_note"?: string,"p_outcome"?: string,"p_read_back"?: boolean }; Returns: {
              "called_at": string,
"called_by": string,
"contact_method": string,
"contacted_name": string,
"created_at": string,
"created_by": string | null,
"critical_values": NonNullable<Json>,
"facility_id": string,
"id": string,
"lab_order_item_id": string,
"note": string | null,
"organization_id": string,
"outcome": string,
"read_back": boolean,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "lab_critical_calls"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_lab_report_handover":
{ Args: { "p_id_checked": boolean,"p_id_document"?: string,"p_note"?: string,"p_order_id": string,"p_recipient_kind": string,"p_recipient_name": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"facility_id": string,
"handed_at": string,
"handed_by": string,
"id": string,
"id_checked": boolean,
"id_document": string | null,
"items": NonNullable<Json>,
"lab_order_id": string,
"note": string | null,
"organization_id": string,
"recipient_kind": string,
"recipient_name": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "lab_report_handovers"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_leave_proof":
{ Args: { "p_date": string,"p_id": string }; Returns: undefined
                           },
"record_manual_entry":
{ Args: { "p_description": string,"p_document_date": string,"p_facility_id": string,"p_journal_code": string,"p_lines": Json,"p_reference": string,"p_submission_id"?: string }; Returns: {
              "accounting_period_id": string,
"created_at": string,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"description": string,
"document_date": string,
"document_reference": string,
"entry_date": string,
"entry_number": string | null,
"facility_id": string,
"fiscal_year_id": string,
"id": string,
"journal_id": string,
"organization_id": string,
"origin": string,
"posted_at": string | null,
"posted_by": string | null,
"recorded_by": string | null,
"reversal_of_entry_id": string | null,
"reversed_by_entry_id": string | null,
"source_event": string | null,
"source_id": string | null,
"source_type": string | null,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_entries"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_normalization_uid":
{ Args: { "p_id": string,"p_uid": string }; Returns: undefined
                           },
"record_nursing_note":
{ Args: { "p_admission_id": string,"p_content": string,"p_is_important"?: boolean,"p_noted_at"?: string,"p_request_id"?: string,"p_topic"?: string }; Returns: {
              "admission_id": string,
"author_id": string,
"client_request_id": string | null,
"content": string,
"created_at": string,
"created_by": string | null,
"error_at": string | null,
"error_reason": string | null,
"facility_id": string,
"id": string,
"is_important": boolean,
"noted_at": string,
"organization_id": string,
"request_hash": string | null,
"status": string,
"topic": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "nursing_notes"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_patient_export":
{ Args: { "p_format": string,"p_patient_id": string,"p_reason": string,"p_recipient"?: string }; Returns: {
              "exported_at": string,
"exported_by": string,
"format": string,
"id": string,
"organization_id": string,
"patient_id": string,
"reason": string,
"recipient": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "patient_record_exports"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_pharmacy_administration":
{ Args: { "p_administered_at"?: string,"p_batch_id"?: string,"p_delivery_id"?: string,"p_encounter_id"?: string,"p_note"?: string,"p_patient_id"?: string,"p_quantity": number,"p_request_id"?: string,"p_request_item_id": string,"p_surgery_id"?: string }; Returns: {
              "administered_at": string,
"administered_by": string,
"batch_id": string,
"client_request_id": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"encounter_id": string | null,
"error_at": string | null,
"error_by": string | null,
"error_reason": string | null,
"facility_id": string,
"id": string,
"note": string | null,
"organization_id": string,
"patient_id": string,
"product_id": string,
"quantity": number,
"request_item_id": string,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_administrations"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_pharmacy_inventory_counts":
{ Args: { "p_counts": Json,"p_id": string }; Returns: {
              "approval_note": string | null,
"approved_at": string | null,
"approved_by": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"counted_on": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"inventory_number": string,
"note": string | null,
"organization_id": string,
"participant_ids": (string)[],
"request_id": string | null,
"return_note": string | null,
"returned_at": string | null,
"returned_by": string | null,
"scope": string,
"started_at": string,
"started_by": string,
"status": string,
"submitted_at": string | null,
"submitted_by": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_inventories"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_pharmacy_receipt":
{ Args: { "p_delivery_note_number"?: string,"p_facility_id": string,"p_invoice_number"?: string,"p_lines": Json,"p_notes"?: string,"p_order_reference"?: string,"p_received_on"?: string,"p_request_id"?: string,"p_supplier_id": string }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_note_number": string | null,
"facility_id": string,
"id": string,
"invoice_number": string | null,
"notes": string | null,
"order_reference": string | null,
"organization_id": string,
"receipt_number": string,
"received_by": string,
"received_on": string,
"request_id": string | null,
"store_handover_id": string | null,
"supplier_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_receipts"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_pharmacy_return":
{ Args: { "p_accept": boolean,"p_batch_id": string,"p_quantity": number,"p_reason"?: string,"p_request_id"?: string,"p_request_item_id": string,"p_returned_by": string,"p_storage_confirmed"?: boolean }; Returns: {
              "batch_id": string,
"client_request_id": string | null,
"created_at": string,
"created_by": string | null,
"decision": string,
"facility_id": string,
"id": string,
"organization_id": string,
"product_id": string,
"quantity": number,
"reason": string | null,
"received_by": string,
"request_item_id": string,
"return_number": string,
"returned_at": string,
"returned_by": string,
"storage_confirmed": boolean
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_returns"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_pharmacy_stock_exit":
{ Args: { "p_batch_id": string,"p_document_reference"?: string,"p_movement_type": string,"p_occurred_on"?: string,"p_quantity"?: number,"p_reason"?: string,"p_request_id"?: string }; Returns: {
              "batch_id": string,
"created_at": string,
"created_by": string | null,
"document_reference": string | null,
"facility_id": string,
"handover_id": string | null,
"id": string,
"inventory_line_id": string | null,
"movement_type": string,
"occurred_on": string | null,
"organization_id": string,
"performed_at": string,
"performed_by": string,
"product_id": string,
"quantity": number,
"reason": string | null,
"receipt_id": string | null,
"request_id": string | null,
"request_item_id": string | null,
"return_id": string | null,
"unit_cost": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_stock_movements"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_pregnancy_screening":
{ Args: { "p_expected_updated_at": string,"p_hbsag_status": string,"p_hbsag_tested_on": string,"p_hiv_status": string,"p_hiv_tested_on": string,"p_pregnancy_id": string,"p_syphilis_status": string,"p_syphilis_tested_on": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"due_date_is_estimated": boolean,
"end_reason": string | null,
"end_type": string | null,
"ended_at": string | null,
"ended_by": string | null,
"expected_due_date": string | null,
"facility_id": string,
"gravida": number | null,
"hbsag_status": string | null,
"hbsag_tested_on": string | null,
"hiv_status": string | null,
"hiv_tested_on": string | null,
"id": string,
"lmp_date": string | null,
"notes": string | null,
"opened_at_admission": boolean,
"organization_id": string,
"parity": number | null,
"patient_id": string,
"pregnancy_number": string,
"prior_visits_elsewhere": number,
"referent_id": string,
"registered_by": string,
"risk_factors": string | null,
"risk_level": string,
"status": string,
"syphilis_status": string | null,
"syphilis_tested_on": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pregnancies"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_provider_invoice":
{ Args: { "p_aib"?: number,"p_due_date": string,"p_employee_id": string,"p_invoice_date": string,"p_month": string,"p_reference": string,"p_replaces_id"?: string,"p_same_supplier"?: boolean,"p_sessions": number,"p_submission_id"?: string,"p_total": number }; Returns: string
                           },
"record_purchase_quote":
{ Args: { "p_delivery_days"?: number,"p_notes"?: string,"p_purchase_request_id": string,"p_quote_reference"?: string,"p_quoted_on"?: string,"p_supplier_id": string,"p_total_amount": number,"p_valid_until"?: string }; Returns: {
              "created_at": string,
"created_by": string | null,
"delivery_days": number | null,
"facility_id": string,
"id": string,
"notes": string | null,
"organization_id": string,
"purchase_request_id": string,
"quote_reference": string | null,
"quoted_on": string,
"recorded_by": string,
"status": string,
"supplier_id": string,
"supplier_name": string,
"total_amount": number,
"updated_at": string,
"updated_by": string | null,
"valid_until": string | null,
"withdraw_reason": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_quotes"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_reminder_run":
{ Args: { "p_channel": string,"p_problem"?: string,"p_sent"?: number }; Returns: undefined
                           },
"record_reminder_status":
{ Args: { "p_error"?: string,"p_provider_message_id"?: string,"p_reminder_id": string,"p_status": string }; Returns: undefined
                           },
"record_renewal_attestation":
{ Args: { "p_attested_on": string,"p_insurance_id": string,"p_reference": string }; Returns: {
              "attested_on": string,
"created_at": string,
"created_by": string | null,
"grace_until": string,
"id": string,
"organization_id": string,
"patient_insurance_id": string,
"reference": string,
"status": string,
"updated_at": string,
"updated_by": string | null,
"withdraw_reason": string | null,
"withdrawn_at": string | null,
"withdrawn_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "insurance_renewal_attestations"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_staff_payment":
{ Args: { "p_facility_id": string,"p_kind": string,"p_method": string,"p_notes"?: string,"p_reference": string,"p_submission_id"?: string,"p_targets": (string)[],"p_treasury_account_id": string }; Returns: string
                           },
"record_store_exit":
{ Args: { "p_location_id"?: string,"p_lot_id": string,"p_movement_type": string,"p_occurred_on"?: string,"p_quantity": number,"p_reason"?: string,"p_reason_id"?: string,"p_request_id"?: string }; Returns: {
              "corrected_movement_id": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"handover_id": string | null,
"id": string,
"item_id": string,
"location_id": string | null,
"lot_id": string,
"moved_from_id": string | null,
"movement_type": string,
"occurred_on": string | null,
"organization_id": string,
"performed_at": string,
"performed_by": string,
"quantity": number,
"reason": string | null,
"reason_id": string | null,
"reason_label": string | null,
"request_id": string | null,
"request_item_id": string | null,
"returned_by": string | null,
"returned_movement_id": string | null,
"unit_cost": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_movements"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_store_receipt":
{ Args: { "p_delivery_note_number"?: string,"p_facility_id": string,"p_invoice_number"?: string,"p_kind": string,"p_lines": Json,"p_notes"?: string,"p_received_on"?: string,"p_request_id"?: string,"p_supplier_id"?: string }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_note_number": string | null,
"facility_id": string,
"id": string,
"invoice_number": string | null,
"kind": string,
"notes": string | null,
"organization_id": string,
"purchase_order_id": string | null,
"receipt_number": string,
"received_by": string,
"received_on": string,
"request_id": string | null,
"supplier_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_receipts"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_store_return":
{ Args: { "p_location_id"?: string,"p_movement_id": string,"p_note"?: string,"p_quantity": number,"p_reason_id"?: string,"p_request_id"?: string,"p_returned_by": string }; Returns: {
              "corrected_movement_id": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"handover_id": string | null,
"id": string,
"item_id": string,
"location_id": string | null,
"lot_id": string,
"moved_from_id": string | null,
"movement_type": string,
"occurred_on": string | null,
"organization_id": string,
"performed_at": string,
"performed_by": string,
"quantity": number,
"reason": string | null,
"reason_id": string | null,
"reason_label": string | null,
"request_id": string | null,
"request_item_id": string | null,
"returned_by": string | null,
"returned_movement_id": string | null,
"unit_cost": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_movements"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_supplier_invoice":
{ Args: { "p_aib_amount"?: number,"p_deduction"?: number,"p_delivery_fee"?: number,"p_due_date"?: string,"p_facility_id": string,"p_invoice_date": string,"p_lines": Json,"p_notes"?: string,"p_prices_include_tax"?: boolean,"p_purchase_order_id"?: string,"p_replaces_id"?: string,"p_subject"?: string,"p_submission_id"?: string,"p_supplier_id": string,"p_supplier_reference": string,"p_total_amount": number }; Returns: {
              "aib_amount": number,
"approval_threshold": number,
"approved_at": string | null,
"created_at": string,
"created_by": string | null,
"decision_issues": Json | null,
"deduction": number,
"delivery_fee": number,
"direction_at": string | null,
"direction_by": string | null,
"direction_note": string | null,
"direction_required": boolean,
"due_date": string,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"finance_at": string | null,
"finance_by": string | null,
"finance_note": string | null,
"id": string,
"invoice_date": string,
"invoice_number": string,
"notes": string | null,
"organization_id": string,
"purchase_order_id": string | null,
"recorded_at": string,
"recorded_by": string,
"reference_key": string,
"replaces_id": string | null,
"rounding": number,
"status": string,
"subject": string | null,
"submission_hash": string | null,
"submission_id": string | null,
"subtotal": number,
"supplier_id": string,
"supplier_name": string,
"supplier_reference": string,
"tax_amount": number,
"total_amount": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "supplier_invoices"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_supplier_payment":
{ Args: { "p_beneficiary": string,"p_facility_id": string,"p_lines": Json,"p_method": string,"p_notes"?: string,"p_reference": string,"p_submission_id"?: string,"p_supplier_id": string,"p_treasury_account_id": string }; Returns: {
              "amount": number,
"beneficiary": string | null,
"cash_session_id": string | null,
"created_at": string,
"created_by": string | null,
"direction_at": string | null,
"direction_by": string | null,
"direction_required": boolean,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"fees": number,
"finance_at": string | null,
"finance_by": string | null,
"id": string,
"method": string,
"notes": string | null,
"organization_id": string,
"paid_at": string | null,
"paid_by": string | null,
"paid_on": string | null,
"payment_number": string,
"recorded_at": string,
"recorded_by": string,
"reference": string | null,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"supplier_id": string,
"supplier_name": string,
"treasury_account_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "supplier_payments"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_surgery_time":
{ Args: { "p_at"?: string,"p_destination"?: string,"p_event": string,"p_surgery_id": string }; Returns: {
              "aborted_reason": string | null,
"anesthesia_start_at": string | null,
"anesthetist_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"closed_at": string | null,
"closure_at": string | null,
"created_at": string,
"created_by": string | null,
"death_corrected_at": string | null,
"death_corrected_by": string | null,
"death_correction_reason": string | null,
"encounter_id": string | null,
"facility_id": string,
"id": string,
"incision_at": string | null,
"indication": string,
"operating_room_id": string | null,
"organization_id": string,
"outcome_destination": string | null,
"patient_id": string,
"patient_in_room_at": string | null,
"patient_out_room_at": string | null,
"planned_duration_minutes": number | null,
"planned_start_at": string | null,
"procedure_id": string,
"request_notes": string | null,
"requested_at": string,
"requested_by": string,
"scheduled_at": string | null,
"scheduled_by": string | null,
"status": string,
"surgeon_id": string | null,
"surgery_number": string,
"updated_at": string,
"updated_by": string | null,
"urgency": string
            }
                          SetofOptions: {
        from: "*"
        to: "surgeries"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_unanswered_call":
{ Args: { "p_appointment_id": string,"p_expected_updated_at": string }; Returns: {
              "appointment_number": string,
"appointment_type": string,
"arrived_at": string | null,
"cancel_origin": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"confirmed_at": string | null,
"confirmed_by": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"ends_at": string,
"facility_id": string,
"id": string,
"last_call_at": string | null,
"no_show_at": string | null,
"no_show_by": string | null,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"practitioner_id": string,
"reason": string,
"request_id": string | null,
"rescheduled_from_id": string | null,
"service_id": string,
"starts_at": string,
"status": string,
"unanswered_calls": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "appointments"
        isOneToOne: true
        isSetofReturn: false
      } },
"record_verbal_emergency_care":
{ Args: { "p_care_type": string,"p_doctor_id": string,"p_dose"?: string,"p_label": string,"p_note"?: string,"p_override_reason"?: string,"p_performed_at"?: string,"p_product_id"?: string,"p_product_source"?: string,"p_products"?: Json,"p_request_id"?: string,"p_result"?: string,"p_route"?: string,"p_visit_id": string }; Returns: {
              "care_type": string,
"client_request_id": string | null,
"closed_at": string | null,
"closed_reason": string | null,
"created_at": string,
"created_by": string | null,
"dose": string | null,
"dose_given": string | null,
"facility_id": string,
"id": string,
"instructions": string | null,
"label": string,
"not_done_reason": string | null,
"note": string | null,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"override_reason": string | null,
"performed_at": string | null,
"performed_by": string | null,
"product_id": string | null,
"product_source": string | null,
"record_hash": string | null,
"record_request_id": string | null,
"recorded_at": string | null,
"replaces_id": string | null,
"request_hash": string | null,
"result": string | null,
"route": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"verbal_answered_at": string | null,
"verbal_note": string | null,
"verbal_status": string | null,
"visit_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "emergency_cares"
        isOneToOne: true
        isSetofReturn: false
      } },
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
"redirect_emergency_visit":
{ Args: { "p_expected_updated_at": string,"p_notes"?: string,"p_visit_id": string }; Returns: Json
                           },
"redo_imaging_exam":
{ Args: { "p_expected_updated_at": string,"p_item_id": string,"p_reason": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"imaging_exam_id": string,
"imaging_order_id": string,
"not_done_at": string | null,
"not_done_by": string | null,
"not_done_reason": string | null,
"organization_id": string,
"performance_id": string | null,
"side": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_order_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"refunds_to_order":
{ Args: { "p_facility_id": string }; Returns: {
              "document_number": string,"invoice_id": string,"invoice_number": string,"is_grouped": boolean,"paid": number,"patient_name": string,"patient_number": string,"surgery_number": string
            }[]
                           },
"register_assets":
{ Args: { "p_assets": Json,"p_entry_line_id": string,"p_submission_id"?: string }; Returns: {
              "acquisition_date": string,
"asset_account_id": string,
"asset_number": string,
"brand": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"category_id": string,
"condition": string,
"cost": number,
"created_at": string,
"created_by": string | null,
"custodian": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"depreciation_account_id": string | null,
"editors": (string)[],
"facility_id": string,
"funding": string,
"id": string,
"in_service_date": string | null,
"life_months": number | null,
"location": string | null,
"method": string,
"model": string | null,
"name": string,
"notes": string | null,
"opening_accumulated": number,
"opening_date": string | null,
"organization_id": string,
"parent_asset_id": string | null,
"recorded_at": string,
"recorded_by": string,
"residual_value": number,
"serial_number": string | null,
"service_id": string | null,
"source_line_id": string,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"submission_position": number | null,
"supplier_id": string | null,
"tag": string | null,
"updated_at": string,
"updated_by": string | null,
"warranty_end": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "assets"
        isOneToOne: false
        isSetofReturn: true
      } },
"register_emergency_arrival":
{ Args: { "p_accompanied_by"?: string,"p_allergies"?: string,"p_arrival_mode": string,"p_arrived_at"?: string,"p_facility_id": string,"p_patient_id": string,"p_reason": string,"p_request_id"?: string }; Returns: Json
                           },
"register_employee":
{ Args: { "p_confirm_duplicate"?: boolean,"p_facility_id": string,"p_submission_id": string,"p_values": Json }; Returns: {
              "accounting_id": string,
"address": string | null,
"birth_date": string,
"birth_place": string | null,
"cnss_number": string | null,
"created_at": string,
"created_by": string | null,
"departure_date": string | null,
"departure_reason": string | null,
"dependent_children": number,
"emergency_contact_name": string | null,
"emergency_contact_phone": string | null,
"emergency_contact_relation": string | null,
"employee_number": string,
"facility_id": string,
"first_name": string,
"hire_date": string,
"id": string,
"last_name": string,
"manager_id": string | null,
"marital_status": string | null,
"national_id": string | null,
"nationality": string | null,
"organization_id": string,
"pay_profile": string,
"personal_email": string | null,
"personal_phone": string | null,
"position_id": string,
"profile_id": string | null,
"service_id": string | null,
"sex": string,
"submission_id": string | null,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null,
"work_email": string | null,
"work_phone": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "employees"
        isOneToOne: true
        isSetofReturn: false
      } },
"register_pregnancy":
{ Args: { "p_estimated_weeks"?: number,"p_expected_due_date": string,"p_facility_id": string,"p_gravida": number,"p_lmp_date": string,"p_notes"?: string,"p_parity": number,"p_patient_id": string,"p_prior_visits_elsewhere"?: number,"p_referent_id"?: string,"p_risk_factors"?: string,"p_risk_level"?: string }; Returns: {
              "created_at": string,
"created_by": string | null,
"due_date_is_estimated": boolean,
"end_reason": string | null,
"end_type": string | null,
"ended_at": string | null,
"ended_by": string | null,
"expected_due_date": string | null,
"facility_id": string,
"gravida": number | null,
"hbsag_status": string | null,
"hbsag_tested_on": string | null,
"hiv_status": string | null,
"hiv_tested_on": string | null,
"id": string,
"lmp_date": string | null,
"notes": string | null,
"opened_at_admission": boolean,
"organization_id": string,
"parity": number | null,
"patient_id": string,
"pregnancy_number": string,
"prior_visits_elsewhere": number,
"referent_id": string,
"registered_by": string,
"risk_factors": string | null,
"risk_level": string,
"status": string,
"syphilis_status": string | null,
"syphilis_tested_on": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pregnancies"
        isOneToOne: true
        isSetofReturn: false
      } },
"register_unknown_emergency":
{ Args: { "p_accompanied_by"?: string,"p_arrival_mode": string,"p_arrived_at"?: string,"p_estimated_age": number,"p_estimated_age_months"?: number,"p_facility_id": string,"p_gender": string,"p_reason": string,"p_request_id"?: string }; Returns: Json
                           },
"rehire_employee":
{ Args: { "p_date": string,"p_id": string,"p_values": Json }; Returns: {
              "accounting_id": string,
"address": string | null,
"birth_date": string,
"birth_place": string | null,
"cnss_number": string | null,
"created_at": string,
"created_by": string | null,
"departure_date": string | null,
"departure_reason": string | null,
"dependent_children": number,
"emergency_contact_name": string | null,
"emergency_contact_phone": string | null,
"emergency_contact_relation": string | null,
"employee_number": string,
"facility_id": string,
"first_name": string,
"hire_date": string,
"id": string,
"last_name": string,
"manager_id": string | null,
"marital_status": string | null,
"national_id": string | null,
"nationality": string | null,
"organization_id": string,
"pay_profile": string,
"personal_email": string | null,
"personal_phone": string | null,
"position_id": string,
"profile_id": string | null,
"service_id": string | null,
"sex": string,
"submission_id": string | null,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null,
"work_email": string | null,
"work_phone": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "employees"
        isOneToOne: true
        isSetofReturn: false
      } },
"reject_lab_sample":
{ Args: { "p_reason": string,"p_sample_id": string }; Returns: {
              "collected_at": string,
"collected_by": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"lab_order_id": string,
"organization_id": string,
"reject_reason": string | null,
"rejected_at": string | null,
"rejected_by": string | null,
"sample_number": string,
"sample_type": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "lab_samples"
        isOneToOne: true
        isSetofReturn: false
      } },
"release_store_lot":
{ Args: { "p_hold_id": string,"p_reason": string }; Returns: undefined
                           },
"remove_asset_inventory_extra":
{ Args: { "p_id": string }; Returns: undefined
                           },
"remove_payroll_input":
{ Args: { "p_id": string }; Returns: undefined
                           },
"remove_shift":
{ Args: { "p_id": string,"p_reason"?: string }; Returns: undefined
                           },
"renewal_attestations":
{ Args: { "p_active_only"?: boolean }; Returns: {
              "attested_on": string,"card_number": string,"card_valid_to": string,"grace_until": string,"id": string,"insurer_amount": number,"insurer_code": string,"invoice_count": number,"patient_id": string,"patient_name": string,"patient_number": string,"recorded_at": string,"recorded_by_name": string,"reference": string,"status": string,"withdraw_reason": string,"withdrawn_at": string,"withdrawn_by_name": string
            }[]
                           },
"reopen_accounting_period":
{ Args: { "p_period_id": string,"p_reason": string }; Returns: {
              "closed_at": string | null,
"closed_by": string | null,
"created_at": string,
"created_by": string | null,
"end_date": string,
"fiscal_year_id": string,
"id": string,
"locked_at": string | null,
"locked_by": string | null,
"organization_id": string,
"period_number": number,
"reopen_reason": string | null,
"reopened_at": string | null,
"reopened_by": string | null,
"start_date": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_periods"
        isOneToOne: true
        isSetofReturn: false
      } },
"reopen_purchase_order":
{ Args: { "p_id": string,"p_reason": string }; Returns: {
              "approval_amount": number | null,
"approval_order_ids": (string)[],
"created_at": string,
"created_by": string | null,
"delivery_fee": number,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"expected_on": string | null,
"facility_id": string,
"id": string,
"issued_at": string | null,
"kind": string,
"notes": string | null,
"order_date": string,
"order_number": string,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"payment_days": number | null,
"purchase_request_id": string,
"quote_id": string | null,
"reopen_reason": string | null,
"reopened_at": string | null,
"reopened_by": string | null,
"requested_by": string,
"selection_reason": string | null,
"signed_at": string | null,
"signed_by": string | null,
"status": string,
"submission_id": string | null,
"subtotal": number,
"supplier_id": string,
"supplier_name": string,
"tax_amount": number,
"total_amount": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_admission":
{ Args: { "p_admission_type": string,"p_attending_doctor_id": string,"p_delivery_id"?: string,"p_encounter_id"?: string,"p_expected_discharge_date"?: string,"p_facility_id": string,"p_notes"?: string,"p_patient_id": string,"p_reason": string,"p_service_id": string,"p_surgery_id"?: string }; Returns: {
              "admission_number": string,
"admission_type": string,
"admitted_at": string | null,
"admitted_by": string | null,
"allergies": string | null,
"allergies_history": NonNullable<Json>,
"attending_doctor_id": string,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"encounter_id": string | null,
"expected_discharge_date": string | null,
"facility_id": string,
"id": string,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"reason": string,
"requested_at": string,
"requested_by": string,
"requested_service_id": string | null,
"reserved_bed_id": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"time_correction_reason": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "admissions"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_admission_waiver":
{ Args: { "p_admission_id": string,"p_cares_until"?: string,"p_comment": string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_last_night"?: string,"p_reason_type": string,"p_request_id"?: string }; Returns: Json
                           },
"request_asset_disposal":
{ Args: { "p_buyer"?: string,"p_disposal_date": string,"p_disposal_type": string,"p_id": string,"p_price"?: number,"p_reason": string }; Returns: {
              "accumulated": number | null,
"asset_id": string,
"buyer": string | null,
"confirmed_at": string | null,
"confirmed_by": string | null,
"cost": number | null,
"created_at": string,
"created_by": string | null,
"disposal_date": string,
"disposal_number": string,
"disposal_type": string,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"price": number,
"reason": string,
"recorded_by": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "asset_disposals"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_asset_in_service":
{ Args: { "p_date": string,"p_id": string }; Returns: {
              "acquisition_date": string,
"asset_account_id": string,
"asset_number": string,
"brand": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"category_id": string,
"condition": string,
"cost": number,
"created_at": string,
"created_by": string | null,
"custodian": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"depreciation_account_id": string | null,
"editors": (string)[],
"facility_id": string,
"funding": string,
"id": string,
"in_service_date": string | null,
"life_months": number | null,
"location": string | null,
"method": string,
"model": string | null,
"name": string,
"notes": string | null,
"opening_accumulated": number,
"opening_date": string | null,
"organization_id": string,
"parent_asset_id": string | null,
"recorded_at": string,
"recorded_by": string,
"residual_value": number,
"serial_number": string | null,
"service_id": string | null,
"source_line_id": string,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"submission_position": number | null,
"supplier_id": string | null,
"tag": string | null,
"updated_at": string,
"updated_by": string | null,
"warranty_end": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "assets"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_asset_revision":
{ Args: { "p_id": string,"p_method": string,"p_reason": string,"p_remaining_months": number,"p_residual_value": number }; Returns: {
              "asset_id": string,
"created_at": string,
"created_by": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"depreciable_amount": number | null,
"duration_days": number | null,
"facility_id": string,
"from_date": string | null,
"id": string,
"life_months": number,
"method": string,
"opening_accumulated": number | null,
"organization_id": string,
"plan_number": number,
"reason": string | null,
"recorded_by": string,
"residual_value": number,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "asset_plans"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_assets_in_service":
{ Args: { "p_date": string,"p_ids": (string)[] }; Returns: number
                           },
"request_consultation_review":
{ Args: { "p_consultation_id": string,"p_expected_updated_at": string }; Returns: Json
                           },
"request_delivery_waiver":
{ Args: { "p_comment": string,"p_delivery_id": string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_reason_type": string,"p_request_id"?: string }; Returns: Json
                           },
"request_document_waiver":
{ Args: { "p_charge_id": string,"p_comment": string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_reason_type": string,"p_request_id"?: string }; Returns: Json
                           },
"request_emergency_waiver":
{ Args: { "p_comment": string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_reason_type": string,"p_request_id"?: string,"p_until"?: string,"p_visit_id": string }; Returns: Json
                           },
"request_entry_reversal":
{ Args: { "p_entry_date": string,"p_id": string,"p_reason": string }; Returns: {
              "accounting_period_id": string,
"created_at": string,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"description": string,
"document_date": string,
"document_reference": string,
"entry_date": string,
"entry_number": string | null,
"facility_id": string,
"fiscal_year_id": string,
"id": string,
"journal_id": string,
"organization_id": string,
"origin": string,
"posted_at": string | null,
"posted_by": string | null,
"recorded_by": string | null,
"reversal_of_entry_id": string | null,
"reversed_by_entry_id": string | null,
"source_event": string | null,
"source_id": string | null,
"source_type": string | null,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_entries"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_external_imaging_order":
{ Args: { "p_clinical_info": string,"p_contact"?: string,"p_facility_id": string,"p_items": Json,"p_origin"?: string,"p_patient_id": string,"p_prescriber": string,"p_priority"?: string,"p_request_id"?: string }; Returns: {
              "antenatal_visit_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"clinical_info": string,
"completed_at": string | null,
"consultation_id": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"external_contact": string | null,
"external_origin": string | null,
"external_prescriber": string | null,
"facility_id": string,
"id": string,
"order_number": string,
"organization_id": string,
"patient_id": string,
"prescriber_id": string | null,
"priority": string,
"request_id": string | null,
"requested_at": string,
"results_seen_at": string | null,
"results_seen_by": string | null,
"schedule_note": string | null,
"scheduled_at": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_external_lab_order":
{ Args: { "p_clinical_info"?: string,"p_contact"?: string,"p_facility_id": string,"p_origin"?: string,"p_patient_id": string,"p_prescriber": string,"p_priority"?: string,"p_request_id"?: string,"p_test_ids": (string)[] }; Returns: {
              "antenatal_visit_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"clinical_info": string | null,
"completed_at": string | null,
"consultation_id": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"external_contact": string | null,
"external_origin": string | null,
"external_prescriber": string | null,
"facility_id": string,
"id": string,
"order_number": string,
"organization_id": string,
"patient_id": string,
"prescriber_id": string | null,
"priority": string,
"request_id": string | null,
"requested_at": string,
"results_seen_at": string | null,
"results_seen_by": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "lab_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_imaging_order":
{ Args: { "p_antenatal_visit_id"?: string,"p_clinical_info": string,"p_consultation_id"?: string,"p_facility_id": string,"p_items": Json,"p_patient_id": string,"p_priority"?: string,"p_request_id"?: string,"p_surgery_id"?: string }; Returns: {
              "antenatal_visit_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"clinical_info": string,
"completed_at": string | null,
"consultation_id": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"external_contact": string | null,
"external_origin": string | null,
"external_prescriber": string | null,
"facility_id": string,
"id": string,
"order_number": string,
"organization_id": string,
"patient_id": string,
"prescriber_id": string | null,
"priority": string,
"request_id": string | null,
"requested_at": string,
"results_seen_at": string | null,
"results_seen_by": string | null,
"schedule_note": string | null,
"scheduled_at": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_imaging_order_waiver":
{ Args: { "p_comment": string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_order_id": string,"p_reason_type": string,"p_request_id"?: string }; Returns: Json
                           },
"request_invoice_normalization":
{ Args: { "p_invoice_id": string }; Returns: Json
                           },
"request_invoice_waiver":
{ Args: { "p_comment": string,"p_encounter_id"?: string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_facility_id": string,"p_items": Json,"p_patient_id": string,"p_reason_type": string,"p_request_id"?: string }; Returns: Json
                           },
"request_lab_order":
{ Args: { "p_antenatal_visit_id"?: string,"p_clinical_info"?: string,"p_consultation_id"?: string,"p_facility_id": string,"p_patient_id": string,"p_priority"?: string,"p_request_id"?: string,"p_surgery_id"?: string,"p_test_ids": (string)[] }; Returns: {
              "antenatal_visit_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"clinical_info": string | null,
"completed_at": string | null,
"consultation_id": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"external_contact": string | null,
"external_origin": string | null,
"external_prescriber": string | null,
"facility_id": string,
"id": string,
"order_number": string,
"organization_id": string,
"patient_id": string,
"prescriber_id": string | null,
"priority": string,
"request_id": string | null,
"requested_at": string,
"results_seen_at": string | null,
"results_seen_by": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "lab_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_lab_order_waiver":
{ Args: { "p_comment": string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_order_id": string,"p_reason_type": string,"p_request_id"?: string }; Returns: Json
                           },
"request_leave":
{ Args: { "p_employee_id": string,"p_end": string,"p_note"?: string,"p_start": string,"p_type_id": string }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"departure_cancelled": string | null,
"departure_end": string | null,
"employee_id": string,
"end_date": string,
"facility_id": string,
"id": string,
"leave_type_id": string,
"manager_at": string | null,
"manager_by": string | null,
"note": string | null,
"organization_id": string,
"proof_received_on": string | null,
"start_date": string,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "leave_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_salary_advance":
{ Args: { "p_amount": number,"p_employee_id": string,"p_months": number,"p_reason"?: string,"p_submission_id"?: string }; Returns: string
                           },
"request_surgery":
{ Args: { "p_encounter_id"?: string,"p_facility_id": string,"p_indication": string,"p_notes"?: string,"p_patient_id": string,"p_procedure_id": string,"p_urgency": string }; Returns: {
              "aborted_reason": string | null,
"anesthesia_start_at": string | null,
"anesthetist_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"closed_at": string | null,
"closure_at": string | null,
"created_at": string,
"created_by": string | null,
"death_corrected_at": string | null,
"death_corrected_by": string | null,
"death_correction_reason": string | null,
"encounter_id": string | null,
"facility_id": string,
"id": string,
"incision_at": string | null,
"indication": string,
"operating_room_id": string | null,
"organization_id": string,
"outcome_destination": string | null,
"patient_id": string,
"patient_in_room_at": string | null,
"patient_out_room_at": string | null,
"planned_duration_minutes": number | null,
"planned_start_at": string | null,
"procedure_id": string,
"request_notes": string | null,
"requested_at": string,
"requested_by": string,
"scheduled_at": string | null,
"scheduled_by": string | null,
"status": string,
"surgeon_id": string | null,
"surgery_number": string,
"updated_at": string,
"updated_by": string | null,
"urgency": string
            }
                          SetofOptions: {
        from: "*"
        to: "surgeries"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_surgery_waiver":
{ Args: { "p_comment": string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_reason_type": string,"p_request_id"?: string,"p_surgery_id": string }; Returns: Json
                           },
"request_visit_complement_waiver":
{ Args: { "p_comment": string,"p_encounter_id": string,"p_expected_patient_amount"?: number,"p_expected_total"?: number,"p_reason_type": string,"p_request_id"?: string }; Returns: Json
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
              "absent_at": string | null,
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
"returned_by": NonNullable<Json>,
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
"reschedule_appointment":
{ Args: { "p_appointment_id": string,"p_confirmed"?: (string)[],"p_duration_minutes"?: number,"p_expected_updated_at": string,"p_practitioner_id": string,"p_request_id"?: string,"p_starts_at": string }; Returns: {
              "appointment_number": string,
"appointment_type": string,
"arrived_at": string | null,
"cancel_origin": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"confirmed_at": string | null,
"confirmed_by": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"ends_at": string,
"facility_id": string,
"id": string,
"last_call_at": string | null,
"no_show_at": string | null,
"no_show_by": string | null,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"practitioner_id": string,
"reason": string,
"request_id": string | null,
"rescheduled_from_id": string | null,
"service_id": string,
"starts_at": string,
"status": string,
"unanswered_calls": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "appointments"
        isOneToOne: true
        isSetofReturn: false
      } },
"reserve_bed":
{ Args: { "p_admission_id": string,"p_bed_id": string,"p_expected_updated_at": string }; Returns: {
              "admission_number": string,
"admission_type": string,
"admitted_at": string | null,
"admitted_by": string | null,
"allergies": string | null,
"allergies_history": NonNullable<Json>,
"attending_doctor_id": string,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"encounter_id": string | null,
"expected_discharge_date": string | null,
"facility_id": string,
"id": string,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"reason": string,
"requested_at": string,
"requested_by": string,
"requested_service_id": string | null,
"reserved_bed_id": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"time_correction_reason": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "admissions"
        isOneToOne: true
        isSetofReturn: false
      } },
"resolve_invoice_normalization":
{ Args: { "p_code"?: string,"p_id": string }; Returns: undefined
                           },
"restart_emergency_consultation":
{ Args: { "p_expected_updated_at": string,"p_visit_id": string }; Returns: Json
                           },
"restore_imaging_item":
{ Args: { "p_expected_updated_at": string,"p_item_id": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"imaging_exam_id": string,
"imaging_order_id": string,
"not_done_at": string | null,
"not_done_by": string | null,
"not_done_reason": string | null,
"organization_id": string,
"performance_id": string | null,
"side": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_order_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"return_purchase_request":
{ Args: { "p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "approval_threshold": number,
"approved_at": string | null,
"content_round": number,
"created_at": string,
"created_by": string | null,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"estimated_total": number,
"facility_id": string,
"id": string,
"kind": string,
"medical": boolean,
"needed_by": string | null,
"organization_id": string,
"priced_at": string | null,
"priced_by": string | null,
"pricers": (string)[],
"priority": string,
"reason": string,
"request_number": string,
"requested_at": string,
"requested_by": string,
"round": number,
"service_id": string | null,
"status": string,
"submission_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"return_staff_payment_line":
{ Args: { "p_line_id": string,"p_reason": string,"p_returned_on": string }; Returns: undefined
                           },
"review_pharmacy_inventory":
{ Args: { "p_decision": string,"p_expected_updated_at": string,"p_id": string,"p_note"?: string }; Returns: {
              "approval_note": string | null,
"approved_at": string | null,
"approved_by": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"counted_on": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"inventory_number": string,
"note": string | null,
"organization_id": string,
"participant_ids": (string)[],
"request_id": string | null,
"return_note": string | null,
"returned_at": string | null,
"returned_by": string | null,
"scope": string,
"started_at": string,
"started_by": string,
"status": string,
"submitted_at": string | null,
"submitted_by": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_inventories"
        isOneToOne: true
        isSetofReturn: false
      } },
"review_pharmacy_request":
{ Args: { "p_decision": string,"p_expected_updated_at": string,"p_id": string,"p_items"?: Json,"p_note"?: string }; Returns: {
              "care_id": string | null,
"close_reason": string | null,
"closed_at": string | null,
"closed_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"encounter_id": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"patient_id": string | null,
"priority": string,
"reason": string,
"request_id": string | null,
"request_number": string,
"requested_at": string,
"requested_by": string,
"review_note": string | null,
"reviewed_at": string | null,
"reviewed_by": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"revoke_discharge":
{ Args: { "p_admission_id": string,"p_expected_updated_at": string,"p_reason": string }; Returns: {
              "admission_number": string,
"admission_type": string,
"admitted_at": string | null,
"admitted_by": string | null,
"allergies": string | null,
"allergies_history": NonNullable<Json>,
"attending_doctor_id": string,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"encounter_id": string | null,
"expected_discharge_date": string | null,
"facility_id": string,
"id": string,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"reason": string,
"requested_at": string,
"requested_by": string,
"requested_service_id": string | null,
"reserved_bed_id": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"time_correction_reason": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "admissions"
        isOneToOne: true
        isSetofReturn: false
      } },
"revoke_emergency_outcome":
{ Args: { "p_expected_updated_at": string,"p_reason": string,"p_visit_id": string }; Returns: Json
                           },
"salary_advance_room":
{ Args: { "p_employee_id": string }; Returns: {
              "allowed": number,"available": number,"base_salary": number,"in_progress": number,"max_months": number,"max_percent": number
            }[]
                           },
"save_accounting_account":
{ Args: { "p_account_name": string,"p_account_number": string,"p_allows_posting"?: boolean,"p_auxiliary_type"?: string,"p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean }; Returns: {
              "account_class": number,
"account_name": string,
"account_number": string,
"allows_posting": boolean,
"auxiliary_type": string | null,
"created_at": string,
"created_by": string | null,
"id": string,
"is_active": boolean,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_accounts"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_accounting_template":
{ Args: { "p_description": string,"p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean,"p_journal_code": string,"p_lines": Json,"p_name": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"description": string,
"id": string,
"is_active": boolean,
"journal_id": string,
"name": string,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_entry_templates"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_accounting_third_party":
{ Args: { "p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean,"p_name": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"id": string,
"is_active": boolean,
"name": string,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_third_parties"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_allowance_type":
{ Args: { "p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean,"p_name": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"id": string,
"is_active": boolean,
"name": string,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "allowance_types"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_anesthesia_record":
{ Args: { "p_anesthesia_type": string,"p_blood_loss_ml"?: number,"p_drugs": string,"p_expected_updated_at": string,"p_fluids"?: string,"p_incidents"?: string,"p_monitoring_notes"?: string,"p_surgery_id": string }; Returns: {
              "anesthesia_type": string | null,
"anesthetist_id": string,
"blood_loss_ml": number | null,
"created_at": string,
"created_by": string | null,
"drugs": string | null,
"facility_id": string,
"fluids": string | null,
"id": string,
"incidents": string | null,
"monitoring_notes": string | null,
"organization_id": string,
"signed_at": string | null,
"signed_by": string | null,
"status": string,
"surgery_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "anesthesia_records"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_asset_category":
{ Args: { "p_asset_account_id": string,"p_code": string,"p_default_life_months": number,"p_default_method": string,"p_depreciation_account_id": string,"p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean,"p_name": string }; Returns: {
              "asset_account_id": string,
"code": string,
"created_at": string,
"created_by": string | null,
"default_life_months": number | null,
"default_method": string,
"depreciation_account_id": string | null,
"id": string,
"is_active": boolean,
"name": string,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "asset_categories"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_attendance":
{ Args: { "p_employee_id": string,"p_expected_updated_at"?: string,"p_handed_to_id"?: string,"p_id": string,"p_in": string,"p_out": string,"p_reason": string }; Returns: {
              "clocked_in_at": string,
"clocked_out_at": string | null,
"corrected_at": string | null,
"corrected_by": string | null,
"correction_reason": string | null,
"created_at": string,
"created_by": string | null,
"employee_id": string,
"facility_id": string,
"forgotten_at": string | null,
"handed_to_id": string | null,
"id": string,
"organization_id": string,
"shift_id": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "attendances"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_bed":
{ Args: { "p_bed_type": string,"p_code": string,"p_expected_updated_at"?: string,"p_id": string,"p_room_id": string }; Returns: {
              "bed_type": string,
"code": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"room_id": string,
"status": string,
"status_changed_at": string | null,
"status_changed_by": string | null,
"status_reason": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "beds"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_catalog_item":
{ Args: { "p_category": string,"p_code": string,"p_expected_updated_at"?: string,"p_family_code"?: string,"p_id": string,"p_insured_price"?: number,"p_is_active"?: boolean,"p_name": string,"p_tax_rate"?: number,"p_unit_price": number }; Returns: {
              "category": string,
"code": string,
"created_at": string,
"created_by": string | null,
"family_code": string | null,
"id": string,
"insured_price": number,
"is_active": boolean,
"name": string,
"organization_id": string,
"price_to_set": boolean,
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
{ Args: { "p_cares"?: Json,"p_clinical_notes"?: string,"p_consultation_id": string,"p_diagnoses"?: Json,"p_expected_updated_at": string,"p_follow_up_date"?: string,"p_history_of_illness"?: string,"p_items"?: Json,"p_prescription_instructions"?: string,"p_reason"?: string,"p_treatment_plan"?: string }; Returns: {
              "abandon_reason": string | null,
"abandoned_at": string | null,
"abandoned_by": string | null,
"clinical_notes": string | null,
"consultation_date": string,
"consultation_number": string,
"created_at": string,
"created_by": string | null,
"doctor_id": string,
"encounter_id": string,
"facility_id": string,
"follow_up_date": string | null,
"history_of_illness": string | null,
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
"save_employee_qualification":
{ Args: { "p_employee_id": string,"p_expected_updated_at"?: string,"p_id": string,"p_values": Json }; Returns: {
              "created_at": string,
"created_by": string | null,
"employee_id": string,
"expires_on": string | null,
"facility_id": string,
"id": string,
"is_active": boolean,
"issued_on": string | null,
"issuer": string | null,
"kind": string,
"organization_id": string,
"reference": string | null,
"title": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "employee_qualifications"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_general_supplier":
{ Args: { "p_address"?: string,"p_contact_name"?: string,"p_contact_phone"?: string,"p_email"?: string,"p_expected_updated_at"?: string,"p_id": string,"p_name": string,"p_notes"?: string,"p_payment_days"?: number,"p_phone"?: string,"p_status_reason"?: string,"p_supplier_type": string,"p_suspended"?: boolean,"p_tax_id"?: string }; Returns: {
              "address": string | null,
"approved_at": string | null,
"approved_by": string | null,
"authorization_expires_on": string | null,
"authorization_reference": string | null,
"contact_name": string | null,
"contact_phone": string | null,
"created_at": string,
"created_by": string | null,
"email": string | null,
"first_approved_at": string | null,
"first_approved_by": string | null,
"id": string,
"name": string,
"notes": string | null,
"organization_id": string,
"payment_days": number | null,
"phone": string | null,
"status": string,
"status_reason": string | null,
"supplier_type": string,
"supplies_health_products": boolean,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_suppliers"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_holiday":
{ Args: { "p_date": string,"p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean,"p_name": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"holiday_date": string,
"id": string,
"is_active": boolean,
"name": string,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "public_holidays"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_imaging_exam":
{ Args: { "p_code": string,"p_display_order"?: number,"p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean,"p_modality": string,"p_name": string,"p_preparation"?: string,"p_report_conclusion"?: string,"p_report_findings"?: string,"p_report_technique"?: string,"p_requires_side"?: boolean,"p_service_catalog_id": string,"p_uses_contrast"?: boolean }; Returns: {
              "code": string,
"created_at": string,
"created_by": string | null,
"display_order": number,
"id": string,
"is_active": boolean,
"modality": string,
"name": string,
"off_with_service": boolean,
"organization_id": string,
"preparation": string | null,
"report_conclusion": string | null,
"report_findings": string | null,
"report_technique": string | null,
"requires_side": boolean,
"service_catalog_id": string,
"updated_at": string,
"updated_by": string | null,
"uses_contrast": boolean,
"uses_radiation": boolean | null
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_exams"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_imaging_report":
{ Args: { "p_conclusion": string,"p_critical_notice"?: string,"p_expected_updated_at": string,"p_findings": string,"p_is_critical"?: boolean,"p_item_id": string,"p_technique": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"imaging_exam_id": string,
"imaging_order_id": string,
"not_done_at": string | null,
"not_done_by": string | null,
"not_done_reason": string | null,
"organization_id": string,
"performance_id": string | null,
"side": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_order_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_insurer":
{ Args: { "p_address"?: string,"p_code": string,"p_correspondent_email"?: string,"p_correspondent_name"?: string,"p_correspondent_phone"?: string,"p_default_rates"?: Json,"p_email"?: string,"p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean,"p_name": string,"p_phone"?: string }; Returns: {
              "address": string | null,
"code": string,
"correspondent_email": string | null,
"correspondent_name": string | null,
"correspondent_phone": string | null,
"created_at": string,
"created_by": string | null,
"email": string | null,
"id": string,
"is_active": boolean,
"name": string,
"organization_id": string,
"phone": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "insurers"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_lab_parameter":
{ Args: { "p_choices"?: (string)[],"p_code": string,"p_decimals"?: number,"p_default_choice"?: string,"p_display_order"?: number,"p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean,"p_is_required"?: boolean,"p_lab_test_id": string,"p_name": string,"p_normal_choices"?: (string)[],"p_plausible_max"?: number,"p_plausible_min"?: number,"p_result_type": string,"p_unit"?: string }; Returns: {
              "choices": (string)[] | null,
"code": string,
"created_at": string,
"created_by": string | null,
"decimals": number,
"default_choice": string | null,
"display_order": number,
"id": string,
"is_active": boolean,
"is_required": boolean,
"lab_test_id": string,
"loinc_code": string | null,
"name": string,
"normal_choices": (string)[] | null,
"organization_id": string,
"plausible_max": number | null,
"plausible_min": number | null,
"result_type": string,
"unit": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "lab_test_parameters"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_lab_test":
{ Args: { "p_code": string,"p_display_order"?: number,"p_expected_updated_at"?: string,"p_id": string,"p_interpretation"?: string,"p_is_active"?: boolean,"p_method"?: string,"p_name": string,"p_sample_type": string,"p_section": string,"p_service_catalog_id": string,"p_turnaround_minutes"?: number }; Returns: {
              "code": string,
"created_at": string,
"created_by": string | null,
"display_order": number,
"id": string,
"interpretation": string | null,
"is_active": boolean,
"loinc_code": string | null,
"method": string | null,
"name": string,
"off_with_service": boolean,
"organization_id": string,
"sample_type": string,
"section": string,
"service_catalog_id": string,
"turnaround_minutes": number | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "lab_tests"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_leave_type":
{ Args: { "p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean,"p_max_days": number,"p_name": string,"p_needs_proof": boolean }; Returns: {
              "category": string,
"created_at": string,
"created_by": string | null,
"day_unit": string,
"id": string,
"is_active": boolean,
"max_days": number | null,
"name": string,
"needs_proof": boolean,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "leave_types"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_operative_report":
{ Args: { "p_complications"?: string,"p_expected_updated_at": string,"p_findings"?: string,"p_postoperative_orders"?: string,"p_procedure_performed": string,"p_specimens"?: string,"p_surgery_id": string,"p_technique": string }; Returns: {
              "complications": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"findings": string | null,
"id": string,
"organization_id": string,
"postoperative_orders": string | null,
"procedure_performed": string | null,
"signed_at": string | null,
"signed_by": string | null,
"specimens": string | null,
"status": string,
"surgeon_id": string,
"surgery_id": string,
"technique": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "operative_reports"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_payroll_rates":
{ Args: { "p_month": string,"p_values": Json }; Returns: undefined
                           },
"save_pharmacy_product":
{ Args: { "p_brand_name"?: string,"p_category": string,"p_change_reason"?: string,"p_code": string,"p_dispensing_unit": string,"p_expected_updated_at"?: string,"p_form"?: string,"p_id": string,"p_inn"?: string,"p_maximum_stock"?: number,"p_medication_id"?: string,"p_minimum_stock"?: number,"p_name": string,"p_national_product_id"?: string,"p_purchase_unit"?: string,"p_requires_prescription"?: boolean,"p_status"?: string,"p_status_reason"?: string,"p_storage_conditions"?: string,"p_strength"?: string,"p_units_per_purchase_unit"?: number }; Returns: {
              "brand_name": string | null,
"category": string,
"code": string,
"created_at": string,
"created_by": string | null,
"dispensing_unit": string,
"form": string | null,
"id": string,
"inn": string | null,
"maximum_stock": number | null,
"medication_id": string | null,
"minimum_stock": number,
"name": string,
"national_product_id": string | null,
"organization_id": string,
"purchase_unit": string | null,
"requires_prescription": boolean,
"service_catalog_id": string | null,
"status": string,
"status_reason": string | null,
"storage_conditions": string | null,
"strength": string | null,
"units_per_purchase_unit": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_products"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_pharmacy_supplier":
{ Args: { "p_address"?: string,"p_authorization_expires_on"?: string,"p_authorization_reference"?: string,"p_contact_name"?: string,"p_contact_phone"?: string,"p_email"?: string,"p_expected_updated_at"?: string,"p_id": string,"p_name": string,"p_notes"?: string,"p_phone"?: string,"p_status": string,"p_status_reason"?: string,"p_supplier_type": string,"p_tax_id"?: string }; Returns: {
              "address": string | null,
"approved_at": string | null,
"approved_by": string | null,
"authorization_expires_on": string | null,
"authorization_reference": string | null,
"contact_name": string | null,
"contact_phone": string | null,
"created_at": string,
"created_by": string | null,
"email": string | null,
"first_approved_at": string | null,
"first_approved_by": string | null,
"id": string,
"name": string,
"notes": string | null,
"organization_id": string,
"payment_days": number | null,
"phone": string | null,
"status": string,
"status_reason": string | null,
"supplier_type": string,
"supplies_health_products": boolean,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_suppliers"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_position":
{ Args: { "p_category": string,"p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean,"p_name": string,"p_requires_license": boolean }; Returns: {
              "category": string,
"created_at": string,
"created_by": string | null,
"id": string,
"is_active": boolean,
"name": string,
"organization_id": string,
"requires_license": boolean,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "positions"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_practitioner_agenda":
{ Args: { "p_expected_updated_at"?: string,"p_facility_id": string,"p_hours": Json,"p_is_active"?: boolean,"p_practitioner_id": string,"p_service_id": string,"p_slot_minutes": number }; Returns: {
              "created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"is_active": boolean,
"organization_id": string,
"practitioner_id": string,
"service_id": string,
"slot_minutes": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "practitioner_agendas"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_reminder_settings":
{ Args: { "p_expected_updated_at"?: string,"p_facility_id": string,"p_is_enabled": boolean,"p_phone": string,"p_send_from": string }; Returns: undefined
                           },
"save_room":
{ Args: { "p_code": string,"p_expected_updated_at"?: string,"p_facility_id": string,"p_floor": string,"p_id": string,"p_is_active": boolean,"p_name": string,"p_room_type": string,"p_service_id": string }; Returns: {
              "code": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"floor": string | null,
"id": string,
"is_active": boolean,
"name": string,
"organization_id": string,
"room_type": string,
"service_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "rooms"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_service_prices":
{ Args: { "p_prices": Json }; Returns: number
                           },
"save_shift_type":
{ Args: { "p_break_minutes": number,"p_code": string,"p_end": string,"p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean,"p_name": string,"p_start": string }; Returns: {
              "break_minutes": number,
"code": string,
"created_at": string,
"created_by": string | null,
"end_time": string,
"id": string,
"is_active": boolean,
"name": string,
"organization_id": string,
"start_time": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "shift_types"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_store_alert":
{ Args: { "p_alert_key": string,"p_delays": (number)[],"p_expected_updated_at"?: string,"p_facility_id": string,"p_is_active": boolean,"p_reason"?: string }; Returns: undefined
                           },
"save_store_category":
{ Args: { "p_code": string,"p_description"?: string,"p_expected_updated_at"?: string,"p_id": string,"p_kind": string,"p_name": string,"p_parent_id": string }; Returns: {
              "code": string,
"created_at": string,
"created_by": string | null,
"description": string | null,
"id": string,
"is_active": boolean,
"kind": string,
"name": string,
"organization_id": string,
"parent_id": string | null,
"product_category": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_categories"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_store_category_rule":
{ Args: { "p_category_id": string,"p_expected_updated_at"?: string,"p_facility_id": string,"p_instructions": string,"p_location_id": string,"p_lot_tracking": string,"p_reason"?: string }; Returns: {
              "category_id": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"instructions": string | null,
"location_id": string | null,
"lot_tracking": string | null,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_category_rules"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_store_code_rules":
{ Args: { "p_facility_id": string,"p_reason": string,"p_rules": Json }; Returns: undefined
                           },
"save_store_destination":
{ Args: { "p_code": string,"p_description"?: string,"p_expected_updated_at"?: string,"p_facility_id": string,"p_id": string,"p_manager_id"?: string,"p_name": string,"p_service_type": string }; Returns: {
              "code": string,
"created_at": string,
"created_by": string | null,
"department_id": string | null,
"description": string | null,
"facility_id": string,
"id": string,
"is_active": boolean,
"manager_id": string | null,
"name": string,
"service_type": string,
"store_destination": boolean,
"store_managed": boolean,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "services"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_store_item":
{ Args: { "p_category_id": string,"p_critical_level"?: number,"p_expected_updated_at"?: string,"p_facility_id"?: string,"p_id": string,"p_maximum_level"?: number,"p_name": string,"p_notes"?: string,"p_purchase_unit"?: string,"p_status"?: string,"p_status_reason"?: string,"p_unit_label": string,"p_units_per_purchase_unit"?: number }; Returns: {
              "category_id": string,
"consumption_unit": string | null,
"created_at": string,
"created_by": string | null,
"id": string,
"issue_unit": string | null,
"kind": string,
"name": string,
"notes": string | null,
"organization_id": string,
"product_id": string | null,
"purchase_unit": string | null,
"status": string,
"status_reason": string | null,
"unit_label": string,
"units_per_purchase_unit": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_store_item_locations":
{ Args: { "p_facility_id": string,"p_item_id": string,"p_location_ids": (string)[] }; Returns: undefined
                           },
"save_store_item_rule":
{ Args: { "p_critical_level": number,"p_expected_updated_at"?: string,"p_facility_id": string,"p_is_watched": boolean,"p_item_id": string,"p_lead_days": number,"p_maximum_level": number,"p_minimum_level": number,"p_reason"?: string,"p_reorder_quantity": number,"p_safety_level": number }; Returns: {
              "created_at": string,
"created_by": string | null,
"critical_level": number,
"facility_id": string,
"id": string,
"is_watched": boolean,
"item_id": string,
"lead_days": number | null,
"lot_tracking": string | null,
"maximum_level": number | null,
"minimum_level": number | null,
"organization_id": string,
"reorder_quantity": number | null,
"safety_level": number | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_item_rules"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_store_item_units":
{ Args: { "p_consumption_unit": string,"p_equivalences": Json,"p_expected_updated_at": string,"p_issue_unit": string,"p_item_id": string,"p_purchase_unit": string,"p_reason": string,"p_unit_label": string }; Returns: Json
                           },
"save_store_location":
{ Args: { "p_code": string,"p_description"?: string,"p_expected_updated_at"?: string,"p_facility_id": string,"p_id": string,"p_level": number,"p_name": string,"p_parent_id": string }; Returns: {
              "code": string,
"created_at": string,
"created_by": string | null,
"description": string | null,
"facility_id": string,
"full_code": string,
"id": string,
"is_active": boolean,
"level": number,
"name": string,
"organization_id": string,
"parent_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_locations"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_store_reason":
{ Args: { "p_description"?: string,"p_expected_updated_at"?: string,"p_id": string,"p_is_default"?: boolean,"p_movement_type": string,"p_name": string,"p_requires_note"?: boolean }; Returns: {
              "created_at": string,
"created_by": string | null,
"description": string | null,
"id": string,
"is_active": boolean,
"is_default": boolean,
"movement_type": string,
"name": string,
"organization_id": string,
"requires_note": boolean,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_movement_reasons"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_store_unit":
{ Args: { "p_description"?: string,"p_expected_updated_at"?: string,"p_id": string,"p_name": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"description": string | null,
"id": string,
"is_active": boolean,
"name": string,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_units"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_visit_type":
{ Args: { "p_display_order": number,"p_expected_updated_at"?: string,"p_id": string,"p_is_active": boolean,"p_kind": string,"p_name": string,"p_practitioner_ids": (string)[],"p_role_ids": (string)[],"p_service_catalog_id": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"display_order": number,
"id": string,
"is_active": boolean,
"kind": string,
"name": string,
"organization_id": string,
"service_catalog_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "visit_types"
        isOneToOne: true
        isSetofReturn: false
      } },
"schedule":
{ Args: { "p_facility_id": string,"p_from": string,"p_to": string }; Returns: {
              "can_plan": boolean,"employee_id": string,"employee_name": string,"is_self": boolean,"position_name": string,"service_id": string,"service_name": string,"shifts": Json
            }[]
                           },
"schedule_imaging_order":
{ Args: { "p_expected_updated_at": string,"p_note"?: string,"p_order_id": string,"p_scheduled_at": string }; Returns: {
              "antenatal_visit_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"clinical_info": string,
"completed_at": string | null,
"consultation_id": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"external_contact": string | null,
"external_origin": string | null,
"external_prescriber": string | null,
"facility_id": string,
"id": string,
"order_number": string,
"organization_id": string,
"patient_id": string,
"prescriber_id": string | null,
"priority": string,
"request_id": string | null,
"requested_at": string,
"results_seen_at": string | null,
"results_seen_by": string | null,
"schedule_note": string | null,
"scheduled_at": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"schedule_surgery":
{ Args: { "p_anesthetist_id": string,"p_duration_minutes": number,"p_expected_updated_at": string,"p_planned_start_at": string,"p_room_id": string,"p_surgeon_id": string,"p_surgery_id": string,"p_team"?: Json }; Returns: {
              "aborted_reason": string | null,
"anesthesia_start_at": string | null,
"anesthetist_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"closed_at": string | null,
"closure_at": string | null,
"created_at": string,
"created_by": string | null,
"death_corrected_at": string | null,
"death_corrected_by": string | null,
"death_correction_reason": string | null,
"encounter_id": string | null,
"facility_id": string,
"id": string,
"incision_at": string | null,
"indication": string,
"operating_room_id": string | null,
"organization_id": string,
"outcome_destination": string | null,
"patient_id": string,
"patient_in_room_at": string | null,
"patient_out_room_at": string | null,
"planned_duration_minutes": number | null,
"planned_start_at": string | null,
"procedure_id": string,
"request_notes": string | null,
"requested_at": string,
"requested_by": string,
"scheduled_at": string | null,
"scheduled_by": string | null,
"status": string,
"surgeon_id": string | null,
"surgery_number": string,
"updated_at": string,
"updated_by": string | null,
"urgency": string
            }
                          SetofOptions: {
        from: "*"
        to: "surgeries"
        isOneToOne: true
        isSetofReturn: false
      } },
"search_accounting_parties":
{ Args: { "p_auxiliary_type": string,"p_search": string }; Returns: {
              "id": string,"name": string
            }[]
                           },
"search_diagnoses":
{ Args: { "p_limit"?: number,"p_query": string }; Returns: {
              "classification_system": string,
"code": string,
"created_at": string,
"created_by": string | null,
"description": string | null,
"id": string,
"is_active": boolean,
"name": string,
"organization_id": string,
"search_text": string | null,
"synonyms": string | null,
"updated_at": string,
"updated_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "diagnoses"
        isOneToOne: false
        isSetofReturn: true
      } },
"search_medications":
{ Args: { "p_limit"?: number,"p_query": string }; Returns: {
              "atc_code": string | null,
"code": string,
"created_at": string,
"created_by": string | null,
"form": string,
"generic_name": string,
"id": string,
"ingredients": (string)[],
"is_active": boolean,
"name": string,
"organization_id": string,
"requires_prescription": boolean,
"search_text": string | null,
"source": string | null,
"strength": string | null,
"updated_at": string,
"updated_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "medications"
        isOneToOne: false
        isSetofReturn: true
      } },
"search_national_medicines":
{ Args: { "p_limit"?: number,"p_query": string }; Returns: {
              "expires_on": string,"id": string,"label": string,"status": string
            }[]
                           },
"search_national_products":
{ Args: { "p_limit"?: number,"p_offset"?: number,"p_query"?: string,"p_status"?: string,"p_vaccines_only"?: boolean }; Returns: {
              "authorization_number": string,"country": string,"designation": string,"expires_on": string,"holder": string,"id": string,"inn": string,"is_vaccine": boolean,"pharmacy_product_id": string,"pharmacy_product_name": string,"status": string,"total_count": number,"wholesale_price": number
            }[]
                           },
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
"insurance_type": string,
"last_name": string,
"marital_status": string | null,
"middle_name": string | null,
"national_id": string | null,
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
"serve_pharmacy_request":
{ Args: { "p_id": string,"p_items": Json,"p_received_by": string,"p_request_id"?: string }; Returns: {
              "client_request_id": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"handed_at": string,
"handed_by": string,
"handover_number": string,
"id": string,
"organization_id": string,
"received_by": string,
"request_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_handovers"
        isOneToOne: true
        isSetofReturn: false
      } },
"serve_store_request":
{ Args: { "p_id": string,"p_items": Json,"p_received_by"?: string,"p_request_id"?: string }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"client_request_id": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"handed_at": string,
"handed_by": string,
"handover_number": string,
"id": string,
"organization_id": string,
"received_at": string | null,
"received_by": string | null,
"status": string,
"store_request_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "store_handovers"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_accident_rate":
{ Args: { "p_month": string,"p_rate": number }; Returns: undefined
                           },
"set_accounting_entry_rules":
{ Args: { "p_account_number_length": number,"p_description_min_length": number,"p_reference_min_length": number }; Returns: {
              "account_number_length": number | null,
"created_at": string,
"created_by": string | null,
"description_min_length": number,
"organization_id": string,
"recover_vat": boolean,
"reference_min_length": number,
"start_date": string,
"tax_regime": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_settings"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_accounting_mapping":
{ Args: { "p_account_id": string,"p_code": string }; Returns: undefined
                           },
"set_accounting_tax_regime":
{ Args: { "p_recover_vat": boolean,"p_tax_regime": string }; Returns: {
              "account_number_length": number | null,
"created_at": string,
"created_by": string | null,
"description_min_length": number,
"organization_id": string,
"recover_vat": boolean,
"reference_min_length": number,
"start_date": string,
"tax_regime": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_settings"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_admission_allergies":
{ Args: { "p_admission_id": string,"p_allergies": string,"p_expected_updated_at": string }; Returns: {
              "admission_number": string,
"admission_type": string,
"admitted_at": string | null,
"admitted_by": string | null,
"allergies": string | null,
"allergies_history": NonNullable<Json>,
"attending_doctor_id": string,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"encounter_id": string | null,
"expected_discharge_date": string | null,
"facility_id": string,
"id": string,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"reason": string,
"requested_at": string,
"requested_by": string,
"requested_service_id": string | null,
"reserved_bed_id": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"time_correction_reason": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "admissions"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_bed_status":
{ Args: { "p_bed_id": string,"p_expected_updated_at": string,"p_reason"?: string,"p_status": string }; Returns: {
              "bed_type": string,
"code": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"room_id": string,
"status": string,
"status_changed_at": string | null,
"status_changed_by": string | null,
"status_reason": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "beds"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_care_rate":
{ Args: { "p_care_type": string,"p_service_catalog_id": string }; Returns: {
              "care_type": string,
"created_at": string,
"created_by": string | null,
"id": string,
"organization_id": string,
"service_catalog_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "care_rates"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_emergency_rate":
{ Args: { "p_service_catalog_id": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"id": string,
"organization_id": string,
"service_catalog_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "emergency_rates"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_emergency_triage_level":
{ Args: { "p_description"?: string,"p_expected_updated_at"?: string,"p_level": number,"p_max_wait_minutes": number,"p_name": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"description": string | null,
"id": string,
"level": number,
"max_wait_minutes": number,
"name": string,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "emergency_triage_levels"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_emergency_triage_sign":
{ Args: { "p_category": string,"p_expected_updated_at"?: string,"p_id": string,"p_is_active"?: boolean,"p_level": number,"p_name": string }; Returns: {
              "category": string,
"created_at": string,
"created_by": string | null,
"id": string,
"is_active": boolean,
"level": number,
"name": string,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "emergency_triage_signs"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_employer_number":
{ Args: { "p_kind": string,"p_number": string }; Returns: undefined
                           },
"set_fiscal_settings":
{ Args: { "p_environment": string,"p_is_enabled": boolean,"p_tax_id": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"environment": string,
"is_enabled": boolean,
"organization_id": string,
"production_since": string | null,
"test_since": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "fiscal_settings"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_invoice_prior_authorization":
{ Args: { "p_invoice_id": string,"p_number": string }; Returns: {
              "admission_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"cash_session_id": string,
"created_at": string,
"created_by": string | null,
"currency_code": string,
"delivery_id": string | null,
"emergency_visit_id": string | null,
"encounter_id": string | null,
"exchange_rate": number,
"facility_id": string,
"id": string,
"imaging_order_id": string | null,
"insurer_amount": number,
"insurer_id": string | null,
"invoice_date": string,
"invoice_number": string,
"is_grouped": boolean,
"issued_at": string,
"issued_by": string,
"lab_order_id": string | null,
"organization_id": string,
"patient_amount": number | null,
"patient_id": string,
"patient_insurance_id": string | null,
"prior_authorization_number": string | null,
"request_id": string | null,
"status": string,
"subtotal": number,
"surgery_id": string | null,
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
"set_lab_reference_ranges":
{ Args: { "p_expected_updated_at": string,"p_parameter_id": string,"p_ranges": Json }; Returns: {
              "age_max_days": number | null,
"age_min_days": number,
"created_at": string,
"created_by": string | null,
"critical_high": number | null,
"critical_low": number | null,
"high": number | null,
"id": string,
"low": number | null,
"organization_id": string,
"parameter_id": string,
"sex": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "lab_reference_ranges"
        isOneToOne: false
        isSetofReturn: true
      } },
"set_leave_balance":
{ Args: { "p_as_of": string,"p_days": number,"p_employee_id": string,"p_reason": string }; Returns: undefined
                           },
"set_patient_insurance_type":
{ Args: { "p_expected_updated_at": string,"p_insurance_type": string,"p_patient_id": string }; Returns: {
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
"insurance_type": string,
"last_name": string,
"marital_status": string | null,
"middle_name": string | null,
"national_id": string | null,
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
"set_patient_none_known":
{ Args: { "p_none": boolean,"p_patient_id": string,"p_topic": string }; Returns: undefined
                           },
"set_pharmacy_batch_status":
{ Args: { "p_batch_id": string,"p_expected_updated_at": string,"p_reason": string,"p_status": string }; Returns: {
              "batch_number": string,
"correction_reason": string | null,
"created_at": string,
"created_by": string | null,
"expiry_date": string,
"facility_id": string,
"id": string,
"manufactured_on": string | null,
"organization_id": string,
"product_id": string,
"quantity_available": number,
"quantity_received": number,
"receipt_id": string,
"status": string,
"status_changed_at": string | null,
"status_changed_by": string | null,
"status_reason": string | null,
"supplier_id": string,
"unit_cost": number | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_batches"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_pharmacy_product_price":
{ Args: { "p_expected_updated_at"?: string,"p_insured_price"?: number,"p_product_id": string,"p_unit_price": number }; Returns: {
              "category": string,
"code": string,
"created_at": string,
"created_by": string | null,
"family_code": string | null,
"id": string,
"insured_price": number,
"is_active": boolean,
"name": string,
"organization_id": string,
"price_to_set": boolean,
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
"set_pharmacy_settings":
{ Args: { "p_expiry_alert_days": number }; Returns: {
              "expiry_alert_days": number,
"id": string,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_settings"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_purchasing_settings":
{ Args: { "p_high_value_threshold": number,"p_order_tolerance_percent": number,"p_quotes_required": number }; Returns: {
              "high_value_threshold": number,
"id": string,
"order_tolerance_percent": number,
"organization_id": string,
"quotes_required": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchasing_settings"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_reminder_consent":
{ Args: { "p_accepts": boolean,"p_confirmed"?: boolean,"p_patient_id": string }; Returns: undefined
                           },
"set_room_night_rate":
{ Args: { "p_room_type": string,"p_service_catalog_id": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"id": string,
"organization_id": string,
"room_type": string,
"service_catalog_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "room_night_rates"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_salary_advance_rules":
{ Args: { "p_max_months": number,"p_max_percent": number }; Returns: undefined
                           },
"set_services_active":
{ Args: { "p_active": boolean,"p_service_ids": (string)[] }; Returns: number
                           },
"set_store_category_active":
{ Args: { "p_active": boolean,"p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "code": string,
"created_at": string,
"created_by": string | null,
"description": string | null,
"id": string,
"is_active": boolean,
"kind": string,
"name": string,
"organization_id": string,
"parent_id": string | null,
"product_category": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_categories"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_store_destination_active":
{ Args: { "p_active": boolean,"p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "code": string,
"created_at": string,
"created_by": string | null,
"department_id": string | null,
"description": string | null,
"facility_id": string,
"id": string,
"is_active": boolean,
"manager_id": string | null,
"name": string,
"service_type": string,
"store_destination": boolean,
"store_managed": boolean,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "services"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_store_item_category":
{ Args: { "p_category_id": string,"p_expected_updated_at": string,"p_item_id": string }; Returns: undefined
                           },
"set_store_location_active":
{ Args: { "p_active": boolean,"p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "code": string,
"created_at": string,
"created_by": string | null,
"description": string | null,
"facility_id": string,
"full_code": string,
"id": string,
"is_active": boolean,
"level": number,
"name": string,
"organization_id": string,
"parent_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_locations"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_store_lot_tracking":
{ Args: { "p_expected_updated_at"?: string,"p_facility_id": string,"p_item_id": string,"p_reason"?: string,"p_tracking": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"critical_level": number,
"facility_id": string,
"id": string,
"is_watched": boolean,
"item_id": string,
"lead_days": number | null,
"lot_tracking": string | null,
"maximum_level": number | null,
"minimum_level": number | null,
"organization_id": string,
"reorder_quantity": number | null,
"safety_level": number | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_item_rules"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_store_reason_active":
{ Args: { "p_active": boolean,"p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"description": string | null,
"id": string,
"is_active": boolean,
"is_default": boolean,
"movement_type": string,
"name": string,
"organization_id": string,
"requires_note": boolean,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_movement_reasons"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_store_unit_active":
{ Args: { "p_active": boolean,"p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"description": string | null,
"id": string,
"is_active": boolean,
"name": string,
"organization_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_units"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_supplier_payment_days":
{ Args: { "p_expected_updated_at": string,"p_payment_days": number,"p_supplier_id": string }; Returns: {
              "address": string | null,
"approved_at": string | null,
"approved_by": string | null,
"authorization_expires_on": string | null,
"authorization_reference": string | null,
"contact_name": string | null,
"contact_phone": string | null,
"created_at": string,
"created_by": string | null,
"email": string | null,
"first_approved_at": string | null,
"first_approved_by": string | null,
"id": string,
"name": string,
"notes": string | null,
"organization_id": string,
"payment_days": number | null,
"phone": string | null,
"status": string,
"status_reason": string | null,
"supplier_type": string,
"supplies_health_products": boolean,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_suppliers"
        isOneToOne: true
        isSetofReturn: false
      } },
"settle_opening_document":
{ Args: { "p_reason": string,"p_source_event": string,"p_source_id": string,"p_source_type": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"reason": string,
"source_event": string,
"source_id": string,
"source_type": string
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_opening_documents"
        isOneToOne: true
        isSetofReturn: false
      } },
"settle_staff_dues":
{ Args: { "p_facility_id": string,"p_kind": string,"p_paid_on": string,"p_reason": string,"p_targets": (string)[] }; Returns: undefined
                           },
"sign_anesthesia_record":
{ Args: { "p_expected_updated_at": string,"p_surgery_id": string }; Returns: {
              "anesthesia_type": string | null,
"anesthetist_id": string,
"blood_loss_ml": number | null,
"created_at": string,
"created_by": string | null,
"drugs": string | null,
"facility_id": string,
"fluids": string | null,
"id": string,
"incidents": string | null,
"monitoring_notes": string | null,
"organization_id": string,
"signed_at": string | null,
"signed_by": string | null,
"status": string,
"surgery_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "anesthesia_records"
        isOneToOne: true
        isSetofReturn: false
      } },
"sign_consultation":
{ Args: { "p_complete_ticket_id"?: string,"p_consultation_id": string,"p_expected_updated_at": string,"p_safety_fingerprint"?: string,"p_safety_reason"?: string }; Returns: {
              "abandon_reason": string | null,
"abandoned_at": string | null,
"abandoned_by": string | null,
"clinical_notes": string | null,
"consultation_date": string,
"consultation_number": string,
"created_at": string,
"created_by": string | null,
"doctor_id": string,
"encounter_id": string,
"facility_id": string,
"follow_up_date": string | null,
"history_of_illness": string | null,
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
"sign_operative_report":
{ Args: { "p_expected_updated_at": string,"p_surgery_id": string }; Returns: {
              "complications": string | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"findings": string | null,
"id": string,
"organization_id": string,
"postoperative_orders": string | null,
"procedure_performed": string | null,
"signed_at": string | null,
"signed_by": string | null,
"specimens": string | null,
"status": string,
"surgeon_id": string,
"surgery_id": string,
"technique": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "operative_reports"
        isOneToOne: true
        isSetofReturn: false
      } },
"sign_purchase_order":
{ Args: { "p_decision": string,"p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "approval_amount": number | null,
"approval_order_ids": (string)[],
"created_at": string,
"created_by": string | null,
"delivery_fee": number,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"expected_on": string | null,
"facility_id": string,
"id": string,
"issued_at": string | null,
"kind": string,
"notes": string | null,
"order_date": string,
"order_number": string,
"ordered_at": string,
"ordered_by": string,
"organization_id": string,
"payment_days": number | null,
"purchase_request_id": string,
"quote_id": string | null,
"reopen_reason": string | null,
"reopened_at": string | null,
"reopened_by": string | null,
"requested_by": string,
"selection_reason": string | null,
"signed_at": string | null,
"signed_by": string | null,
"status": string,
"submission_id": string | null,
"subtotal": number,
"supplier_id": string,
"supplier_name": string,
"tax_amount": number,
"total_amount": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"sign_staff_payment":
{ Args: { "p_decision": string,"p_id": string,"p_reason"?: string }; Returns: undefined
                           },
"sign_supplier_payment":
{ Args: { "p_decision": string,"p_id": string,"p_reason"?: string }; Returns: {
              "amount": number,
"beneficiary": string | null,
"cash_session_id": string | null,
"created_at": string,
"created_by": string | null,
"direction_at": string | null,
"direction_by": string | null,
"direction_required": boolean,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"fees": number,
"finance_at": string | null,
"finance_by": string | null,
"id": string,
"method": string,
"notes": string | null,
"organization_id": string,
"paid_at": string | null,
"paid_by": string | null,
"paid_on": string | null,
"payment_number": string,
"recorded_at": string,
"recorded_by": string,
"reference": string | null,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"supplier_id": string,
"supplier_name": string,
"treasury_account_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "supplier_payments"
        isOneToOne: true
        isSetofReturn: false
      } },
"staff_directory":
{ Args: { "p_facility_id": string }; Returns: {
              "employee_id": string,"first_name": string,"last_name": string,"manager_name": string,"position_name": string,"service_name": string,"work_email": string,"work_phone": string
            }[]
                           },
"staff_to_pay":
{ Args: { "p_facility_id": string }; Returns: {
              "amount": number,"employee_name": string,"employee_number": string,"is_stopped": boolean,"kind": string,"month": string,"target_id": string
            }[]
                           },
"start_accounting":
{ Args: { "p_start_date": string }; Returns: {
              "account_number_length": number | null,
"created_at": string,
"created_by": string | null,
"description_min_length": number,
"organization_id": string,
"recover_vat": boolean,
"reference_min_length": number,
"start_date": string,
"tax_regime": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "accounting_settings"
        isOneToOne: true
        isSetofReturn: false
      } },
"start_asset_inventory":
{ Args: { "p_count_date": string,"p_facility_id": string,"p_service_id"?: string,"p_unassigned"?: boolean }; Returns: {
              "cancel_reason": string | null,
"count_date": string,
"counters": (string)[],
"created_at": string,
"created_by": string | null,
"decided_at": string | null,
"decided_by": string | null,
"facility_id": string,
"id": string,
"inventory_number": string,
"opened_by": string,
"organization_id": string,
"return_reason": string | null,
"service_id": string | null,
"status": string,
"submitted_at": string | null,
"submitted_by": string | null,
"unassigned": boolean,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "asset_inventories"
        isOneToOne: true
        isSetofReturn: false
      } },
"start_consultation":
{ Args: { "p_ticket_id": string }; Returns: {
              "abandon_reason": string | null,
"abandoned_at": string | null,
"abandoned_by": string | null,
"clinical_notes": string | null,
"consultation_date": string,
"consultation_number": string,
"created_at": string,
"created_by": string | null,
"doctor_id": string,
"encounter_id": string,
"facility_id": string,
"follow_up_date": string | null,
"history_of_illness": string | null,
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
"start_emergency_care":
{ Args: { "p_expected_updated_at": string,"p_visit_id": string }; Returns: Json
                           },
"start_pharmacy_inventory":
{ Args: { "p_counted_on"?: string,"p_facility_id": string,"p_note"?: string,"p_product_ids"?: (string)[],"p_request_id"?: string }; Returns: {
              "approval_note": string | null,
"approved_at": string | null,
"approved_by": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"counted_on": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"inventory_number": string,
"note": string | null,
"organization_id": string,
"participant_ids": (string)[],
"request_id": string | null,
"return_note": string | null,
"returned_at": string | null,
"returned_by": string | null,
"scope": string,
"started_at": string,
"started_by": string,
"status": string,
"submitted_at": string | null,
"submitted_by": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_inventories"
        isOneToOne: true
        isSetofReturn: false
      } },
"start_surgery":
{ Args: { "p_at"?: string,"p_surgery_id": string }; Returns: {
              "aborted_reason": string | null,
"anesthesia_start_at": string | null,
"anesthetist_id": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"closed_at": string | null,
"closure_at": string | null,
"created_at": string,
"created_by": string | null,
"death_corrected_at": string | null,
"death_corrected_by": string | null,
"death_correction_reason": string | null,
"encounter_id": string | null,
"facility_id": string,
"id": string,
"incision_at": string | null,
"indication": string,
"operating_room_id": string | null,
"organization_id": string,
"outcome_destination": string | null,
"patient_id": string,
"patient_in_room_at": string | null,
"patient_out_room_at": string | null,
"planned_duration_minutes": number | null,
"planned_start_at": string | null,
"procedure_id": string,
"request_notes": string | null,
"requested_at": string,
"requested_by": string,
"scheduled_at": string | null,
"scheduled_by": string | null,
"status": string,
"surgeon_id": string | null,
"surgery_number": string,
"updated_at": string,
"updated_by": string | null,
"urgency": string
            }
                          SetofOptions: {
        from: "*"
        to: "surgeries"
        isOneToOne: true
        isSetofReturn: false
      } },
"start_ticket":
{ Args: { "p_ticket_id": string }; Returns: {
              "absent_at": string | null,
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
"returned_by": NonNullable<Json>,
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
"stays_to_check":
{ Args: { "p_facility_id": string }; Returns: {
              "admission_id": string,"admission_number": string,"invoices": Json,"mismatched_cares": number,"mismatched_nights": number,"patient_id": string,"patient_name": string,"patient_number": string
            }[]
                           },
"stop_care_order":
{ Args: { "p_entered_in_error"?: boolean,"p_expected_updated_at": string,"p_order_id": string,"p_reason": string }; Returns: {
              "admission_id": string,
"as_needed_reason": string | null,
"care_type": string,
"client_request_id": string | null,
"created_at": string,
"created_by": string | null,
"daily_times": (string)[] | null,
"dose": string | null,
"end_at": string | null,
"facility_id": string,
"id": string,
"instructions": string | null,
"interval_minutes": number | null,
"label": string,
"max_per_24h": number | null,
"min_interval_minutes": number | null,
"organization_id": string,
"prescribed_by": string,
"product_id": string | null,
"request_hash": string | null,
"route": string | null,
"schedule_type": string,
"start_at": string,
"status": string,
"stop_reason": string | null,
"stopped_at": string | null,
"stopped_by": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "care_orders"
        isOneToOne: true
        isSetofReturn: false
      } },
"stop_consultation_care":
{ Args: { "p_care_id": string,"p_expected_updated_at": string,"p_reason": string }; Returns: {
              "activated_at": string | null,
"care_type": string,
"consultation_id": string,
"created_at": string,
"created_by": string | null,
"dose": string | null,
"facility_id": string,
"id": string,
"instructions": string | null,
"interval_hours": number | null,
"label": string,
"ordered_by": string,
"organization_id": string,
"patient_id": string,
"position": number,
"product_id": string | null,
"route": string | null,
"sessions_planned": number,
"starts_on": string | null,
"status": string,
"stop_reason": string | null,
"stopped_at": string | null,
"stopped_by": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "consultation_cares"
        isOneToOne: true
        isSetofReturn: false
      } },
"stop_reminders_for_phone":
{ Args: { "p_phone": string }; Returns: number
                           },
"store_alerts":
{ Args: { "p_facility_id": string }; Returns: {
              "alert_key": string,"delays": (number)[],"is_active": boolean,"locked": boolean,"updated_at": string
            }[]
                           },
"store_availability":
{ Args: { "p_destination": string,"p_facility_id": string }; Returns: {
              "category": string,"issue_unit": string,"item_id": string,"name": string,"quantity_available": number,"quantity_awaited": number,"subcategory": string,"unit_label": string,"units_per_issue_unit": number
            }[]
                           },
"store_code_rules_in_use":
{ Args: { "p_facility_id": string }; Returns: {
              "digits": number,"level": number,"prefix": string,"separator": string
            }[]
                           },
"store_deliveries":
{ Args: { "p_facility_id": string }; Returns: {
              "can_receive": boolean,"description": string,"due_on": string,"expected_on": string,"health": boolean,"is_late": boolean,"line_number": number,"lot_tracking": string,"medical": boolean,"order_date": string,"order_id": string,"order_item_id": string,"order_number": string,"packaging_changed": boolean,"quantity_ordered": number,"requester_name": string,"service_name": string,"stock_unit": string,"store_item_id": string,"supplier_name": string,"unit_label": string,"units_left": number,"units_per_unit": number,"units_received": number
            }[]
                           },
"store_handover_lines":
{ Args: { "p_handover_id": string }; Returns: {
              "batch_number": string,"expiry_date": string,"item_id": string,"location_code": string,"movement_id": string,"name": string,"product_id": string,"quantity": number,"quantity_refused": number,"quantity_returned": number,"refusal_reason": string,"unit_label": string,"usable": boolean
            }[]
                           },
"store_held_batches":
{ Args: { "p_facility_id": string }; Returns: {
              "batch_number": string,"held_at": string,"hold_label": string,"hold_reason": string,"hold_type": string,"item_id": string
            }[]
                           },
"store_item_places":
{ Args: { "p_facility_id": string,"p_item_ids": (string)[] }; Returns: {
              "batch_number": string,"expiry_date": string,"item_id": string,"location_code": string,"location_id": string,"location_name": string,"lot_id": string,"quantity": number,"rank": number,"usable": boolean
            }[]
                           },
"store_item_sheet":
{ Args: { "p_item_id"?: string,"p_product_id"?: string }; Returns: Json
                           },
"store_location_contents":
{ Args: { "p_facility_id": string,"p_location_id": string }; Returns: {
              "batch_number": string,"expiry_date": string,"item_id": string,"item_name": string,"location_code": string,"location_id": string,"lot_id": string,"quantity": number,"unit_label": string,"usable": boolean
            }[]
                           },
"store_location_counts":
{ Args: { "p_facility_id": string }; Returns: {
              "item_count": number,"location_id": string
            }[]
                           },
"store_lot_hold_history":
{ Args: { "p_facility_id": string,"p_limit"?: number,"p_offset"?: number,"p_search"?: string }; Returns: {
              "batch_number": string,"end_reason": string,"ended_at": string,"ended_by_name": string,"hold_type": string,"id": string,"item_id": string,"item_name": string,"reason": string,"reason_label": string,"started_at": string,"started_by_name": string
            }[]
                           },
"store_lot_states":
{ Args: { "p_facility_id": string }; Returns: {
              "batch_number": string,"can_hold": boolean,"can_release": boolean,"expiry_date": string,"held_at": string,"held_by_name": string,"hold_id": string,"hold_label": string,"hold_reason": string,"hold_type": string,"item_id": string,"item_name": string,"kind": string,"lot_id": string,"places": string,"quantity": number,"received_on": string,"state": string,"unit_label": string
            }[]
                           },
"store_movement_list":
{ Args: { "p_facility_id": string,"p_from"?: string,"p_item_id"?: string,"p_limit"?: number,"p_offset"?: number,"p_reason_id"?: string,"p_search"?: string,"p_to"?: string,"p_types"?: (string)[] }; Returns: {
              "batch_number": string,"corrected": boolean,"document_number": string,"from_code": string,"handover_id": string,"id": string,"item_id": string,"item_name": string,"location_code": string,"movement_type": string,"performed_at": string,"performed_by_name": string,"quantity": number,"reason": string,"reason_label": string,"returned_by_name": string,"service_name": string,"supplier_name": string,"unit_label": string,"value": number
            }[]
                           },
"store_purchase_needs":
{ Args: { "p_facility_id": string }; Returns: {
              "item_id": string,"kind": string,"lead_days": number,"name": string,"order_level": number,"product_id": string,"quantity_available": number,"quantity_expected": number,"stock_unit": string,"suggested_quantity": number,"unit_label": string,"units_per_unit": number
            }[]
                           },
"store_receivers":
{ Args: { "p_facility_id": string }; Returns: {
              "display_name": string,"roles": string,"user_id": string
            }[]
                           },
"store_returnable":
{ Args: { "p_facility_id": string }; Returns: {
              "batch_number": string,"expiry_date": string,"handed_at": string,"handover_number": string,"item_id": string,"item_name": string,"location_id": string,"lot_state": string,"movement_id": string,"quantity": number,"quantity_returned": number,"received_by": string,"received_by_name": string,"request_id": string,"requested_by": string,"service_id": string,"service_name": string,"unit_label": string
            }[]
                           },
"store_settings_history":
{ Args: { "p_before_id"?: number,"p_facility_id": string,"p_from"?: string,"p_limit"?: number,"p_search"?: string,"p_section"?: string,"p_to"?: string }; Returns: {
              "action": string,"author": string,"changes": Json,"id": number,"label": string,"occurred_at": string,"reason": string,"section": string
            }[]
                           },
"store_stock":
{ Args: { "p_facility_id": string }; Returns: {
              "alerts": (string)[],"category": string,"category_id": string,"code": string,"consumption_unit": string,"critical_level": number,"expiry_days": number,"home_location_id": string,"is_watched": boolean,"issue_unit": string,"item_id": string,"kind": string,"lead_days": number,"location_code": string,"lot_tracking": string,"maximum_level": number,"minimum_level": number,"name": string,"next_expiry": string,"own_lot_tracking": string,"purchase_unit": string,"quantity_available": number,"quantity_awaited": number,"quantity_blocked": number,"quantity_expected": number,"quantity_expired": number,"quantity_in_progress": number,"quantity_issued": number,"quantity_physical": number,"quantity_reserved": number,"quantity_to_put_away": number,"quantity_usable": number,"reorder_quantity": number,"rule_updated_at": string,"safety_level": number,"status": string,"stock_places": string,"stock_value": number,"storage_instructions": string,"subcategory": string,"suggested_quantity": number,"unit_label": string,"units": Json,"units_per_purchase_unit": number,"updated_at": string
            }[]
                           },
"store_suppliers":
{ Args: { "p_facility_id": string }; Returns: {
              "authorization_expires_on": string,"id": string,"name": string,"status": string,"supplies_health_products": boolean
            }[]
                           },
"submit_asset_inventory":
{ Args: { "p_id": string }; Returns: {
              "cancel_reason": string | null,
"count_date": string,
"counters": (string)[],
"created_at": string,
"created_by": string | null,
"decided_at": string | null,
"decided_by": string | null,
"facility_id": string,
"id": string,
"inventory_number": string,
"opened_by": string,
"organization_id": string,
"return_reason": string | null,
"service_id": string | null,
"status": string,
"submitted_at": string | null,
"submitted_by": string | null,
"unassigned": boolean,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "asset_inventories"
        isOneToOne: true
        isSetofReturn: false
      } },
"submit_payroll":
{ Args: { "p_confirmed_at"?: string,"p_run_id": string }; Returns: Json
                           },
"submit_pharmacy_inventory":
{ Args: { "p_expected_updated_at": string,"p_id": string }; Returns: {
              "approval_note": string | null,
"approved_at": string | null,
"approved_by": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"counted_on": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"inventory_number": string,
"note": string | null,
"organization_id": string,
"participant_ids": (string)[],
"request_id": string | null,
"return_note": string | null,
"returned_at": string | null,
"returned_by": string | null,
"scope": string,
"started_at": string,
"started_by": string,
"status": string,
"submitted_at": string | null,
"submitted_by": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_inventories"
        isOneToOne: true
        isSetofReturn: false
      } },
"submit_pharmacy_request":
{ Args: { "p_care_id"?: string,"p_delivery_id"?: string,"p_encounter_id"?: string,"p_facility_id": string,"p_lines": Json,"p_patient_id"?: string,"p_priority"?: string,"p_reason": string,"p_request_id"?: string,"p_service_id": string,"p_surgery_id"?: string }; Returns: {
              "care_id": string | null,
"close_reason": string | null,
"closed_at": string | null,
"closed_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"encounter_id": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"patient_id": string | null,
"priority": string,
"reason": string,
"request_id": string | null,
"request_number": string,
"requested_at": string,
"requested_by": string,
"review_note": string | null,
"reviewed_at": string | null,
"reviewed_by": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"submit_purchase_request":
{ Args: { "p_facility_id": string,"p_kind": string,"p_lines": Json,"p_medical"?: boolean,"p_needed_by"?: string,"p_priority"?: string,"p_reason": string,"p_service_id"?: string,"p_submission_id"?: string }; Returns: {
              "approval_threshold": number,
"approved_at": string | null,
"content_round": number,
"created_at": string,
"created_by": string | null,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"estimated_total": number,
"facility_id": string,
"id": string,
"kind": string,
"medical": boolean,
"needed_by": string | null,
"organization_id": string,
"priced_at": string | null,
"priced_by": string | null,
"pricers": (string)[],
"priority": string,
"reason": string,
"request_number": string,
"requested_at": string,
"requested_by": string,
"round": number,
"service_id": string | null,
"status": string,
"submission_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"submit_store_request":
{ Args: { "p_destination": string,"p_facility_id": string,"p_lines": Json,"p_priority"?: string,"p_reason": string,"p_request_id"?: string,"p_service_id"?: string }; Returns: {
              "created_at": string,
"created_by": string | null,
"destination": string,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"priority": string,
"reason": string,
"request_id": string | null,
"request_number": string,
"requested_at": string,
"requested_by": string,
"service_id": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "store_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"suggest_emergency_triage":
{ Args: { "p_consciousness"?: string,"p_pain_score"?: number,"p_sign_ids"?: (string)[],"p_visit_id": string,"p_vitals"?: Json }; Returns: Json
                           },
"supplier_balances":
{ Args: { "p_facility_id": string }; Returns: {
              "approved_amount": number,"approved_count": number,"next_due_date": string,"overdue_amount": number,"supplier_id": string,"supplier_name": string,"waiting_amount": number,"waiting_count": number
            }[]
                           },
"supplier_invoice_follow_up":
{ Args: { "p_invoice_ids": (string)[] }; Returns: {
              "can_decide": boolean,"invoice_id": string,"issues": Json,"missing": (string)[],"pharmacy_receipt": string,"replaced": boolean,"replaces": string
            }[]
                           },
"supplier_invoice_payments":
{ Args: { "p_invoice_ids": (string)[] }; Returns: {
              "in_progress_amount": number,"invoice_id": string,"paid_amount": number
            }[]
                           },
"supplier_invoices_to_pay":
{ Args: { "p_facility_id": string }; Returns: {
              "due_date": string,"in_progress_amount": number,"invoice_date": string,"invoice_id": string,"invoice_number": string,"paid_amount": number,"remaining_amount": number,"supplier_id": string,"supplier_name": string,"supplier_reference": string,"total_amount": number
            }[]
                           },
"surgeries_to_bill":
{ Args: { "p_facility_id": string }; Returns: {
              "interrupted": boolean,"patient_id": string,"patient_name": string,"patient_number": string,"planned_start_at": string,"service_active": boolean,"service_id": string,"service_name": string,"status": string,"surgery_id": string,"surgery_number": string,"tax_rate": number,"unit_price": number
            }[]
                           },
"surgery_billing":
{ Args: { "p_surgery_id": string }; Returns: Json
                           },
"surgery_staff":
{ Args: { "p_facility_id": string }; Returns: {
              "display_name": string,"is_anesthetist": boolean,"is_surgeon": boolean,"user_id": string
            }[]
                           },
"suspend_pharmacy_supplier":
{ Args: { "p_expected_updated_at": string,"p_id": string,"p_reason": string }; Returns: {
              "address": string | null,
"approved_at": string | null,
"approved_by": string | null,
"authorization_expires_on": string | null,
"authorization_reference": string | null,
"contact_name": string | null,
"contact_phone": string | null,
"created_at": string,
"created_by": string | null,
"email": string | null,
"first_approved_at": string | null,
"first_approved_by": string | null,
"id": string,
"name": string,
"notes": string | null,
"organization_id": string,
"payment_days": number | null,
"phone": string | null,
"status": string,
"status_reason": string | null,
"supplier_type": string,
"supplies_health_products": boolean,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_suppliers"
        isOneToOne: true
        isSetofReturn: false
      } },
"take_delivery_advance":
{ Args: { "p_amount": number,"p_amount_received"?: number,"p_delivery_id": string,"p_expected_paid": number,"p_payment_method_id": string,"p_reference"?: string,"p_request_id"?: string }; Returns: {
              "advance_delivery_id": string | null,
"amount": number,
"amount_received": number | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"cash_session_id": string,
"change_given": number | null,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"paid_at": string,
"patient_id": string,
"payment_method_id": string,
"payment_number": string,
"received_by": string,
"reference": string | null,
"request_id": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "payments"
        isOneToOne: true
        isSetofReturn: false
      } },
"take_over_consultation":
{ Args: { "p_consultation_id": string,"p_reason": string }; Returns: {
              "abandon_reason": string | null,
"abandoned_at": string | null,
"abandoned_by": string | null,
"clinical_notes": string | null,
"consultation_date": string,
"consultation_number": string,
"created_at": string,
"created_by": string | null,
"doctor_id": string,
"encounter_id": string,
"facility_id": string,
"follow_up_date": string | null,
"history_of_illness": string | null,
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
"team_attendance":
{ Args: { "p_facility_id": string,"p_from": string,"p_to": string }; Returns: {
              "attendance_id": string,"can_correct": boolean,"clocked_in_at": string,"clocked_out_at": string,"continued": boolean,"corrected_by_name": string,"correction_reason": string,"early_minutes": number,"employee_id": string,"employee_name": string,"ends_at": string,"handed_to_id": string,"handed_to_name": string,"late_minutes": number,"planned_minutes": number,"service_name": string,"shift_id": string,"shift_name": string,"starts_at": string,"state": string,"updated_at": string,"work_date": string,"worked_minutes": number
            }[]
                           },
"team_overtime":
{ Args: { "p_facility_id": string,"p_monday": string }; Returns: {
              "can_decide": boolean,"decided_by_name": string,"decided_total": number,"decided_version": string,"decision_note": string,"employee_id": string,"employee_name": string,"minutes_100": number,"minutes_12": number,"minutes_35": number,"minutes_50_day": number,"minutes_50_night": number,"service_name": string,"state": string,"total": number,"unfinished": boolean,"worked": number,"year_minutes": number
            }[]
                           },
"transfer_patient":
{ Args: { "p_admission_id": string,"p_at"?: string,"p_bed_id": string,"p_expected_updated_at": string,"p_reason": string }; Returns: {
              "admission_number": string,
"admission_type": string,
"admitted_at": string | null,
"admitted_by": string | null,
"allergies": string | null,
"allergies_history": NonNullable<Json>,
"attending_doctor_id": string,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"encounter_id": string | null,
"expected_discharge_date": string | null,
"facility_id": string,
"id": string,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"reason": string,
"requested_at": string,
"requested_by": string,
"requested_service_id": string | null,
"reserved_bed_id": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"time_correction_reason": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "admissions"
        isOneToOne: true
        isSetofReturn: false
      } },
"treasury_accounts":
{ Args: { "p_facility_id": string }; Returns: {
              "account_id": string,"account_name": string,"account_number": string,"balance": number
            }[]
                           },
"triage_emergency_patient":
{ Args: { "p_allergies"?: string,"p_consciousness"?: string,"p_expected_updated_at": string,"p_level": number,"p_location"?: string,"p_notes"?: string,"p_override_reason"?: string,"p_pain_score"?: number,"p_sign_ids"?: (string)[],"p_visit_id": string,"p_vitals"?: Json }; Returns: Json
                           },
"trial_balance":
{ Args: { "p_facility_id"?: string,"p_from": string,"p_to": string }; Returns: {
              "account_id": string,"account_name": string,"account_number": string,"closing_credit": number,"closing_debit": number,"credit": number,"debit": number,"opening_credit": number,"opening_debit": number
            }[]
                           },
"undo_admission":
{ Args: { "p_admission_id": string,"p_expected_updated_at": string,"p_reason": string }; Returns: {
              "admission_number": string,
"admission_type": string,
"admitted_at": string | null,
"admitted_by": string | null,
"allergies": string | null,
"allergies_history": NonNullable<Json>,
"attending_doctor_id": string,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"encounter_id": string | null,
"expected_discharge_date": string | null,
"facility_id": string,
"id": string,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"reason": string,
"requested_at": string,
"requested_by": string,
"requested_service_id": string | null,
"reserved_bed_id": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"time_correction_reason": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "admissions"
        isOneToOne: true
        isSetofReturn: false
      } },
"unlinked_administrations":
{ Args: { "p_admission_id": string }; Returns: {
              "administered_at": string,"administered_by_name": string,"administration_id": string,"batch_number": string,"note": string,"product_id": string,"product_name": string,"quantity": number
            }[]
                           },
"unpaid_supplier_invoices":
{ Args: { "p_facility_id": string }; Returns: {
              "aib_amount": number,
"approval_threshold": number,
"approved_at": string | null,
"created_at": string,
"created_by": string | null,
"decision_issues": Json | null,
"deduction": number,
"delivery_fee": number,
"direction_at": string | null,
"direction_by": string | null,
"direction_note": string | null,
"direction_required": boolean,
"due_date": string,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"facility_id": string,
"finance_at": string | null,
"finance_by": string | null,
"finance_note": string | null,
"id": string,
"invoice_date": string,
"invoice_number": string,
"notes": string | null,
"organization_id": string,
"purchase_order_id": string | null,
"recorded_at": string,
"recorded_by": string,
"reference_key": string,
"replaces_id": string | null,
"rounding": number,
"status": string,
"subject": string | null,
"submission_hash": string | null,
"submission_id": string | null,
"subtotal": number,
"supplier_id": string,
"supplier_name": string,
"supplier_reference": string,
"tax_amount": number,
"total_amount": number,
"updated_at": string,
"updated_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "supplier_invoices"
        isOneToOne: false
        isSetofReturn: true
      } },
"unsettle_opening_document":
{ Args: { "p_id": string }; Returns: undefined
                           },
"unsettle_staff_due":
{ Args: { "p_id": string }; Returns: undefined
                           },
"update_admission":
{ Args: { "p_admission_id": string,"p_admission_type": string,"p_attending_doctor_id": string,"p_expected_discharge_date": string,"p_expected_updated_at": string,"p_notes": string,"p_reason": string,"p_service_id": string }; Returns: {
              "admission_number": string,
"admission_type": string,
"admitted_at": string | null,
"admitted_by": string | null,
"allergies": string | null,
"allergies_history": NonNullable<Json>,
"attending_doctor_id": string,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"encounter_id": string | null,
"expected_discharge_date": string | null,
"facility_id": string,
"id": string,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"reason": string,
"requested_at": string,
"requested_by": string,
"requested_service_id": string | null,
"reserved_bed_id": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"time_correction_reason": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "admissions"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_appointment":
{ Args: { "p_appointment_id": string,"p_expected_updated_at": string,"p_notes"?: string,"p_reason": string,"p_type": string }; Returns: {
              "appointment_number": string,
"appointment_type": string,
"arrived_at": string | null,
"cancel_origin": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"confirmed_at": string | null,
"confirmed_by": string | null,
"created_at": string,
"created_by": string | null,
"encounter_id": string | null,
"ends_at": string,
"facility_id": string,
"id": string,
"last_call_at": string | null,
"no_show_at": string | null,
"no_show_by": string | null,
"notes": string | null,
"organization_id": string,
"patient_id": string,
"practitioner_id": string,
"reason": string,
"request_id": string | null,
"rescheduled_from_id": string | null,
"service_id": string,
"starts_at": string,
"status": string,
"unanswered_calls": number,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "appointments"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_asset":
{ Args: { "p_expected_updated_at": string,"p_id": string,"p_values": Json }; Returns: {
              "acquisition_date": string,
"asset_account_id": string,
"asset_number": string,
"brand": string | null,
"cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"category_id": string,
"condition": string,
"cost": number,
"created_at": string,
"created_by": string | null,
"custodian": string | null,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"depreciation_account_id": string | null,
"editors": (string)[],
"facility_id": string,
"funding": string,
"id": string,
"in_service_date": string | null,
"life_months": number | null,
"location": string | null,
"method": string,
"model": string | null,
"name": string,
"notes": string | null,
"opening_accumulated": number,
"opening_date": string | null,
"organization_id": string,
"parent_asset_id": string | null,
"recorded_at": string,
"recorded_by": string,
"residual_value": number,
"serial_number": string | null,
"service_id": string | null,
"source_line_id": string,
"status": string,
"submission_hash": string | null,
"submission_id": string | null,
"submission_position": number | null,
"supplier_id": string | null,
"tag": string | null,
"updated_at": string,
"updated_by": string | null,
"warranty_end": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "assets"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_emergency_visit":
{ Args: { "p_allergies": string,"p_expected_updated_at": string,"p_in_observation": boolean,"p_location": string,"p_visit_id": string }; Returns: Json
                           },
"update_employee":
{ Args: { "p_expected_updated_at": string,"p_id": string,"p_values": Json }; Returns: {
              "accounting_id": string,
"address": string | null,
"birth_date": string,
"birth_place": string | null,
"cnss_number": string | null,
"created_at": string,
"created_by": string | null,
"departure_date": string | null,
"departure_reason": string | null,
"dependent_children": number,
"emergency_contact_name": string | null,
"emergency_contact_phone": string | null,
"emergency_contact_relation": string | null,
"employee_number": string,
"facility_id": string,
"first_name": string,
"hire_date": string,
"id": string,
"last_name": string,
"manager_id": string | null,
"marital_status": string | null,
"national_id": string | null,
"nationality": string | null,
"organization_id": string,
"pay_profile": string,
"personal_email": string | null,
"personal_phone": string | null,
"position_id": string,
"profile_id": string | null,
"service_id": string | null,
"sex": string,
"submission_id": string | null,
"tax_id": string | null,
"updated_at": string,
"updated_by": string | null,
"work_email": string | null,
"work_phone": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "employees"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_labor":
{ Args: { "p_delivery_id": string,"p_expected_updated_at": string,"p_labor_started_at": string,"p_notes": string,"p_room_id": string }; Returns: {
              "admission_notes": string | null,
"admitted_at": string,
"admitted_by": string,
"blood_loss_ml": number | null,
"cancel_reason": string | null,
"cancel_type": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"complications": string | null,
"created_at": string,
"created_by": string | null,
"death_corrected_at": string | null,
"death_corrected_by": string | null,
"death_correction_reason": string | null,
"delivered_at": string | null,
"delivered_by": string | null,
"delivery_mode": string | null,
"delivery_notes": string | null,
"delivery_number": string,
"delivery_room_id": string | null,
"discharge_destination": string | null,
"discharge_notes": string | null,
"discharged_at": string | null,
"discharged_by": string | null,
"facility_id": string,
"gestational_age_weeks": number | null,
"id": string,
"labor_started_at": string | null,
"organization_id": string,
"oxytocin_given": boolean | null,
"patient_id": string,
"perineum": string | null,
"place_of_birth": string | null,
"placenta_complete": boolean | null,
"pregnancy_from_facility_id": string | null,
"pregnancy_from_referent_id": string | null,
"pregnancy_id": string,
"recorded_at": string | null,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "deliveries"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_patient":
{ Args: { "p_address"?: string,"p_birth_date": string,"p_birth_date_is_estimated"?: boolean,"p_birth_place"?: string,"p_blood_group"?: string,"p_contact_name"?: string,"p_contact_phone"?: string,"p_contact_relationship"?: string,"p_email"?: string,"p_expected_updated_at": string,"p_first_name": string,"p_gender": string,"p_last_name": string,"p_marital_status"?: string,"p_middle_name"?: string,"p_national_id"?: string,"p_nationality"?: string,"p_occupation"?: string,"p_patient_id": string,"p_phone"?: string }; Returns: {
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
"insurance_type": string,
"last_name": string,
"marital_status": string | null,
"middle_name": string | null,
"national_id": string | null,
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
"update_patient_insurance":
{ Args: { "p_card_number": string,"p_expected_updated_at": string,"p_insurance_id": string,"p_policy_number"?: string,"p_rates"?: Json,"p_subscriber_name"?: string,"p_valid_from": string,"p_valid_to": string }; Returns: {
              "cancel_reason": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"card_number": string,
"created_at": string,
"created_by": string | null,
"id": string,
"insurer_id": string,
"organization_id": string,
"patient_id": string,
"policy_number": string | null,
"replaced_at": string | null,
"replaced_by": string | null,
"replaces_id": string | null,
"status": string,
"subscriber_name": string | null,
"updated_at": string,
"updated_by": string | null,
"valid_from": string,
"valid_to": string
            }
                          SetofOptions: {
        from: "*"
        to: "patient_insurances"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_pharmacy_request":
{ Args: { "p_expected_updated_at": string,"p_id": string,"p_lines": Json,"p_priority"?: string,"p_reason": string }; Returns: {
              "care_id": string | null,
"close_reason": string | null,
"closed_at": string | null,
"closed_by": string | null,
"created_at": string,
"created_by": string | null,
"delivery_id": string | null,
"encounter_id": string | null,
"facility_id": string,
"id": string,
"organization_id": string,
"patient_id": string | null,
"priority": string,
"reason": string,
"request_id": string | null,
"request_number": string,
"requested_at": string,
"requested_by": string,
"review_note": string | null,
"reviewed_at": string | null,
"reviewed_by": string | null,
"service_id": string,
"status": string,
"surgery_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pharmacy_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_pregnancy":
{ Args: { "p_estimated_weeks"?: number,"p_expected_due_date": string,"p_expected_updated_at": string,"p_gravida": number,"p_lmp_date": string,"p_notes": string,"p_parity": number,"p_pregnancy_id": string,"p_prior_visits_elsewhere"?: number,"p_referent_id": string,"p_risk_factors": string,"p_risk_level": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"due_date_is_estimated": boolean,
"end_reason": string | null,
"end_type": string | null,
"ended_at": string | null,
"ended_by": string | null,
"expected_due_date": string | null,
"facility_id": string,
"gravida": number | null,
"hbsag_status": string | null,
"hbsag_tested_on": string | null,
"hiv_status": string | null,
"hiv_tested_on": string | null,
"id": string,
"lmp_date": string | null,
"notes": string | null,
"opened_at_admission": boolean,
"organization_id": string,
"parity": number | null,
"patient_id": string,
"pregnancy_number": string,
"prior_visits_elsewhere": number,
"referent_id": string,
"registered_by": string,
"risk_factors": string | null,
"risk_level": string,
"status": string,
"syphilis_status": string | null,
"syphilis_tested_on": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "pregnancies"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_purchase_request":
{ Args: { "p_expected_updated_at": string,"p_id": string,"p_lines": Json,"p_medical"?: boolean,"p_needed_by": string,"p_priority": string,"p_reason": string,"p_service_id": string }; Returns: {
              "approval_threshold": number,
"approved_at": string | null,
"content_round": number,
"created_at": string,
"created_by": string | null,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"estimated_total": number,
"facility_id": string,
"id": string,
"kind": string,
"medical": boolean,
"needed_by": string | null,
"organization_id": string,
"priced_at": string | null,
"priced_by": string | null,
"pricers": (string)[],
"priority": string,
"reason": string,
"request_number": string,
"requested_at": string,
"requested_by": string,
"round": number,
"service_id": string | null,
"status": string,
"submission_id": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_requests"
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
"validate_imaging_report":
{ Args: { "p_expected_updated_at": string,"p_item_id": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"facility_id": string,
"id": string,
"imaging_exam_id": string,
"imaging_order_id": string,
"not_done_at": string | null,
"not_done_by": string | null,
"not_done_reason": string | null,
"organization_id": string,
"performance_id": string | null,
"side": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_order_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"validate_lab_results":
{ Args: { "p_expected_updated_at": string,"p_item_id": string }; Returns: {
              "correction_reason": string | null,
"created_at": string,
"created_by": string | null,
"entered_at": string | null,
"entered_by": string | null,
"facility_id": string,
"id": string,
"interpretation": string | null,
"lab_order_id": string,
"lab_test_id": string,
"method": string | null,
"not_done_at": string | null,
"not_done_by": string | null,
"not_done_reason": string | null,
"organization_id": string,
"sample_id": string | null,
"status": string,
"updated_at": string,
"updated_by": string | null,
"validated_at": string | null,
"validated_by": string | null,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "lab_order_items"
        isOneToOne: true
        isSetofReturn: false
      } },
"visit_billing":
{ Args: { "p_encounter_id": string }; Returns: Json
                           },
"visit_complements_to_bill":
{ Args: { "p_facility_id": string }; Returns: {
              "amount": number,"changed_at": string,"encounter_id": string,"encounter_number": string,"patient_id": string,"patient_name": string,"patient_number": string,"visit_type_name": string
            }[]
                           },
"visit_overpayments":
{ Args: { "p_facility_id": string }; Returns: {
              "amount": number,"changed_at": string,"encounter_id": string,"encounter_number": string,"patient_id": string,"patient_name": string,"patient_number": string,"visit_type_name": string
            }[]
                           },
"visit_type_candidates":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"visit_types_for_reception":
{ Args: { "p_facility_id": string }; Returns: {
              "kind": string,"name": string,"receivers": Json,"visit_type_id": string
            }[]
                           },
"visits_to_bill":
{ Args: { "p_facility_id": string }; Returns: {
              "arrived_at": string,"encounter_id": string,"encounter_number": string,"patient_id": string,"patient_name": string,"patient_number": string,"seen": boolean,"service_id": string,"service_name": string,"tax_rate": number,"unit_price": number,"visit_type_name": string
            }[]
                           },
"waiver_report":
{ Args: { "p_facility_id": string,"p_month"?: string }; Returns: Json
                           },
"withdraw_body_release_approval":
{ Args: { "p_facility_id": string,"p_patient_id": string,"p_reason": string }; Returns: undefined
                           },
"withdraw_contract_term":
{ Args: { "p_term_id": string }; Returns: undefined
                           },
"withdraw_duplicate_charge":
{ Args: { "p_charge_id": string }; Returns: undefined
                           },
"withdraw_imaging_file":
{ Args: { "p_file_id": string,"p_reason": string }; Returns: {
              "added_at": string,
"added_by": string,
"created_at": string,
"created_by": string | null,
"facility_id": string,
"file_name": string,
"id": string,
"imaging_order_item_id": string,
"mime_type": string,
"organization_id": string,
"performance_id": string,
"size_bytes": number,
"status": string,
"storage_path": string,
"updated_at": string,
"updated_by": string | null,
"withdraw_reason": string | null,
"withdrawn_at": string | null,
"withdrawn_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "imaging_files"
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
      } },
"withdraw_payroll":
{ Args: { "p_run_id": string }; Returns: undefined
                           },
"withdraw_purchase_quote":
{ Args: { "p_quote_id": string,"p_reason": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"delivery_days": number | null,
"facility_id": string,
"id": string,
"notes": string | null,
"organization_id": string,
"purchase_request_id": string,
"quote_reference": string | null,
"quoted_on": string,
"recorded_by": string,
"status": string,
"supplier_id": string,
"supplier_name": string,
"total_amount": number,
"updated_at": string,
"updated_by": string | null,
"valid_until": string | null,
"withdraw_reason": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "purchase_quotes"
        isOneToOne: true
        isSetofReturn: false
      } },
"withdraw_renewal_attestation":
{ Args: { "p_attestation_id": string,"p_reason": string }; Returns: {
              "attested_on": string,
"created_at": string,
"created_by": string | null,
"grace_until": string,
"id": string,
"organization_id": string,
"patient_insurance_id": string,
"reference": string,
"status": string,
"updated_at": string,
"updated_by": string | null,
"withdraw_reason": string | null,
"withdrawn_at": string | null,
"withdrawn_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "insurance_renewal_attestations"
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
