import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { CATEGORY_LABELS } from '@/modules/pharmacy/components/pharmacyDisplay'
import { FinanceTabs } from '../components/FinanceTabs'
import { useSetSupplyPrice, useSupplyPrices } from '../hooks/useSuppliesPrices'
import type { SupplyPrice } from '../services/suppliesPricesService'

/** Montant saisi en FCFA : entier de 0 à 100 000 000, ou null si invalide. */
function parseAmount(text: string): number | null {
  const clean = text.replace(/[\s\u202f]/g, '')
  if (!/^\d{1,9}$/.test(clean)) return null
  const n = Number(clean)
  return n <= 100_000_000 ? n : null
}

function PriceRow({ row }: { row: SupplyPrice }) {
  const save = useSetSupplyPrice()
  const [unit, setUnit] = useState(row.unit_price?.toString() ?? '')
  const [insured, setInsured] = useState(row.insured_price?.toString() ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  // Version du prix au moment où la saisie a commencé : un changement entre-temps est signalé.
  const [expected] = useState(row.price_updated_at)
  const changed = unit !== (row.unit_price?.toString() ?? '') || insured !== (row.insured_price?.toString() ?? '')
  const unitLabel = row.dispensing_unit ? ` (par ${row.dispensing_unit})` : ''
  return (
    <tr className="align-top">
      <td className="py-2 pr-3">
        <span className="font-medium text-slate-900">{row.name}</span>
        <span className="block font-mono text-xs text-slate-600">{row.code} · {CATEGORY_LABELS[row.category] ?? row.category}</span>
        {row.status !== 'ACTIVE' && <span className="block text-xs text-amber-900">Produit suspendu ou retiré</span>}
      </td>
      <td className="py-2 pr-3" colSpan={3}>
        <form noValidate className="grid items-end gap-2 sm:grid-cols-[9rem_9rem_auto]" aria-label={`Prix : ${row.name}`}
          onSubmit={(e) => {
            e.preventDefault()
            const u = parseAmount(unit)
            const i = insured.trim() === '' ? null : parseAmount(insured)
            if (u === null) return setError('Prix non assuré : un montant entier en FCFA.')
            if (insured.trim() !== '' && i === null) return setError('Prix assuré : un montant entier en FCFA, ou laissez vide.')
            setError(null)
            save.mutate({ productId: row.product_id, unitPrice: u, insuredPrice: i, expectedUpdatedAt: expected },
              { onSuccess: () => setSaved(true) })
          }}>
          <TextField label={`Non assuré${unitLabel}`} inputMode="numeric" value={unit} disabled={save.isPending}
            onChange={(e) => { setUnit(e.target.value); setSaved(false); save.reset() }} />
          <TextField label="Assuré (vide = même prix)" inputMode="numeric" value={insured} disabled={save.isPending}
            onChange={(e) => { setInsured(e.target.value); setSaved(false); save.reset() }} />
          <div className="pb-1">
            {changed && <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer</Button>}
            {!changed && row.unit_price === null && <span className="text-sm text-slate-600">Pas de prix : non facturé</span>}
            {!changed && row.unit_price !== null && !saved && (
              <span className="text-sm text-slate-700">{formatFcfa(row.unit_price)}{row.insured_price !== row.unit_price ? ` · assuré ${formatFcfa(row.insured_price ?? 0)}` : ''}</span>
            )}
            {saved && !changed && <span role="status" className="text-sm text-green-800">Prix enregistré</span>}
          </div>
        </form>
        {(error ?? save.error?.message) && <p role="alert" className="mt-1 text-sm text-red-800">{error ?? save.error?.message}</p>}
      </td>
    </tr>
  )
}

/**
 * Prix des articles de soins (registre n°102) : tout article remis pour un patient est facturé au
 * prix fixé ici par les Finances. Un produit sans prix n'est pas facturé.
 */
export function SuppliesPricesPage() {
  const prices = useSupplyPrices()
  const [search, setSearch] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const all = prices.data ?? []
  const q = search.trim().toLowerCase()
  const shown = all.filter((p) => (!onlyMissing || p.unit_price === null)
    && (q === '' || p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)))
  const missing = all.filter((p) => p.unit_price === null && p.status === 'ACTIVE').length
  return (
    <ModulePage color="finance" title="Finances" icon="shield-check" actions={<FinanceTabs />}>
      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-(--mod)">Prix des articles de soins</h2>
          <p className="text-sm text-slate-700">
            Chaque article remis par la pharmacie pour un patient est facturé à ce prix, en plus de l’acte (y compris pour un accouchement ou une intervention).
            Un produit sans prix n’est pas facturé.
          </p>
          {missing > 0 && <p className="mt-1 text-sm font-medium text-amber-900">{missing} produit{missing > 1 ? 's' : ''} actif{missing > 1 ? 's' : ''} sans prix.</p>}
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <TextField label="Chercher un produit" className="w-72" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="flex min-h-10 items-center gap-2 text-sm text-slate-800">
            <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> Seulement les produits sans prix
          </label>
        </div>
        {prices.isPending ? <p className="text-slate-600">Chargement…</p>
          : prices.isError ? <p role="alert" className="text-red-800">{prices.error.message}</p>
            : shown.length === 0 ? <p className="text-slate-600">Aucun produit.</p> : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">Produit</th>
                    <th className="py-1.5 pr-3 font-medium" colSpan={3}>Prix au patient (FCFA)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((p) => <PriceRow key={`${p.product_id}-${p.price_updated_at ?? ''}`} row={p} />)}
                </tbody>
              </table>
            )}
      </div>
    </ModulePage>
  )
}
