import type { CardDraft } from '../types'

export type CardField = 'insurerId' | 'cardNumber' | 'policyNumber' | 'subscriberName' | 'validFrom' | 'validTo' | `rate.${string}`

export interface CardProblem {
  field: CardField
  message: string
}

/** Contrôles de la carte avant l'envoi (la base refait les mêmes, et d'autres). */
export function validateCard(draft: CardDraft, today: string, { allowExpired = false } = {}): CardProblem | null {
  if (!draft.insurerId) return { field: 'insurerId', message: 'Choisissez l’assureur.' }
  if (!draft.cardNumber.trim()) return { field: 'cardNumber', message: 'Saisissez le n° de carte.' }
  if (draft.cardNumber.trim().length > 50) return { field: 'cardNumber', message: 'Le n° de carte ne doit pas dépasser 50 caractères.' }
  if (!draft.policyNumber.trim()) return { field: 'policyNumber', message: 'Saisissez le n° de police (il figure sur la carte ou l’attestation).' }
  if (draft.policyNumber.trim().length > 50) return { field: 'policyNumber', message: 'Le n° de police ne doit pas dépasser 50 caractères.' }
  if (!draft.subscriberName.trim()) return { field: 'subscriberName', message: 'Saisissez l’entité souscriptrice (employeur, mutuelle…).' }
  if (draft.subscriberName.trim().length > 150) return { field: 'subscriberName', message: 'L’entité souscriptrice ne doit pas dépasser 150 caractères.' }
  if (!draft.validFrom) return { field: 'validFrom', message: 'Saisissez la date d’effet de la carte.' }
  if (!draft.validTo) return { field: 'validTo', message: 'Saisissez la date de fin de validité de la carte.' }
  if (draft.validTo < draft.validFrom) return { field: 'validTo', message: 'La date de fin doit suivre la date d’effet.' }
  if (draft.validTo < today && !allowExpired) {
    return { field: 'validTo', message: 'Cette carte est déjà expirée : sans carte valide, le patient paie le tarif non assuré.' }
  }
  let positive = false
  for (const [category, raw] of Object.entries(draft.rates)) {
    if (raw.trim() === '') continue
    const rate = Number(raw.replace(',', '.'))
    if (!Number.isFinite(rate) || rate < 0 || rate > 100 || Math.round(rate * 100) !== rate * 100) {
      return { field: `rate.${category}`, message: 'Un taux de prise en charge doit être entre 0 et 100 %, avec 2 décimales au plus.' }
    }
    if (rate > 0) positive = true
  }
  if (!positive) {
    const first = Object.keys(draft.rates)[0] ?? 'CONSULTATION'
    return { field: `rate.${first}`, message: 'Saisissez au moins un taux de prise en charge.' }
  }
  return null
}
