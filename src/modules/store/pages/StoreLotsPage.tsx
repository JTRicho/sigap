import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Dialog } from '@/core/ui/Dialog'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { HoldActions } from '../components/HoldActions'
import { Choices, Paged, SettingsPage } from '../components/SettingsParts'
import { categoryLabel, categoryOptions, HOLDS, inCategory, LOT_STATES, TRACKING, TRACKING_OPTIONS } from '../components/storeDisplay'
import { useStock } from '../hooks/useStore'
import { useLotHolds, useLotStates, useSetLotTracking } from '../hooks/useStoreSettings'
import type { LotStateRow, LotTracking, StockRow } from '../types'

const FILTERS: { value: string; label: string; test: (l: LotStateRow) => boolean }[] = [
  { value: '', label: 'Tous les lots', test: () => true },
  { value: 'held', label: 'Bloqués, en quarantaine ou rappelés', test: (l) => l.hold_id !== null || l.state === 'RECALLED' },
  { value: 'expired', label: 'Périmés', test: (l) => l.state === 'EXPIRED' },
]

function LotList({ lots, all }: { lots: LotStateRow[]; all: boolean }) {
  const [params] = useSearchParams()
  const [filter, setFilter] = useState(FILTERS.find((f) => f.value === params.get('etat'))?.value ?? '')
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState('')
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const q = fold(search.trim())
  const found = lots.filter((l) => (!kind || l.kind === kind) && (!q || fold(`${l.item_name} ${l.batch_number ?? ''} ${l.places ?? ''}`).includes(q)))
  const test = FILTERS.find((f) => f.value === filter)?.test ?? (() => true)
  const shown = found.filter(test)
  return (
    <section aria-label="Lots en stock" className="space-y-3">
      <Choices label="Filtrer les lots" options={FILTERS.map((f) => ({ value: f.value, label: `${f.label} (${found.filter(f.test).length})` }))} value={filter} onChange={(v) => { setFilter(v); setPage(0) }} />
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Rechercher" type="search" className="w-72" value={search} placeholder="article, n° de lot ou emplacement" onChange={(e) => { setSearch(e.target.value); setPage(0) }} />
        {all && <SelectField label="Type d’article" className="w-56" value={kind} placeholder="Tous" options={[{ value: 'MEDICAL', label: 'Articles médicaux' }, { value: 'GENERAL', label: 'Articles non médicaux' }]} onChange={(e) => { setKind(e.target.value); setPage(0) }} />}
      </div>
      {shown.length === 0 ? <p className="text-sm text-slate-600">{lots.length === 0 ? 'Aucun lot en stock.' : 'Aucun lot ne correspond.'}</p> : (
        <Paged all={shown} page={page} onPage={setPage}>{(rows) => (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-600"><tr>
              {['Article', 'Lot', 'Péremption', 'Quantité', 'Où', 'État'].map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}
              <th className="py-1"><span className="sr-only">Actions</span></th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((l) => (
                <tr key={l.lot_id} className="align-top">
                  <td className="py-2 pr-3">{all ? <Link className="font-medium text-(--mod) underline" to={`/magasin/articles/${l.item_id}`}>{l.item_name}</Link> : <span className="font-medium">{l.item_name}</span>}
                    <div className="text-xs text-slate-600">entré le {formatDate(l.received_on)}</div></td>
                  <td className="py-2 pr-3">{l.batch_number ?? '—'}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{l.expiry_date ? formatDate(l.expiry_date) : '—'}</td>
                  <td className="py-2 pr-3 whitespace-nowrap tabular-nums">{formatQty(l.quantity, l.unit_label)}</td>
                  <td className="py-2 pr-3 font-mono text-xs">{l.places}</td>
                  <td className="py-2 pr-3">
                    <Badge tone={LOT_STATES[l.state].tone}>{LOT_STATES[l.state].label}</Badge>{' '}
                    {l.hold_type && l.state !== l.hold_type && <Badge tone="amber">{HOLDS[l.hold_type]}</Badge>}
                    {l.hold_reason && <div className="text-xs text-slate-700">{l.hold_label && <strong className="font-medium">{l.hold_label} : </strong>}{l.hold_reason}<br />{l.held_by_name}, {formatFullDayTime(l.held_at ?? '')}</div>}
                  </td>
                  <td className="py-2">{(l.can_hold || l.can_release) && (open === l.lot_id || !rows.some((r) => r.lot_id === open)) && <div className="flex flex-wrap justify-end gap-2"><HoldActions lot={l} onOpen={(on) => setOpen(on ? l.lot_id : null)} /></div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}</Paged>
      )}
    </section>
  )
}

/** Quarantaines et blocages, passés et en cours. */
function HoldHistory({ facilityId }: { facilityId: string }) {
  const [search, setSearch] = useState('')
  const [applied, setApplied] = useState('')
  const history = useLotHolds(facilityId, applied)
  const rows = history.data?.pages.flat() ?? []
  return (
    <section aria-label="Historique des lots" className="space-y-3">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); setApplied(search.trim()) }}>
        <TextField label="Rechercher" type="search" className="w-72" value={search} maxLength={100} placeholder="article ou n° de lot" onChange={(e) => setSearch(e.target.value)} />
        <Button type="submit" variant="module">Afficher</Button>
      </form>
      {history.isPending ? <p className="text-slate-600">Chargement…</p>
        : rows.length === 0 ? !history.error && <p className="text-sm text-slate-600">{applied ? 'Aucun lot ne correspond.' : 'Aucun lot n’a encore été mis en quarantaine ou bloqué.'}</p> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-600"><tr>
              {['Article', 'État', 'Depuis', 'Motif', 'Jusqu’à', 'Suite donnée'].map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((h) => (
                <tr key={h.id} className="align-top">
                  <td className="py-2 pr-3"><span className="font-medium">{h.item_name}</span>{h.batch_number && <div className="text-xs text-slate-600">lot {h.batch_number}</div>}</td>
                  <td className="py-2 pr-3"><Badge tone={h.ended_at ? 'slate' : h.hold_type === 'BLOCKED' ? 'red' : 'amber'}>{HOLDS[h.hold_type]}</Badge></td>
                  <td className="py-2 pr-3">{formatFullDayTime(h.started_at)}<div className="text-xs text-slate-600">{h.started_by_name}</div></td>
                  <td className="py-2 pr-3">{h.reason_label && <div className="font-medium">{h.reason_label}</div>}{h.reason}</td>
                  <td className="py-2 pr-3">{h.ended_at ? <>{formatFullDayTime(h.ended_at)}<div className="text-xs text-slate-600">{h.ended_by_name}</div></> : 'en cours'}</td>
                  <td className="py-2 pr-3">{h.end_reason ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {history.error && <ErrorText>{history.error.message}</ErrorText>}
      {history.hasNextPage && <Button variant="outline" disabled={history.isFetchingNextPage} onClick={() => { void history.fetchNextPage() }}>{history.isFetchingNextPage ? 'Chargement…' : 'Voir la suite'}</Button>}
    </section>
  )
}

function TrackingForm({ row, facilityId, onDone }: { row: StockRow; facilityId: string; onDone: () => void }) {
  const save = useSetLotTracking()
  const [expectedUpdatedAt] = useState(row.rule_updated_at)
  const [tracking, setTracking] = useState<string>(row.own_lot_tracking ?? '')
  const [reason, setReason] = useState('')
  const busy = save.isPending
  // Obligatoire aujourd'hui, et peut-être plus demain : la base demande alors le motif.
  const loosened = row.lot_tracking === 'REQUIRED' && tracking !== 'REQUIRED'
  return (
    <form noValidate aria-label={`Suivi du lot de ${row.name}`} className="space-y-3" onSubmit={(e) => {
      e.preventDefault()
      if (!busy) save.mutate({ facilityId, itemId: row.item_id, tracking: (tracking || null) as LotTracking | null, reason, expectedUpdatedAt }, { onSuccess: onDone })
    }}>
      <SelectField label="Numéro de lot à l’entrée" value={tracking} disabled={busy} placeholder="Comme sa catégorie" options={TRACKING_OPTIONS} onChange={(e) => setTracking(e.target.value)} />
      <p className="text-sm text-slate-700">Un numéro de lot va toujours avec sa péremption. Les entrées déjà faites ne changent pas.</p>
      {loosened && <TextField label="Pourquoi il n’est plus obligatoire" value={reason} maxLength={300} disabled={busy} onChange={(e) => setReason(e.target.value)} />}
      {save.error && <ErrorText>{save.error.message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

function Tracking({ stock, facilityId, editable }: { stock: StockRow[]; facilityId: string; editable: boolean }) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [tracking, setTracking] = useState('')
  const [page, setPage] = useState(0)
  const [form, setForm] = useState<StockRow | null>(null)
  const items = stock.filter((r) => r.kind === 'GENERAL' && r.status === 'ACTIVE')
  const q = fold(search.trim())
  const shown = items.filter((r) => (!q || fold(r.name).includes(q)) && inCategory(r, category) && (!tracking || r.lot_tracking === tracking))
  return (
    <section aria-label="Numéros de lot" className="space-y-3">
      <p className="max-w-4xl text-sm text-slate-700">Pour les produits médicaux, le numéro de lot et la péremption sont toujours obligatoires. Pour les fournitures, choisissez ici, ou pour toute une catégorie dans <Link className="underline" to="/magasin/parametres/regles?vue=categories">Règles de stock, par catégorie</Link>.</p>
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Rechercher une fourniture" type="search" className="w-64" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0) }} />
        <SelectField label="Catégorie" className="w-64" value={category} placeholder="Toutes" options={categoryOptions(items)} onChange={(e) => { setCategory(e.target.value); setPage(0) }} />
        <SelectField label="Numéro de lot" className="w-52" value={tracking} placeholder="Tous" options={TRACKING_OPTIONS} onChange={(e) => { setTracking(e.target.value); setPage(0) }} />
      </div>
      {shown.length === 0 ? <p className="text-sm text-slate-600">{items.length === 0 ? 'Aucune fourniture pour l’instant.' : 'Aucune fourniture ne correspond.'}</p> : (
        <Paged all={shown} page={page} onPage={setPage}>{(rows) => (
          <table className="w-full max-w-5xl text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-600"><tr>
              {['Fourniture', 'Catégorie', 'Numéro de lot'].map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}
              {editable && <th className="py-1"><span className="sr-only">Actions</span></th>}
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.item_id}>
                  <td className="py-1.5 pr-3 font-medium">{r.name}</td><td className="py-1.5 pr-3">{categoryLabel(r)}</td>
                  <td className="py-1.5 pr-3">{TRACKING[r.lot_tracking]}{!r.own_lot_tracking && <span className="text-slate-600"> (comme sa catégorie)</span>}</td>
                  {editable && <td className="py-1.5 text-right"><Button variant="outline" icon="edit" aria-label={`Changer ${r.name}`} onClick={() => setForm(r)}>Changer</Button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}</Paged>
      )}
      {form && <Dialog color="store" title={form.name} onClose={() => setForm(null)}><TrackingForm row={form} facilityId={facilityId} onDone={() => setForm(null)} /></Dialog>}
    </section>
  )
}

const VIEWS = [{ value: 'lots', label: 'Lots en stock' }, { value: 'historique', label: 'Historique des lots' }, { value: 'suivi', label: 'Numéros de lot exigés' }]

/** Lots et péremptions : ce qui ne sort plus, pourquoi, et quels articles suivent un numéro de lot. */
export function StoreLotsPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const reader = useCan('store.view')
  const editable = useCan('store.manage_settings')
  const lots = useLotStates(facilityId)
  const stock = useStock(facilityId, reader)
  const [params, setParams] = useSearchParams()
  // Le pharmacien ne suit que les lots médicaux.
  const views = reader ? VIEWS : VIEWS.slice(0, 2)
  const view = views.find((v) => v.value === params.get('vue'))?.value ?? 'lots'
  return (
    <SettingsPage title="lots et péremptions">
      <div className="space-y-5">
        <Choices label="Choisir la vue" options={views} value={view} onChange={(vue) => setParams(vue === 'lots' ? {} : { vue }, { replace: true })} />
        {view === 'lots' && (
          <>
            <p className="max-w-4xl text-sm text-slate-700">
              {reader ? 'Le lot qui périme le premier sort toujours en premier ; sans péremption, le plus ancien.' : 'Les produits médicaux encore au magasin. Vous décidez de remettre en stock un lot en quarantaine ou bloqué.'}
              {' '}Un lot périmé, bloqué, en quarantaine ou rappelé n’est jamais proposé.
            </p>
            <Loaded query={lots}>{(rows) => <LotList lots={rows} all={reader} />}</Loaded>
          </>
        )}
        {view === 'historique' && <HoldHistory facilityId={facilityId} />}
        {view === 'suivi' && <Loaded query={stock}>{(rows) => <Tracking stock={rows} facilityId={facilityId} editable={editable} />}</Loaded>}
      </div>
    </SettingsPage>
  )
}
