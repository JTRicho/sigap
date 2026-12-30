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
import { CATEGORY_LABELS, formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { categoryOptions, inCategory } from '@/modules/store/components/storeDisplay'
import { useStock } from '@/modules/store/hooks/useStore'
import type { StockRow } from '@/modules/store/types'
import {
  useHealthProducts, useServices, useStoreNeeds, useSubmitRequest, useUpdateRequest,
} from '../hooks/usePurchasing'
import type { HealthProduct, PurchaseKind, PurchasePriority, RequestDetail } from '../types'
import { ErrorText } from './Parts'
import { checkLines, fold, lineIssue, numberInput, parseWhole, type LineDraft } from './purchasingChecks'
import { formatNumber } from './purchasingDisplay'

let counter = 0
function newLine(values: Partial<LineDraft> = {}): LineDraft {
  counter += 1
  return { key: `a${counter}`, productId: '', storeItemId: '', description: '', unitLabel: '', quantity: '', notes: '', ...values }
}

function isBlank(l: LineDraft): boolean {
  return !l.productId && !l.storeItemId && !l.description.trim() && !l.unitLabel.trim() && !l.quantity.trim() && !l.notes.trim()
}

/** Saisie préparée ailleurs : article demandé à un service du magasin, mais pas tenu en stock. */
export interface PurchasePrefill {
  reason: string
  serviceId: string | null
  lines: Pick<LineDraft, 'description' | 'unitLabel' | 'quantity' | 'notes'>[]
}

/** Unité dans laquelle l'article se demande et se paie. */
function unitOf(kind: PurchaseKind, line: LineDraft, product: HealthProduct | undefined, item: StockRow | undefined): string {
  if (item) return item.purchase_unit ?? item.unit_label
  if (kind === 'GENERAL') return line.unitLabel.trim()
  return product ? (product.purchase_unit ?? product.dispensing_unit) : ''
}

function ArticleLine({ rank, kind, line, products, storeItems, onChange }: {
  rank: number
  kind: PurchaseKind
  line: LineDraft
  products: HealthProduct[]
  /** Fournitures tenues au magasin, que seul le magasinier peut choisir. */
  storeItems: StockRow[]
  onChange: (patch: Partial<LineDraft>) => void
}) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const product = products.find((p) => p.id === line.productId)
  const q = fold(search.trim())
  const options = products.filter((p) => p.id === line.productId || ((!q || fold(`${p.name} ${p.code}`).includes(q)) && (!category || p.category === category)))
  const item = storeItems.find((i) => i.item_id === line.storeItemId)
  const unit = unitOf(kind, line, product, item)
  const qty = parseWhole(line.quantity)
  return (
    <fieldset aria-label={`Article ${rank}`} className="space-y-2">
      <legend className="mb-2 text-sm font-semibold text-slate-800">Article {rank}</legend>
      <div className="grid items-end gap-3 sm:grid-cols-12">
        {kind === 'HEALTH' ? (
          <>
            <TextField label="Chercher" className="sm:col-span-3" type="search" value={search} placeholder="nom ou code"
              onChange={(e) => setSearch(e.target.value)} />
            <SelectField label="Catégorie" className="sm:col-span-3" value={category} placeholder="Toutes"
              options={Object.entries(CATEGORY_LABELS).filter(([c]) => products.some((p) => p.category === c)).map(([value, label]) => ({ value, label }))} onChange={(e) => setCategory(e.target.value)} />
            <SelectField label="Produit" className="sm:col-span-6" value={line.productId}
              placeholder={options.length === 0 ? '— aucun produit trouvé —' : '— choisir —'}
              options={options.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
              onChange={(e) => onChange({
                productId: e.target.value,
                // La quantité valait pour l'unité de l'ancien produit (boîte, comprimé…).
                ...(line.productId ? { quantity: '' } : {}),
              })} />
          </>
        ) : (
          <>
            {storeItems.length > 0 && (
              <SelectField label="Catégorie" className="sm:col-span-4" value={category} placeholder="Toutes" options={categoryOptions(storeItems)} onChange={(e) => setCategory(e.target.value)} />
            )}
            {(storeItems.length > 0 || line.storeItemId) && (
              <SelectField label="Article tenu au magasin" className="sm:col-span-8" value={line.storeItemId} placeholder="— un autre article, écrit ci-dessous —"
                options={[
                  ...(line.storeItemId && !item ? [{ value: line.storeItemId, label: `${line.description} (plus tenu au magasin)` }] : []),
                  ...storeItems.filter((i) => i.item_id === line.storeItemId || inCategory(i, category)).map((i) => ({ value: i.item_id, label: i.name })),
                ]}
                onChange={(e) => onChange({ storeItemId: e.target.value, ...(line.storeItemId ? { quantity: '' } : {}) })} />
            )}
            {!line.storeItemId && <TextField label="Article demandé" className="sm:col-span-7" value={line.description} maxLength={200}
              placeholder="ex. tensiomètre électronique, imprimante" onChange={(e) => onChange({ description: e.target.value })} />}
            {!line.storeItemId && <TextField label="Unité" className="sm:col-span-3" value={line.unitLabel} maxLength={30}
              placeholder="ex. pièce, carton" onChange={(e) => onChange({ unitLabel: e.target.value })} />}
          </>
        )}
        <TextField label={`Quantité${(kind === 'HEALTH' || item) && unit ? ` (${unit})` : ''}`} className="sm:col-span-2" inputMode="numeric" value={line.quantity}
          onChange={(e) => onChange({ quantity: numberInput(e.target.value) })} />
      </div>
      <TextField label="Précisions : modèle, taille, marque (facultatives)" value={line.notes} maxLength={300}
        placeholder="ex. brassard adulte, 220 volts" onChange={(e) => onChange({ notes: e.target.value })} />
      <div className="text-xs text-slate-600">
        {product && product.units_per_purchase_unit > 1 && qty != null && (
          <>Soit {formatNumber(qty * product.units_per_purchase_unit)} × {product.dispensing_unit}.</>
        )}
        {item && item.units_per_purchase_unit > 1 && qty != null && (
          <>Soit {formatNumber(qty * item.units_per_purchase_unit)} × {item.unit_label}.</>
        )}
      </div>
    </fieldset>
  )
}

/** Article du magasin à racheter. */
interface Suggestion {
  key: string
  name: string
  available: string
  level: number
  leadDays: number | null
  quantity: number
  unit: string
  line: Partial<LineDraft>
}

/** Articles passés sous leur seuil : une proposition que le demandeur ajuste. */
function Suggestions({ all, lines, onAdd }: { all: Suggestion[]; lines: LineDraft[]; onAdd: (list: Suggestion[]) => void }) {
  const left = all.filter((n) => n.quantity > 0 && !lines.some((l) => l.productId === n.key || l.storeItemId === n.key))
  if (left.length === 0) {
    // Venu acheter ce qui manque : ne pas laisser croire à un oubli.
    return all.some((n) => n.quantity === 0) && lines.every(isBlank)
      ? <p role="status" className="text-sm text-slate-700">Tout ce qu’il faut racheter est déjà demandé ou commandé.</p> : null
  }
  const s = left.length > 1 ? 's' : ''
  return (
    <div className="space-y-2 rounded-sm border border-slate-300 bg-slate-50 p-3 text-sm">
      <p>
        <strong>{left.length === 1 ? 'Un article est' : `${left.length} articles sont`} à racheter</strong> et pas encore demandé{s} en quantité suffisante :
      </p>
      <ul className="list-disc pl-5 text-xs text-slate-700">
        {left.slice(0, 8).map((n) => (
          <li key={n.key}>{n.name}. Disponible : {n.available} ; achat proposé à {formatNumber(n.level)}. À acheter : {formatNumber(n.quantity)} × {n.unit}{n.leadDays != null && `, livré d’habitude en ${n.leadDays} ${n.leadDays > 1 ? 'jours' : 'jour'}`}</li>
        ))}
        {left.length > 8 && <li>et {left.length - 8} autres</li>}
      </ul>
      <Button variant="outline" icon="plus" onClick={() => onAdd(left)}>{left.length > 1 ? 'Ajouter ces articles' : 'Ajouter cet article'}</Button>
    </div>
  )
}

/**
 * Formulaire d'une demande d'achat, sans son cadre et toujours sans prix : les achats les indiquent.
 * Une demande porte sur une seule catégorie, médicale ou non : elle décide de qui donne l'avis.
 */
export function PurchaseRequestForm({ kind, existing, category, prefill }: {
  kind: PurchaseKind
  existing: RequestDetail | null
  /** Catégorie déjà fixée par le type de demande choisi (vrai : médicale). */
  category?: boolean
  prefill?: PurchasePrefill
}) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const facilityId = user?.facilityId ?? ''
  const health = kind === 'HEALTH'
  const storekeeper = useCan('store.issue')
  const director = useCan('purchasing.approve_high')
  const doctor = useCan('purchasing.advise_medical')
  const finance = useCan('purchasing.approve')
  const r = existing?.request
  const services = useServices(facilityId)
  const products = useHealthProducts(health)
  const storeNeeds = useStoreNeeds(facilityId, storekeeper)
  const stock = useStock(!health && storekeeper ? facilityId : '')
  const submit = useSubmitRequest()
  const update = useUpdateRequest()
  const save = existing ? update : submit
  const inFlight = useRef(false)
  const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID())
  const [serviceId, setServiceId] = useState(r?.service_id ?? prefill?.serviceId ?? '')
  const [priority, setPriority] = useState<PurchasePriority>((r?.priority as PurchasePriority | undefined) ?? 'NORMAL')
  const [neededBy, setNeededBy] = useState(r?.needed_by ?? '')
  const [reason, setReason] = useState(r?.reason ?? prefill?.reason ?? '')
  // Pas de choix d'avance : c'est au demandeur de dire la catégorie.
  const [medical, setMedical] = useState<boolean | null>(health ? true : r?.medical ?? category ?? null)
  const [lines, setLines] = useState<LineDraft[]>(() => (existing
    ? existing.items.map((i) => newLine({
      productId: i.product_id ?? '', storeItemId: health ? '' : i.store_item_id ?? '', description: i.description, unitLabel: i.unit_label,
      quantity: String(i.quantity), notes: i.notes ?? '',
    }))
    : prefill?.lines.length ? prefill.lines.map((l) => newLine(l)) : [newLine()]))
  const [error, setError] = useState<string | null>(null)
  const busy = save.isPending
  const conflict = save.error instanceof ServiceError && save.error.code === '40001'
  const supplies = (stock.data ?? []).filter((i) => i.kind === 'GENERAL' && i.status === 'ACTIVE')
  const itemOf = (l: LineDraft) => supplies.find((i) => i.item_id === l.storeItemId)
  const suggestions: Suggestion[] = (storeNeeds.data ?? []).filter((n) => (health ? n.product_id !== null : n.kind === 'GENERAL')).map((n) => ({
    key: n.product_id ?? n.item_id, name: n.name, available: formatQty(n.quantity_available, n.stock_unit), level: n.order_level, leadDays: n.lead_days, quantity: n.suggested_quantity, unit: n.unit_label,
    line: health ? { productId: n.product_id ?? '' } : { storeItemId: n.item_id, description: n.name },
  }))
  const lastReturn = r?.status === 'CHANGES_REQUESTED'
    ? existing?.approvals.filter((a) => a.decision === 'CHANGES_REQUESTED').at(-1) : undefined

  // Une fois le stock lu : un article retiré depuis ne s'achète plus.
  const goneItem = (l: LineDraft) => l.storeItemId !== '' && stock.isSuccess && !itemOf(l)
  const issueOf = (l: LineDraft) => (medical && l.storeItemId ? 'cette fourniture du magasin n’est pas un article médical : retirez-la, ou changez la catégorie.'
    : goneItem(l) ? 'cet article n’est plus tenu au magasin : choisissez-en un autre, ou écrivez-le.'
    : lineIssue(kind, l, lines.filter((x) => x.key !== l.key), products.data ?? []))

  function summary(l: LineDraft) {
    const product = health ? products.data?.find((p) => p.id === l.productId) : undefined
    const item = itemOf(l)
    const unit = unitOf(kind, l, product, item)
    const qty = parseWhole(l.quantity) ?? 0
    return {
      title: product?.name ?? item?.name ?? (l.description.trim() || 'Article à préciser'),
      details: [
        unit ? `${formatNumber(qty)} × ${unit}` : `quantité ${formatNumber(qty)}`,
        product && product.units_per_purchase_unit > 1 && `soit ${formatNumber(qty * product.units_per_purchase_unit)} × ${product.dispensing_unit}`,
        item && item.units_per_purchase_unit > 1 && `soit ${formatNumber(qty * item.units_per_purchase_unit)} × ${item.unit_label}`,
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
    if (!reason.trim()) return setError('Expliquez pourquoi cette demande est nécessaire : c’est ce que liront ceux qui donnent leur avis et leur accord.')
    if (medical === null) return setError('Dites si ces articles sont médicaux ou non : c’est ce qui décide de qui donne son avis.')
    if (neededBy && neededBy !== r?.needed_by && neededBy < todayIso()) return setError('La date souhaitée est déjà passée.')
    // Un dernier article ouvert mais laissé vide ne compte pas.
    const kept = lines.length > 1 && isBlank(lines[lines.length - 1]) ? lines.slice(0, -1) : lines
    const wrong = kept.findIndex((l) => (medical && l.storeItemId) || goneItem(l))
    const problem = wrong >= 0 ? `Article ${wrong + 1} : ${issueOf(kept[wrong])}` : checkLines(kind, kept, products.data ?? [])
    if (problem) return setError(problem)
    setError(null)
    inFlight.current = true
    const input = {
      reason, serviceId: serviceId || null, neededBy: neededBy || null, priority, medical,
      lines: kept.map((l) => ({
        productId: health ? l.productId : null, storeItemId: l.storeItemId || null, description: l.description, unitLabel: l.unitLabel,
        quantity: parseWhole(l.quantity) ?? 0, notes: l.notes,
      })),
    }
    const sent = r
      ? update.mutateAsync({ ...input, id: r.id, expectedUpdatedAt: r.updated_at })
      : submit.mutateAsync({ ...input, facilityId, kind, submissionId })
    sent.then((saved) => navigate(`/achats/demandes/${saved.id}`, { replace: true }),
      // Seulement après un échec : enregistrée, la demande ne repart pas pendant le changement d'écran.
      () => { inFlight.current = false })
  }

  const pickStock = !health && storekeeper
  const loading = services.isPending || (health && products.isPending) || (pickStock && stock.isPending)
  // Une relecture qui échoue ne remplace pas la saisie : les listes déjà lues restent.
  const loadError = [services, ...(health ? [products] : []), ...(pickStock ? [stock] : [])].find((q) => q.isLoadingError)?.error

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

      {!health && category === undefined && (
        <fieldset disabled={busy} className="space-y-1 text-sm">
          <legend className="mb-1 font-semibold text-(--mod)">Catégorie des articles</legend>
          {[
            { value: false, label: 'Non médicaux', hint: 'bureau, entretien, informatique, mobilier…' },
            { value: true, label: 'Médicaux', hint: 'tensiomètre, lit d’examen, instruments…' },
          ].map((c) => (
            <label key={c.label} className="flex items-baseline gap-2">
              <input type="radio" name="categorie" checked={medical === c.value} onChange={() => setMedical(c.value)} />
              <span><strong>{c.label}</strong> <span className="text-slate-600">({c.hint})</span></span>
            </label>
          ))}
          <p className="text-xs text-slate-600">Une demande porte sur une seule catégorie : pour les deux, faites deux demandes.</p>
        </fieldset>
      )}

      {(health || !medical) && !busy && (
        <Suggestions all={suggestions} lines={lines} onAdd={(list) => {
          edited()
          // Les fournitures du magasin sont toutes non médicales.
          if (!health) setMedical(false)
          setLines((all) => [
            ...all.filter((l) => !isBlank(l)),
            ...list.map((n) => newLine({ ...n.line, quantity: String(n.quantity) })),
          ])
        }} />
      )}
      {storeNeeds.isError && <p className="text-xs text-slate-600">Les articles au seuil critique n’ont pas pu être lus : ajoutez-les à la main.</p>}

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
          renderForm={(l, rank, change) => (
            <ArticleLine rank={rank} kind={kind} line={l} products={products.data ?? []} storeItems={medical && !l.storeItemId ? [] : supplies}
              onChange={(patch) => change({ ...l, ...patch })} />
          )}
        />
      </fieldset>

      <p className="text-xs text-slate-700">
        Vous ne donnez pas de prix : le responsable des achats les indiquera.{' '}
        {medical !== null && ((medical ? doctor : finance) && !director
          ? <>Votre demande ira ensuite au directeur, qui approuvera l’achat.</>
          : <>Le {medical ? 'médecin-chef' : 'directeur financier'} donnera ensuite son avis, puis le directeur approuvera l’achat.</>)}
      </p>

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
