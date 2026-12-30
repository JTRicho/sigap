import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Dialog } from '@/core/ui/Dialog'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { formatQty, formatSigned, formatUnitCost } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { ItemForm } from '../components/ItemForms'
import { homePlace } from '../components/locations'
import { RuleForm } from '../components/RuleForm'
import { ItemPlan } from '../components/ItemPlaces'
import { LotActions } from '../components/LotActions'
import { Info, StorePage } from '../components/Parts'
import { categoryPath, HOLDS, LOT_STATES, MOVEMENT_LABELS, orderLevel, restockText, TRACKING, withinCancelDays } from '../components/storeDisplay'
import { useCancelExit, useItem, useStock } from '../hooks/useStore'
import { countable, unitText } from '../components/units'
import { useCategories, useItemPlaces, useItemSheet, useLocations, useLotStates } from '../hooks/useStoreSettings'
import type { Movement, StockRow } from '../types'

const TH = 'py-2 pr-3 font-medium'
const TD = 'py-1.5 pr-3'

/** Créer une fourniture (les produits médicaux se créent à la pharmacie). */
export function StoreItemNewPage() {
  const navigate = useNavigate()
  return (
    <StorePage title="nouvelle fourniture">
      <p className="mb-3 text-sm text-slate-700">Produits d’entretien, papeterie, informatique, linge… Un produit médical se crée à la pharmacie et apparaît ici de lui-même.</p>
      <ItemForm item={null} onDone={(i) => navigate(`/magasin/articles/${i.id}`, { replace: true })} onCancel={() => navigate('/magasin')} />
    </StorePage>
  )
}

const EXITS = ['LOSS', 'DAMAGE', 'EXPIRY']

/** Une perte, une casse ou une péremption notée par erreur, ou un article retrouvé. */
function CancelExit({ movementId }: { movementId: string }) {
  const cancel = useCancelExit()
  const [open, setOpen] = useState(false)
  if (!open) return <button type="button" className="text-xs text-(--mod) underline" onClick={() => setOpen(true)}>Annuler cette sortie…</button>
  return (
    <ReasonForm title="Annuler cette sortie" label="Motif" placeholder="ex. article retrouvé" submitLabel="Remettre en stock" missing="Indiquez le motif."
      warning="La quantité revient en stock, dans le même lot." onDone={() => setOpen(false)}
      action={{ mutateAsync: (reason) => cancel.mutateAsync({ movementId, reason }), isPending: cancel.isPending, error: cancel.error }} />
  )
}

/** Où l'article est entré, d'où il est sorti, ou son déplacement. */
/** Un rangement part de « à ranger » ; un déplacement, d'un emplacement. */
const moveLabel = (m: Movement) => (m.movement_type !== 'MOVE_IN' ? null : m.from_code ? 'Déplacement' : 'Rangement')

function PlaceLine({ movement: m }: { movement: Movement }) {
  if (m.movement_type === 'MOVE_IN') {
    return <div className="text-xs text-slate-600">{m.from_code && `de ${m.from_code} `}vers {m.location_code}</div>
  }
  return m.location_code ? <div className="text-xs text-slate-600">{m.location_code}</div> : null
}

/** Ce qu'il y a, ce qui est promis, ce qui reste à promettre, ce qui arrive. */
function Quantities({ row: r }: { row: StockRow }) {
  const qty = (n: number) => formatQty(n, r.unit_label)
  return (
    <dl aria-label="Quantités" className="grid max-w-5xl gap-3 text-sm sm:grid-cols-4">
      {[
        { label: 'En stock', value: r.quantity_physical, note: [r.quantity_blocked > 0 && `dont bloqué ou en quarantaine : ${qty(r.quantity_blocked)}`, r.quantity_expired > 0 && `dont périmé : ${qty(r.quantity_expired)}`].filter(Boolean).join(', ') },
        { label: 'Réservé', value: r.quantity_reserved, note: r.quantity_awaited > r.quantity_reserved ? `demandé en tout : ${qty(r.quantity_awaited)}` : 'demandes pas encore servies' },
        { label: 'Disponible', value: r.quantity_available, note: r.suggested_quantity > 0 ? `à commander : ${restockText(r)}` : '' },
        { label: 'Attendu du fournisseur', value: r.quantity_expected, note: r.quantity_in_progress > 0 ? `et déjà demandé, pas encore signé : ${qty(r.quantity_in_progress)}` : 'commandes signées' },
      ].map((x) => (
        <div key={x.label} className="rounded-sm border border-slate-200 p-3">
          <dt className="text-xs text-slate-600">{x.label}</dt><dd><strong className="text-base">{qty(x.value)}</strong>{x.note && <div className="text-xs text-slate-600">{x.note}</div>}</dd>
        </div>
      ))}
    </dl>
  )
}

