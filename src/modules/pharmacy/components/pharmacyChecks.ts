import type { ProductInput, SupplierInput } from '../types'

/** Ce que la base refuserait, dit avant l'envoi. */
export function checkProduct(v: ProductInput): string | null {
  if (!/^[A-Z][A-Z0-9_-]{0,29}$/.test(v.code.trim().toUpperCase())) {
    return 'Code : commence par une lettre ; lettres, chiffres, tiret ou tiret bas (30 caractères au plus).'
  }
  if (!v.name.trim()) return 'Indiquez la désignation du produit.'
  if (!v.dispensingUnit.trim()) return 'Indiquez l’unité de délivrance (comprimé, ampoule, flacon…).'
  if (!Number.isInteger(v.unitsPerPurchaseUnit) || v.unitsPerPurchaseUnit < 1 || v.unitsPerPurchaseUnit > 100000) {
    return 'Nombre d’unités par conditionnement d’achat : entre 1 et 100 000.'
  }
  if (v.unitsPerPurchaseUnit > 1 && !v.purchaseUnit.trim()) return 'Précisez le conditionnement d’achat (boîte, carton…).'
  if (!Number.isInteger(v.minimumStock) || v.minimumStock < 0 || v.minimumStock > 1000000) {
    return 'Stock minimum : un nombre entier entre 0 et 1 000 000.'
  }
  if (v.maximumStock != null && (!Number.isInteger(v.maximumStock) || v.maximumStock > 1000000 || v.maximumStock < Math.max(1, v.minimumStock))) {
    return 'Stock maximum : au moins 1 et au moins égal au stock minimum (1 000 000 au plus), ou laissez vide.'
  }
  if (v.status !== 'ACTIVE' && !v.statusReason.trim()) return 'Indiquez pourquoi ce produit est suspendu ou retiré.'
  return null
}

/** Ce que la base refuserait, dit avant l'envoi. */
export function checkSupplier(v: SupplierInput, today: string): string | null {
  if (!v.name.trim()) return 'Indiquez la raison sociale du fournisseur.'
  if (v.status === 'APPROVED') {
    if (!v.authorizationReference.trim()) return 'Un fournisseur agréé a un justificatif d’habilitation (numéro d’agrément ou d’autorisation).'
    if (!v.authorizationExpiresOn) return 'Indiquez jusqu’à quand le justificatif d’habilitation est valable.'
    if (v.authorizationExpiresOn < today) {
      return 'Ce justificatif a expiré : mettez à jour sa date de validité, ou passez le fournisseur « en attente de justificatif ».'
    }
  }
  if (v.status === 'SUSPENDED' && !v.statusReason.trim()) return 'Indiquez pourquoi ce fournisseur est suspendu.'
  if (v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) return 'Courriel invalide.'
  return null
}
