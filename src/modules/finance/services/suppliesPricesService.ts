import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'

/** Produit de la pharmacie et son prix au patient (vide : pas encore de prix, l'article n'est pas facturé). */
export interface SupplyPrice {
  product_id: string
  code: string
  name: string
  category: string
  dispensing_unit: string | null
  status: string
  service_id: string | null
  service_code: string | null
  unit_price: number | null
  insured_price: number | null
  price_updated_at: string | null
}

export async function listSupplyPrices(): Promise<SupplyPrice[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_product_prices')
  if (error) throw toServiceError(error)
  return (data ?? []) as SupplyPrice[]
}

export async function setSupplyPrice(input: {
  productId: string
  unitPrice: number
  insuredPrice: number | null
  expectedUpdatedAt: string | null
}): Promise<void> {
  const { error } = await getSupabase().rpc('set_pharmacy_product_price', {
    p_product_id: input.productId,
    p_unit_price: input.unitPrice,
    p_insured_price: input.insuredPrice ?? undefined,
    p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toServiceError(error)
}
