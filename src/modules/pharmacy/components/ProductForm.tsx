import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { useUnits } from '@/modules/store/hooks/useStoreSettings'
import { useSaveProduct } from '../hooks/usePharmacy'
import type { ProductCategory, ProductInput, ProductRow, ProductStatus } from '../types'
import { CATEGORY_LABELS, formatQty, PRODUCT_STATUS_LABELS } from './pharmacyDisplay'
import { checkProduct } from './pharmacyChecks'
import { ServiceError } from '@/core/data/serviceError'

const CATEGORIES = Object.keys(CATEGORY_LABELS) as ProductCategory[]
const STATUSES = Object.keys(PRODUCT_STATUS_LABELS) as ProductStatus[]

function initial(p: ProductRow | null, draft?: Partial<ProductInput>): ProductInput {
  return {
    id: p?.id ?? null,
    code: p?.code ?? '',
    name: p?.name ?? '',
    category: (p?.category as ProductCategory | undefined) ?? 'MEDICATION',
    dispensingUnit: p?.dispensing_unit ?? '',
    form: p?.form ?? '',
    strength: p?.strength ?? '',
    inn: p?.inn ?? '',
    brandName: p?.brand_name ?? '',
    medicationId: p?.medication_id ?? null,
    requiresPrescription: p?.requires_prescription ?? false,
    storageConditions: p?.storage_conditions ?? '',
    purchaseUnit: p?.purchase_unit ?? '',
    unitsPerPurchaseUnit: p?.units_per_purchase_unit ?? 1,
    minimumStock: p?.minimum_stock ?? 0,
    maximumStock: p?.maximum_stock ?? null,
    status: (p?.status as ProductStatus | undefined) ?? 'ACTIVE',
    statusReason: p?.status_reason ?? '',
    changeReason: '',
    expectedUpdatedAt: p?.updated_at ?? null,
    nationalProductId: p?.national_product_id ?? null,
    ...draft,
  }
}

/** Nombre entier saisi (vide → null). */
function intOrNull(text: string): number | null {
  const t = text.replace(/\s/g, '')
  return t === '' ? null : Number(t)
}

/**
 * Fiche produit (création ou modification). Un produit qui a déjà du stock garde sa catégorie,
 * sa forme, son dosage et son unité : la base le refuse, on ne les propose donc pas.
 */
