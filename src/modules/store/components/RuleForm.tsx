import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { formatQty, pluralUnit } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { useSaveRule } from '../hooks/useStoreSettings'
import type { StockRow } from '../types'
import { checkRule, type RuleDraft } from './storeChecks'
import { orderLevel } from './storeDisplay'

/** Jours de sorties que donne l'état du stock. */
const ISSUED_DAYS = 90
const text = (n: number | null) => (n ? String(n) : '')

/** Seuils, délai et quantité à commander d'un article. */
export function RuleForm({ row, facilityId, onDone }: { row: StockRow; facilityId: string; onDone: () => void }) {
  const save = useSaveRule()
  // Version lue à l'ouverture : après un refus « modifié entre-temps », la relecture ne la remplace pas.
  const [expectedUpdatedAt] = useState(row.rule_updated_at)
  const [v, setV] = useState<RuleDraft>({
    watched: row.is_watched, critical: text(row.critical_level), safety: text(row.safety_level), minimum: text(row.minimum_level), maximum: text(row.maximum_level),
    leadDays: text(row.lead_days), reorder: text(row.reorder_quantity), reason: '',
  })
  const [error, setError] = useState<string | null>(null)
  const set = (patch: Partial<RuleDraft>) => { setError(null); setV((old) => ({ ...old, ...patch })) }
  const busy = save.isPending
  const message = error ?? save.error?.message
  const unit = row.unit_label
  const numbers = { critical: parseWhole(v.critical) ?? 0, safety: parseWhole(v.safety), minimum: parseWhole(v.minimum), maximum: parseWhole(v.maximum), leadDays: parseWhole(v.leadDays), reorder: parseWhole(v.reorder) }
  const level = orderLevel({ is_watched: v.watched, critical_level: numbers.critical, safety_level: numbers.safety, minimum_level: numbers.minimum })
  const during = numbers.leadDays && row.quantity_issued > 0 ? Math.ceil((row.quantity_issued * numbers.leadDays) / ISSUED_DAYS) : null
  const field = (label: string, key: 'critical' | 'safety' | 'minimum' | 'maximum' | 'reorder', placeholder = 'aucun') => (
    <TextField label={label} inputMode="numeric" value={v[key]} disabled={busy} placeholder={placeholder} onChange={(e) => set({ [key]: numberInput(e.target.value) })} />
  )
  return (
    <form noValidate aria-label={`Règles de ${row.name}`} className="space-y-4" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const problem = checkRule(v, row.is_watched)
      setError(problem)
      if (!problem) save.mutate({ ...numbers, facilityId, itemId: row.item_id, watched: v.watched, reason: v.reason, expectedUpdatedAt }, { onSuccess: onDone })
    }}>
      <p className="text-sm">
        Disponible aujourd’hui : <strong>{formatQty(row.quantity_available, unit)}</strong>.{' '}
        {row.quantity_issued > 0 ? <>Sorti en 3 mois : <strong>{formatQty(row.quantity_issued, unit)}</strong>{during != null && <>, soit environ {formatQty(during, unit)} pendant le délai de livraison</>}.</> : 'Rien n’est sorti ces 3 derniers mois.'}
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.watched} disabled={busy} onChange={(e) => set({ watched: e.target.checked })} />
        Surveiller cet article : prévenir quand il en reste peu, et proposer l’achat
      </label>
      <fieldset disabled={busy} className="min-w-0 space-y-2">
        <legend className="text-sm text-slate-700">Du plus petit au plus grand, en {pluralUnit(unit, 2)}. Tout est facultatif.</legend>
        <div className="grid items-end gap-3 sm:grid-cols-2">
          {field('Seuil critique : on risque de manquer', 'critical')}
          {field('Stock de sécurité : la réserve', 'safety')}
          {field('Stock minimum : il faut commander', 'minimum')}
          {field('Stock maximum : ne pas dépasser', 'maximum')}
          <TextField label="Délai de livraison (jours)" inputMode="numeric" value={v.leadDays} placeholder="inconnu" onChange={(e) => set({ leadDays: numberInput(e.target.value) })} />
          {field('Quantité à commander d’habitude', 'reorder', 'calculée')}
        </div>
      </fieldset>
      <p className="text-sm text-slate-700">
        {!v.watched ? 'Sans surveillance : ni alerte de niveau, ni achat proposé. Une rupture reste signalée.'
          : level == null ? 'Aucun niveau indiqué : rien ne préviendra quand il manquera.'
            : <>À {formatQty(level, unit)} disponibles ou moins, l’achat est proposé{numbers.reorder ? <> par {formatQty(numbers.reorder, unit)}{numbers.maximum ? ', dans la limite du maximum' : ''}</> : numbers.maximum ? <> pour revenir au maximum</> : <> pour revenir à {formatQty(level * 2, unit)}</>}.</>}
      </p>
      <TextField label={row.is_watched && !v.watched ? 'Pourquoi ne plus le surveiller' : 'Motif du changement (facult.)'} value={v.reason} maxLength={300} disabled={busy} onChange={(e) => set({ reason: e.target.value })} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}
