import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { EntryList } from '@/core/ui/EntryList'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import {
  useHealthProducts, usePurchaseNeeds, useServices, useSettings, useSubmitRequest, useUpdateRequest,
} from '../hooks/usePurchasing'
import type { HealthProduct, PurchaseKind, PurchaseNeed, PurchasePriority, RequestDetail } from '../types'
import { ErrorText } from './Parts'
import { checkLines, fold, lineIssue, lineTotal, numberInput, parseWhole, type LineDraft } from './purchasingChecks'
import { formatFcfa, formatNumber } from './purchasingDisplay'

let counter = 0
function newLine(values: Partial<LineDraft> = {}): LineDraft {
  counter += 1
  return { key: `a${counter}`, productId: '', description: '', unitLabel: '', quantity: '', price: '', notes: '', ...values }
}

function isBlank(l: LineDraft): boolean {
  return !l.productId && !l.description.trim() && !l.unitLabel.trim() && !l.quantity.trim() && !l.price.trim() && !l.notes.trim()
}

/** Unité dans laquelle l'article se demande et se paie. */
function unitOf(kind: PurchaseKind, line: LineDraft, product: HealthProduct | undefined): string {
  if (kind === 'GENERAL') return line.unitLabel.trim()
  return product ? (product.purchase_unit ?? product.dispensing_unit) : ''
}

/** Prix sans doute donné pour la mauvaise unité : à lire aussi quand l'article est replié. */
function PriceWarning({ line, lastPrice, unit }: { line: LineDraft; lastPrice: number | null; unit: string }) {
  const price = parseWhole(line.price)
  if (lastPrice == null || price == null || price <= 3 * lastPrice) return null
  return <strong className="block text-xs text-amber-900">Ce prix dépasse trois fois le dernier : est-ce bien le prix pour 1 {unit} ?</strong>
}