export function ProductForm({ product, draft, locked, onCancel, onSaved }: {
  product: ProductRow | null
  /** Valeurs proposées pour un nouveau produit (répertoire national) ; une valeur absente reste à saisir. */
  draft?: Partial<ProductInput>
  /** Le produit a déjà des lots. */
  locked: boolean
  onCancel: () => void
  onSaved: (product: ProductRow) => void
}) {
  const save = useSaveProduct()
  // Suggestions : la liste d'unités commune avec le magasin. Une unité nouvelle s'y ajoute à l'enregistrement.
  const units = useUnits()
  const [v, setV] = useState<ProductInput>(() => initial(product, draft))
  const [minText, setMinText] = useState(String(v.minimumStock))
  const [maxText, setMaxText] = useState(v.maximumStock == null ? '' : String(v.maximumStock))
  const [packText, setPackText] = useState(draft && draft.unitsPerPurchaseUnit === undefined ? '' : String(v.unitsPerPurchaseUnit))
  const [error, setError] = useState<string | null>(null)
  const busy = save.isPending
  const pack = (unit: string, count: number) => (unit.trim() ? `1 ${unit.trim()} = ${formatQty(count, v.dispensingUnit)}` : 'aucun conditionnement')
  const [oldPack] = useState(product?.purchase_unit ? { unit: product.purchase_unit, count: product.units_per_purchase_unit } : null)
  const packChanged = oldPack !== null && (fold(v.purchaseUnit.trim()) !== fold(oldPack.unit) || (intOrNull(packText) ?? 1) !== oldPack.count)
  const known = (name: string) => !name.trim() || !units.data?.length || units.data.some((u) => fold(u.name) === fold(name.trim()))
  const newUnits = [...new Set([v.dispensingUnit, v.purchaseUnit])].filter((name) => !known(name))
  const set = <K extends keyof ProductInput>(key: K, value: ProductInput[K]) => setV((old) => ({ ...old, [key]: value }))

  return (
    <form noValidate aria-label={product ? `Fiche du produit ${product.name}` : 'Nouveau produit'} className="max-w-3xl space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        const input: ProductInput = {
          ...v,
          code: v.code.trim().toUpperCase(),
          minimumStock: intOrNull(minText) ?? 0,
          maximumStock: intOrNull(maxText),
          unitsPerPurchaseUnit: intOrNull(packText) ?? 1,
        }
        // Fiche proposée dont la boîte n'a pas été comprise : jamais « 1 » sans que le pharmacien l'ait dit.
        const problem = checkProduct(input)
          ?? (packChanged && !v.changeReason.trim() ? 'Indiquez pourquoi le conditionnement d’achat change.' : null)
          ?? (draft && packText.trim() === '' ? 'Indiquez le nombre d’unités par conditionnement d’achat (1 si le produit s’achète à l’unité).' : null)
        setError(problem)
        if (!problem) save.mutateAsync(input).then(onSaved, () => undefined)
      }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Code" value={v.code} maxLength={30} disabled={busy} placeholder="ex. PARA-500"
          onChange={(e) => set('code', e.target.value.toUpperCase())} />
        <TextField label="Désignation" className="sm:col-span-2" value={v.name} maxLength={150} disabled={busy}
          placeholder="ex. Paracétamol 500 mg comprimé" onChange={(e) => set('name', e.target.value)} />
        <SelectField label="Catégorie" value={v.category} disabled={busy || locked} placeholder="— choisir —"
          options={CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] }))}
          onChange={(e) => set('category', (e.target.value || 'OTHER') as ProductCategory)} />
        <TextField label="DCI (nom générique)" value={v.inn} maxLength={150} disabled={busy} placeholder="ex. paracétamol"
          onChange={(e) => set('inn', e.target.value)} />
        <TextField label="Nom commercial" value={v.brandName} maxLength={100} disabled={busy}
          onChange={(e) => set('brandName', e.target.value)} />
        <TextField label="Forme" value={v.form} maxLength={50} disabled={busy || locked} placeholder="ex. comprimé, injectable"
          onChange={(e) => set('form', e.target.value)} />
        <TextField label="Dosage" value={v.strength} maxLength={50} disabled={busy || locked} placeholder="ex. 500 mg"
          onChange={(e) => set('strength', e.target.value)} />
        <TextField label="Unité de délivrance" list="unites-connues" value={v.dispensingUnit} maxLength={30} disabled={busy || locked}
          placeholder="ex. comprimé, ampoule, flacon" onChange={(e) => set('dispensingUnit', e.target.value)} />
        <TextField label="Conditionnement d’achat" list="unites-connues" value={v.purchaseUnit} maxLength={30} disabled={busy}
          placeholder="ex. boîte" onChange={(e) => set('purchaseUnit', e.target.value)} />
        <TextField label="Unités par conditionnement" inputMode="numeric" value={packText} disabled={busy}
          onChange={(e) => setPackText(e.target.value.replace(/[^0-9]/g, ''))} />
        <TextField label="Conservation" value={v.storageConditions} maxLength={200} disabled={busy}
          placeholder="ex. entre 2 et 8 °C" onChange={(e) => set('storageConditions', e.target.value)} />
        <TextField label="Stock minimum (alerte)" inputMode="numeric" value={minText} disabled={busy}
          onChange={(e) => setMinText(e.target.value.replace(/[^0-9]/g, ''))} />
        <TextField label="Stock maximum (facultatif)" inputMode="numeric" value={maxText} disabled={busy}
          onChange={(e) => setMaxText(e.target.value.replace(/[^0-9]/g, ''))} />
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={v.requiresPrescription} disabled={busy}
            onChange={(e) => set('requiresPrescription', e.target.checked)} />
          Délivré seulement sur prescription
        </label>
      </div>
      <datalist id="unites-connues">{(units.data ?? []).filter((u) => u.is_active).map((u) => <option key={u.id} value={u.name} />)}</datalist>
      {newUnits.length > 0 && (
        <p className="text-sm text-amber-900">{newUnits.map((n) => `« ${n.trim()} »`).join(' et ')} : pas encore dans la liste des unités. Vérifiez l’orthographe ; en enregistrant, vous l’y ajoutez.</p>
      )}
      {packChanged && oldPack && (
        <div role="group" aria-label="Changement de conditionnement" className="space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p>{pack(oldPack.unit, oldPack.count)} → <strong>{pack(v.purchaseUnit, intOrNull(packText) ?? 1)}</strong>. Cela vaut pour les prochains achats et les prochaines entrées ; le stock déjà compté ne change pas. Les autres conditionnements du produit ne suivent pas : vérifiez-les ensuite dans « Classement et unités ».</p>
          <TextField label="Pourquoi ce changement" value={v.changeReason} maxLength={300} disabled={busy} placeholder="ex. le fournisseur livre des boîtes de 50" onChange={(e) => set('changeReason', e.target.value)} />
        </div>
      )}
      {locked && (
        <p className="text-xs text-slate-600">
          Ce produit a déjà du stock : sa catégorie, sa forme, son dosage et son unité ne changent plus. Pour un autre conditionnement, créez un autre produit.
        </p>
      )}
      {product && (
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField label="État du produit" value={v.status} disabled={busy} placeholder="— choisir —"
            options={STATUSES.map((s) => ({ value: s, label: PRODUCT_STATUS_LABELS[s] }))}
            onChange={(e) => set('status', (e.target.value || 'ACTIVE') as ProductStatus)} />
          {v.status !== 'ACTIVE' && (
            <TextField label="Motif de la suspension ou du retrait" className="sm:col-span-2" value={v.statusReason}
              maxLength={300} disabled={busy} onChange={(e) => set('statusReason', e.target.value)} />
          )}
          {v.status !== 'ACTIVE' && (
            <p className="text-xs text-slate-600 sm:col-span-3">
              Un produit suspendu ou retiré ne sort plus vers les services. Son stock reste visible ; un produit retiré peut sortir par « rappel ou retrait ».
            </p>
          )}
        </div>
      )}
      {(error ?? save.error?.message) && (
        <p role="alert" className="text-sm text-red-800">
          {error ?? save.error?.message}
          {!error && save.error instanceof ServiceError && save.error.code === '40001' && ' Cliquez sur « Annuler » puis rouvrez la fiche pour voir la version à jour (votre saisie sera perdue).'}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onCancel}>Annuler</Button>}
      </div>
    </form>
  )
}
