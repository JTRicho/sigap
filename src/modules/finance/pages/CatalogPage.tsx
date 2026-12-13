import { useState, type FormEvent } from 'react'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa, parseAmount } from '@/modules/cash/components/money'
import type { CatalogItem } from '@/modules/cash/types'
import { FinanceTabs } from '../components/FinanceTabs'
import { useFullCatalog, useSaveCatalogItem } from '../hooks/useFinance'
import { CATALOG_CATEGORIES, categoryLabel } from '../types'

/** Taux de taxe saisi : « 0 », « 18 » ou « 18,5 ». */
function parseRate(text: string): number | null {
  const cleaned = text.trim().replace(',', '.')
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(cleaned)) return null
  const value = Number(cleaned)
  return value <= 100 ? value : null
}

function CatalogForm({ item, onDone, onCancel }: { item: CatalogItem | null; onDone: (text: string) => void; onCancel: () => void }) {
  const save = useSaveCatalogItem()
  const [code, setCode] = useState(item?.code ?? '')
  const [name, setName] = useState(item?.name ?? '')
  const [category, setCategory] = useState(item?.category ?? 'CONSULTATION')
  const [priceText, setPriceText] = useState(item ? String(item.unit_price) : '')
  const [rateText, setRateText] = useState(item ? String(item.tax_rate).replace('.', ',') : '0')
  const [isActive, setIsActive] = useState(item?.is_active ?? true)
  const [localError, setLocalError] = useState<string | null>(null)

  function submit(e: FormEvent) {
    e.preventDefault()
    const unitPrice = parseAmount(priceText)
    const taxRate = parseRate(rateText)
    if (!code.trim()) return setLocalError('Indiquez le code de l’acte (ex. CONS-GEN).')
    if (!name.trim()) return setLocalError('Indiquez le libellé de l’acte.')
    if (unitPrice === null) return setLocalError('Indiquez le prix en FCFA (chiffres seulement).')
    if (taxRate === null) return setLocalError('Indiquez le taux de taxe en % (0 s’il n’y en a pas).')
    setLocalError(null)
    save
      .mutateAsync({
        id: item?.id,
        code,
        name,
        category,
        unitPrice,
        taxRate,
        isActive,
        expectedUpdatedAt: item?.updated_at,
      })
      .then((saved) => onDone(item ? `« ${saved.name} » enregistré.` : `« ${saved.name} » ajouté au catalogue.`))
      .catch(() => undefined)
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-sm border border-slate-200 p-4" noValidate>
      <h2 className="font-semibold text-(--mod)">{item ? `Modifier « ${item.name} »` : 'Nouvel acte'}</h2>
      <div className="grid gap-3 md:grid-cols-[10rem_1fr_14rem]">
        <TextField label="Code" value={code} maxLength={30} autoComplete="off" onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <TextField label="Libellé" value={name} maxLength={150} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        <SelectField label="Catégorie" value={category} onChange={(e) => setCategory(e.target.value)} options={CATALOG_CATEGORIES} placeholder="— choisir —" />
      </div>
      <div className="grid gap-3 md:grid-cols-[12rem_8rem_auto] md:items-end">
        <TextField label="Prix (FCFA)" inputMode="numeric" autoComplete="off" value={priceText} onChange={(e) => setPriceText(e.target.value)} />
        <TextField label="Taxe (%)" inputMode="decimal" autoComplete="off" value={rateText} onChange={(e) => setRateText(e.target.value)} />
        <label className="flex min-h-9 items-center gap-2 text-sm text-slate-800">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="size-4 accent-(--mod)" />
          Proposé à la caisse
        </label>
      </div>
      {item && <p className="text-xs text-slate-600">Le nouveau prix s’applique aux prochaines factures. Les factures déjà émises gardent leur prix.</p>}
      {(localError ?? save.error?.message) && (
        <p role="alert" className="text-sm text-red-800">{localError ?? save.error?.message}</p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer</Button>
        <Button variant="outline" onClick={onCancel}>Annuler</Button>
      </div>
    </form>
  )
}

/** Catalogue des prix : le directeur financier ajoute, modifie ou retire des actes. */
export function CatalogPage() {
  const { data, isPending, isError, error } = useFullCatalog()
  // null : pas de formulaire ; 'new' : nouvel acte ; sinon l'acte modifié.
  const [editing, setEditing] = useState<CatalogItem | 'new' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // L'acte modifié est relu dans la liste à jour (après un refus 40001, on repart de la bonne version).
  const current = editing && editing !== 'new' ? (data?.find((c) => c.id === editing.id) ?? editing) : null

  return (
    <ModulePage color="finance" title="Finances" icon="shield-check" actions={<FinanceTabs />}>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <p className="text-slate-700">Prix des actes proposés à la caisse, en FCFA.</p>
          {editing === null && (
            <Button variant="module" className="ml-auto" onClick={() => { setNotice(null); setEditing('new') }}>Ajouter un acte</Button>
          )}
        </div>
        {notice && <p role="status" className="rounded-sm border border-sky-200 bg-sky-50 p-2 text-sm text-sky-900">{notice}</p>}
        {editing !== null && (
          <CatalogForm
            key={editing === 'new' ? 'new' : `${current?.id}-${current?.updated_at}`}
            item={editing === 'new' ? null : current}
            onCancel={() => setEditing(null)}
            onDone={(text) => { setEditing(null); setNotice(text) }}
          />
        )}
        {isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : isError ? (
          <p role="alert" className="text-red-800">{error.message}</p>
        ) : data.length === 0 ? (
          <p className="text-slate-600">Le catalogue est vide.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Code</th>
                <th className="py-1.5 pr-3 font-medium">Libellé</th>
                <th className="py-1.5 pr-3 font-medium">Catégorie</th>
                <th className="py-1.5 pr-3 text-right font-medium">Prix</th>
                <th className="py-1.5 pr-3 text-right font-medium">Taxe</th>
                <th className="py-1.5 pr-3 font-medium">État</th>
                <th className="py-1.5 font-medium"><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((c) => (
                <tr key={c.id} className={c.is_active ? '' : 'text-slate-500'}>
                  <td className="py-1.5 pr-3 font-mono">{c.code}</td>
                  <td className="py-1.5 pr-3">{c.name}</td>
                  <td className="py-1.5 pr-3">{categoryLabel(c.category)}</td>
                  <td className="py-1.5 pr-3 text-right font-mono">{formatFcfa(c.unit_price)}</td>
                  <td className="py-1.5 pr-3 text-right">{String(c.tax_rate).replace('.', ',')} %</td>
                  <td className="py-1.5 pr-3">{c.is_active ? 'proposé' : 'retiré'}</td>
                  <td className="py-1.5 text-right">
                    <Button variant="outline" onClick={() => { setNotice(null); setEditing(c) }} aria-label={`Modifier ${c.name}`}>
                      Modifier
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </ModulePage>
  )
}
