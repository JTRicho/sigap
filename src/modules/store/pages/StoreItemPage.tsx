import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { formatQty, formatSigned, formatUnitCost } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { ItemForm, LevelsForm } from '../components/ItemForms'
import { ItemPlan } from '../components/ItemPlaces'
import { LotActions } from '../components/LotActions'
import { Info, StorePage } from '../components/Parts'
import { CATEGORIES, MOVEMENT_LABELS, withinCancelDays } from '../components/storeDisplay'
import { useCancelExit, useItem } from '../hooks/useStore'
import { useItemPlaces, useItemPlan, useLocations } from '../hooks/useStoreSettings'
import type { Movement } from '../types'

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
function PlaceLine({ movement: m, all }: { movement: Movement; all: Movement[] }) {
  if (m.movement_type === 'MOVE_IN') {
    const from = all.find((x) => x.id === m.moved_from_id)
    return <div className="text-xs text-slate-600">{from?.location_code && `de ${from.location_code} `}vers {m.location_code}</div>
  }
  return m.location_code ? <div className="text-xs text-slate-600">{m.location_code}</div> : null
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
  const plan = useItemPlan(facilityId, itemId)
  const locations = useLocations(facilityId)
  const primaryId = plan.data?.find((p) => p.is_primary)?.location_id
  const primaryCode = locations.data?.find((l) => l.id === primaryId && l.is_active)?.full_code ?? null
  const [editing, setEditing] = useState(false)
  const today = todayIso()
  const [now] = useState(() => Date.now())
  const item = detail.data?.item
  const medical = item?.kind === 'MEDICAL'

  return (
    <StorePage title={item?.name ?? 'article'}>
      {detail.isPending ? <p className="text-slate-600">Chargement…</p>
        : detail.isError ? <p role="alert" className="text-red-800">{detail.error.message}</p> : item && (
          <div className="space-y-5">
            {editing ? (medical
              ? <LevelsForm item={item} onDone={() => setEditing(false)} />
              : <ItemForm item={item} onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />) : (
              <>
                <dl className="grid max-w-5xl gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
                  <Info label="Type d’article">{medical ? 'Produit médical (fiche tenue par la pharmacie)' : `Fourniture, ${CATEGORIES[item.category ?? '']?.toLowerCase() ?? ''}`}</Info>
                  <Info label="Seuil critique">{item.critical_level > 0 ? formatQty(item.critical_level, item.unit_label) : 'pas surveillé'}</Info>
                  <Info label="Stock maximum">{item.maximum_level ? formatQty(item.maximum_level, item.unit_label) : '—'}</Info>
                  {item.purchase_unit && <Info label="Emballage d’achat">{item.purchase_unit} ({formatQty(item.units_per_purchase_unit, item.unit_label)})</Info>}
                  {item.notes && <Info label="Remarques">{item.notes}</Info>}
                </dl>
                {item.status !== 'ACTIVE' && <p className="text-sm"><Badge tone="slate">Ne sort plus</Badge> {item.status_reason}</p>}
                {canEdit && <Button variant="outline" icon="edit" onClick={() => setEditing(true)}>{medical ? 'Régler le seuil critique' : 'Modifier la fiche'}</Button>}
              </>
            )}

            <ItemPlan itemId={itemId} facilityId={facilityId} canEdit={canEdit} />

            <section aria-labelledby="lots" className="space-y-2">
              <h2 id="lots" className="font-semibold text-(--mod)">En stock</h2>
              {places.isError && <p role="alert" className="text-sm text-red-800">{places.error.message}</p>}
              {detail.data.lots.length === 0 ? <p className="text-sm text-slate-600">Rien en stock.</p> : (
                <ul className="divide-y divide-slate-200 border-y border-slate-200">
                  {detail.data.lots.map((l) => {
                    const expired = l.expiry_date !== null && l.expiry_date < today
                    const here = (places.data ?? []).filter((p) => p.lot_id === l.id)
                    return (
                      <li key={l.id} className="flex flex-wrap items-start gap-x-6 gap-y-2 py-2 text-sm">
                        <div className="min-w-64 flex-1">
                          <strong>{formatQty(l.quantity_available, item.unit_label)}</strong>
                          {l.batch_number && <>, lot {l.batch_number}</>}{l.expiry_date && <>, périme le {formatDate(l.expiry_date)}</>}{' '}
                          {expired && <Badge tone="red">Périmé, à sortir</Badge>} {l.blocked_at && <Badge tone="amber">Bloqué</Badge>}{' '}
                          {l.recalled && <Badge tone="red">Rappelé par la pharmacie : ne sort plus</Badge>}
                          <div className="text-xs text-slate-600">
                            Entrée <Link className="underline" to={`/magasin/entrees/${l.receipt_id}`}>{l.receipt_number}</Link> du {formatDate(l.received_on)}
                            {l.unit_cost != null && <> · {formatUnitCost(l.unit_cost)} l’unité</>}
                          </div>
                          {here.length > 0 && <div>{here.map((p) => (p.location_code ? `${p.location_code}${here.length > 1 ? ` : ${p.quantity}` : ''}` : `à ranger : ${formatQty(p.quantity, item.unit_label)}`)).join(' · ')}</div>}
                          {l.correction_reason && <div className="text-xs text-slate-700">Lot corrigé : {l.correction_reason}</div>}
                          {l.block_reason && <div className="text-xs text-slate-700">Bloqué : {l.block_reason}</div>}
                        </div>
                        {canManage && <LotActions lot={l} unit={item.unit_label} places={here} primaryCode={primaryCode} />}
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
                    {/* Un déplacement est écrit en deux mouvements : une seule ligne suffit. */}
                    {detail.data.movements.filter((m) => m.movement_type !== 'MOVE_OUT').map((m) => (
                      <tr key={m.id} className="border-b border-slate-100 align-top">
                        <td className={TD}>{formatDayTime(m.performed_at)}</td>
                        <td className={TD}>
                          {MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}{m.batch_number && `, lot ${m.batch_number}`}
                          <PlaceLine movement={m} all={detail.data.movements} />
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
