import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatFullDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { addDays } from '@/modules/purchasing/components/purchasingChecks'
import { CancelMovement, MovementText, PlaceLine } from '../components/Movements'
import { StorePage } from '../components/Parts'
import { reasonOption, typeInfo } from '../components/reasons'
import { MOVEMENT_LABELS } from '../components/storeDisplay'
import { useMovements, useStock } from '../hooks/useStore'
import { useReasons } from '../hooks/useStoreSettings'

/** Filtre « Mouvement » : chaque choix prend aussi les annulations qui lui répondent. */
const KINDS: { value: string; label: string; types: string[] }[] = [
  { value: 'entrees', label: 'Entrées', types: ['RECEIPT', 'RECEIPT_CANCEL'] },
  { value: 'retours', label: 'Retours des services', types: ['RETURN', 'RETURN_CANCEL'] },
  { value: 'remises', label: 'Remises et envois', types: ['ISSUE_SERVICE', 'TRANSFER_PHARMACY', 'ISSUE_CANCEL', 'TRANSFER_REFUSED'] },
  ...['INTERNAL_USE', 'LOSS', 'DAMAGE', 'EXPIRY', 'DESTRUCTION', 'SUPPLIER_RETURN', 'OTHER_EXIT'].map((t) => ({ value: t, label: MOVEMENT_LABELS[t], types: [t] })),
  { value: 'annulees', label: 'Sorties annulées', types: ['EXIT_CANCEL'] },
  { value: 'deplacements', label: 'Rangements et déplacements', types: ['MOVE_IN'] },
]

/** Journal du magasin : tout ce qui est entré, sorti ou déplacé, avec son motif. */
export function StoreMovementsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const canManage = useCan('store.manage_stock')
  const reasons = useReasons()
  const [params, setParams] = useSearchParams()
  const itemId = params.get('article') ?? ''
  const stock = useStock(user?.facilityId ?? '', itemId !== '')
  const [today] = useState(() => todayIso())
  const [now] = useState(() => Date.now())
  const [filter, setFilter] = useState(() => ({ kind: '', reasonId: '', search: '', from: itemId ? '' : addDays(today, -30), to: itemId ? '' : today }))
  const [applied, setApplied] = useState(filter)
  const list = useMovements({
    facilityId: user?.facilityId ?? '', types: KINDS.find((k) => k.value === applied.kind)?.types ?? [], reasonId: applied.reasonId, itemId, search: applied.search.trim(), from: applied.from, to: applied.to,
  })
  const rows = list.data?.pages.flat() ?? []
  const set = (patch: Partial<typeof filter>) => setFilter((old) => ({ ...old, ...patch }))
  // Un blocage n'est pas un mouvement : il se lit dans l'historique des lots.
  const choices = (reasons.data ?? []).filter((r) => typeInfo(r.movement_type)?.group !== 'Blocages')
  return (
    <StorePage title="mouvements">
      <div className="space-y-4">
        {canManage && <Button variant="module" icon="plus" onClick={() => navigate('/magasin/mouvements/retour')}>Retour d’un service…</Button>}
        <form aria-label="Filtrer les mouvements" className="flex flex-wrap items-end gap-3" onSubmit={(e: FormEvent) => { e.preventDefault(); setApplied(filter) }}>
          <SelectField label="Mouvement" className="w-56" value={filter.kind} placeholder="Tous" options={KINDS} onChange={(e) => set({ kind: e.target.value })} />
          <SelectField label="Motif" className="w-64" value={filter.reasonId} placeholder="Tous"
            options={choices.map(reasonOption).sort((a, b) => a.label.localeCompare(b.label, 'fr'))} onChange={(e) => set({ reasonId: e.target.value })} />
          <TextField label="Du" type="date" value={filter.from} max={filter.to || today} onChange={(e) => set({ from: e.target.value })} />
          <TextField label="Au" type="date" value={filter.to} min={filter.from} max={today} onChange={(e) => set({ to: e.target.value })} />
          <TextField label="Rechercher" type="search" className="min-w-60 flex-1" value={filter.search} maxLength={100} placeholder="article, lot, service, fournisseur ou n°" onChange={(e) => set({ search: e.target.value })} />
          <Button type="submit" variant="module">Afficher</Button>
        </form>
        {itemId && (
          <p className="text-sm">Article : <strong>{stock.data?.find((s) => s.item_id === itemId)?.name ?? '…'}</strong>{' '}
            <button type="button" className="text-(--mod) underline" onClick={() => setParams({}, { replace: true })}>Voir tous les articles</button></p>
        )}
        {reasons.isError && <ErrorText>La liste des motifs ne s’affiche pas : {reasons.error.message}</ErrorText>}
        {list.isPending ? <p className="text-slate-600">Chargement…</p>
          : rows.length === 0 ? !list.error && <p className="text-slate-700">Aucun mouvement ne correspond.</p> : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-600"><tr>
                <th className="py-2 pr-3 font-medium">Date</th><th className="py-2 pr-3 font-medium">Article</th><th className="py-2 pr-3 font-medium">Mouvement</th>
                <th className="py-2 pr-3 text-right font-medium">Quantité</th><th className="py-2 pr-3 text-right font-medium">Valeur</th><th className="py-2 font-medium">Par</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((m) => (
                  <tr key={m.id} className="align-top">
                    <td className="py-2 pr-3 whitespace-nowrap">{formatFullDayTime(m.performed_at)}</td>
                    <td className="py-2 pr-3"><Link className="font-medium text-(--mod) underline" to={`/magasin/articles/${m.item_id}`}>{m.item_name}</Link>{m.batch_number && <div className="text-xs text-slate-600">lot {m.batch_number}</div>}</td>
                    <td className="py-2 pr-3">
                      <MovementText movement={m} />
                      {(m.service_name || m.document_number) && <div className="text-xs text-slate-600">{[m.service_name ?? m.supplier_name, m.document_number].filter(Boolean).join(' · ')}</div>}
                      {m.returned_by_name && <div className="text-xs text-slate-600">rapporté par {m.returned_by_name}</div>}
                      <PlaceLine movement={m} />
                      {m.corrected ? <Badge tone="slate">Annulé ou corrigé</Badge> : canManage && <CancelMovement movement={m} now={now} />}
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap tabular-nums">{m.movement_type === 'MOVE_IN' ? formatQty(m.quantity, m.unit_label) : `${m.quantity > 0 ? '+' : '−'}${formatQty(Math.abs(m.quantity), m.unit_label)}`}</td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap tabular-nums">{m.value === null || m.movement_type === 'MOVE_IN' ? '—' : formatFcfa(Math.abs(m.value))}</td>
                    <td className="py-2">{m.performed_by_name ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        {list.error && <ErrorText>{list.error.message}</ErrorText>}
        {list.hasNextPage && <Button variant="outline" disabled={list.isFetchingNextPage} onClick={() => { void list.fetchNextPage() }}>{list.isFetchingNextPage ? 'Chargement…' : 'Voir la suite'}</Button>}
      </div>
    </StorePage>
  )
}
