import { getSupabase } from '@/core/supabase/client'
import { toServiceError } from '@/core/data/serviceError'
import type { BoardTicket, OpenEncounter, Priority, Queue, QueueTicket } from '../types'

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
  const { data: encounter, error } = await supabase
    .from('encounters')
    .select('*')
    .eq('patient_id', patientId)
    .eq('status', 'OPEN')
    .maybeSingle()
  if (error) throw toServiceError(error)
  if (!encounter) return null
  const { data: ticket, error: ticketError } = await supabase
    .from('queue_tickets')
    .select('*, queue:queues(name)')
    .eq('encounter_id', encounter.id)
    .in('status', ['WAITING', 'CALLED', 'IN_SERVICE'])
    .maybeSingle()
  if (ticketError) throw toServiceError(ticketError)
  if (!ticket) return { encounter, ticket: null, queueName: null }
  const { queue, ...rest } = ticket
  return { encounter, ticket: rest, queueName: queue?.name ?? null }
}

export interface OpenEncounterInput {
  patientId: string
  facilityId: string
  reason: string
  priority: Priority
}

export async function openEncounter(input: OpenEncounterInput) {
  const { data, error } = await getSupabase().rpc('open_encounter', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_reason: input.reason.trim() || undefined,
    p_priority: input.priority,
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
