import { fold } from '@/modules/purchasing/components/purchasingChecks'
import type { ExitType, ReasonRow, ReasonType } from '../types'

export interface ReasonTypeInfo {
  type: ReasonType
  group: 'Entrées' | 'Sorties' | 'Transferts' | 'Blocages'
  label: string
  /** SIGAP pose lui-même ce motif : il se renomme, sans plus. */
  automatic?: boolean
  /** Une explication est toujours exigée. */
  sensitive?: boolean
}

/** Types de mouvement, dans l'ordre des écrans ; même liste que app.store_reason_types. */
export const REASON_TYPES: ReasonTypeInfo[] = [
  { type: 'DELIVERY', group: 'Entrées', label: 'Livraison', automatic: true },
  { type: 'OPENING', group: 'Entrées', label: 'Stock de départ', automatic: true },
  { type: 'RETURN', group: 'Entrées', label: 'Retour d’un service' },
  { type: 'ISSUE_SERVICE', group: 'Sorties', label: 'Remise à un service', automatic: true },
  { type: 'TRANSFER_PHARMACY', group: 'Sorties', label: 'Envoi à la pharmacie', automatic: true },
  { type: 'INTERNAL_USE', group: 'Sorties', label: 'Consommation interne', sensitive: true },
  { type: 'LOSS', group: 'Sorties', label: 'Perte', sensitive: true },
  { type: 'DAMAGE', group: 'Sorties', label: 'Détérioration', sensitive: true },
  { type: 'EXPIRY', group: 'Sorties', label: 'Péremption' },
  { type: 'DESTRUCTION', group: 'Sorties', label: 'Destruction', sensitive: true },
  { type: 'SUPPLIER_RETURN', group: 'Sorties', label: 'Retour au fournisseur', sensitive: true },
  { type: 'OTHER_EXIT', group: 'Sorties', label: 'Autre sortie', sensitive: true },
  { type: 'PUT_AWAY', group: 'Transferts', label: 'Rangement', automatic: true },
  { type: 'MOVE', group: 'Transferts', label: 'Déplacement dans le magasin' },
  { type: 'STORE_TRANSFER', group: 'Transferts', label: 'Vers un autre magasin' },
  { type: 'QUARANTINE', group: 'Blocages', label: 'Quarantaine', sensitive: true },
  { type: 'BLOCKED', group: 'Blocages', label: 'Blocage', sensitive: true },
]
export const REASON_GROUPS = ['Entrées', 'Sorties', 'Transferts', 'Blocages'] as const
export const typeInfo = (type: ReasonType) => REASON_TYPES.find((t) => t.type === type)

const EXITS: ExitType[] = ['INTERNAL_USE', 'LOSS', 'DAMAGE', 'EXPIRY', 'DESTRUCTION', 'SUPPLIER_RETURN', 'OTHER_EXIT']
export const isExit = (type: string): type is ExitType => (EXITS as string[]).includes(type)

/** Le motif ne dit rien de plus que le type (la base écrit l'apostrophe droite). */
export function sameName(name: string, label: string): boolean {
  const key = (text: string) => fold(text).replace(/’/g, "'")
  return key(name).startsWith(key(label))
}

/** « Perte : Vol » ; le nom seul quand il dit déjà le type. */
export function withType(label: string, name: string): string {
  return sameName(name, label) ? name : `${label} : ${name}`
}
/** Ce qu'il faut écrire pour chaque sortie. */
export const EXIT_HINTS: Record<ExitType, string> = {
  INTERNAL_USE: 'ex. pour qui et pour quoi : nettoyage du magasin', LOSS: 'ex. introuvable au comptage du matin', DAMAGE: 'ex. carton mouillé', EXPIRY: 'ex. retiré du rayon',
  DESTRUCTION: 'ex. comment, et devant qui', SUPPLIER_RETURN: 'ex. rappel du fabricant, articles défectueux', OTHER_EXIT: 'ex. qui l’a autorisée, et à qui va l’article',
}
export const reasonOption = (r: ReasonRow) => ({ value: r.id, label: withType(typeInfo(r.movement_type)?.label ?? '', r.name) })

/** Motifs en service d'un type, celui proposé en premier d'abord. */
export const reasonsOf = (reasons: ReasonRow[], type: ReasonType) => reasons.filter((r) => r.movement_type === type && r.is_active)

/** Motifs de sortie possibles pour un lot : un produit médical ne se consomme pas au magasin, un lot bloqué ne sert plus. */
export function exitReasons(reasons: ReasonRow[], lot: { expired: boolean; medical: boolean; usable: boolean }): ReasonRow[] {
  return EXITS.filter((t) => (t === 'EXPIRY' ? lot.expired : t === 'INTERNAL_USE' || t === 'OTHER_EXIT' ? lot.usable && !lot.expired && !lot.medical : true))
    .flatMap((t) => reasonsOf(reasons, t))
}
