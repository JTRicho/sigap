import { useAuth } from '@/core/auth/useAuth'
import type { OtherPurchase } from '../components/AssetForm'
import type { PurchaseLine } from '../types'
import { useCategories, usePurchases, useRegister, useServices, useSuppliers } from './useAssets'

/** Ce que la fiche propose dans ses listes, lu en une fois. */
export function useFormLists(includeIgnored = false) {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const queries = {
    purchases: usePurchases(facilityId, includeIgnored), categories: useCategories(), services: useServices(facilityId), suppliers: useSuppliers(), register: useRegister(facilityId),
  }
  const failed = Object.values(queries).find((q) => q.isError)
  const { purchases, categories, services, suppliers, register } = queries
  // Relus à chaque ouverture : on ne remplit pas une fiche sur une copie en mémoire.
  const data = purchases.data && categories.data && services.data && suppliers.data && register.data && (purchases.isFetchedAfterMount || purchases.isError) && (register.isFetchedAfterMount || register.isError)
    ? {
        purchases: purchases.data, categories: categories.data, services: services.data, suppliers: suppliers.data,
        parents: register.data.filter((a) => (a.status === 'ACTIVE' || a.status === 'TO_VALIDATE') && a.parent_asset_number === null),
      }
    : undefined
  return { data, isError: failed !== undefined, error: failed?.error ?? null }
}

export function toOther(l: PurchaseLine): OtherPurchase {
  return { id: l.entry_line_id, reference: l.document_reference, description: l.description, date: l.document_date, available: l.remaining_amount }
}
