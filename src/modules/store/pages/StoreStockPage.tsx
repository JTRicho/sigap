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
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { useStoreNeeds } from '@/modules/purchasing/hooks/usePurchasing'
import { StorePage } from '../components/Parts'
import { ALERTS, categoryLabel, categoryOptions, inCategory, orderLevel, restockText } from '../components/storeDisplay'
import { useStock } from '../hooks/useStore'
import type { AlertKey, StockRow } from '../types'

const FILTERS: { key: string; label: string; test: (r: StockRow) => boolean }[] = [
  { key: 'all', label: 'Tous les articles', test: () => true },
  { key: 'out', label: 'En rupture', test: (r) => r.alerts.includes('OUT_OF_STOCK') },
  { key: 'critical', label: 'Seuil critique atteint', test: (r) => r.alerts.includes('CRITICAL') },
  { key: 'minimum', label: 'Sous le minimum', test: (r) => r.alerts.includes('MINIMUM') },
  { key: 'expired', label: 'Périmés à sortir', test: (r) => r.alerts.includes('EXPIRED') },
  { key: 'expiring', label: 'Péremption proche', test: (r) => r.alerts.includes('EXPIRING') },
  { key: 'blocked', label: 'Lots bloqués ou en quarantaine', test: (r) => r.alerts.includes('HELD') },
  { key: 'level', label: 'En stock sans niveau d’alerte', test: (r) => r.alerts.includes('NO_LEVEL') },
]
const TONES: Partial<Record<AlertKey, 'red' | 'slate'>> = { OUT_OF_STOCK: 'red', CRITICAL: 'red', EXPIRED: 'red', NO_LEVEL: 'slate' }

function Alerts({ r }: { r: StockRow }) {
  return (
    <div className="flex flex-wrap gap-1">
      {r.alerts.map((a) => <Badge key={a} tone={TONES[a] ?? 'amber'}>{a === 'EXPIRING' ? `Périme dans moins de ${r.expiry_days} j` : a === 'NO_LEVEL' ? 'Sans niveau d’alerte' : ALERTS[a].label}</Badge>)}
      {r.status !== 'ACTIVE' && <Badge tone="slate">Ne sort plus</Badge>}
    </div>
  )
}

