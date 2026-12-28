import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { useSaveItem, useSetLevels } from '../hooks/useStore'
import type { StoreItemRow } from '../types'
import { checkItem, checkLevels } from './storeChecks'
import { CATEGORIES } from './storeDisplay'

/** Fiche d'une fourniture. */
export function ItemForm({ item, onDone, onCancel }: { item: StoreItemRow | null; onDone: (saved: StoreItemRow) => void; onCancel: () => void }) {
  const save = useSaveItem()
  // Version lue à l'ouverture : après un refus « modifié entre-temps », la relecture ne la remplace pas.
  const [expectedUpdatedAt] = useState(item?.updated_at ?? null)
  const [v, setV] = useState({
    name: item?.name ?? '', category: item?.category ?? '', unitLabel: item?.unit_label ?? '', purchaseUnit: item?.purchase_unit ?? '',
    storageLocation: item?.storage_location ?? '', notes: item?.notes ?? '', withdrawn: item?.status === 'WITHDRAWN', statusReason: item?.status_reason ?? '',
  })
  const [perPack, setPerPack] = useState(String(item?.units_per_purchase_unit ?? ''))
  const [critical, setCritical] = useState(String(item?.critical_level ?? ''))
  const [maximum, setMaximum] = useState(String(item?.maximum_level ?? ''))
  const [error, setError] = useState<string | null>(null)
  const set = (patch: Partial<typeof v>) => setV((old) => ({ ...old, ...patch }))
  const busy = save.isPending
  const message = error ?? save.error?.message

  return (
    <form noValidate aria-label={item ? 'Modifier la fourniture' : 'Nouvelle fourniture'} className="max-w-4xl space-y-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const problem = checkItem(v, perPack) ?? checkLevels(critical, maximum)
      setError(problem)
      if (problem) return
      save.mutate({
        ...v, id: item?.id ?? null, unitsPerPurchaseUnit: v.purchaseUnit.trim() ? parseWhole(perPack) ?? 1 : 1,
        criticalLevel: parseWhole(critical) ?? 0, maximumLevel: parseWhole(maximum), expectedUpdatedAt,
      }, { onSuccess: onDone })
    }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Nom de l’article" className="sm:col-span-2" value={v.name} maxLength={150} disabled={busy}
          placeholder="ex. Papier A4 80 g" onChange={(e) => set({ name: e.target.value })} />
        <SelectField label="Catégorie" value={v.category} disabled={busy} placeholder="— choisir —"
          options={Object.entries(CATEGORIES).map(([value, label]) => ({ value, label }))} onChange={(e) => set({ category: e.target.value })} />
        <TextField label="On le compte en" value={v.unitLabel} maxLength={30} disabled={busy} placeholder="ex. ramette"
          onChange={(e) => set({ unitLabel: e.target.value })} />
        <TextField label="Emballage d’achat (facult.)" value={v.purchaseUnit} maxLength={30} disabled={busy} placeholder="ex. carton"
          onChange={(e) => set({ purchaseUnit: e.target.value })} />
        <TextField label={`Unités par ${v.purchaseUnit.trim() || 'emballage'}`} inputMode="numeric" value={perPack} disabled={busy || !v.purchaseUnit.trim()}
          placeholder="ex. 5" onChange={(e) => setPerPack(numberInput(e.target.value))} />
        <TextField label="Seuil critique (0 : ne pas surveiller)" inputMode="numeric" value={critical} disabled={busy} onChange={(e) => setCritical(numberInput(e.target.value))} />
        <TextField label="Stock maximum (facult.)" inputMode="numeric" value={maximum} disabled={busy} onChange={(e) => setMaximum(numberInput(e.target.value))} />
        <TextField label="Emplacement (facult.)" value={v.storageLocation} maxLength={100} disabled={busy} placeholder="ex. étagère B2"
          onChange={(e) => set({ storageLocation: e.target.value })} />
        <TextField label="Remarques (facult.)" className="sm:col-span-3" value={v.notes} maxLength={300} disabled={busy} onChange={(e) => set({ notes: e.target.value })} />
      </div>
      {item && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={v.withdrawn} disabled={busy} onChange={(e) => set({ withdrawn: e.target.checked })} />
          Article abandonné : il ne se demande plus et ne sort plus
        </label>
      )}
      {v.withdrawn && <TextField label="Pourquoi l’abandonner" value={v.statusReason} maxLength={300} disabled={busy} onChange={(e) => set({ statusReason: e.target.value })} />}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onCancel}>Revenir</Button>}
      </div>
    </form>
  )
}

/** Produit médical : sa fiche est tenue par le pharmacien, le magasinier règle le seuil et l'emplacement. */
export function LevelsForm({ item, onDone }: { item: StoreItemRow; onDone: () => void }) {
  const save = useSetLevels()
  const [expectedUpdatedAt] = useState(item.updated_at)
  const [critical, setCritical] = useState(String(item.critical_level))
  const [maximum, setMaximum] = useState(String(item.maximum_level ?? ''))
  const [place, setPlace] = useState(item.storage_location ?? '')
  const [error, setError] = useState<string | null>(null)
  const busy = save.isPending
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label="Régler le seuil critique" className="max-w-3xl space-y-3 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const problem = checkLevels(critical, maximum)
      setError(problem)
      if (!problem) {
        save.mutate({ id: item.id, criticalLevel: parseWhole(critical) ?? 0, maximumLevel: parseWhole(maximum), storageLocation: place, expectedUpdatedAt },
          { onSuccess: onDone })
      }
    }}>
      <p className="text-sm">Le nom et l’unité de ce produit viennent de sa fiche à la pharmacie.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Seuil critique (0 : ne pas surveiller)" inputMode="numeric" value={critical} disabled={busy} onChange={(e) => setCritical(numberInput(e.target.value))} />
        <TextField label="Stock maximum (facult.)" inputMode="numeric" value={maximum} disabled={busy} onChange={(e) => setMaximum(numberInput(e.target.value))} />
        <TextField label="Emplacement (facult.)" value={place} maxLength={100} disabled={busy} onChange={(e) => setPlace(e.target.value)} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}
