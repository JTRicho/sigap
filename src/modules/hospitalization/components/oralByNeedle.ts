import { useCan } from '@/core/auth/useAuth'
import { useAvailability } from '@/modules/pharmacy/hooks/usePharmacy'
import { isDrug, type CareWhat } from './careDisplay'

const ORAL_FORMS = /gélule|comprimé|sirop|sachet|suppositoire|buvable/i
const NEEDLE_ROUTES = /veineu|muscul|cutané|inject|\bI\.?[VM]\b|perfusion/i

/** Donne la forme d'un produit (ou celle écrite dans le nom du médicament) qui ne s'injecte pas mais dont la voie est une injection, sinon null. */
export function useOralByNeedle(facilityId: string): (what: CareWhat) => string | null {
  const products = useAvailability(useCan('pharmacy.request') ? facilityId : '')
  return (what) => {
    if (what.type === '' || !isDrug(what.type) || !NEEDLE_ROUTES.test(what.route)) return null
    if (what.productId === '') return ORAL_FORMS.exec(what.label)?.[0].toLowerCase() ?? null
    const form = products.data?.find((p) => p.product_id === what.productId)?.form ?? ''
    return ORAL_FORMS.test(form) ? form : null
  }
}

export const oralByNeedleText = (form: string) =>
  `Attention : ce produit est en ${form}, il ne s’injecte pas. Vérifiez le produit ou la voie.`
