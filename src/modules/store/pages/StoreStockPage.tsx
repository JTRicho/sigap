import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { useStoreNeeds } from '@/modules/purchasing/hooks/usePurchasing'
import { StorePage } from '../components/Parts'
import { categoryLabel, categoryOptions, inCategory, restockText, toRestock } from '../components/storeDisplay'
import { useStock } from '../hooks/useStore'
import type { StockRow } from '../types'

const FILTERS: { key: string; label: string; test: (r: StockRow) => boolean }[] = [
  { key: 'all', label: 'Tous les articles', test: () => true },
  { key: 'critical', label: 'Seuil critique atteint', test: (r) => r.at_critical },
  { key: 'out', label: 'En rupture', test: (r) => r.out_of_stock },
  { key: 'expiring', label: 'Péremption proche', test: (r) => r.expiring_soon },
  { key: 'expired', label: 'Périmés à sortir', test: (r) => r.quantity_expired > 0 },
  { key: 'level', label: 'Sans seuil critique', test: (r) => r.status === 'ACTIVE' && r.critical_level === 0 && r.quantity_available + r.quantity_blocked + r.quantity_expired > 0 },
  { key: 'blocked', label: 'Lots bloqués', test: (r) => r.quantity_blocked > 0 },
]

function Alerts({ r }: { r: StockRow }) {
  return (
    <div className="flex flex-wrap gap-1">
      {r.out_of_stock && <Badge tone="red">Rupture</Badge>}
      {r.at_critical && !r.out_of_stock && <Badge tone="red">Seuil critique atteint</Badge>}
      {r.expiring_soon && <Badge tone="amber">Péremption proche</Badge>}
      {r.quantity_expired > 0 && <Badge tone="red">Lot périmé</Badge>}
      {r.quantity_blocked > 0 && <Badge tone="amber">Lot bloqué</Badge>}
      {r.status !== 'ACTIVE' && <Badge tone="slate">Ne sort plus</Badge>}
    </div>
  )
}

