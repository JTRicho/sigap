import type { PostgrestError } from '@supabase/supabase-js'

/** Erreur à montrer telle quelle à l'utilisateur (messages en français écrits par la base). */
export class ServiceError extends Error {
  /** Code de la base, quand l'écran en a besoin (ex. 42501 = droit manquant). */
  readonly code: string | null
  /** Indice posé par la base quand l'écran peut proposer une suite (ex. CONFIRM_DUPLICATE). */
  readonly hint: string | null
  constructor(message: string, code: string | null = null, hint: string | null = null) {
    super(message)
    this.code = code
    this.hint = hint
  }
}

/**
 * Traduit une erreur Supabase. Les refus métier (22023 saisie refusée, 42501 droit manquant,
 * P0002 introuvable, 40001 conflit) portent un message clair rédigé par la base ; le reste
 * (réseau, panne) reçoit un message générique, sans détail technique.
 */
export function toServiceError(error: PostgrestError): ServiceError {
  if (['22023', '42501', 'P0002', '40001'].includes(error.code)) {
    return new ServiceError(error.message, error.code, error.hint || null)
  }
  return new ServiceError('Une erreur est survenue. Vérifiez le réseau puis réessayez.')
}