function ArticleLine({ rank, kind, line, products, lastPrice, onChange }: {
  rank: number
  kind: PurchaseKind
  line: LineDraft
  products: HealthProduct[]
  /** Dernier prix payé pour ce produit, quand on le connaît. */
  lastPrice: number | null
  onChange: (patch: Partial<LineDraft>) => void
}) {
  const [search, setSearch] = useState('')
  const product = products.find((p) => p.id === line.productId)
  const q = fold(search.trim())
  const options = products.filter((p) => p.id === line.productId || !q || fold(`${p.name} ${p.code}`).includes(q))
  const unit = unitOf(kind, line, product)
  const qty = parseWhole(line.quantity)
  const total = lineTotal(line)
  return (
    <fieldset aria-label={`Article ${rank}`} className="space-y-2">
      <legend className="mb-2 text-sm font-semibold text-slate-800">Article {rank}</legend>
      <div className="grid items-end gap-3 sm:grid-cols-12">
        {kind === 'HEALTH' ? (
          <>
            <TextField label="Chercher" className="sm:col-span-3" type="search" value={search} placeholder="nom ou code"
              onChange={(e) => setSearch(e.target.value)} />
            <SelectField label="Produit" className="sm:col-span-5" value={line.productId}
              placeholder={options.length === 0 ? '— aucun produit trouvé —' : '— choisir —'}
              options={options.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
              onChange={(e) => onChange({
                productId: e.target.value,
                // Quantité et prix valaient pour l'unité de l'ancien produit (boîte, comprimé…).
                ...(line.productId ? { quantity: '', price: '' } : {}),
              })} />
          </>
        ) : (
          <>
            <TextField label="Matériel ou équipement" className="sm:col-span-7" value={line.description} maxLength={200}
              placeholder="ex. tensiomètre électronique, imprimante" onChange={(e) => onChange({ description: e.target.value })} />
            <TextField label="Unité" className="sm:col-span-3" value={line.unitLabel} maxLength={30}
              placeholder="ex. pièce, carton" onChange={(e) => onChange({ unitLabel: e.target.value })} />
          </>
        )}
        <TextField label={`Quantité${kind === 'HEALTH' && unit ? ` (${unit})` : ''}`} className="sm:col-span-2" inputMode="numeric" value={line.quantity}
          onChange={(e) => onChange({ quantity: numberInput(e.target.value) })} />
        {kind === 'HEALTH' && (
          <TextField label={`Prix pour 1 ${unit || 'unité'}`} className="sm:col-span-2" inputMode="numeric" value={line.price}
            placeholder="FCFA estimé" onChange={(e) => onChange({ price: numberInput(e.target.value) })} />
        )}
      </div>
      <TextField label="Précisions : modèle, taille, marque (facultatives)" value={line.notes} maxLength={300}
        placeholder="ex. brassard adulte, 220 volts" onChange={(e) => onChange({ notes: e.target.value })} />
      <div className="text-xs text-slate-600">
        {product && product.units_per_purchase_unit > 1 && qty != null && (
          <>Soit {formatNumber(qty * product.units_per_purchase_unit)} × {product.dispensing_unit}. </>
        )}
        {lastPrice != null && <>Dernier prix payé : {formatFcfa(lastPrice)} pour 1 {unit}. </>}
        {total != null && <>Total de la ligne : <strong>{formatFcfa(total)}</strong></>}
        <PriceWarning line={line} lastPrice={lastPrice} unit={unit} />
      </div>
    </fieldset>
  )
}

/** Produits passés sous leur minimum : une proposition que le pharmacien ajuste. */
function Suggestions({ needs, lines, onAdd }: { needs: PurchaseNeed[]; lines: LineDraft[]; onAdd: (needs: PurchaseNeed[]) => void }) {
  const left = needs.filter((n) => n.suggested_quantity > 0 && !lines.some((l) => l.productId === n.product_id))
  if (left.length === 0) return null
  return (
    <div className="space-y-2 rounded-sm border border-slate-300 bg-slate-50 p-3 text-sm">
      <p>
        <strong>{left.length === 1 ? 'Un produit est' : `${left.length} produits sont`} sous le stock minimum</strong> et pas encore demandé{left.length > 1 ? 's' : ''} en quantité suffisante :
      </p>
      <ul className="list-disc pl-5 text-xs text-slate-700">
        {left.slice(0, 8).map((n) => (
          <li key={n.product_id}>{n.name} : {formatNumber(n.quantity_available)} en stock pour un minimum de {formatNumber(n.minimum_stock)}, proposer {formatNumber(n.suggested_quantity)} × {n.unit_label}</li>
        ))}
        {left.length > 8 && <li>et {left.length - 8} autres</li>}
      </ul>
      <Button variant="outline" icon="plus" onClick={() => onAdd(left)}>{left.length > 1 ? 'Ajouter ces produits' : 'Ajouter ce produit'}</Button>
    </div>
  )
}

/** Formulaire d'une demande d'achat, sans son cadre. Un matériel se demande sans prix : les achats l'indiquent. */
export function PurchaseRequestForm({ kind, existing }: { kind: PurchaseKind; existing: RequestDetail | null }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const facilityId = user?.facilityId ?? ''
  const health = kind === 'HEALTH'
  const isDirector = useCan('purchasing.approve_high')
  const r = existing?.request
  const services = useServices(facilityId)
  const products = useHealthProducts(health)
  const needs = usePurchaseNeeds(facilityId, health)
  const settings = useSettings()
  const submit = useSubmitRequest()
  const update = useUpdateRequest()
  const save = existing ? update : submit
  const inFlight = useRef(false)
  const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID())
  const [serviceId, setServiceId] = useState(r?.service_id ?? '')
  const [priority, setPriority] = useState<PurchasePriority>((r?.priority as PurchasePriority | undefined) ?? 'NORMAL')
  const [neededBy, setNeededBy] = useState(r?.needed_by ?? '')
  const [reason, setReason] = useState(r?.reason ?? '')
  const [lines, setLines] = useState<LineDraft[]>(() => (existing
    ? existing.items.map((i) => newLine({
      productId: i.product_id ?? '', description: i.description, unitLabel: i.unit_label, quantity: String(i.quantity),
      price: health ? String(i.estimated_unit_price ?? '') : '', notes: i.notes ?? '',
    }))
    : [newLine()]))
  const [error, setError] = useState<string | null>(null)
  const busy = save.isPending
  const conflict = save.error instanceof ServiceError && save.error.code === '40001'
  const total = lines.reduce((sum, l) => sum + (lineTotal(l) ?? 0), 0)
  const threshold = settings.data?.highValueThreshold
  const lastReturn = r?.status === 'CHANGES_REQUESTED'
    ? existing?.approvals.filter((a) => a.decision === 'CHANGES_REQUESTED').at(-1) : undefined

  const lastPriceOf = (l: LineDraft) => needs.data?.find((n) => n.product_id === l.productId)?.last_unit_cost ?? null

  const issueOf = (l: LineDraft) => lineIssue(kind, l, lines.filter((x) => x.key !== l.key), products.data ?? [])

  function summary(l: LineDraft) {
    const product = health ? products.data?.find((p) => p.id === l.productId) : undefined
    const unit = unitOf(kind, l, product)
    const qty = parseWhole(l.quantity) ?? 0
    const lineSum = health ? lineTotal(l) : null
    return {
      title: product?.name ?? (l.description.trim() || 'Article à préciser'),
      details: [
        unit ? `${formatNumber(qty)} × ${unit}` : `quantité ${formatNumber(qty)}`,
        product && product.units_per_purchase_unit > 1 && `soit ${formatNumber(qty * product.units_per_purchase_unit)} × ${product.dispensing_unit}`,
        lineSum != null && `total ${formatFcfa(lineSum)}`,
        l.notes.trim(),
      ].filter(Boolean).join(', '),
      missing: issueOf(l) ?? undefined,
    }
  }

  function edited() {
    // Après un refus de la base, une saisie modifiée repart avec un nouvel identifiant.
    if (save.error instanceof ServiceError && save.error.code !== null) {
      save.reset()
      setSubmissionId(crypto.randomUUID())
    }
  }

  function send() {
    if (inFlight.current) return
    if (!reason.trim()) return setError('Expliquez pourquoi cette demande est nécessaire : c’est ce que lira la personne qui valide.')
    if (neededBy && neededBy !== r?.needed_by && neededBy < todayIso()) return setError('La date souhaitée est déjà passée.')
    // Un dernier article ouvert mais laissé vide ne compte pas.
    const kept = lines.length > 1 && isBlank(lines[lines.length - 1]) ? lines.slice(0, -1) : lines
    const problem = checkLines(kind, kept, products.data ?? [])
    if (problem) return setError(problem)
    setError(null)
    inFlight.current = true
    const input = {
      reason, serviceId: serviceId || null, neededBy: neededBy || null, priority,
      lines: kept.map((l) => ({
        productId: health ? l.productId : null, description: l.description, unitLabel: l.unitLabel,
        quantity: parseWhole(l.quantity) ?? 0, estimatedUnitPrice: health ? parseWhole(l.price) ?? 0 : null, notes: l.notes,
      })),
    }
    const sent = r
      ? update.mutateAsync({ ...input, id: r.id, expectedUpdatedAt: r.updated_at })
      : submit.mutateAsync({ ...input, facilityId, kind, submissionId })
    sent.then((saved) => navigate(`/achats/demandes/${saved.id}`, { replace: true }),
      // Seulement après un échec : enregistrée, la demande ne repart pas pendant le changement d'écran.
      () => { inFlight.current = false })
  }

  const loading = services.isPending || (health && products.isPending)
  // Une relecture qui échoue ne remplace pas la saisie : les listes déjà lues restent.
  const loadError = [services, ...(health ? [products] : [])].find((q) => q.isLoadingError)?.error

  if (loading) return <p className="text-slate-600">Chargement…</p>
  if (loadError) return <ErrorText>{loadError.message}</ErrorText>
  return (
    <form noValidate aria-label={r ? 'Modifier la demande d’achat' : 'Nouvelle demande d’achat'} className="max-w-5xl space-y-4"
      onSubmit={(e) => { e.preventDefault(); send() }} onChange={edited}>
      {lastReturn && (
        <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <strong>{lastReturn.decided_by_name ?? 'La direction'} vous a renvoyé cette demande</strong> : {lastReturn.reason}
        </p>
      )}
      <TextAreaField label="Pourquoi cette demande" rows={2} maxLength={500} value={reason} disabled={busy}
        placeholder={health ? 'ex. réapprovisionnement du mois' : 'ex. le tensiomètre de la salle 2 est en panne'} onChange={(e) => setReason(e.target.value)} />
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField label="Service concerné (facultatif)" value={serviceId} disabled={busy} placeholder="— toute la clinique —"
          options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setServiceId(e.target.value)} />
        <TextField label="Souhaité pour le (facultatif)" type="date" min={todayIso()} value={neededBy} disabled={busy}
          onChange={(e) => setNeededBy(e.target.value)} />
        <SelectField label="Priorité" value={priority} disabled={busy}
          options={[{ value: 'NORMAL', label: 'Normale' }, { value: 'URGENT', label: 'Urgente' }]}
          onChange={(e) => setPriority((e.target.value || 'NORMAL') as PurchasePriority)} />
      </div>

      {health && needs.data && !busy && (
        <Suggestions needs={needs.data} lines={lines} onAdd={(list) => {
          edited()
          setLines((all) => [
            ...all.filter((l) => !isBlank(l)),
            ...list.map((n) => newLine({
              productId: n.product_id, quantity: String(n.suggested_quantity), price: n.last_unit_cost ? String(n.last_unit_cost) : '',
            })),
          ])
        }} />
      )}
      {health && needs.isError && <p className="text-xs text-slate-600">Les produits sous le stock minimum n’ont pas pu être lus : ajoutez-les à la main.</p>}

      {health && <p className="text-sm">Donnez des prix en FCFA, taxes comprises, même approximatifs.</p>}
      <fieldset disabled={busy} aria-label="Articles demandés" className="min-w-0">
        <EntryList
          entries={lines}
          onChange={(next) => { edited(); setLines(next) }}
          create={newLine}
          startOpen={!existing}
          confirmOnEnter
          max={100}
          noun="article"
          confirmLabel="Ajouter à la demande"
          problemOf={issueOf}
          summaryOf={summary}
          // Article ouvert : le formulaire le dit déjà.
          noticeOf={(l, folded) => folded && health && (
            <PriceWarning line={l} lastPrice={lastPriceOf(l)} unit={unitOf(kind, l, products.data?.find((p) => p.id === l.productId))} />
          )}
          renderForm={(l, rank, change) => (
            <ArticleLine rank={rank} kind={kind} line={l} products={products.data ?? []} lastPrice={lastPriceOf(l)}
              onChange={(patch) => change({ ...l, ...patch })} />
          )}
        />
      </fieldset>

      {health && (
        <div className="space-y-1 rounded-sm bg-slate-50 p-3 text-sm">
          <p>Total estimé, taxes comprises : <strong>{formatFcfa(total)}</strong></p>
          {threshold != null && total > 0 && (
            <p className="text-xs text-slate-700">
              {isDirector ? 'Il faudra l’accord du directeur financier : vous ne validez pas votre propre demande.' : total >= threshold
                ? `À partir de ${formatFcfa(threshold)}, il faudra l’accord du directeur financier et celui du directeur.`
                : 'Il faudra l’accord du directeur financier ou celui du directeur.'}
            </p>
          )}
        </div>
      )}

      {(error ?? save.error?.message) && (
        <ErrorText>
          {error ?? save.error?.message}
          {!error && conflict && r && (
            <> Votre saisie est gardée ici ; <Link to={`/achats/demandes/${r.id}`} className="underline">ouvrez la demande</Link> pour voir son état actuel, puis revenez la modifier.</>
          )}
        </ErrorText>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : r ? 'Renvoyer la demande' : 'Envoyer la demande'}</Button>
        {!busy && <Link to={r ? `/achats/demandes/${r.id}` : '/demandes'} className="inline-flex items-center px-3 text-sm underline">Annuler</Link>}
      </div>
    </form>
  )
}
