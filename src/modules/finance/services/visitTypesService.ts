import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'

/** Sert à reconnaître la consultation d'un rendez-vous (le patient arrive avec le bon type). */
export type VisitKind = 'CONSULTATION' | 'FOLLOW_UP' | 'ANTENATAL'

export interface VisitTypeSetting {
  id: string
  name: string
  kind: VisitKind
  service_catalog_id: string
  display_order: number
  is_active: boolean
  updated_at: string
  service: { name: string; unit_price: number; is_active: boolean } | null
  roleIds: string[]
  practitionerIds: string[]
}

interface Named {
  id: string
  name: string
}

/** Qui peut recevoir en consultation : les métiers, ou des personnes précises. */
export interface VisitTypeCandidates {
  roles: Named[]
  practitioners: Named[]
}

/** Tous les types de venue, retirés compris. */
export async function listVisitTypeSettings(): Promise<VisitTypeSetting[]> {
  const { data, error } = await getSupabase()
    .from('visit_types')
    .select(`id, name, kind, service_catalog_id, display_order, is_active, updated_at,
             service:service_catalog(name, unit_price, is_active), receivers:visit_type_receivers(role_id, practitioner_id)`)
    .order('display_order')
    .order('name')
  if (error) throw toServiceError(error)
  return data.map(({ receivers, kind, ...type }) => ({
    ...type,
    kind: kind as VisitKind,
    roleIds: receivers.flatMap((r) => (r.role_id ? [r.role_id] : [])),
    practitionerIds: receivers.flatMap((r) => (r.practitioner_id ? [r.practitioner_id] : [])),
  }))
}

export async function getVisitTypeCandidates(): Promise<VisitTypeCandidates> {
  const { data, error } = await getSupabase().rpc('visit_type_candidates')
  if (error) throw toServiceError(error)
  return data as unknown as VisitTypeCandidates
}

export interface SaveVisitTypeInput {
  id: string | null
  name: string
  kind: VisitKind
  serviceId: string
  displayOrder: number
  isActive: boolean
  roleIds: string[]
  practitionerIds: string[]
  /** Date de modification lue : la base refuse (40001) si le type a changé entre-temps. */
  expectedUpdatedAt?: string
}

export async function saveVisitType(input: SaveVisitTypeInput): Promise<void> {
  const { error } = await getSupabase().rpc('save_visit_type', {
    // Nouveau type : p_id vide (null), pas absent, sinon la fonction est introuvable.
    p_id: input.id as string,
    p_name: input.name,
    p_kind: input.kind,
    p_service_catalog_id: input.serviceId,
    p_display_order: input.displayOrder,
    p_is_active: input.isActive,
    p_role_ids: input.roleIds,
    p_practitioner_ids: input.practitionerIds,
    p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}