function Rules({ row: r, facilityId, canSet }: { row: StockRow; facilityId: string; canSet: boolean }) {
  const [open, setOpen] = useState(false)
  const qty = (n: number | null) => (n ? formatQty(n, r.unit_label) : '—')
  return (
    <section aria-labelledby="regles" className="space-y-2">
      <h2 id="regles" className="font-semibold text-(--mod)">Règles de stock {!r.is_watched ? <Badge tone="slate">Non surveillé</Badge> : orderLevel(r) === null && <Badge tone="amber">Sans niveau d’alerte</Badge>}</h2>
      <dl className="grid max-w-5xl gap-x-6 gap-y-2 text-sm sm:grid-cols-6">
        <Info label="Seuil critique">{qty(r.critical_level)}</Info>
        <Info label="Stock de sécurité">{qty(r.safety_level)}</Info>
        <Info label="Stock minimum">{qty(r.minimum_level)}</Info>
        <Info label="Stock maximum">{qty(r.maximum_level)}</Info>
        <Info label="Délai de livraison">{r.lead_days ? `${r.lead_days} ${r.lead_days > 1 ? 'jours' : 'jour'}` : '—'}</Info>
        <Info label="Quantité habituelle">{r.reorder_quantity ? qty(r.reorder_quantity) : 'calculée'}</Info>
      </dl>
      {canSet && <Button variant="outline" icon="edit" onClick={() => setOpen(true)}>Régler</Button>}
      {open && <Dialog color="store" title={r.name} onClose={() => setOpen(false)}><RuleForm row={r} facilityId={facilityId} onDone={() => setOpen(false)} /></Dialog>}
    </section>
  )
}

