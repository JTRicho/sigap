import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { BatchStatusForm, StockExitForm } from '../components/BatchActions'
import { nationalStatusOf } from '../components/nationalProducts'
import { Badge, BatchStatusBadge, NationalStatusBadge } from '../components/Parts'
import { PharmacyNav } from '../components/PharmacyNav'
import { ProductForm } from '../components/ProductForm'
import {
  batchStatusChoices, CATEGORY_LABELS, daysUntil, formatQty, formatSigned, formatUnitCost, MOVEMENT_LABELS, PRODUCT_STATUS_LABELS,
} from '../components/pharmacyDisplay'
import { ProductClassification } from '@/modules/store/components/ProductClassification'
import { HISTORY_LIMIT } from '../services/pharmacyService'
import { useBatchMovements, useNationalProduct, useProductStock } from '../hooks/usePharmacy'
import type { BatchRow, BatchStatus, MovementType } from '../types'

function ExpiryCell({ expiry, today, alertDays }: { expiry: string; today: string; alertDays: number }) {
  const days = daysUntil(expiry, today)
  return (
    <span>
      {formatDate(expiry)}{' '}
      {days < 0 ? <Badge tone="red">Périmé</Badge>
        : days === 0 ? <Badge tone="amber">Dernier jour</Badge>
        : days <= alertDays ? <Badge tone="amber">{`dans ${days} j`}</Badge> : null}
    </span>
  )
}

/** Autorisation du produit d'après le répertoire national dont vient la fiche. */
function NationalAuthorization({ id, today }: { id: string; today: string }) {
  const national = useNationalProduct(id)
  return (
    <div className="col-span-2">
      <dt className="text-xs text-slate-600">Autorisation (répertoire national)</dt>
      <dd>
        {national.isPending ? 'Chargement…' : national.isError ? national.error.message : !national.data ? '—' : (
          <>
            {national.data.authorization_number} <NationalStatusBadge status={nationalStatusOf(national.data, today)} />
            {national.data.expires_on && ` ${formatDate(national.data.expires_on)}`}
          </>
        )}
      </dd>
    </div>
  )
}