/** Le même stock, additionné par catégorie ; un clic filtre la liste. */
function ByCategory({ rows, chosen, onChoose }: { rows: StockRow[]; chosen: string; onChoose: (category: string) => void }) {
  const groups = [...new Set(rows.map((r) => r.category))].map((name) => {
    const inside = rows.filter((r) => r.category === name && r.status !== 'WITHDRAWN')
    return { name, count: inside.length, critical: inside.filter((r) => r.at_critical).length, value: inside.reduce((sum, r) => sum + r.stock_value, 0) }
  }).filter((g) => g.count > 0).sort((a, b) => b.value - a.value)
  const top = Math.max(1, ...groups.map((g) => g.value))
  if (groups.length < 2) return null
  return (
    <details className="rounded-sm border border-slate-200 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-semibold text-(--mod)">Stock par catégorie</summary>
      <table className="mt-2 w-full max-w-4xl text-left">
        <thead className="text-xs text-slate-600"><tr>
          <th className="py-1 pr-3 font-medium">Catégorie</th><th className="py-1 pr-3 text-right font-medium">Articles</th><th className="py-1 pr-3 text-right font-medium">Au seuil critique</th>
          <th className="py-1 pr-3 text-right font-medium">Valeur</th><th className="w-1/4 py-1" aria-hidden="true" />
        </tr></thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.name} className="border-t border-slate-100">
              <td className="py-1 pr-3"><button type="button" aria-pressed={chosen === g.name} className="text-left text-(--mod) underline aria-pressed:font-semibold" onClick={() => onChoose(chosen === g.name ? '' : g.name)}>{g.name}</button></td>
              <td className="py-1 pr-3 text-right tabular-nums">{g.count}</td><td className="py-1 pr-3 text-right tabular-nums">{g.critical || '—'}</td>
              <td className="py-1 pr-3 text-right whitespace-nowrap tabular-nums">{formatFcfa(g.value)}</td>
              <td className="py-1" aria-hidden="true"><div className="h-2 bg-(--mod)" style={{ width: `${(g.value / top) * 100}%` }} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

/** Accueil du magasin : l'état du stock, article par article, avec les seuils critiques atteints. */
export function StoreStockPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const canManage = useCan('store.manage_catalog')
  const stock = useStock(user?.facilityId ?? '')
  const canIssue = useCan('store.issue')
  const canBuy = useCan('purchasing.request') && canIssue
  // La base déduit ce qui est déjà demandé ou commandé.
  const needs = useStoreNeeds(canBuy ? user?.facilityId ?? '' : '', canBuy)
  const critical = (needs.data ?? []).filter((r) => r.suggested_quantity > 0)
  const purchases = [
    { type: 'achat-medical', name: 'médicaux', count: critical.filter((r) => r.kind === 'MEDICAL').length },
    { type: 'achat-non-medical', name: 'non médicaux', count: critical.filter((r) => r.kind !== 'MEDICAL').length },
  ].filter((p) => p.count > 0)
  const [params] = useSearchParams()
  // Un compteur du tableau de bord ouvre son filtre (`?filtre=`).
  const [filter, setFilter] = useState(FILTERS.find((f) => f.key === params.get('filtre'))?.key ?? 'all')
  const [kind, setKind] = useState('')
  const [category, setCategory] = useState('')
  const [search, setSearch] = useState('')
  const ofKind = useMemo(() => (stock.data ?? []).filter((r) => !kind || r.kind === kind), [stock.data, kind])
  const rows = useMemo(() => ofKind.filter((r) => inCategory(r, category)), [ofKind, category])
  const q = fold(search.trim())
  const test = FILTERS.find((f) => f.key === filter)?.test ?? (() => true)
  const shown = rows.filter((r) => test(r) && (!q || fold(`${r.name} ${r.code ?? ''}`).includes(q)))

  return (
    <StorePage title="état du stock">
      <div className="space-y-4">
        <div role="group" aria-label="Filtrer les articles" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}
              className={`rounded-sm border px-3 py-1.5 text-sm ${filter === f.key
                ? 'border-(--mod) bg-(--mod) text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>
              {f.label}{stock.data ? ` (${rows.filter(f.test).length})` : ''}
            </button>
          ))}
        </div>
        {canBuy && purchases.length > 0 && (
          <div className="space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <p><strong>{critical.length > 1 ? `${critical.length} articles sont` : 'Un article est'} au seuil critique et pas encore demandé{critical.length > 1 ? 's' : ''} en quantité suffisante.</strong> Demandez l’achat : la quantité à commander vous sera proposée.</p>
            <div className="flex flex-wrap gap-2">
              {purchases.map((p) => (
                <Button key={p.type} variant="outline" icon="cart" onClick={() => navigate(`/demandes/nouvelle?type=${p.type}`)}>Acheter des articles {p.name} ({p.count})</Button>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <TextField label="Rechercher un article" type="search" className="w-72" value={search} placeholder="ex. gants, papier"
            onChange={(e) => setSearch(e.target.value)} />
          <SelectField label="Type d’article" className="w-64" value={kind} placeholder="Tous"
            options={[{ value: 'MEDICAL', label: 'Articles médicaux' }, { value: 'GENERAL', label: 'Articles non médicaux' }]}
            onChange={(e) => { setKind(e.target.value); setCategory('') }} />
          <SelectField label="Catégorie" className="w-64" value={category} placeholder="Toutes" options={categoryOptions(ofKind)} onChange={(e) => setCategory(e.target.value)} />
          {canManage && <Button variant="module" icon="plus" onClick={() => navigate('/magasin/articles/nouveau')}>Nouvelle fourniture</Button>}
        </div>
        <ByCategory rows={ofKind} chosen={category} onChoose={setCategory} />
        {stock.isPending ? <p className="text-slate-600">Chargement…</p>
          : stock.isError ? <p role="alert" className="text-red-800">{stock.error.message}</p>
            : shown.length === 0 ? <p className="text-slate-600">{stock.data.length === 0 ? 'Aucun article pour l’instant.' : 'Aucun article ne correspond.'}</p> : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Article</th>
                    <th className="py-1 pr-3 font-medium">Catégorie</th>
                    <th className="py-1 pr-3 text-right font-medium">En stock</th>
                    <th className="py-1 pr-3 text-right font-medium">Seuil critique</th>
                    <th className="py-1 pr-3 text-right font-medium">Demandé, à servir</th>
                    <th className="py-1 pr-3 font-medium">Prochaine péremption</th>
                    <th className="py-1 pr-3 font-medium">Alertes</th>
                    <th className="py-1 text-right font-medium">Valeur</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((r) => (
                    <tr key={r.item_id} className="align-top">
                      <td className="py-1.5 pr-3">
                        <Link to={`/magasin/articles/${r.item_id}`} className="font-medium text-(--mod) underline">{r.name}</Link>
                        <div className="text-xs text-slate-600">{[r.code, r.stock_places ?? r.location_code].filter(Boolean).join(' · ')}</div>
                        {r.quantity_to_put_away > 0 && <div className="text-xs text-amber-900">à ranger : {formatQty(r.quantity_to_put_away, r.unit_label)}</div>}
                      </td>
                      <td className="py-1.5 pr-3">{categoryLabel(r)}</td>
                      <td className="py-1.5 pr-3 text-right font-medium tabular-nums">
                        {formatQty(r.quantity_available, r.unit_label)}
                        {r.at_critical && toRestock(r) > 0 && <div className="text-xs font-normal text-slate-600">à commander : {restockText(r)}</div>}
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{r.critical_level > 0 ? formatQty(r.critical_level, r.unit_label) : <span className="text-slate-600">pas surveillé</span>}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{r.quantity_awaited > 0 ? formatQty(r.quantity_awaited, r.unit_label) : '—'}</td>
                      <td className="py-1.5 pr-3">{r.next_expiry ? formatDate(r.next_expiry) : '—'}</td>
                      <td className="py-1.5 pr-3"><Alerts r={r} /></td>
                      <td className="py-1.5 text-right whitespace-nowrap tabular-nums">{r.stock_value > 0 ? formatFcfa(r.stock_value) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-300 font-semibold">
                    <td className="py-2 pr-3" colSpan={7}>Valeur au coût d’achat, hors lots bloqués et périmés</td>
                    <td className="py-2 text-right whitespace-nowrap tabular-nums">{formatFcfa(shown.reduce((sum, r) => sum + r.stock_value, 0))}</td>
                  </tr>
                </tfoot>
              </table>
            )}
      </div>
    </StorePage>
  )
}
