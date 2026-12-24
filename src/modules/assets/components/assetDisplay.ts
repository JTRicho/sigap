import type { AssetPlan, AssetStatus, Condition, Funding, Method } from '../types'

export const STATUS_LABELS: Record<AssetStatus, string> = {
  TO_VALIDATE: 'À valider', ACTIVE: 'Au registre', REFUSED: 'À corriger', CANCELLED: 'Annulée', DISPOSED: 'Sorti',
}
export const METHOD_LABELS: Record<Method, string> = { LINEAR: 'Linéaire', DECLINING: 'Dégressif', NONE: 'Ne s’amortit pas' }
export const CONDITION_LABELS: Record<Condition, string> = { WORKING: 'En marche', BROKEN: 'En panne', REPAIR: 'En réparation', IDLE: 'Non utilisé' }
export const FUNDING_LABELS: Record<Funding, string> = {
  OWN: 'Argent de la clinique', LOAN: 'Emprunt', LEASE: 'Crédit-bail', GRANT: 'Subvention', DONATION: 'Don',
}

export function options<K extends string>(labels: Record<K, string>): { value: K; label: string }[] {
  return (Object.keys(labels) as K[]).map((value) => ({ value, label: labels[value] }))
}

/** « 5 ans », « 2 ans et 6 mois », « 8 mois ». */
export function lifeText(months: number | null): string {
  if (months == null) return ''
  const years = Math.floor(months / 12)
  const rest = months % 12
  const parts = [years > 0 ? `${years} an${years > 1 ? 's' : ''}` : '', rest > 0 ? `${rest} mois` : ''].filter(Boolean)
  return parts.join(' et ')
}

const rateFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })

/** Coefficient du dégressif selon la durée (Code général des impôts du Bénin). */
export function decliningFactor(months: number): number {
  return months < 60 ? 1.5 : months <= 72 ? 2 : 2.5
}

/** Taux par an : « 20 % ». */
export function rateText(method: Method, months: number | null): string {
  if (method === 'NONE' || !months) return ''
  return `${rateFormat.format((1200 / months) * (method === 'DECLINING' ? decliningFactor(months) : 1))} %`
}

export function planText(method: Method, months: number | null): string {
  return method === 'NONE' ? METHOD_LABELS.NONE : `${METHOD_LABELS[method]}, ${lifeText(months)}, ${rateText(method, months)} par an`
}

export const SMALL_EQUIPMENT_NOTE = 'Moins de 250 000 FCFA l’unité : ce petit matériel va peut-être plutôt en charge (compte 6056), sauf s’il s’agit d’un frais d’un autre bien (transport, douane, installation).'

/** Une demande sur un bien pas encore en service est sa mise en service ; le premier plan vient de la fiche. */
export function planTitle(p: Pick<AssetPlan, 'plan_number' | 'reason' | 'status' | 'asset_in_service_date'>): string {
  if (p.reason === null) return 'Plan de départ'
  return p.asset_in_service_date === null || p.reason === 'Mise en service' ? 'Mise en service' : 'Révision'
}
