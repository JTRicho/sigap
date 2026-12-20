import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Badge, BatchStatusBadge, InventoryStatusBadge } from '../components/Parts'
import { PharmacyNav } from '../components/PharmacyNav'
import { checkCountDraft, parseWhole, varianceCategories, type CountDraft } from '../components/pharmacyChecks'
import { formatMoney, formatQty, formatSigned, formatUnitCost, VARIANCE_LABELS } from '../components/pharmacyDisplay'
import {
  useAddInventoryBatch, useCancelInventory, useFacilityBatches, useInventory, useProducts, useRecordInventoryCounts,
  useReviewInventory, useSubmitInventory,
} from '../hooks/usePharmacy'
import type { Inventory, InventoryDetail, InventoryLine, VarianceCategory } from '../types'

const CONFLICT = ' L’inventaire vient d’être rechargé : vérifiez-le avant de réessayer.'

function errorText(error: Error | null, own: string | null = null) {
  if (own) return own
  if (!error) return null
  return error.message + (error instanceof ServiceError && error.code === '40001' ? CONFLICT : '')
}

function lineLabel(l: InventoryLine) {
  return `${l.product_name ?? 'Produit'} lot ${l.batch_number ?? '?'}`
}

/** Totaux des écarts comptés : nombre, valeur des manquants, des excédents, valeur nette. */
function varianceTotals(lines: InventoryLine[]) {
  const gaps = lines.filter((l) => l.difference != null && l.difference !== 0)
  const value = (filter: (v: number) => boolean) => gaps.reduce((sum, l) => {
    const v = l.difference_value == null ? 0 : Number(l.difference_value)
    return filter(v) ? sum + v : sum
  }, 0)
  return {
    count: gaps.length,
    shortages: value((v) => v < 0),
    surpluses: value((v) => v > 0),
    net: value(() => true),
    unvalued: gaps.filter((l) => l.difference_value == null).length,
  }
}

function Header({ inventory: i, lines }: { inventory: Inventory; lines: InventoryLine[] }) {
  const counted = lines.filter((l) => l.counted_quantity != null).length
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">Inventaire {i.inventory_number}</h2>
        <InventoryStatusBadge status={i.status} />
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
        <div><dt className="inline text-slate-600">Compté le : </dt><dd className="inline">{formatDate(i.counted_on)}</dd></div>
        <div><dt className="inline text-slate-600">Étendue : </dt><dd className="inline">{i.scope === 'FULL' ? 'tout le magasin' : 'produits choisis'}</dd></div>
        <div><dt className="inline text-slate-600">Lots comptés : </dt><dd className="inline">{counted} sur {lines.length}</dd></div>
        <div><dt className="inline text-slate-600">Ouvert par : </dt><dd className="inline">{i.started_by_name ?? '—'}, {formatDayTime(i.started_at)}</dd></div>
        {i.submitted_at && <div><dt className="inline text-slate-600">Soumis par : </dt><dd className="inline">{i.submitted_by_name ?? '—'}, {formatDayTime(i.submitted_at)}</dd></div>}
        {i.approved_at && <div><dt className="inline text-slate-600">Validé par : </dt><dd className="inline">{i.approved_by_name ?? '—'}, {formatDayTime(i.approved_at)}</dd></div>}
      </dl>
      {i.note && <p className="text-sm text-slate-700">Remarque : {i.note}</p>}
      {i.status === 'OPEN' && i.returned_at && (
        <p className="rounded-sm border border-amber-300 bg-amber-50 p-2 text-sm text-amber-950">
          Renvoyé au comptage par {i.returned_by_name ?? '—'} le {formatDayTime(i.returned_at)} : {i.return_note}
        </p>
      )}
      {i.status === 'APPROVED' && i.approval_note && <p className="text-sm text-slate-700">Note du valideur : {i.approval_note}</p>}
      {i.status === 'CANCELLED' && (
        <p className="text-sm text-slate-700">Abandonné par {i.cancelled_by_name ?? '—'} le {i.cancelled_at ? formatDayTime(i.cancelled_at) : '—'} : {i.cancel_reason}</p>
      )}
    </div>
  )
}

