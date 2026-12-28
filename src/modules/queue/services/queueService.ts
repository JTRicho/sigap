import { getSupabase } from '@/core/supabase/client'
import { toServiceError } from '@/core/data/serviceError'
import type { BoardTicket, OpenEncounter, Priority, Queue, QueueTicket, Reorientation, VisitReceiver, VisitType } from '../types'

/** Files actives de l'établissement, dans l'ordre du circuit. */
export async function listQueues(facilityId: string): Promise<Queue[]> {
  const { data, error } = await getSupabase()
    .from('queues')
    .select('*')
    .eq('facility_id', facilityId)
    .eq('is_active', true)
    .order('step_order')
  if (error) throw toServiceError(error)
  return data
}

/** Tickets actifs de l'établissement (appelés et en cours d'abord, puis ordre de passage). */
export async function getBoard(facilityId: string): Promise<BoardTicket[]> {
  const { data, error } = await getSupabase().rpc('queue_board', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

/** Venue en cours d'un patient (ou null), avec sa file actuelle. */
export async function getOpenEncounter(patientId: string): Promise<OpenEncounter | null> {
  const supabase = getSupabase()
  const { data, error } = await supabase
    .from('encounters')
    .select('*, visit_type:visit_types(name)')
    .eq('patient_id', patientId)
    .eq('status', 'OPEN')
    .maybeSingle()
  if (error) throw toServiceError(error)
  if (!data) return null
  const { visit_type, ...encounter } = data
  const visitTypeName = visit_type?.name ?? null
  const { data: ticket, error: ticketError } = await supabase
    .from('queue_tickets')
    .select('*, queue:queues(name)')
    .eq('encounter_id', encounter.id)
    .in('status', ['WAITING', 'CALLED', 'IN_SERVICE'])
    .maybeSingle()
  if (ticketError) throw toServiceError(ticketError)
  if (!ticket) return { encounter, ticket: null, queueName: null, visitTypeName }
  const { queue, ...rest } = ticket
  return { encounter, ticket: rest, queueName: queue?.name ?? null, visitTypeName }
}

export interface OpenEncounterInput {
  patientId: string
  facilityId: string
  reason: string
  priority: Priority
  visitTypeId?: string
}

/** Types de venue proposés dans l'établissement et praticiens qui les reçoivent. */
export async function listVisitTypes(facilityId: string): Promise<VisitType[]> {
  const { data, error } = await getSupabase().rpc('visit_types_for_reception', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data.map((v) => ({ id: v.visit_type_id, name: v.name, kind: v.kind as VisitType['kind'], receivers: v.receivers as unknown as VisitReceiver[] }))
}

export interface ChangeVisitTypeInput {
  encounterId: string
  visitTypeId: string
  /** Type affiché : la base refuse (40001) si quelqu'un d'autre a réorienté le patient entre-temps. */
  currentTypeId: string | null
}

export async function changeVisitType(input: ChangeVisitTypeInput): Promise<Reorientation> {
  const { data, error } = await getSupabase().rpc('change_visit_type', {
    p_encounter_id: input.encounterId,
    p_visit_type_id: input.visitTypeId,
    // Venue sans type : la base attend null, que les types générés ne prévoient pas.
    p_current_type_id: input.currentTypeId as string,
  })
  if (error) throw toServiceError(error)
  return data as unknown as Reorientation
}

export async function openEncounter(input: OpenEncounterInput) {
  const { data, error } = await getSupabase().rpc('open_encounter', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_reason: input.reason.trim() || undefined,
    p_priority: input.priority,
    p_visit_type_id: input.visitTypeId,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function cancelEncounter(encounterId: string, reason: string) {
  const { data, error } = await getSupabase().rpc('cancel_encounter', {
    p_encounter_id: encounterId,
    p_reason: reason,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Appelle le patient suivant ; renvoie null si personne n'attend. */
export async function callNext(queueId: string): Promise<QueueTicket | null> {
  const { data, error } = await getSupabase().rpc('call_next_ticket', { p_queue_id: queueId })
  if (error) throw toServiceError(error)
  // La fonction renvoie une ligne vide (id null) quand la file est vide.
  return data && data.id ? data : null
}

export type TicketAction = 'call' | 'start' | 'requeue' | 'complete'

const TICKET_RPC = {
  call: 'call_ticket',
  start: 'start_ticket',
  requeue: 'requeue_ticket',
  complete: 'complete_ticket',
} as const

export async function ticketAction(action: TicketAction, ticketId: string): Promise<QueueTicket> {
  const { data, error } = await getSupabase().rpc(TICKET_RPC[action], { p_ticket_id: ticketId })
  if (error) throw toServiceError(error)
  return data
}

/** Suffixe unique ; crypto.randomUUID n'existe qu'en HTTPS ou sur localhost. */
function uniqueSuffix(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

/**
 * Prévient à chaque changement de ticket dans l'établissement (temps réel Supabase,
 * filtré par la RLS). Renvoie la fonction de désabonnement.
 */
export function subscribeToTickets(facilityId: string, onChange: () => void): () => void {
  const supabase = getSupabase()
  // Nom unique par abonnement : supabase.channel() renverrait sinon un canal encore en
  // cours de fermeture (page quittée puis rouverte, double montage en développement).
  const channel = supabase
    .channel(`queue-tickets:${facilityId}:${uniqueSuffix()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'queue_tickets', filter: `facility_id=eq.${facilityId}` },
      () => onChange(),
    )
    // À chaque (re)connexion, on relit le tableau pour rattraper ce qui a pu être manqué.
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') onChange()
    })
  return () => {
    void supabase.removeChannel(channel)
  }
}
