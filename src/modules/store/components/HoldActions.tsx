import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { useHoldLot, useReleaseLot } from '../hooks/useStoreSettings'
import type { HoldType, LotStateRow } from '../types'

const TEXTS: Record<HoldType, { button: string; title: string; warning: string; placeholder: string }> = {
  QUARANTINE: { button: 'Quarantaine…', title: 'Mettre en quarantaine', warning: 'Le lot reste au magasin le temps de vérifier. Il ne sort plus et ne compte plus comme disponible.', placeholder: 'ex. emballage abîmé, doute sur la conservation' },
  BLOCKED: { button: 'Bloquer…', title: 'Bloquer ce lot', warning: 'Le lot ne sort plus et ne compte plus comme disponible.', placeholder: 'ex. rappel du fabricant, produit non conforme' },
}

/** Quarantaine, blocage et remise en stock d'un lot : chaque étape a son motif et reste dans l'historique. */
export function HoldActions({ lot, onOpen }: { lot: LotStateRow; onOpen?: (open: boolean) => void }) {
  const hold = useHoldLot()
  const release = useReleaseLot()
  const [open, setOpenState] = useState<HoldType | 'release' | null>(null)
  const setOpen = (next: typeof open) => { hold.reset(); release.reset(); setOpenState(next); onOpen?.(next !== null) }
  const medical = lot.kind === 'MEDICAL'
  const same = lot.batch_number ? ' Cela vaut pour toutes les entrées de ce numéro de lot, y compris les prochaines.' : ''
  if (open === 'release') {
    return (
      <ReasonForm title="Remettre en stock" label="Ce qui a été vérifié" placeholder="ex. contrôlé, emballages intacts" submitLabel="Remettre en stock" missing="Indiquez ce qui a été vérifié."
        warning={lot.state === 'EXPIRED' || lot.state === 'RECALLED' ? `Le blocage est levé, mais ce lot est ${lot.state === 'EXPIRED' ? 'périmé' : 'rappelé par la pharmacie'} : il ne sortira toujours pas.` : `Le lot redevient disponible et peut sortir.${same}`} onDone={() => setOpen(null)}
        action={{ mutateAsync: (reason) => release.mutateAsync({ holdId: lot.hold_id ?? '', reason }), isPending: release.isPending, error: release.error }} />
    )
  }
  if (open) {
    const t = TEXTS[open]
    return (
      <ReasonForm title={t.title} label="Motif" placeholder={t.placeholder} submitLabel={t.title} missing="Indiquez pourquoi ce lot ne doit plus sortir."
        warning={`${t.warning}${same}${medical ? ' Seul le pharmacien pourra le remettre en stock.' : ''}`} onDone={() => setOpen(null)}
        action={{ mutateAsync: (reason) => hold.mutateAsync({ lotId: lot.lot_id, type: open, reason, currentHoldId: lot.hold_id }), isPending: hold.isPending, error: hold.error }} />
    )
  }
  return (
    <>
      {lot.can_hold && (['QUARANTINE', 'BLOCKED'] as const).filter((t) => t !== lot.hold_type).map((t) => <Button key={t} variant="outline" onClick={() => setOpen(t)}>{TEXTS[t].button}</Button>)}
      {lot.can_release && <Button variant="outline" onClick={() => setOpen('release')}>{lot.state === 'EXPIRED' || lot.state === 'RECALLED' ? 'Lever le blocage…' : 'Remettre en stock…'}</Button>}
      {lot.can_hold && lot.hold_id && !lot.can_release && <span className="self-center text-xs text-slate-600">Le pharmacien décide de le remettre en stock.</span>}
    </>
  )
}