/** Un article : ses réglages, ses lots en stock, ses derniers mouvements. */
export function StoreItemPage() {
  const { itemId = '' } = useParams()
  const { user } = useAuth()
  const canEdit = useCan('store.manage_catalog')
  const canManage = useCan('store.manage_stock')
  const facilityId = user?.facilityId ?? ''
  const detail = useItem(itemId, facilityId)
  const places = useItemPlaces(facilityId, [itemId])
  const stock = useStock(facilityId)
  const states = useLotStates(facilityId)
  const sheet = useItemSheet({ itemId })
  const categories = useCategories()
  const canSet = useCan('store.manage_settings')
  const locations = useLocations(facilityId)
  const row = stock.data?.find((s) => s.item_id === itemId)
  const [editing, setEditing] = useState(false)
  const [now] = useState(() => Date.now())
  const item = detail.data?.item
  const medical = item?.kind === 'MEDICAL'

  return (
    <StorePage title={item?.name ?? 'article'}>
      {detail.isPending ? <p className="text-slate-600">Chargement…</p>
        : detail.isError ? <p role="alert" className="text-red-800">{detail.error.message}</p> : item && (
          <div className="space-y-5">
            {editing ? <ItemForm item={item} onDone={() => setEditing(false)} onCancel={() => setEditing(false)} /> : (
              <>
                <dl className="grid max-w-5xl gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
                  <Info label="Type d’article">{medical ? 'Produit médical (fiche tenue par la pharmacie)' : 'Fourniture'}</Info>
                  <Info label="Catégorie">{categories.isError ? 'indisponible' : categories.data ? categoryPath(categories.data, item.category_id) : '…'}</Info>
                  <Info label="Numéro de lot">{row ? TRACKING[row.lot_tracking] : '—'}</Info>
                  <Info label="Compté en">{item.unit_label}</Info>
                  <Info label="Acheté par">{item.purchase_unit ?? item.unit_label}</Info>
                  <Info label="Distribué par">{item.issue_unit ?? item.unit_label}</Info>
                  {item.consumption_unit && <Info label="Consommé par">{item.consumption_unit}</Info>}
                  <Info label="Équivalences">
                    {sheet.isError ? 'indisponibles' : !sheet.data ? '…' : sheet.data.units.length === 0 ? 'aucune' : sheet.data.units.map((u) => <div key={u.unit}>{unitText(u, item.unit_label)}</div>)}
                    {canSet && <Link className="text-(--mod) underline" to={`/magasin/parametres/unites/${item.id}`}>{medical ? 'Voir les unités' : 'Régler les unités'}</Link>}
                  </Info>
                  {item.notes && <Info label="Remarques">{item.notes}</Info>}
                </dl>
                {item.status !== 'ACTIVE' && <p className="text-sm"><Badge tone="slate">Ne sort plus</Badge> {item.status_reason}</p>}
                {canEdit && !medical && <Button variant="outline" icon="edit" onClick={() => setEditing(true)}>Modifier la fiche</Button>}
              </>
            )}

            {stock.isError && <p role="alert" className="text-sm text-red-800">{stock.error.message}</p>}
            {row && <Quantities row={row} />}
            {row && item.status === 'ACTIVE' && <Rules row={row} facilityId={facilityId} canSet={canSet} />}

            <ItemPlan itemId={itemId} facilityId={facilityId} canEdit={canEdit} />

            <section aria-labelledby="lots" className="space-y-2">
              <h2 id="lots" className="font-semibold text-(--mod)">En stock</h2>
              {places.isError && <p role="alert" className="text-sm text-red-800">{places.error.message}</p>}
              {states.isError && <p role="alert" className="text-sm text-red-800">L’état des lots ne s’affiche pas : {states.error.message}</p>}
              {detail.data.lots.length === 0 ? <p className="text-sm text-slate-600">Rien en stock.</p> : (
                <ul className="divide-y divide-slate-200 border-y border-slate-200">
                  {detail.data.lots.map((l) => {
                    const state = states.data?.find((s) => s.lot_id === l.id)
                    const here = (places.data ?? []).filter((p) => p.lot_id === l.id)
                    return (
                      <li key={l.id} className="flex flex-wrap items-start gap-x-6 gap-y-2 py-2 text-sm">
                        <div className="min-w-64 flex-1">
                          <strong>{formatQty(l.quantity_available, item.unit_label)}</strong>
                          {l.batch_number && <>, lot {l.batch_number}</>}{l.expiry_date && <>, périme le {formatDate(l.expiry_date)}</>}{' '}
                          {state && state.state !== 'USABLE' && <Badge tone={LOT_STATES[state.state].tone}>{LOT_STATES[state.state].label}</Badge>}{' '}
                          {state?.hold_type && state.state !== state.hold_type && <Badge tone="amber">{HOLDS[state.hold_type]}</Badge>}
                          <div className="text-xs text-slate-600">
                            Entrée <Link className="underline" to={`/magasin/entrees/${l.receipt_id}`}>{l.receipt_number}</Link> du {formatDate(l.received_on)}
                            {l.unit_cost != null && <> · {formatUnitCost(l.unit_cost)} l’unité</>}
                          </div>
                          {here.length > 0 && <div>{here.map((p) => (p.location_code ? `${p.location_code}${here.length > 1 ? ` : ${p.quantity}` : ''}` : `à ranger : ${formatQty(p.quantity, item.unit_label)}`)).join(' · ')}</div>}
                          {l.correction_reason && <div className="text-xs text-slate-700">Lot corrigé : {l.correction_reason}</div>}
                          {state?.hold_reason && <div className="text-xs text-slate-700">{HOLDS[state.hold_type ?? 'BLOCKED']} depuis le {formatDayTime(state.held_at ?? '')} : {state.hold_reason} ({state.held_by_name})</div>}
                        </div>
                        {canManage && <LotActions lot={l} state={state} unit={item.unit_label} units={countable(sheet.data?.units)} places={here} homeId={homePlace(itemId, stock.data, locations.data)} />}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            <section aria-labelledby="mouvements" className="space-y-2">
              <h2 id="mouvements" className="font-semibold text-(--mod)">Derniers mouvements</h2>
              {detail.data.movements.length === 0 ? <p className="text-sm text-slate-600">Aucun mouvement.</p> : (
                <table className="w-full text-left text-sm">
                  <thead><tr className="border-b border-slate-200 text-slate-600">
                    <th className={TH}>Date</th><th className={TH}>Mouvement</th><th className={`${TH} text-right`}>Quantité</th><th className={TH}>Par</th>
                  </tr></thead>
                  <tbody>
                    {detail.data.movements.map((m) => (
                      <tr key={m.id} className="border-b border-slate-100 align-top">
                        <td className={TD}>{formatDayTime(m.performed_at)}</td>
                        <td className={TD}>
                          {moveLabel(m) ?? MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}{m.batch_number && `, lot ${m.batch_number}`}
                          <PlaceLine movement={m} />
                          {m.reason && <div className="text-xs text-slate-600">{m.reason}</div>}
                          {m.corrected ? <Badge tone="slate">Annulé ou corrigé</Badge>
                            : canManage && EXITS.includes(m.movement_type) && !(m.movement_type === 'DAMAGE' && m.handover_id) && withinCancelDays(m.performed_at, now) && <CancelExit movementId={m.id} />}
                        </td>
                        <td className={`${TD} text-right tabular-nums`}>{m.movement_type === 'MOVE_IN' ? m.quantity : formatSigned(m.quantity)}</td>
                        <td className={TD}>{m.performed_by_name ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            <p><Link className="text-sm underline" to="/magasin">← Tout le stock</Link></p>
          </div>
        )}
    </StorePage>
  )
}
