import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { useHoldLot, useReasons, useReleaseLot } from '../hooks/useStoreSettings'
import type { HoldType, LotStateRow } from '../types'
import { reasonsOf } from './reasons'

const TEXTS: Record<HoldType, { button: string; title: string; warning: string; placeholder: string }> = {
  QUARANTINE: { button: 'Quarantaine…', title: 'Mettre en quarantaine', warning: 'Le lot reste au magasin le temps de vérifier. Il ne sort plus et ne compte plus comme disponible.', placeholder: 'ex. emballage abîmé, doute sur la conservation' },
  BLOCKED: { button: 'Bloquer…', title: 'Bloquer ce lot', warning: 'Le lot ne sort plus et ne compte plus comme disponible.', placeholder: 'ex. rappel du fabricant, produit non conforme' },
}

function HoldForm({ lot, type, note, hold, onDone }: { lot: LotStateRow; type: HoldType; note: string; hold: ReturnType<typeof useHoldLot>; onDone: () => void }) {
  const reasons = useReasons()
  const choices = reasonsOf(reasons.data ?? [], type)
  const [picked, setPicked] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const t = TEXTS[type]
  const why = picked ?? choices.find((r) => r.is_default)?.id ?? ''
  const busy = hold.isPending
  const message = error ?? hold.error?.message ?? reasons.error?.message
  return (
    <form noValidate aria-label={t.title} className="max-w-xl space-y-2 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const problem = !why ? 'Choisissez le motif.' : !reason.trim() ? 'Indiquez pourquoi ce lot ne doit plus sortir.' : null
      setError(problem)
      if (!problem) hold.mutate({ lotId: lot.lot_id, type, reasonId: why, reason, currentHoldId: lot.hold_id }, { onSuccess: onDone })
    }}>
      <p className="text-sm">{t.warning}{note}</p>
      <SelectField label="Motif" value={why} disabled={busy || !reasons.data} placeholder={why ? null : reasons.isPending ? 'Chargement…' : '— choisir —'}
        options={choices.map((r) => ({ value: r.id, label: r.name }))} onChange={(e) => setPicked(e.target.value)} />
      <TextField label="Explication" value={reason} maxLength={300} disabled={busy} placeholder={t.placeholder} onChange={(e) => setReason(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={busy}>{busy ? 'Envoi…' : t.title}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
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
    return <HoldForm key={open} lot={lot} type={open} note={`${same}${medical ? ' Seul le pharmacien pourra le remettre en stock.' : ''}`} hold={hold} onDone={() => setOpen(null)} />
  }
  return (
    <>
      {lot.can_hold && (['QUARANTINE', 'BLOCKED'] as const).filter((t) => t !== lot.hold_type).map((t) => <Button key={t} variant="outline" onClick={() => setOpen(t)}>{TEXTS[t].button}</Button>)}
      {lot.can_release && <Button variant="outline" onClick={() => setOpen('release')}>{lot.state === 'EXPIRED' || lot.state === 'RECALLED' ? 'Lever le blocage…' : 'Remettre en stock…'}</Button>}
      {lot.can_hold && lot.hold_id && !lot.can_release && <span className="self-center text-xs text-slate-600">Le pharmacien décide de le remettre en stock.</span>}
    </>
  )
}
