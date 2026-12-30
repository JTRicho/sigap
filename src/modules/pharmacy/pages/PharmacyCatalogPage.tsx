import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { Badge } from '../components/Parts'
import { PharmacyNav } from '../components/PharmacyNav'
import { ProductForm } from '../components/ProductForm'
import { CATEGORY_LABELS, formatQty, PRODUCT_STATUS_LABELS } from '../components/pharmacyDisplay'
import { useExpiryAlertDays, useProducts, useSetExpiryAlertDays } from '../hooks/usePharmacy'

function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Délai d'alerte avant péremption : lu par tous, réglé par le pharmacien. */
function ExpirySetting({ canEdit }: { canEdit: boolean }) {
  const days = useExpiryAlertDays()
  const save = useSetExpiryAlertDays()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (days.isPending) return null
  if (days.isError) return <p role="alert" className="text-sm text-red-800">{days.error.message}</p>
  if (!editing) {
    return (
      <p className="text-sm text-slate-700">
        Alerte « péremption proche » : <strong>{days.data} jours</strong> avant la date de péremption.{' '}
        {canEdit && <button type="button" className="underline" onClick={() => { save.reset(); setError(null); setText(String(days.data)); setEditing(true) }}>Modifier</button>}
      </p>
    )
  }
  return (
    <form noValidate aria-label="Délai d’alerte de péremption" className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault()
      const n = Number(text)
      if (!Number.isInteger(n) || n < 1 || n > 730) return setError('Entre 1 et 730 jours.')
      setError(null)
      save.mutateAsync(n).then(() => setEditing(false), () => undefined)
    }}>
      <TextField label="Alerter combien de jours avant la péremption ?" inputMode="numeric" value={text} disabled={save.isPending}
        className="w-72" onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ''))} />
      <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer</Button>
      {!save.isPending && <Button variant="outline" onClick={() => setEditing(false)}>Annuler</Button>}
      {(error ?? save.error?.message) && <p role="alert" className="w-full text-sm text-red-800">{error ?? save.error?.message}</p>}
    </form>
  )
}

/** Catalogue des produits de la pharmacie (tous les états), création par le pharmacien. */
export function PharmacyCatalogPage() {
  const products = useProducts()
  const canEdit = useCan('pharmacy.manage_catalog')
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const [search, setSearch] = useState('')
  const q = fold(search.trim())
  const shown = (products.data ?? []).filter((p) => !q || fold(`${p.code} ${p.name} ${p.inn ?? ''} ${p.brand_name ?? ''}`).includes(q))

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : produits">
      <PharmacyNav />
      <div className="space-y-4">
        <ExpirySetting canEdit={canEdit} />
        {canEdit && (creating ? (
          <section aria-labelledby="new-product">
            <h2 id="new-product" className="mb-2 font-semibold text-(--mod)">Nouveau produit</h2>
            <ProductForm product={null} locked={false} onCancel={() => setCreating(false)}
              onSaved={(p) => navigate(`/pharmacie/produits/${p.id}`)} />
          </section>
        ) : (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Button variant="module" icon="plus" onClick={() => setCreating(true)}>Nouveau produit</Button>
            <Link className="text-sm text-(--mod) underline" to="/magasin/parametres/categories">Catégories et sous-catégories</Link>
            <Link className="text-sm text-(--mod) underline" to="/magasin/parametres/unites">Liste des unités</Link>
            <Link className="text-sm text-(--mod) underline" to="/magasin/parametres/historique">Historique de ces réglages</Link>
          </div>
        ))}
        <div className="max-w-md">
          <label htmlFor="catalog-search" className="mb-1 block text-sm font-semibold text-(--mod)">Rechercher un produit</label>
          <input id="catalog-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="nom, code, DCI ou nom commercial"
            className="w-full rounded-sm border border-slate-300 px-3 py-2 outline-none focus:border-(--mod) focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)]" />
        </div>
        {products.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : products.isError ? (
          <p role="alert" className="text-red-800">{products.error.message}</p>
        ) : shown.length === 0 ? (
          <p className="text-slate-600">{q ? 'Aucun produit ne correspond.' : 'Aucun produit pour l’instant.'}</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="py-1 pr-3 font-medium">Produit</th>
                <th className="py-1 pr-3 font-medium">Catégorie</th>
                <th className="py-1 pr-3 font-medium">Unité</th>
                <th className="py-1 pr-3 font-medium">Conditionnement d’achat</th>
                <th className="py-1 pr-3 text-right font-medium">Minimum</th>
                <th className="py-1 font-medium">État</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((p) => (
                <tr key={p.id} className="align-top">
                  <td className="py-1.5 pr-3">
                    <Link to={`/pharmacie/produits/${p.id}`} className="font-medium text-(--mod) underline">{p.name}</Link>
                    <div className="text-xs text-slate-600">{[p.code, p.inn, p.form, p.strength].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className="py-1.5 pr-3">{CATEGORY_LABELS[p.category] ?? p.category}</td>
                  <td className="py-1.5 pr-3">{p.dispensing_unit}</td>
                  <td className="py-1.5 pr-3">{p.units_per_purchase_unit > 1
                    ? `${p.purchase_unit ?? ''} (${formatQty(p.units_per_purchase_unit, p.dispensing_unit)})` : '—'}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{p.minimum_stock}</td>
                  <td className="py-1.5">
                    {p.status === 'ACTIVE' ? PRODUCT_STATUS_LABELS.ACTIVE
                      : <Badge tone={p.status === 'WITHDRAWN' ? 'red' : 'amber'}>{PRODUCT_STATUS_LABELS[p.status] ?? p.status}</Badge>}
                    {p.status_reason && p.status !== 'ACTIVE' && <div className="text-xs text-slate-600">{p.status_reason}</div>}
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
