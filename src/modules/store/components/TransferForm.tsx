import { useRef, useState } from 'react'
import { formatDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { useReceiveTransfer } from '../hooks/useStore'
import type { Counted, Handover, HandoverLine, Outcome, StoreRequestItemRow } from '../types'
import { CountedTotal, UnitSelect } from './UnitSelect'
import { countedText } from './units'
import { checkTransfer, OUTCOMES, type TransferDraft } from './storeChecks'

/** Le pharmacien contrôle chaque lot envoyé par le magasin avant de le faire entrer dans son stock. */
export function TransferForm({ handover, items }: { handover: Handover; items: StoreRequestItemRow[] }) {
  const receive = useReceiveTransfer()
  const inFlight = useRef(false)
  // Quantités laissées vides : chaque lot se compte, rien n'est accepté d'avance.
  const [drafts, setDrafts] = useState<Record<string, TransferDraft>>({})
  const [error, setError] = useState<string | null>(null)
  const of = (id: string) => drafts[id] ?? { accepted: '', outcome: '' as const, reason: '', quarantine: false }
  const set = (id: string, patch: Partial<TransferDraft>) => setDrafts((all) => ({ ...all, [id]: { ...(all[id] ?? { accepted: '', outcome: '' as const, reason: '', quarantine: false }), ...patch } }))
  const [countedIn, setCountedIn] = useState<Record<string, Counted | null>>({})
  const packs = (l: HandoverLine) => {
    const asked = items.find((i) => i.item_id === l.item_id)
    return asked?.asked_unit && asked.asked_factor && asked.asked_factor > 1 ? [{ unit: asked.asked_unit, units: asked.asked_factor }] : []
  }
  /** Quantité acceptée en unités de l'article, comme la base l'attend. */
  const inUnits = (l: HandoverLine) => {
    const n = parseWhole(of(l.movement_id).accepted)
    return n == null ? null : n * (countedIn[l.movement_id]?.units ?? 1)
  }
  const busy = receive.isPending
  const message = error ?? receive.error?.message
  return (
    <form noValidate aria-label={`Contrôler l’envoi ${handover.handover_number}`} className="max-w-4xl space-y-3 rounded-sm border border-(--mod) p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      const problem = checkTransfer(handover.lines, Object.fromEntries(handover.lines.map((l) => [l.movement_id, { ...of(l.movement_id), accepted: String(inUnits(l) ?? '') }])))
      setError(problem)
      if (problem) return
      inFlight.current = true
      receive.mutateAsync({
        handoverId: handover.id,
        lines: handover.lines.map((l) => {
          const accepted = inUnits(l) ?? 0
          return { movementId: l.movement_id, accepted, outcome: accepted < l.quantity ? of(l.movement_id).outcome || null : null, reason: accepted < l.quantity ? of(l.movement_id).reason : '', quarantine: accepted > 0 && of(l.movement_id).quarantine }
        }),
        // Seulement après un échec : reçu, l'envoi ne repart pas pendant la relecture.
      }).catch(() => { inFlight.current = false })
    }}>
      <h2 className="font-semibold text-(--mod)">Contrôler l’envoi {handover.handover_number}</h2>
      <p className="text-sm text-slate-700">Vérifiez chaque lot (numéro, péremption, état), comptez, puis notez ce que vous acceptez.</p>
      {handover.lines.map((l) => {
        const d = of(l.movement_id)
        const accepted = inUnits(l)
        const units = packs(l)
        const counted = countedIn[l.movement_id] ?? null
        return (
          <fieldset key={l.movement_id} disabled={busy} className="space-y-2 rounded-sm border border-slate-200 p-3">
            <legend className="px-1 text-sm font-semibold">{l.name}, lot {l.batch_number}</legend>
            <p className="text-sm">Envoyé : <strong>{countedText(l.quantity, l.unit_label, units[0]?.unit, units[0]?.units)}</strong>, périme le {formatDate(l.expiry_date)}</p>
            {!l.usable && <p className="text-sm font-medium text-red-800">Ce lot est bloqué, rappelé ou périmé : refusez-le en entier (0 accepté).</p>}
            <div className="flex flex-wrap items-end gap-3">
              <UnitSelect className="w-64" units={units} stockUnit={l.unit_label} value={counted} onChange={(unit) => { setCountedIn((all) => ({ ...all, [l.movement_id]: unit })); set(l.movement_id, { accepted: '' }) }} />
              <TextField label={`Quantité acceptée (${counted?.unit ?? l.unit_label})`} className="w-56" inputMode="numeric" value={d.accepted} onChange={(e) => set(l.movement_id, { accepted: numberInput(e.target.value) })} />
              <Button variant="outline" onClick={() => { setCountedIn((all) => ({ ...all, [l.movement_id]: null })); set(l.movement_id, { accepted: String(l.quantity), outcome: '', reason: '' }) }}>Tout accepter</Button>
              {accepted != null && accepted < l.quantity && (
                <>
                <SelectField label="Le reste est" className="w-80" value={d.outcome} placeholder="— choisir —" options={OUTCOMES}
                  onChange={(e) => set(l.movement_id, { outcome: e.target.value as Outcome | '' })} />
                <TextField label="Explication" className="min-w-64 flex-1" value={d.reason} maxLength={300} placeholder="ex. boîte écrasée"
                  onChange={(e) => set(l.movement_id, { reason: e.target.value })} />
                </>
              )}
            </div>
            <CountedTotal counted={counted} quantity={d.accepted} stockUnit={l.unit_label} />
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