/** Le même stock, additionné par catégorie ; un clic filtre la liste. */
function ByCategory({ rows, chosen, onChoose }: { rows: StockRow[]; chosen: string; onChoose: (category: string) => void }) {
  const groups = [...new Set(rows.map((r) => r.category))].map((name) => {
    const inside = rows.filter((r) => r.category === name && r.status !== 'WITHDRAWN')
    return { name, count: inside.length, low: inside.filter((r) => r.suggested_quantity > 0).length, value: inside.reduce((sum, r) => sum + r.stock_value, 0) }
  }).filter((g) => g.count > 0).sort((a, b) => b.value - a.value)
  const top = Math.max(1, ...groups.map((g) => g.value))
  if (groups.length < 2) return null
  return (
    <details className="rounded-sm border border-slate-200 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-semibold text-(--mod)">Stock par catégorie</summary>
      <table className="mt-2 w-full max-w-4xl text-left">
        <thead className="text-xs text-slate-600"><tr>
          <th className="py-1 pr-3 font-medium">Catégorie</th><th className="py-1 pr-3 text-right font-medium">Articles</th><th className="py-1 pr-3 text-right font-medium">À racheter</th>
          <th className="py-1 pr-3 text-right font-medium">Valeur</th><th className="w-1/4 py-1" aria-hidden="true" />
        </tr></thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.name} className="border-t border-slate-100">
              <td className="py-1 pr-3"><button type="button" aria-pressed={chosen === g.name} className="text-left text-(--mod) underline aria-pressed:font-semibold" onClick={() => onChoose(chosen === g.name ? '' : g.name)}>{g.name}</button></td>
              <td className="py-1 pr-3 text-right tabular-nums">{g.count}</td><td className="py-1 pr-3 text-right tabular-nums">{g.low || '—'}</td>
              <td className="py-1 pr-3 text-right whitespace-nowrap tabular-nums">{formatFcfa(g.value)}</td>
              <td className="py-1" aria-hidden="true"><div className="h-2 bg-(--mod)" style={{ width: `${(g.value / top) * 100}%` }} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

/** Accueil du magasin : l'état du stock, article par article, avec ses alertes. */
export function StoreStockPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const canManage = useCan('store.manage_catalog')
  const stock = useStock(user?.facilityId ?? '')
  const canIssue = useCan('store.issue')
  const canBuy = useCan('purchasing.request') && canIssue
  // La base déduit ce qui est déjà demandé ou commandé.
  const needs = useStoreNeeds(canBuy ? user?.facilityId ?? '' : '', canBuy)
  const toBuy = (needs.data ?? []).filter((r) => r.suggested_quantity > 0)
  const purchases = [
    { type: 'achat-medical', name: 'médicaux', count: toBuy.filter((r) => r.kind === 'MEDICAL').length },
    { type: 'achat-non-medical', name: 'non médicaux', count: toBuy.filter((r) => r.kind !== 'MEDICAL').length },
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
            <p><strong>{toBuy.length > 1 ? `${toBuy.length} articles sont` : 'Un article est'} à racheter et pas encore demandé{toBuy.length > 1 ? 's' : ''} en quantité suffisante.</strong> Demandez l’achat : la quantité à commander vous sera proposée.</p>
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
        <p className="text-xs text-slate-600">Réservé : ce que les services et la pharmacie ont demandé et n’ont pas encore reçu. Disponible : ce qui est en stock, sans ce qui est périmé ou bloqué (lots bloqués, en quarantaine ou rappelés), moins le réservé.</p>
        <ByCategory rows={ofKind} chosen={category} onChoose={setCategory} />
        {stock.isPending ? <p className="text-slate-600">Chargement…</p>
          : stock.isError ? <p role="alert" className="text-red-800">{stock.error.message}</p>
            : shown.length === 0 ? <p className="text-slate-600">{stock.data.length === 0 ? 'Aucun article pour l’instant.' : 'Aucun article ne correspond.'}</p> : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Article</th>
                    <th className="py-1 pr-3 text-right font-medium">En stock</th>
                    <th className="py-1 pr-3 text-right font-medium">Réservé</th>
                    <th className="py-1 pr-3 text-right font-medium">Disponible</th>
                    <th className="py-1 pr-3 text-right font-medium">Attendu du fournisseur</th>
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
                        <div className="text-xs text-slate-600">{[categoryLabel(r), r.code, r.stock_places ?? r.location_code].filter(Boolean).join(' · ')}</div>
                        {r.quantity_to_put_away > 0 && <div className="text-xs text-amber-900">à ranger : {formatQty(r.quantity_to_put_away, r.unit_label)}</div>}
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">
                        {formatQty(r.quantity_physical, r.unit_label)}
                        {r.quantity_blocked > 0 && <div className="text-xs text-slate-600">dont bloqué : {formatNumber(r.quantity_blocked)}</div>}
                        {r.quantity_expired > 0 && <div className="text-xs text-slate-600">dont périmé : {formatNumber(r.quantity_expired)}</div>}
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">
                        {r.quantity_reserved > 0 ? formatNumber(r.quantity_reserved) : '—'}
                        {r.quantity_awaited > r.quantity_reserved && <div className="text-xs text-slate-600">demandé : {formatNumber(r.quantity_awaited)}</div>}
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">
                        <strong>{formatQty(r.quantity_available, r.unit_label)}</strong>
                        {orderLevel(r) !== null && <div className="text-xs text-slate-600">à racheter dès {formatNumber(orderLevel(r) ?? 0)}</div>}
                        {r.suggested_quantity > 0 && <div className="text-xs text-slate-600">à commander : {restockText(r)}</div>}
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{r.quantity_expected > 0 ? formatNumber(r.quantity_expected) : '—'}
                        {r.quantity_in_progress > 0 && <div className="text-xs text-slate-600">demandé, pas signé : {formatNumber(r.quantity_in_progress)}</div>}</td>
                      <td className="py-1.5 pr-3">{r.next_expiry ? formatDate(r.next_expiry) : '—'}</td>
                      <td className="py-1.5 pr-3"><Alerts r={r} /></td>
                      <td className="py-1.5 text-right whitespace-nowrap tabular-nums">{r.stock_value > 0 ? formatFcfa(r.stock_value) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-300 font-semibold">
                    <td className="py-2 pr-3" colSpan={7}>Valeur au coût d’achat, hors lots périmés, bloqués, en quarantaine ou rappelés</td>
                    <td className="py-2 text-right whitespace-nowrap tabular-nums">{formatFcfa(shown.reduce((sum, r) => sum + r.stock_value, 0))}</td>
                  </tr>
                </tfoot>
              </table>
            )}
      </div>
    </StorePage>
  )
}
