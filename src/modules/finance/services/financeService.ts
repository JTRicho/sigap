import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { CashSession, CatalogItem, Invoice } from '@/modules/cash/types'
import type { SessionSummary } from '../types'

const SESSION_SELECT = `*,
  cashier:profiles!cash_sessions_cashier_id_fkey(display_name),
  closer:profiles!cash_sessions_closed_by_fkey(display_name),
  validator:profiles!cash_sessions_validated_by_fkey(display_name),
  register:cash_registers!cash_sessions_register_same_facility(name)`

type SessionRow = CashSession & {
  cashier: { display_name: string } | null
  closer: { display_name: string } | null
  validator: { display_name: string } | null
  register: { name: string } | null
}

function toSummary(row: SessionRow): SessionSummary {
  const { cashier, closer, validator, register, ...session } = row
  return {
    ...session,
    cashier_name: cashier?.display_name ?? '',
    register_name: register?.name ?? 'Caisse',
    closed_by_name: closer?.display_name ?? null,
    validated_by_name: validator?.display_name ?? null,
  }
}

/**
 * Sessions à suivre : toutes celles ouvertes ou à valider (sans limite, aucune ne doit disparaître),
 * puis les validées des 30 derniers jours (les 100 plus récentes).
 * La base ne montre que les sessions que l'utilisateur a le droit de contrôler.
 */
export async function listSessions(): Promise<SessionSummary[]> {
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString()
  const [pending, validated] = await Promise.all([
    getSupabase().from('cash_sessions').select(SESSION_SELECT)
      .in('status', ['OPEN', 'CLOSED'])
      .order('opened_at', { ascending: true }),
    getSupabase().from('cash_sessions').select(SESSION_SELECT)
      .eq('status', 'VALIDATED')
      .gte('validated_at', since)
      .order('validated_at', { ascending: false })
      .limit(100),
  ])
  if (pending.error) throw toServiceError(pending.error)
  if (validated.error) throw toServiceError(validated.error)
  return [...(pending.data as unknown as SessionRow[]), ...(validated.data as unknown as SessionRow[])].map(toSummary)
}

export async function getSession(sessionId: string): Promise<SessionSummary | null> {
  const { data, error } = await getSupabase()
    .from('cash_sessions')
    .select(SESSION_SELECT)
    .eq('id', sessionId)
    .maybeSingle()
  if (error) throw toServiceError(error)
  return data ? toSummary(data as unknown as SessionRow) : null
}

export async function validateSession(sessionId: string, notes: string): Promise<CashSession> {
  const { data, error } = await getSupabase().rpc('validate_cash_session', {
    p_session_id: sessionId,
    p_notes: notes.trim() || undefined,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function forceCloseSession(sessionId: string, countedCash: number, reason: string): Promise<CashSession> {
  const { data, error } = await getSupabase().rpc('force_close_cash_session', {
    p_session_id: sessionId,
    p_counted_cash: countedCash,
    p_reason: reason,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function cancelInvoice(invoiceId: string, reason: string): Promise<Invoice> {
  const { data, error } = await getSupabase().rpc('cancel_invoice', {
    p_invoice_id: invoiceId,
    p_reason: reason,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Tout le catalogue, actes désactivés compris. */
export async function listFullCatalog(): Promise<CatalogItem[]> {
  const { data, error } = await getSupabase()
    .from('service_catalog')
    .select('*')
    .order('category')
    .order('name')
  if (error) throw toServiceError(error)
  return data
}

export interface CatalogItemInput {
  /** Vide pour un nouvel acte. */
  id?: string
  code: string
  name: string
  category: string
  unitPrice: number
  taxRate: number
  isActive: boolean
  /** Date de modification lue : la base refuse (40001) si l'acte a changé entre-temps. */
  expectedUpdatedAt?: string
}

export async function saveCatalogItem(input: CatalogItemInput): Promise<CatalogItem> {
  const { data, error } = await getSupabase().rpc('save_catalog_item', {
    // Nouvel acte : p_id vide (null), pas absent, sinon la fonction est introuvable.
    p_id: input.id ?? (null as unknown as string),
    p_code: input.code,
    p_name: input.name,
    p_category: input.category,
    p_unit_price: input.unitPrice,
    p_tax_rate: input.taxRate,
    p_is_active: input.isActive,
    p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
  return data
}
