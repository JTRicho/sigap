import { formatDate } from '@/core/format/dates'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useItemBatches } from '@/modules/pharmacy/hooks/usePharmacy'
import type { useUsedProducts } from '../hooks/useUsedProducts'
import { Notice } from './Parts'

/** Lot de la boîte : demandé seulement si le produit a été remis en plusieurs lots. */
function BatchField({ itemId, value, disabled, onChange }: { itemId: string; value: string; disabled: boolean; onChange: (v: string) => void }) {
  const batches = useItemBatches(itemId)
  if (batches.isError) return <p role="alert" className="text-sm text-red-800">{batches.error.message}</p>
  if (!batches.data || batches.data.length < 2) return null
  return (
    <SelectField label="Lot utilisé" value={value} disabled={disabled} placeholder="— voir le numéro sur la boîte —"
      options={batches.data.map((b) => ({ value: b.batch_id, label: `${b.batch_number} (périme le ${formatDate(b.expiry_date)}, reste ${b.remaining})` }))}
      onChange={(e) => onChange(e.target.value)} />
  )
}

/** Champs « produit utilisé ». */
export function UsedProductsFields({ used, disabled }: { used: ReturnType<typeof useUsedProducts>; disabled: boolean }) {
  const { drug, lines, options, units, canDeduct, error, patch, remove, add } = used.view
  if (!drug && !canDeduct) return null
  return (
    <div className="space-y-2">
      {error && <Notice tone="error">Produits remis illisibles : {error.message}</Notice>}
      {lines.map((l, i) => (
        <div key={l.key} className="grid items-end gap-2 sm:grid-cols-[1fr_7rem]">
          <SelectField label={i === 0 ? 'Produit utilisé' : `Autre produit utilisé (${i + 1})`} value={l.choice} disabled={disabled || used.loading}
            placeholder={used.loading ? 'Chargement…' : '— choisir —'} options={options} onChange={(e) => patch(l.key, { choice: e.target.value, batchId: '' })} />
          {l.choice.startsWith('item:') && (
            <TextField label={`Quantité${units.get(l.choice) ? ` (${units.get(l.choice)})` : ''}`} inputMode="numeric" disabled={disabled} value={l.quantity} onChange={(e) => patch(l.key, { quantity: e.target.value })} />
          )}
          {l.choice.startsWith('item:') && (
            <BatchField itemId={l.choice.slice(5)} value={l.batchId} disabled={disabled} onChange={(batchId) => patch(l.key, { batchId })} />
          )}
          {(i > 0 || !drug) && (
            <button type="button" className="justify-self-start text-sm underline" disabled={disabled} onClick={() => remove(l.key)}>
              Retirer ce produit
            </button>
          )}
        </div>
      ))}
      {lines.length < 10 && (lines.length === 0 || /^(item|link):/.test(lines[lines.length - 1].choice)) && (
        <button type="button" className="text-sm underline" disabled={disabled} onClick={add}>
          {drug ? 'Ajouter un produit (solvant, 2e boîte…)' : 'Ajouter un produit utilisé (compresses, seringue…)'}
        </button>
      )}
    </div>
  )
}
