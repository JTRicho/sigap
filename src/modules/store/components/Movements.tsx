import { useState } from 'react'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { useCancelExit, useCancelReturn } from '../hooks/useStore'
import { isExit, sameName } from './reasons'
import { movementLabel, withinCancelDays } from './storeDisplay'

interface Line { id: string; movement_type: string; performed_at: string; handover_id: string | null; from_code: string | null; location_code: string | null; reason_label: string | null; reason: string | null }

/** Annuler une sortie ou un retour notés par erreur, dans les 7 jours. */
export function CancelMovement({ movement: m, now }: { movement: Line; now: number }) {
  const exit = useCancelExit()
  const back = useCancelReturn()
  const [open, setOpen] = useState(false)
  const isReturn = m.movement_type === 'RETURN'
  // La casse constatée par la pharmacie à la réception ne s'annule pas au magasin.
  if (!withinCancelDays(m.performed_at, now) || !(isReturn || (isExit(m.movement_type) && !(m.movement_type === 'DAMAGE' && m.handover_id)))) return null
  const cancel = isReturn ? back : exit
  const title = isReturn ? 'Annuler ce retour' : 'Annuler cette sortie'
  if (!open) return <button type="button" className="text-xs text-(--mod) underline" onClick={() => { cancel.reset(); setOpen(true) }}>{title}…</button>
  return (
    <ReasonForm title={title} label="Pourquoi" placeholder={isReturn ? 'ex. retour noté deux fois' : 'ex. article retrouvé'} submitLabel={isReturn ? 'Annuler le retour' : 'Remettre en stock'} missing="Indiquez pourquoi."
      warning={isReturn ? 'La quantité ressort du stock : le service la garde.' : 'La quantité revient en stock, dans le même lot.'} onDone={() => setOpen(false)}
      action={{ mutateAsync: (reason) => cancel.mutateAsync({ movementId: m.id, reason }), isPending: cancel.isPending, error: cancel.error }} />
  )
}

/** Type du mouvement, puis son motif quand il précise. Sans motif : enregistré avant les motifs, annulation, ou constaté par la pharmacie. */
export function MovementText({ movement: m }: { movement: Line }) {
  const label = movementLabel(m)
  return (
    <>
      <span>{label}</span>
      {m.reason_label && !sameName(m.reason_label, label) && <div className="text-xs text-slate-700">Motif : {m.reason_label}</div>}
      {m.reason && <div className="text-xs text-slate-700">{m.reason}</div>}
    </>
  )
}

/** Où l'article est entré, d'où il est sorti, ou son déplacement. */
export function PlaceLine({ movement: m }: { movement: Line }) {
  if (m.movement_type === 'MOVE_IN') return <div className="text-xs text-slate-600">{m.from_code && `de ${m.from_code} `}vers {m.location_code}</div>
  return m.location_code ? <div className="text-xs text-slate-600">{m.location_code}</div> : null
}
