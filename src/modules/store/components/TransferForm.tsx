import { useRef, useState } from 'react'
import { formatDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { useReceiveTransfer } from '../hooks/useStore'
import type { Handover } from '../types'
import { checkTransfer, type TransferDraft } from './storeChecks'

/** Le pharmacien contrôle chaque lot envoyé par le magasin avant de le faire entrer dans son stock. */
export function TransferForm({ handover }: { handover: Handover }) {
  const receive = useReceiveTransfer()
  const inFlight = useRef(false)
  // Quantités laissées vides : chaque lot se compte, rien n'est accepté d'avance.
  const [drafts, setDrafts] = useState<Record<string, TransferDraft>>({})
  const [error, setError] = useState<string | null>(null)
  const of = (id: string) => drafts[id] ?? { accepted: '', reason: '', quarantine: false }
  const set = (id: string, patch: Partial<TransferDraft>) => setDrafts((all) => ({ ...all, [id]: { ...(all[id] ?? { accepted: '', reason: '', quarantine: false }), ...patch } }))
  const busy = receive.isPending
  const message = error ?? receive.error?.message
  return (
    <form noValidate aria-label={`Contrôler l’envoi ${handover.handover_number}`} className="max-w-4xl space-y-3 rounded-sm border border-(--mod) p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      const problem = checkTransfer(handover.lines, drafts)
      setError(problem)
      if (problem) return
      inFlight.current = true
      receive.mutateAsync({
        handoverId: handover.id,
        lines: handover.lines.map((l) => {
          const accepted = parseWhole(of(l.movement_id).accepted) ?? 0
          return { movementId: l.movement_id, accepted, reason: accepted < l.quantity ? of(l.movement_id).reason : '', quarantine: accepted > 0 && of(l.movement_id).quarantine }
        }),
        // Seulement après un échec : reçu, l'envoi ne repart pas pendant la relecture.
      }).catch(() => { inFlight.current = false })
    }}>
      <h2 className="font-semibold text-(--mod)">Contrôler l’envoi {handover.handover_number}</h2>
      <p className="text-sm text-slate-700">Vérifiez chaque lot (numéro, péremption, état), comptez, puis notez ce que vous acceptez. Le reste revient au magasin.</p>
      {handover.lines.map((l) => {
        const d = of(l.movement_id)
        const accepted = parseWhole(d.accepted)
        return (
          <fieldset key={l.movement_id} disabled={busy} className="space-y-2 rounded-sm border border-slate-200 p-3">
            <legend className="px-1 text-sm font-semibold">{l.name}, lot {l.batch_number}</legend>
            <p className="text-sm">Envoyé : <strong>{formatQty(l.quantity, l.unit_label)}</strong>, périme le {formatDate(l.expiry_date)}</p>
            <div className="flex flex-wrap items-end gap-3">
              <TextField label="Quantité acceptée" className="w-44" inputMode="numeric" value={d.accepted} onChange={(e) => set(l.movement_id, { accepted: numberInput(e.target.value) })} />
              <Button variant="outline" onClick={() => set(l.movement_id, { accepted: String(l.quantity), reason: '' })}>Tout accepter</Button>
              {accepted != null && accepted < l.quantity && (
                <TextField label="Pourquoi le reste est refusé" className="min-w-64 flex-1" value={d.reason} maxLength={300} placeholder="ex. boîte écrasée"
                  onChange={(e) => set(l.movement_id, { reason: e.target.value })} />
              )}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={d.quarantine} onChange={(e) => set(l.movement_id, { quarantine: e.target.checked })} />
              Mettre en quarantaine : à vérifier avant usage
            </label>
          </fieldset>
        )
      })}
      {message && <ErrorText>{message}</ErrorText>}
      <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Confirmer la réception'}</Button>
    </form>
  )
}