/** Lignes comptées, en lecture (soumis, validé, abandonné, ou sans droit de compter). */
function LinesTable({ lines, onlyGaps }: { lines: InventoryLine[]; onlyGaps: boolean }) {
  // Les écarts les plus coûteux d'abord.
  const shown = onlyGaps
    ? lines.filter((l) => l.difference != null && l.difference !== 0)
      .sort((a, b) => Math.abs(Number(b.difference_value ?? 0)) - Math.abs(Number(a.difference_value ?? 0)))
    : lines
  if (shown.length === 0) return <p className="text-sm text-slate-600">{onlyGaps ? 'Aucun écart : le stock compté correspond au stock enregistré.' : 'Aucune ligne.'}</p>
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-slate-600">
          <th className="py-2 pr-3 font-medium">Produit et lot</th>
          <th className="py-2 pr-3 text-right font-medium">Théorique</th>
          <th className="py-2 pr-3 text-right font-medium">Compté</th>
          <th className="py-2 pr-3 text-right font-medium">Écart</th>
          <th className="py-2 pr-3 text-right font-medium">Valeur</th>
          <th className="py-2 font-medium">Justification</th>
        </tr>
      </thead>
      <tbody>
        {shown.map((l) => (
          <tr key={l.id} className="border-b border-slate-100 align-top">
            <td className="py-1.5 pr-3">
              {l.product_name}
              <div className="text-xs text-slate-600">{l.product_code} · lot {l.batch_number} · périme le {formatDate(l.expiry_date)}</div>
            </td>
            <td className="py-1.5 pr-3 text-right">{l.theoretical_quantity == null ? '—' : formatQty(l.theoretical_quantity, l.dispensing_unit)}</td>
            <td className="py-1.5 pr-3 text-right">{l.counted_quantity == null ? <Badge tone="amber">À compter</Badge> : formatQty(l.counted_quantity, l.dispensing_unit)}</td>
            <td className={`py-1.5 pr-3 text-right ${l.difference ? 'font-semibold text-red-800' : ''}`}>{l.difference == null ? '—' : l.difference === 0 ? '0' : formatSigned(l.difference)}</td>
            <td className="whitespace-nowrap py-1.5 pr-3 text-right">
              {l.difference ? (l.difference_value == null ? 'coût inconnu' : formatMoney(Number(l.difference_value))) : ''}
              {l.difference && l.unit_cost != null ? <div className="text-xs text-slate-600">{formatUnitCost(Number(l.unit_cost))} l’unité</div> : null}
            </td>
            <td className="py-1.5">
              {l.variance_category && (
                <div>
                  {VARIANCE_LABELS[l.variance_category] ?? l.variance_category}
                  {(l.variance_category === 'THEFT_SUSPECTED' || l.variance_category === 'UNEXPLAINED') && <> <Badge tone="red">À examiner</Badge></>}
                </div>
              )}
              {l.reason && <div className="text-xs text-slate-700">{l.reason}</div>}
              {l.counted_by_name && <div className="text-xs text-slate-600">Compté par {l.counted_by_name}{l.counted_at ? `, ${formatDayTime(l.counted_at)}` : ''}</div>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Valeur saisie si elle existe, sinon le comptage enregistré. */
/** Saisie d'une ligne : heure du comptage physique (première frappe) et stock du lot à cet instant. */
type LineDraft = CountDraft & { countedAt: string; theoretical: number }
type Drafts = Record<string, LineDraft>

function savedDraft(l: InventoryLine): CountDraft {
  return { quantity: l.counted_quantity == null ? '' : String(l.counted_quantity), category: l.variance_category ?? '', reason: l.reason ?? '' }
}

/** Lignes dont la saisie n'est pas encore enregistrée. */
function dirtyLineIds(lines: InventoryLine[], drafts: Drafts): Set<string> {
  return new Set(lines.filter((l) => drafts[l.id] && !sameDraft(drafts[l.id], savedDraft(l))).map((l) => l.id))
}

function sameDraft(a: CountDraft, b: CountDraft) {
  return a.quantity.trim() === b.quantity.trim() && a.category === b.category && a.reason.trim() === b.reason.trim()
}

/** Feuille de comptage du pharmacien : il tape ce qu'il voit, l'écart et la justification apparaissent ensuite. */
function CountSheet({ detail, drafts, setDrafts }: { detail: InventoryDetail; drafts: Drafts; setDrafts: (f: (d: Drafts) => Drafts) => void }) {
  const record = useRecordInventoryCounts()
  const inFlight = useRef(false)
  // Après un renvoi au comptage, tout est déjà compté : on montre toute la feuille.
  const [filter, setFilter] = useState<'todo' | 'all' | 'gaps'>(detail.inventory.returned_at ? 'all' : 'todo')
  const [search, setSearch] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const busy = record.isPending
  const lines = detail.lines
  const draftOf = (l: InventoryLine) => drafts[l.id] ?? savedDraft(l)
  const dirtyIds = dirtyLineIds(lines, drafts)
  const dirty = lines.filter((l) => dirtyIds.has(l.id))
  // Écart : sur le stock du lot à l'heure du comptage pour une saisie nouvelle (la base le relève
  // au même instant), sur le théorique enregistré sinon.
  const theoreticalOf = (l: InventoryLine) => (dirtyIds.has(l.id)
    ? drafts[l.id].theoretical : l.theoretical_quantity ?? Number(l.batch_available ?? 0))
  const differenceOf = (l: InventoryLine) => {
    const q = parseWhole(draftOf(l).quantity)
    return q == null ? null : q - theoreticalOf(l)
  }
  const needle = search.trim().toLowerCase()
  const shown = lines.filter((l) => {
    if (needle && !`${l.product_name} ${l.product_code} ${l.batch_number}`.toLowerCase().includes(needle)) return false
    if (filter === 'todo') return l.counted_quantity == null || dirtyIds.has(l.id)
    if (filter === 'gaps') return (differenceOf(l) ?? 0) !== 0
    return true
  })

  function patch(l: InventoryLine, change: Partial<CountDraft>) {
    record.reset()
    setSaved(null)
    setError(null)
    setDrafts((d) => ({
      ...d,
      [l.id]: { ...(d[l.id] ?? { ...savedDraft(l), countedAt: new Date().toISOString(), theoretical: Number(l.batch_available ?? 0) }), ...change },
    }))
  }

  function save() {
    if (inFlight.current) return
    if (dirty.length === 0) return setError('Rien de nouveau à enregistrer : tapez les quantités comptées.')
    for (const l of dirty) {
      const d = drafts[l.id]
      if (d.quantity.trim() === '') return setError(`${lineLabel(l)} : quantité comptée, 0 si le lot est introuvable.`)
      const problem = checkCountDraft(lineLabel(l), d, d.theoretical)
      if (problem) return setError(problem)
    }
    setError(null)
    inFlight.current = true
    const sent = dirty.map((l) => l.id)
    const counts = dirty.map((l) => {
      const d = drafts[l.id]
      const gap = (parseWhole(d.quantity) ?? 0) - d.theoretical
      return {
        lineId: l.id, quantity: parseWhole(d.quantity) ?? 0, countedAt: d.countedAt,
        reason: gap === 0 ? '' : d.reason, category: (gap === 0 ? '' : d.category) as VarianceCategory | '',
      }
    })
    record.mutateAsync({ inventoryId: detail.inventory.id, counts }).then(() => {
      setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([id]) => !sent.includes(id))))
      setSaved(`${sent.length} ${sent.length > 1 ? 'comptages enregistrés' : 'comptage enregistré'}.`)
    }, () => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <section aria-label="Feuille de comptage" className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <SelectField label="Afficher" className="w-56" value={filter} placeholder="—"
          options={[{ value: 'todo', label: 'Lots à compter' }, { value: 'gaps', label: 'Lots avec un écart' }, { value: 'all', label: 'Tous les lots' }]}
          onChange={(e) => setFilter((e.target.value || 'todo') as typeof filter)} />
        <TextField label="Chercher" className="w-64" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <p className="text-xs text-slate-600">
        Comptez ce qui est sur l’étagère et tapez-le : l’écart avec le stock enregistré apparaît ensuite. Un écart doit être expliqué.
      </p>
      {shown.length === 0 ? (
        <p className="text-sm text-slate-600">{filter === 'todo' ? 'Tous les lots sont comptés.' : 'Aucun lot ne correspond.'}</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-600">
              <th className="py-2 pr-3 font-medium">Produit et lot</th>
              <th className="w-32 py-2 pr-3 font-medium">Compté</th>
              <th className="py-2 pr-3 text-right font-medium">Enregistré</th>
              <th className="py-2 pr-3 text-right font-medium">Écart</th>
              <th className="py-2 font-medium">Justification de l’écart</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => {
              const d = draftOf(l)
              const diff = differenceOf(l)
              const expired = l.expiry_date != null && l.expiry_date < todayIso()
              return (
                <tr key={l.id} className="border-b border-slate-100 align-top">
                  <td className="py-1.5 pr-3">
                    {l.product_name}
                    <div className="text-xs text-slate-600">
                      Lot {l.batch_number} · {expired ? 'périmé' : 'périme'} le {formatDate(l.expiry_date)}{' '}
                      {l.batch_status && (l.batch_status !== 'AVAILABLE' || expired) && <BatchStatusBadge status={l.batch_status} expired={expired} />}
                    </div>
                  </td>
                  <td className="py-1.5 pr-3">
                    <input aria-label={`Compté : ${lineLabel(l)}`} inputMode="numeric" value={d.quantity} disabled={busy}
                      className="w-24 rounded-sm border border-slate-300 px-2 py-1 disabled:bg-slate-100"
                      onChange={(e) => patch(l, { quantity: e.target.value })} />
                    {l.dispensing_unit && <div className="text-xs text-slate-600">{l.dispensing_unit}</div>}
                  </td>
                  <td className="py-1.5 pr-3 text-right">{diff == null ? '—' : formatQty(theoreticalOf(l), l.dispensing_unit)}</td>
                  <td className={`py-1.5 pr-3 text-right ${diff ? 'font-semibold text-red-800' : ''}`}>{diff == null ? '—' : diff === 0 ? '0' : formatSigned(diff)}</td>
                  <td className="py-1.5">
                    {diff != null && diff !== 0 && (
                      <div className="flex flex-wrap gap-2">
                        <select aria-label={`Nature de l’écart : ${lineLabel(l)}`} value={varianceCategories(diff).includes(d.category) ? d.category : ''} disabled={busy}
                          className="rounded-sm border border-slate-300 px-2 py-1 disabled:bg-slate-100"
                          onChange={(e) => patch(l, { category: e.target.value })}>
                          <option value="">— nature de l’écart —</option>
                          {varianceCategories(diff).map((c) => <option key={c} value={c}>{VARIANCE_LABELS[c]}</option>)}
                        </select>
                        <input aria-label={`Explication : ${lineLabel(l)}`} maxLength={300} value={d.reason} disabled={busy}
                          placeholder="ex. 2 boîtes trouvées dans le chariot" className="min-w-48 flex-1 rounded-sm border border-slate-300 px-2 py-1 disabled:bg-slate-100"
                          onChange={(e) => patch(l, { reason: e.target.value })} />
                      </div>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {errorText(record.error, error) && <p role="alert" className="text-sm text-red-800">{errorText(record.error, error)}</p>}
      {saved && <p role="status" className="text-sm text-emerald-900">{saved}</p>}
      <Button variant="module" disabled={busy} onClick={save}>
        {busy ? 'Enregistrement…' : dirty.length > 0 ? `Enregistrer les comptages (${dirty.length})` : 'Enregistrer les comptages'}
      </Button>
      {dirty.length > 0 && <p className="text-xs text-slate-600">Pensez à enregistrer avant de quitter la page : les quantités tapées ne sont pas encore gardées.</p>}
      <p className="text-xs text-slate-600">
        L’écart est calculé sur le stock du lot à l’heure où vous avez tapé la quantité : ce qui sort ensuite pour les soins ne fausse pas le comptage.
      </p>
    </section>
  )
}

/** Lot présent sur l'étagère mais absent de la feuille (noté vide, ou hors des produits choisis). */
function AddBatchForm({ detail, onDone }: { detail: InventoryDetail; onDone: () => void }) {
  const batches = useFacilityBatches(detail.inventory.facility_id)
  const products = useProducts()
  const add = useAddInventoryBatch()
  const inFlight = useRef(false)
  const [batchId, setBatchId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const names = useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p.name])), [products.data])
  const inSheet = new Set(detail.lines.map((l) => l.batch_id))
  const options = (batches.data ?? []).filter((b) => !inSheet.has(b.id))
    .map((b) => ({ value: b.id, label: `${names.get(b.product_id) ?? 'Produit'} · lot ${b.batch_number} · périme le ${formatDate(b.expiry_date)}` }))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr'))
  return (
    <form noValidate aria-label="Ajouter un lot" className="max-w-3xl space-y-2 rounded-sm border border-slate-200 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (!batchId) return setError('Choisissez le lot trouvé sur l’étagère.')
      setError(null)
      inFlight.current = true
      add.mutateAsync({ inventoryId: detail.inventory.id, batchId }).then(onDone, () => undefined).finally(() => { inFlight.current = false })
    }}>
      {batches.isPending || products.isPending ? <p className="text-sm text-slate-600">Chargement…</p>
        : batches.isError || products.isError ? <p role="alert" className="text-sm text-red-800">{(batches.error ?? products.error)?.message}</p> : (
          <SelectField label="Lot trouvé sur l’étagère" value={batchId} disabled={add.isPending} placeholder="— choisir —" options={options}
            onChange={(e) => setBatchId(e.target.value)} />
        )}
      <p className="text-xs text-slate-600">Seulement un lot déjà connu de la pharmacie. Un lot inconnu entre en stock par une réception.</p>
      {(error ?? add.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? add.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={add.isPending}>{add.isPending ? 'Ajout…' : 'Ajouter à la feuille'}</Button>
        <Button variant="outline" disabled={add.isPending} onClick={onDone}>Fermer</Button>
      </div>
    </form>
  )
}

function SubmitBox({ detail, unsaved }: { detail: InventoryDetail; unsaved: number }) {
  const submit = useSubmitInventory()
  const inFlight = useRef(false)
  const [confirming, setConfirming] = useState(false)
  const left = detail.lines.filter((l) => l.counted_quantity == null).length
  const totals = varianceTotals(detail.lines)
  if (left > 0) return <p className="text-sm text-slate-700">Encore {left} {left > 1 ? 'lots' : 'lot'} à compter avant de pouvoir soumettre l’inventaire à la validation.</p>
  if (unsaved > 0) return <p className="text-sm text-slate-700">Enregistrez d’abord vos {unsaved > 1 ? `${unsaved} comptages` : 'comptage'} avant de soumettre l’inventaire.</p>
  return (
    <div className="space-y-2">
      {confirming ? (
        <div role="alertdialog" aria-label="Soumettre l’inventaire" className="space-y-2 rounded-sm border border-slate-300 bg-slate-50 p-3 text-sm">
          <p>
            {totals.count === 0 ? 'Aucun écart.' : `${totals.count} ${totals.count > 1 ? 'écarts' : 'écart'} : manquants ${formatMoney(totals.shortages)}, excédents ${formatMoney(totals.surpluses)}.`}
            {' '}Une fois soumis, l’inventaire ne se modifie plus : le valideur le valide ou vous le renvoie pour recompter.
          </p>
          <div className="flex gap-2">
            <Button variant="module" disabled={submit.isPending}
              onClick={() => {
                if (inFlight.current) return
                inFlight.current = true
                submit.mutateAsync({ id: detail.inventory.id, expectedUpdatedAt: detail.inventory.updated_at })
                  .catch(() => setConfirming(false)).finally(() => { inFlight.current = false })
              }}>
              {submit.isPending ? 'Envoi…' : 'Oui, soumettre à la validation'}
            </Button>
            {!submit.isPending && <Button variant="outline" onClick={() => setConfirming(false)}>Revenir</Button>}
          </div>
        </div>
      ) : (
        <Button variant="module" onClick={() => { submit.reset(); setConfirming(true) }}>Soumettre à la validation…</Button>
      )}
      {submit.error && <p role="alert" className="text-sm text-red-800">{errorText(submit.error)}</p>}
    </div>
  )
}

function CancelForm({ inventory, onDone }: { inventory: Inventory; onDone: () => void }) {
  const cancel = useCancelInventory()
  const inFlight = useRef(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <form noValidate aria-label="Abandonner l’inventaire" className="max-w-xl space-y-2 rounded-sm border border-red-200 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (!reason.trim()) return setError('Indiquez pourquoi l’inventaire est abandonné.')
      setError(null)
      inFlight.current = true
      cancel.mutateAsync({ id: inventory.id, reason, expectedUpdatedAt: inventory.updated_at }).then(onDone, () => undefined)
        .finally(() => { inFlight.current = false })
    }}>
      <TextField label="Motif de l’abandon" value={reason} maxLength={300} disabled={cancel.isPending}
        placeholder="ex. ouvert par erreur" onChange={(e) => setReason(e.target.value)} />
      <p className="text-xs text-slate-600">Rien n’est changé dans le stock. Les comptages restent visibles dans l’inventaire abandonné.</p>
      {errorText(cancel.error, error) && <p role="alert" className="text-sm text-red-800">{errorText(cancel.error, error)}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={cancel.isPending}>{cancel.isPending ? 'Envoi…' : 'Abandonner l’inventaire'}</Button>
        {!cancel.isPending && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

/** Contrôle indépendant : valider (le stock est corrigé) ou renvoyer au comptage. */
function ReviewPanel({ detail }: { detail: InventoryDetail }) {
  const review = useReviewInventory()
  const inFlight = useRef(false)
  const [mode, setMode] = useState<'APPROVE' | 'RETURN' | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const totals = varianceTotals(detail.lines)
  const busy = review.isPending

  function send() {
    if (inFlight.current || !mode) return
    if (mode === 'RETURN' && !note.trim()) return setError('Indiquez ce qu’il faut recompter ou vérifier.')
    setError(null)
    inFlight.current = true
    review.mutateAsync({ id: detail.inventory.id, decision: mode, note, expectedUpdatedAt: detail.inventory.updated_at })
      .then(() => setMode(null), () => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <section aria-label="Validation de l’inventaire" className="max-w-3xl space-y-3 rounded-sm border border-(--mod)/40 p-3">
      <h2 className="font-semibold text-(--mod)">Votre validation</h2>
      <p className="text-sm">
        {totals.count === 0 ? 'Aucun écart entre le stock compté et le stock enregistré.' : (
          <>{totals.count} {totals.count > 1 ? 'écarts' : 'écart'} : manquants <strong>{formatMoney(totals.shortages)}</strong>, excédents <strong>{formatMoney(totals.surpluses)}</strong>, soit <strong>{formatMoney(totals.net)}</strong> au total
            {totals.unvalued > 0 && ` (${totals.unvalued} sans coût connu)`}.</>
        )}
      </p>
      {mode === null ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="module" onClick={() => { review.reset(); setMode('APPROVE') }}>Valider l’inventaire…</Button>
          <Button variant="outline" onClick={() => { review.reset(); setMode('RETURN') }}>Renvoyer au comptage…</Button>
        </div>
      ) : (
        <form noValidate aria-label={mode === 'APPROVE' ? 'Valider l’inventaire' : 'Renvoyer au comptage'} className="space-y-2"
          onSubmit={(e) => { e.preventDefault(); send() }}>
          {mode === 'APPROVE' && (
            <p className="text-sm">
              {totals.count === 0 ? 'Le stock reste tel quel.' : `Le stock sera corrigé de ${totals.count} ${totals.count > 1 ? 'ajustements' : 'ajustement'}, un par écart.`}
              {' '}C’est définitif : une erreur se corrigera par un nouvel inventaire. Si le stock d’un lot a encore baissé depuis le comptage,
              la validation sera refusée : il faudra renvoyer au recomptage.
            </p>
          )}
          <TextField label={mode === 'APPROVE' ? 'Note (facultatif)' : 'Ce qu’il faut recompter ou vérifier'} value={note} maxLength={500} disabled={busy}
            onChange={(e) => setNote(e.target.value)} />
          {errorText(review.error, error) && <p role="alert" className="text-sm text-red-800">{errorText(review.error, error)}</p>}
          <div className="flex gap-2">
            <Button type="submit" variant={mode === 'APPROVE' ? 'module' : 'dark'} disabled={busy}>
              {busy ? 'Envoi…' : mode === 'APPROVE' ? 'Oui, valider et corriger le stock' : 'Renvoyer au comptage'}
            </Button>
            {!busy && <Button variant="outline" onClick={() => { setMode(null); setError(null) }}>Revenir</Button>}
          </div>
        </form>
      )}
    </section>
  )
}

/** Un inventaire : comptage (pharmacien), validation (tiers), ou compte rendu. */
export function PharmacyInventoryPage() {
  const { inventoryId = '' } = useParams()
  const { user } = useAuth()
  const canCount = useCan('pharmacy.inventory')
  const canApprove = useCan('pharmacy.inventory_approve')
  const query = useInventory(inventoryId)
  const [adding, setAdding] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [onlyGaps, setOnlyGaps] = useState(true)
  const [drafts, setDrafts] = useState<Drafts>({})
  const unsaved = query.data ? dirtyLineIds(query.data.lines, drafts).size : 0
  // Prévenir avant de fermer l'onglet avec des quantités tapées mais pas enregistrées.
  useEffect(() => {
    if (unsaved === 0) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  const d = query.data
  const i = d?.inventory
  const me = user?.userId ?? ''
  const participated = !!d && !!i && (i.started_by === me || i.participant_ids.includes(me) || d.lines.some((l) => l.counted_by === me))

  return (
    <ModulePage color="pharmacy" icon="pill" title={i ? `Pharmacie : inventaire ${i.inventory_number}` : 'Pharmacie : inventaire'}>
      <PharmacyNav />
      <p className="mb-3 text-sm"><Link className="text-(--mod) underline" to="/pharmacie/inventaires">← Tous les inventaires</Link></p>
      {query.isPending ? <p className="text-slate-600">Chargement…</p> : query.isError ? <p role="alert" className="text-red-800">{query.error.message}</p> : d && i && (
        <div className="space-y-5">
          <Header inventory={i} lines={d.lines} />
          {i.status === 'OPEN' && canCount ? (
            <>
              <CountSheet key={i.id} detail={d} drafts={drafts} setDrafts={setDrafts} />
              <div className="flex flex-wrap gap-2">
                {!adding && <Button variant="outline" icon="plus" onClick={() => setAdding(true)}>Ajouter un lot trouvé sur l’étagère…</Button>}
                {!cancelling && <Button variant="outline" onClick={() => setCancelling(true)}>Abandonner l’inventaire…</Button>}
              </div>
              {adding && <AddBatchForm detail={d} onDone={() => setAdding(false)} />}
              {cancelling && <CancelForm inventory={i} onDone={() => setCancelling(false)} />}
              <SubmitBox detail={d} unsaved={unsaved} />
            </>
          ) : (
            <>
              {i.status === 'OPEN' && <p className="text-sm text-slate-700">Comptage en cours par la pharmacie.</p>}
              {i.status === 'SUBMITTED' && (canApprove && !participated
                ? <ReviewPanel detail={d} />
                : <p className="text-sm text-slate-700">
                    {canApprove ? 'Vous avez participé à cet inventaire : la validation revient à une autre personne.' : 'En attente de la validation par une personne indépendante (directeur financier).'}
                  </p>)}
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={onlyGaps} onChange={(e) => setOnlyGaps(e.target.checked)} />
                  Afficher seulement les écarts
                </label>
                <LinesTable lines={d.lines} onlyGaps={onlyGaps} />
              </div>
            </>
          )}
        </div>
      )}
    </ModulePage>
  )
}
