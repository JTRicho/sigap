import type { BatchStatus } from '../types'
import { BATCH_STATUS_LABELS } from './pharmacyDisplay'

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
