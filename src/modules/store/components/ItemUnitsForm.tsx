import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput } from '@/modules/purchasing/components/purchasingChecks'
import { useSaveItemUnits } from '../hooks/useStoreSettings'
import type { ItemSheet, ItemUnit, UnitRow } from '../types'
import { changedUnits, checkUnits, draftUnits, leftBehind, sameUnit, unitOptions, unitText, withoutDraft, type UnitDraft } from './units'

let counter = 0
const newDraft = (values: Partial<UnitDraft>): UnitDraft => {
  counter += 1
  return { key: `u${counter}`, unit: '', quantity: '', inside: '', smaller: false, ...values }
}

/** Régler les unités d'un article : ce que vaut chaque conditionnement, et lesquels servent à acheter, distribuer, consommer. */
export function ItemUnitsForm({ sheet, units, onDone }: { sheet: ItemSheet; units: UnitRow[]; onDone: () => void }) {
  const save = useSaveItemUnits()
  // Version lue à l'ouverture : après un refus « modifié entre-temps », la relecture ne la remplace pas.
  const [before] = useState(sheet)
  const medical = before.kind === 'MEDICAL'
  const [stockUnit, setStockUnit] = useState(before.unit_label)
  const [drafts, setDrafts] = useState<UnitDraft[]>(() => before.units.map((u) => newDraft({ unit: u.unit, quantity: String(u.units), smaller: u.smaller })))
  const [buy, setBuy] = useState(before.purchase_unit ?? '')
  const [issue, setIssue] = useState(before.issue_unit ?? '')
  const [use, setUse] = useState(before.consumption_unit ?? '')
  const [reason, setReason] = useState('')
  const [asked, setAsked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busy = save.isPending
  const frozen = busy || asked
  const next: ItemUnit[] = drafts.map((d) => ({ unit: d.unit, units: draftUnits(d, drafts) ?? 0, smaller: d.smaller }))
  const changes = changedUnits(before.units, next)
  const same = leftBehind(changes, next.filter((u) => before.units.some((b) => sameUnit(b.unit, u.unit))))
  const unitChanged = stockUnit !== before.unit_label
  const patch = (key: string, values: Partial<UnitDraft>) => setDrafts((all) => all.map((d) => (d.key === key ? { ...d, ...values } : d)))
  // Le conditionnement d'achat d'un produit médical vient de sa fiche, à la pharmacie.
  const fixed = (d: UnitDraft) => medical && !d.smaller && before.purchase_unit !== null && sameUnit(d.unit, before.purchase_unit)
  const larger = drafts.filter((d) => !d.smaller && d.unit)
  const smaller = drafts.filter((d) => d.smaller && d.unit)
  const choices = (list: UnitDraft[]) => list.map((d) => ({ value: d.unit, label: d.unit }))
  // Un choix dont la ligne a été retirée ou renommée revient à l'unité de stock.
  const kept = (value: string, list: UnitDraft[]) => list.find((d) => sameUnit(d.unit, value))?.unit ?? ''

  function submit() {
    if (busy) return
    const problem = checkUnits(drafts, stockUnit) ?? (asked && !reason.trim() ? 'Indiquez pourquoi ces valeurs changent.' : null)
    setError(problem)
    if (problem) return
    if (!asked && (changes.length > 0 || unitChanged)) return setAsked(true)
    save.mutate({
      itemId: before.item_id, unitLabel: stockUnit, purchaseUnit: medical ? (before.purchase_unit ?? '') : kept(buy, larger), issueUnit: kept(issue, larger),
      consumptionUnit: kept(use, smaller), units: next, reason, expectedUpdatedAt: before.updated_at,
    }, { onSuccess: onDone })
  }

  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label="Unités de l’article" className="max-w-4xl space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <fieldset disabled={frozen} className="min-w-0 space-y-4">
        <div>
          <SelectField label="Unité de stock (on compte le stock en…)" className="max-w-md" value={stockUnit} disabled={frozen || before.unit_locked} placeholder={null}
            options={unitOptions(units, stockUnit)} onChange={(e) => setStockUnit(e.target.value)} />
          {before.unit_locked && (
            <p className="mt-1 text-xs text-slate-600">
              {medical ? 'Elle vient de la fiche du produit, à la pharmacie.' : 'Cet article a déjà du stock, des demandes ou une commande en cours comptés dans cette unité : elle ne change plus. Pour compter autrement, créez une autre fiche.'}
            </p>
          )}
        </div>

        <div role="group" aria-labelledby="equivalences" className="space-y-3">
          <h2 id="equivalences" className="font-semibold text-(--mod)">Équivalences de cet article</h2>
          {drafts.length === 0 && <p className="text-sm text-slate-600">Aucune : cet article ne se compte qu’en {stockUnit}.</p>}
          {drafts.map((d, index) => {
            const units_ = draftUnits(d, drafts)
            const name = d.unit || `ligne ${index + 1}`
            const locked = frozen || fixed(d)
            const pick = (
              <SelectField label={d.smaller ? 'Unité plus petite' : 'Un…'} className="w-44" value={d.unit} disabled={locked} placeholder="— choisir —"
                options={unitOptions(units, d.unit).filter((o) => !sameUnit(o.value, stockUnit))} onChange={(e) => patch(d.key, { unit: e.target.value })} />
            )
            const amount = (
              <TextField label={d.smaller ? `1 ${stockUnit} contient` : 'contient'} className="w-36" inputMode="numeric" value={d.quantity} disabled={locked} placeholder="ex. 10"
                onChange={(e) => patch(d.key, { quantity: numberInput(e.target.value) })} />
            )
            return (
              <div key={d.key} role="group" aria-label={`Équivalence ${name}`} className="flex flex-wrap items-end gap-3 border-l-4 border-(--mod) pl-3">
                {d.smaller ? <>{amount}{pick}</> : (
                  <>
                    {pick}{amount}
                    <SelectField label="de" className="w-44" value={d.inside} disabled={locked} placeholder={null}
                      options={[{ value: '', label: stockUnit }, ...drafts.filter((x) => !x.smaller && x.key !== d.key && (x.unit || x.key === d.inside)).map((x) => ({ value: x.key, label: x.unit || '(unité à choisir)' }))]} onChange={(e) => patch(d.key, { inside: e.target.value })} />
                  </>
                )}
                <p className="min-w-40 flex-1 pb-2 text-sm font-medium text-slate-900">{units_ && d.unit ? unitText({ unit: d.unit, units: units_, smaller: d.smaller }, stockUnit) : ''}</p>
                {fixed(d) ? <p className="pb-2 text-xs text-slate-600">réglé sur la fiche du produit</p>
                  : !frozen && <Button variant="outline" aria-label={`Retirer ${name}`} onClick={() => setDrafts((all) => withoutDraft(all, d.key))}>Retirer</Button>}
              </div>
            )
          })}
          {!frozen && drafts.length < 20 && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" icon="plus" onClick={() => setDrafts((all) => [...all, newDraft({})])}>Ajouter un conditionnement</Button>
              <Button variant="outline" icon="plus" onClick={() => setDrafts((all) => [...all, newDraft({ smaller: true })])}>Ajouter une unité plus petite</Button>
            </div>
          )}
          <p className="text-xs text-slate-600">Exemple : 1 boîte contient 100 pièces, puis 1 carton contient 10 boîtes. SIGAP en déduit 1 carton = {formatQty(1000, 'pièce')}. Une unité plus petite sert à la consommation : 1 flacon contient 500 millilitres.</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField label="On l’achète par" value={kept(buy, larger)} disabled={frozen || medical} placeholder={null}
            options={[{ value: '', label: stockUnit }, ...choices(larger)]} onChange={(e) => setBuy(e.target.value)} />
          <SelectField label="On le distribue par" value={kept(issue, larger)} disabled={frozen} placeholder={null}
            options={[{ value: '', label: stockUnit }, ...choices(larger)]} onChange={(e) => setIssue(e.target.value)} />
          <div>
            <SelectField label="On le consomme par" value={kept(use, smaller)} disabled={frozen} placeholder={null}
              options={[{ value: '', label: stockUnit }, ...choices(smaller)]} onChange={(e) => setUse(e.target.value)} />
            <p className="mt-1 text-xs text-slate-600">Pour information : le magasin ne sort jamais moins d’une unité de stock.</p>
          </div>
        </div>
      </fieldset>

      {asked && (
        <div role="group" aria-label="Confirmer le changement" className="space-y-3 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p><strong>Vérifiez avant d’enregistrer.</strong> Ces valeurs serviront aux prochaines entrées, demandes et sorties. Le stock et les mouvements déjà enregistrés ne changent pas.</p>
          <ul className="list-disc pl-5">
            {unitChanged && <li>Unité de stock : {before.unit_label} → <strong>{stockUnit}</strong></li>}
            {changes.map((c) => (
              <li key={c.before.unit}>{unitText(c.before, before.unit_label)} → <strong>{c.after ? unitText(c.after, stockUnit) : 'retirée'}</strong></li>
            ))}
          </ul>
          {same.length > 0 && (
            <p><strong>Ne changent pas : {same.map((u) => unitText(u, stockUnit)).join(', ')}.</strong> Est-ce toujours exact ? Sinon, cliquez sur « Revenir » et corrigez.</p>
          )}
          {unitChanged && <p>Le seuil critique et le stock maximum gardent leur nombre : vérifiez-les ensuite sur la fiche de l’article.</p>}
          <TextField label="Pourquoi ce changement" value={reason} maxLength={300} disabled={busy} placeholder="ex. le fournisseur livre des cartons de 12 boîtes" onChange={(e) => setReason(e.target.value)} />
        </div>
      )}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant={asked ? 'dark' : 'module'} disabled={busy}>{busy ? 'Envoi…' : asked ? 'Confirmer le changement' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={() => (asked ? (setAsked(false), setError(null), save.reset()) : onDone())}>Revenir</Button>}
      </div>
    </form>
  )
}
