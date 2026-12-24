import type { Database } from '@/core/supabase/database.types'

export type Queue = Database['public']['Tables']['queues']['Row']
export type Encounter = Database['public']['Tables']['encounters']['Row']
export type QueueTicket = Database['public']['Tables']['queue_tickets']['Row']
type BoardRow = Database['public']['Functions']['queue_board']['Returns'][number]
type NullableBoardColumns =
  | 'requeued_at' | 'called_at' | 'called_by' | 'called_by_name' | 'started_at' | 'reason'
  | 'appointment_at' | 'appointment_practitioner_id' | 'appointment_practitioner_name'
/**
 * Une ligne du tableau des files (ticket actif + patient + venue).
 * Les types générés pour une fonction marquent toutes les colonnes comme remplies :
 * on rétablit celles qui peuvent être vides.
 */
export type BoardTicket = Omit<BoardRow, NullableBoardColumns> & {
  [K in NullableBoardColumns]: BoardRow[K] | null
}

export type Priority = 'NORMAL' | 'URGENT'

export const TICKET_STATUS_LABELS: Record<string, string> = {
  WAITING: 'En attente',
  CALLED: 'Appelé',
  IN_SERVICE: 'En cours',
  COMPLETED: 'Terminé',
  CANCELLED: 'Annulé',
}

/** Venue en cours d'un patient, avec son ticket actif et le nom de la file. */
export interface OpenEncounter {
  encounter: Encounter
  ticket: QueueTicket | null
  queueName: string | null
}
