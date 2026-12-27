import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { Database } from '@/core/supabase/database.types'

export type FiscalSettings = Database['public']['Tables']['fiscal_settings']['Row']
export type FiscalEnvironment = 'TEST' | 'PRODUCTION'

/** Un envoi à l'administration : la facture de vente, ou son avoir. */
export interface Normalization {
  id: string
  status: 'PENDING' | 'NORMALIZED' | 'FAILED' | 'TO_CHECK'
  dgi_code: string | null
  dgi_nim: string | null
  dgi_counters: string | null
  dgi_datetime: string | null
  dgi_qr: string | null
  problem: string | null
}

export interface InvoiceNormalization {
  enabled: boolean
  environment: FiscalEnvironment
  tax_id: string | null
  sale: Normalization | null
  credit_note: Normalization | null
}

type ToDoRow = Database['public']['Functions']['normalizations_to_do']['Returns'][number]
export type NormalizationToDo = Omit<ToDoRow, 'normalization_id' | 'problem'> & { normalization_id: string | null; problem: string | null }

export async function getNormalization(invoiceId: string): Promise<InvoiceNormalization> {
  const { data, error } = await getSupabase().rpc('invoice_normalization', { p_invoice_id: invoiceId })
  if (error) throw toServiceError(error)
  return data as unknown as InvoiceNormalization
}

/** Envoie la facture (ou l'avoir) à l'administration ; quelques secondes. */
export async function normalizeInvoice(invoiceId: string): Promise<void> {
  const { data, error } = await getSupabase().functions.invoke<{ code?: string; problem?: string }>('normalize-invoice', { body: { invoiceId } })
  if (error || data?.problem || !data?.code) {
    throw new ServiceError(data?.problem ?? 'La normalisation n’a pas pu être lancée. La facture reste payée : rechargez la page avant de réessayer.', null)
  }
}

export async function listNormalizationsToDo(facilityId: string): Promise<NormalizationToDo[]> {
  const { data, error } = await getSupabase().rpc('normalizations_to_do', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

/** code vide : rien n'a été trouvé sur le site de l'administration, un nouvel envoi redevient possible. */
export async function resolveNormalization(id: string, code: string): Promise<void> {
  const { error } = await getSupabase().rpc('resolve_invoice_normalization', { p_id: id, p_code: code.trim() || undefined })
  if (error) throw toServiceError(error)
}

export async function getFiscalSettings(): Promise<{ settings: FiscalSettings | null; taxId: string }> {
  const [settings, organization] = await Promise.all([
    getSupabase().from('fiscal_settings').select('*').maybeSingle(),
    getSupabase().from('organizations').select('tax_id').maybeSingle(),
  ])
  if (settings.error) throw toServiceError(settings.error)
  if (organization.error) throw toServiceError(organization.error)
  return { settings: settings.data, taxId: organization.data?.tax_id ?? '' }
}

export async function setFiscalSettings(input: { taxId: string; environment: FiscalEnvironment; enabled: boolean }): Promise<void> {
  const { error } = await getSupabase().rpc('set_fiscal_settings', { p_tax_id: input.taxId, p_environment: input.environment, p_is_enabled: input.enabled })
  if (error) throw toServiceError(error)
}
