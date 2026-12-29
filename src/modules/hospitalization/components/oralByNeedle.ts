import { useCan } from '@/core/auth/useAuth'
import { useAvailability } from '@/modules/pharmacy/hooks/usePharmacy'
import { isDrug, type CareWhat } from './careDisplay'

const ORAL_FORMS = /gelule|comprime|capsule|granule|sirop|sachet|suppositoire|buvable/
const NEEDLE_ROUTES = /veineu|muscul|sous[- ]?cutané|\bS\.?C\b|inject|\bI\.?[VM]\b|perfusion/i

/** Sans accents : la liste nationale écrit « COMPRIME » comme « Comprimé ». */
function oralForm(text: string): string | null {
  const composed = text.normalize('NFC')
  const found = ORAL_FORMS.exec(composed.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase())
  return found && composed.slice(found.index, found.index + found[0].length).toLowerCase()
}

/** Donne la forme d'un produit (ou celle écrite dans le nom du médicament) qui ne s'injecte pas mais dont la voie est une injection, sinon null. */
export function useOralByNeedle(facilityId: string): (what: CareWhat) => string | null {
  const products = useAvailability(useCan('pharmacy.request') ? facilityId : '')
  return (what) => {
    if (what.type === '' || !isDrug(what.type) || !NEEDLE_ROUTES.test(what.route)) return null
    if (what.productId === '') return oralForm(what.label)
    const form = products.data?.find((p) => p.product_id === what.productId)?.form ?? ''
    return oralForm(form) ? form : null
  }
}

export const oralByNeedleText = (form: string) =>
  `Attention : d’après sa forme (${form}), ce produit ne s’injecte pas. Vérifiez le produit ou la voie.`
