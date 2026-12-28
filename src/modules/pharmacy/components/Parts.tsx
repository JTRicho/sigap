import type { BatchStatus, NationalProductStatus } from '../types'
import { NATIONAL_STATUS_LABELS } from './nationalProducts'
import { BATCH_STATUS_LABELS, INVENTORY_STATUS_LABELS, REQUEST_STATUS_LABELS } from './pharmacyDisplay'

type Tone = 'red' | 'amber' | 'slate' | 'green'

const TONES: Record<Tone, string> = {
  red: 'bg-red-100 text-red-900',
  amber: 'bg-amber-100 text-amber-900',
  slate: 'bg-slate-100 text-slate-800',
  green: 'bg-emerald-100 text-emerald-900',
}

/** Petite pastille de texte (jamais la couleur seule : le mot dit l'alerte). */
export function Badge({ tone, children }: { tone: Tone; children: string }) {
  return <span className={`inline-block rounded-sm px-1.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>
}

export function BatchStatusBadge({ status, expired = false }: { status: BatchStatus; expired?: boolean }) {
  // Un lot périmé ne sort plus, quel que soit son statut : on ne l'affiche jamais « disponible ».
  if (expired && status === 'AVAILABLE') return <Badge tone="red">Périmé, à sortir</Badge>
  const tone: Tone = status === 'AVAILABLE' ? 'green' : status === 'QUARANTINE' || status === 'SUSPENDED' ? 'amber' : 'red'
  return <Badge tone={tone}>{BATCH_STATUS_LABELS[status]}</Badge>
}

const REQUEST_TONES: Record<string, Tone> = {
  SUBMITTED: 'amber', CHANGES_REQUESTED: 'amber', APPROVED: 'green', PARTIALLY_SERVED: 'green', SERVED: 'slate',
  REFUSED: 'red', UNAVAILABLE: 'red', CANCELLED: 'slate', CLOSED: 'slate',
}

export function RequestStatusBadge({ status, mine = false }: { status: string; mine?: boolean }) {
  const label = mine && status === 'CHANGES_REQUESTED' ? 'À revoir par vous' : REQUEST_STATUS_LABELS[status] ?? status
  return <Badge tone={REQUEST_TONES[status] ?? 'slate'}>{label}</Badge>
}

export function UrgentBadge() {
  return <Badge tone="red">Urgent</Badge>
}

const INVENTORY_TONES: Record<string, Tone> = { OPEN: 'amber', SUBMITTED: 'amber', APPROVED: 'green', CANCELLED: 'slate' }

export function InventoryStatusBadge({ status }: { status: string }) {
  return <Badge tone={INVENTORY_TONES[status] ?? 'slate'}>{INVENTORY_STATUS_LABELS[status] ?? status}</Badge>
}

const NATIONAL_TONES: Record<NationalProductStatus, Tone> = { VALID: 'green', EXPIRED: 'red', UNKNOWN: 'amber', REMOVED: 'red' }

/** État de l'autorisation d'un produit du répertoire national. */
export function NationalStatusBadge({ status }: { status: NationalProductStatus }) {
  return <Badge tone={NATIONAL_TONES[status]}>{NATIONAL_STATUS_LABELS[status]}</Badge>
}
