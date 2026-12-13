import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

/**
 * Client Supabase unique de l'application.
 *
 * Règle d'architecture : un composant n'appelle jamais ce client directement.
 * Il passe par un hook, qui passe par un service (src/modules/<module>/services).
 */
let client: SupabaseClient<Database> | null = null

export function getSupabase(): SupabaseClient<Database> {
  if (client) return client

  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

  if (!url || !key) {
    throw new Error(
      'Configuration Supabase manquante : renseignez VITE_SUPABASE_URL et VITE_SUPABASE_PUBLISHABLE_KEY dans .env.local (voir .env.example).',
    )
  }

  client = createClient<Database>(url, key)
  return client
}