function Movements({ batch, unit }: { batch: BatchRow; unit: string }) {
  const movements = useBatchMovements(batch.id)
  if (movements.isPending) return <p className="text-sm text-slate-600">Chargement de l’historique…</p>
  if (movements.isError) return <p role="alert" className="text-sm text-red-800">{movements.error.message}</p>
  if (movements.data.length === 0) return <p className="text-sm text-slate-600">Aucun mouvement.</p>
  return (
    <>
    {movements.data.length >= HISTORY_LIMIT && (
      <p className="text-xs text-slate-600">Seuls les {HISTORY_LIMIT} derniers mouvements sont affichés.</p>
    )}
    <table className="w-full text-left text-sm">
      <caption className="mb-1 text-left font-semibold text-(--mod)">Historique du lot {batch.batch_number} ({unit})</caption>
      <thead className="border-b border-slate-200 text-xs text-slate-600">
        <tr>
          <th className="py-1 pr-3 font-medium">Date</th>
          <th className="py-1 pr-3 font-medium">Mouvement</th>
          <th className="py-1 pr-3 text-right font-medium">Quantité</th>
          <th className="py-1 pr-3 font-medium">Motif ou référence</th>
          <th className="py-1 font-medium">Par</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {movements.data.map((m) => (
          <tr key={m.id} className="align-top">
            <td className="py-1 pr-3 whitespace-nowrap">{formatDayTime(m.performed_at)}</td>
            <td className="py-1 pr-3">{MOVEMENT_LABELS[m.movement_type as MovementType] ?? m.movement_type}</td>
            <td className="py-1 pr-3 text-right tabular-nums">{formatSigned(m.quantity)}</td>
            <td className="py-1 pr-3">{[m.reason, m.document_reference].filter(Boolean).join(' · ') || '—'}</td>
            <td className="py-1">{m.performed_by_name ?? '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </>
  )
}

type Action = { batchId: string; kind: 'status' | 'exit' } | null

/** Un produit : ses lots dans l'établissement, l'historique d'un lot, et (pharmacien) blocage et sorties. */
export function PharmacyProductPage() {
  const { productId = '' } = useParams()
  const { user } = useAuth()
  const canManage = useCan('pharmacy.manage_stock')
  const canEditProduct = useCan('pharmacy.manage_catalog')
  const [editingProduct, setEditingProduct] = useState(false)
  const stock = useProductStock(productId, user?.facilityId ?? '')
  const [showEmpty, setShowEmpty] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [action, setAction] = useState<Action>(null)
  const today = todayIso()
  const actionHeading = useRef<HTMLHeadingElement>(null)
  // Le formulaire s'ouvre sous le tableau : on y amène le regard (et le lecteur d'écran).
  useEffect(() => {
    if (action) actionHeading.current?.focus()
  }, [action])

  const product = stock.data?.product
  const batches = (stock.data?.batches ?? []).filter((b) => showEmpty || b.quantity_available > 0)
  const emptyCount = (stock.data?.batches ?? []).filter((b) => b.quantity_available === 0).length
  const selectedBatch = stock.data?.batches.find((b) => b.id === selected) ?? null
  const unit = product?.dispensing_unit ?? ''

  return (
    <ModulePage color="pharmacy" icon="pill" title={product ? `Pharmacie : ${product.name}` : 'Pharmacie : produit'}>
      <PharmacyNav />
      <div className="max-w-6xl space-y-4">
        {stock.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : stock.isError ? (
          <p role="alert" className="text-red-800">{stock.error.message}</p>
        ) : product && (
          <>
            {editingProduct ? (
              <ProductForm key={product.id} product={product} locked={stock.data.batches.length > 0}
                onCancel={() => setEditingProduct(false)} onSaved={() => setEditingProduct(false)} />
            ) : (
            <>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
              <div><dt className="text-xs text-slate-600">Code</dt><dd>{product.code}</dd></div>
              <div><dt className="text-xs text-slate-600">Catégorie</dt><dd>{CATEGORY_LABELS[product.category] ?? product.category}</dd></div>
              <div><dt className="text-xs text-slate-600">DCI, forme, dosage</dt><dd>{[product.inn, product.form, product.strength].filter(Boolean).join(' · ') || '—'}</dd></div>
              <div><dt className="text-xs text-slate-600">Unité de délivrance</dt><dd>{product.dispensing_unit}</dd></div>
              <div><dt className="text-xs text-slate-600">Stock minimum</dt><dd>{formatQty(product.minimum_stock, unit)}</dd></div>
              <div><dt className="text-xs text-slate-600">Stock maximum</dt><dd>{product.maximum_stock ? formatQty(product.maximum_stock, unit) : '—'}</dd></div>
              <div><dt className="text-xs text-slate-600">Conservation</dt><dd>{product.storage_conditions || '—'}</dd></div>
              <div><dt className="text-xs text-slate-600">État</dt><dd>{PRODUCT_STATUS_LABELS[product.status] ?? product.status}{product.status_reason ? ` (${product.status_reason})` : ''}</dd></div>
              {product.national_product_id && <NationalAuthorization id={product.national_product_id} today={today} />}
            </dl>
            {canEditProduct && <Button variant="outline" icon="edit" onClick={() => setEditingProduct(true)}>Modifier la fiche</Button>}
            </>
            )}

            {!editingProduct && <ProductClassification key={product.updated_at} productId={product.id} />}

            <section aria-labelledby="lots">
              <div className="mb-1 flex flex-wrap items-center gap-3">
                <h2 id="lots" className="font-semibold text-(--mod)">Lots</h2>
                {emptyCount > 0 && (
                  <label className="text-sm text-slate-700">
                    <input type="checkbox" className="mr-1" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />
                    Afficher les lots vides ({emptyCount})
                  </label>
                )}
              </div>
              {batches.length === 0 ? (
                <p className="text-sm text-slate-600">Aucun lot en stock.</p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="py-1 pr-3 font-medium">Lot</th>
                      <th className="py-1 pr-3 font-medium">Péremption</th>
                      <th className="py-1 pr-3 font-medium">Statut</th>
                      <th className="py-1 pr-3 text-right font-medium">En stock</th>
                      <th className="py-1 pr-3 text-right font-medium">Reçu</th>
                      <th className="py-1 pr-3 text-right font-medium">Coût unitaire</th>
                      <th className="py-1 font-medium"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batches.map((b) => (
                      <tr key={b.id} className={`align-top ${selected === b.id ? 'bg-[color-mix(in_oklab,var(--mod)_6%,white)]' : ''}`}>
                        <td className="py-1.5 pr-3 font-medium">{b.batch_number}</td>
                        <td className="py-1.5 pr-3"><ExpiryCell expiry={b.expiry_date} today={today} alertDays={stock.data.expiryAlertDays} /></td>
                        <td className="py-1.5 pr-3">
                          <BatchStatusBadge status={b.status as BatchStatus} expired={b.expiry_date < today} />
                          {b.status_reason && b.status !== 'AVAILABLE' && <div className="text-xs text-slate-600">{b.status_reason}</div>}
                        </td>
                        <td className="py-1.5 pr-3 text-right font-medium tabular-nums">{formatQty(b.quantity_available, unit)}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{b.quantity_received}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{b.unit_cost == null ? 'inconnu' : formatUnitCost(b.unit_cost)}</td>
                        <td className="py-1.5">
                          <div className="flex flex-wrap justify-end gap-1">
                            <Button variant="outline" aria-pressed={selected === b.id} aria-label={`Historique du lot ${b.batch_number}`}
                              onClick={() => { setSelected(selected === b.id ? null : b.id); setAction(null) }}>
                              Historique
                            </Button>
                            {canManage && batchStatusChoices(b.status as BatchStatus, b.expiry_date < today).length > 0 && (
                              <Button variant="outline" aria-label={`Changer le statut du lot ${b.batch_number}`} onClick={() => { setSelected(b.id); setAction({ batchId: b.id, kind: 'status' }) }}>
                                Statut
                              </Button>
                            )}
                            {canManage && b.quantity_available > 0 && (
                              <Button variant="outline" aria-label={`Sortir du stock : lot ${b.batch_number}`} onClick={() => { setSelected(b.id); setAction({ batchId: b.id, kind: 'exit' }) }}>
                                Sortir
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            {selectedBatch && action?.batchId === selectedBatch.id && (
              <section aria-labelledby="lot-action" className="max-w-xl rounded-sm border border-slate-200 p-4">
                <h2 id="lot-action" ref={actionHeading} tabIndex={-1} className="mb-2 font-semibold text-(--mod) outline-none">
                  {action.kind === 'status' ? `Changer le statut du lot ${selectedBatch.batch_number}` : `Sortir du stock : lot ${selectedBatch.batch_number}`}
                </h2>
                {action.kind === 'status' ? (
                  <BatchStatusForm key={selectedBatch.id} batch={selectedBatch} onDone={() => setAction(null)} />
                ) : (
                  <StockExitForm key={selectedBatch.id} batch={selectedBatch} productStatus={product.status} unit={unit}
                    onDone={() => setAction(null)} />
                )}
              </section>
            )}
            {selectedBatch && <Movements batch={selectedBatch} unit={unit} />}
          </>
        )}
      </div>
    </ModulePage>
  )
}
