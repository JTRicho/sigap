import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { formatFcfa } from '@/modules/cash/components/money'
import { Badge } from '../components/Parts'
import { PharmacyNav } from '../components/PharmacyNav'
import { SupplierApprovalsNotice } from '../components/SupplierApprovalsNotice'
import { CATEGORY_LABELS, formatQty, PRODUCT_STATUS_LABELS } from '../components/pharmacyDisplay'
import { useStock } from '../hooks/usePharmacy'
import type { StockRow } from '../types'

type Filter = 'all' | 'out' | 'below' | 'expiring' | 'expired' | 'blocked'

const FILTERS: { key: Filter; label: string; test: (r: StockRow) => boolean }[] = [
  { key: 'all', label: 'Tous les produits', test: () => true },
  { key: 'out', label: 'En rupture', test: (r) => r.out_of_stock },
  { key: 'below', label: 'Sous le minimum', test: (r) => r.below_minimum },
  { key: 'expiring', label: 'Péremption proche', test: (r) => r.expiring_soon },
  { key: 'expired', label: 'Lots périmés à sortir', test: (r) => r.has_expired_stock },
  { key: 'blocked', label: 'Lots bloqués', test: (r) => r.quantity_blocked > 0 },
]

/** Recherche sans accents ni majuscules. */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function Alerts({ r }: { r: StockRow }) {
  return (
    <div className="flex flex-wrap gap-1">
      {r.out_of_stock && <Badge tone="red">Rupture</Badge>}
      {!r.out_of_stock && r.below_minimum && <Badge tone="amber">Sous le minimum</Badge>}
      {r.above_maximum && <Badge tone="slate">Au-dessus du maximum</Badge>}
      {r.expiring_soon && <Badge tone="amber">Péremption proche</Badge>}
      {r.has_expired_stock && <Badge tone="red">Lot périmé</Badge>}
      {r.has_quarantine && <Badge tone="amber">Quarantaine</Badge>}
      {r.has_recalled && <Badge tone="red">Lot rappelé</Badge>}
      {r.status !== 'ACTIVE' && <Badge tone="slate">{`Produit ${PRODUCT_STATUS_LABELS[r.status]?.toLowerCase() ?? r.status}`}</Badge>}
    </div>
  )
}

/** Accueil du pharmacien : l'état du stock de l'établissement, produit par produit, avec les alertes. */
export function PharmacyStockPage() {
  const { user } = useAuth()
  const stock = useStock(user?.facilityId ?? '')
  // Un compteur du tableau de bord ouvre son filtre (`?filtre=`).
  const [params] = useSearchParams()
  const [filter, setFilter] = useState<Filter>(FILTERS.find((f) => f.key === params.get('filtre'))?.key ?? 'all')
  const [search, setSearch] = useState('')
  const rows = useMemo(() => stock.data ?? [], [stock.data])
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.key, rows.filter(f.test).length])), [rows])
  const shown = useMemo(() => {
    const test = FILTERS.find((f) => f.key === filter)?.test ?? (() => true)
    const q = fold(search.trim())
    return rows.filter((r) => test(r) && (!q || fold(`${r.code} ${r.name} ${r.inn ?? ''}`).includes(q)))
  }, [rows, filter, search])
  // Un produit suspendu ou retiré ne sort plus : son stock n'est pas « utilisable ».
  const totalValue = rows.reduce((sum, r) => sum + (r.status === 'ACTIVE' ? r.stock_value : 0), 0)

  return (
    <ModulePage color="pharmacy" title={`Pharmacie : état du stock${user?.facilityName ? ` — ${user.facilityName}` : ''}`} icon="pill"
      footer={stock.data && (
        <p className="text-sm text-slate-700">
          Valeur du stock utilisable au coût d’achat : <strong>{formatFcfa(totalValue)}</strong>
          <span className="ml-2 text-slate-500">(hors lots bloqués et périmés)</span>
        </p>
      )}>
      <PharmacyNav />
      <SupplierApprovalsNotice withLink />
      <div className="space-y-4">
        <div role="group" aria-label="Filtrer les produits" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}
              className={`rounded-sm border px-3 py-1.5 text-sm ${filter === f.key
                ? 'border-(--mod) bg-(--mod) text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>
              {f.label}{stock.data ? ` (${counts[f.key]})` : ''}
            </button>
          ))}
        </div>
        <div className="max-w-md">
          <label htmlFor="pharmacy-search" className="mb-1 block text-sm font-semibold text-(--mod)">Rechercher un produit</label>
          <input id="pharmacy-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="nom, code ou DCI (ex. paracétamol)"
            className="w-full rounded-sm border border-slate-300 px-3 py-2 outline-none focus:border-(--mod) focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)]" />
        </div>
        {stock.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : stock.isError ? (
          <p role="alert" className="text-red-800">{stock.error.message}</p>
        ) : shown.length === 0 ? (
          <p className="text-slate-600">{rows.length === 0 ? 'Aucun produit au catalogue pour l’instant.' : 'Aucun produit ne correspond.'}</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="py-1 pr-3 font-medium">Produit</th>
                <th className="py-1 pr-3 font-medium">Catégorie</th>
                <th className="py-1 pr-3 text-right font-medium">Utilisable</th>
                <th className="py-1 pr-3 text-right font-medium">Bloqué</th>
                <th className="py-1 pr-3 text-right font-medium">Périmé</th>
                <th className="py-1 pr-3 font-medium">Prochaine péremption</th>
                <th className="py-1 pr-3 font-medium">Alertes</th>
                <th className="py-1 text-right font-medium">Valeur</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((r) => (
                <tr key={r.product_id} className="align-top">
                  <td className="py-1.5 pr-3">
                    <Link to={`/pharmacie/produits/${r.product_id}`} className="font-medium text-(--mod) underline">{r.name}</Link>
                    <div className="text-xs text-slate-600">
                      {[r.code, r.inn, r.form, r.strength].filter(Boolean).join(' · ')}
                      {r.minimum_stock > 0 && ` · minimum ${formatQty(r.minimum_stock, r.dispensing_unit)}`}
                    </div>
                  </td>
                  <td className="py-1.5 pr-3">{CATEGORY_LABELS[r.category] ?? r.category}</td>
                  <td className="py-1.5 pr-3 text-right font-medium whitespace-nowrap tabular-nums">
                    {r.status === 'ACTIVE' ? formatQty(r.quantity_available, r.dispensing_unit) : (
                      <>—<div className="text-xs font-normal text-slate-600">{`${formatQty(r.quantity_available, r.dispensing_unit)} ne sortent plus`}</div></>
                    )}
                  </td>
                  <td className="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums">{r.quantity_blocked > 0 ? formatQty(r.quantity_blocked, r.dispensing_unit) : '—'}</td>
                  <td className="py-1.5 pr-3 text-right whitespace-nowrap tabular-nums">{r.quantity_expired > 0 ? formatQty(r.quantity_expired, r.dispensing_unit) : '—'}</td>
                  <td className="py-1.5 pr-3">{r.next_expiry ? formatDate(r.next_expiry) : '—'}</td>
                  <td className="py-1.5 pr-3"><Alerts r={r} /></td>
                  <td className="py-1.5 text-right whitespace-nowrap tabular-nums">{r.status === 'ACTIVE' ? formatFcfa(r.stock_value) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </ModulePage>
  )
}
