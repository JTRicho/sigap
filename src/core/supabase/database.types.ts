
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
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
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
"my_permissions":
{ Args: { "p_facility_id"?: string }; Returns: string[]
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
