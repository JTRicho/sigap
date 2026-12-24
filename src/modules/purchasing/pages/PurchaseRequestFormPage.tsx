import { useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { ErrorText, PurchasingPage } from '../components/Parts'
import { EDITABLE_STATUSES, checkLines, fold, lineTotal, numberInput, parseWhole, type LineDraft } from '../components/purchasingChecks'
import { REQUEST_STATUS_LABELS, formatFcfa, formatNumber } from '../components/purchasingDisplay'
import {
  useHealthProducts, usePurchaseNeeds, useRequest, useServices, useSettings, useSubmitRequest, useUpdateRequest,
} from '../hooks/usePurchasing'
import type { HealthProduct, PurchaseKind, PurchaseNeed, PurchasePriority, RequestDetail } from '../types'

let counter = 0
function newLine(values: Partial<LineDraft> = {}): LineDraft {
  counter += 1
  return { key: `a${counter}`, productId: '', description: '', unitLabel: '', quantity: '', price: '', notes: '', ...values }
}

function isBlank(l: LineDraft): boolean {
  return !l.productId && !l.description.trim() && !l.quantity.trim() && !l.price.trim() && !l.notes.trim()
}

function ArticleLine({ index, kind, line, products, lastPrice, disabled, canRemove, onChange, onRemove }: {
  index: number
  kind: PurchaseKind
  line: LineDraft
  products: HealthProduct[]
  /** Dernier prix payé pour ce produit, quand on le connaît. */
  lastPrice: number | null
  disabled: boolean
  canRemove: boolean
  onChange: (patch: Partial<LineDraft>) => void
  onRemove: () => void
}) {
  const [search, setSearch] = useState('')
  const product = products.find((p) => p.id === line.productId)
  const q = fold(search.trim())
  const options = products.filter((p) => p.id === line.productId || !q || fold(`${p.name} ${p.code}`).includes(q))
  const unit = kind === 'HEALTH' ? (product ? (product.purchase_unit ?? product.dispensing_unit) : '') : line.unitLabel.trim()
  const qty = parseWhole(line.quantity)
  const total = lineTotal(line)
  const price = parseWhole(line.price)
  return (
    <fieldset aria-label={`Article ${index + 1}`} className="space-y-2 rounded-sm border border-slate-200 p-3">
      <legend className="px-1 text-sm font-semibold text-slate-700">Article {index + 1}</legend>
      <div className="grid items-end gap-3 sm:grid-cols-12">
        {kind === 'HEALTH' ? (
          <>
            <TextField label="Chercher" className="sm:col-span-3" type="search" value={search} disabled={disabled} placeholder="nom ou code"
              onChange={(e) => setSearch(e.target.value)} />
            <SelectField label="Produit" className="sm:col-span-5" value={line.productId} disabled={disabled}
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
            <TextField label="Quoi acheter" className="sm:col-span-6" value={line.description} maxLength={200} disabled={disabled}
              placeholder="ex. ramette de papier A4" onChange={(e) => onChange({ description: e.target.value })} />
            <TextField label="Unité" className="sm:col-span-2" value={line.unitLabel} maxLength={30} disabled={disabled}
              placeholder="ex. carton" onChange={(e) => onChange({ unitLabel: e.target.value })} />
          </>
        )}
        <TextField label={`Quantité${kind === 'HEALTH' && unit ? ` (${unit})` : ''}`} className="sm:col-span-2" inputMode="numeric" value={line.quantity}
          disabled={disabled} onChange={(e) => onChange({ quantity: numberInput(e.target.value) })} />
        <TextField label={`Prix pour 1 ${unit || 'unité'}`} className="sm:col-span-2" inputMode="numeric" value={line.price} disabled={disabled}
          placeholder="FCFA estimé" onChange={(e) => onChange({ price: numberInput(e.target.value) })} />
      </div>
      <TextField label="Précision pour le fournisseur, imprimée sur le bon (facultative)" value={line.notes} maxLength={300} disabled={disabled}
        placeholder="modèle, marque, dimensions, référence…" onChange={(e) => onChange({ notes: e.target.value })} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <span>
          {product && product.units_per_purchase_unit > 1 && qty != null && (
            <>Soit {formatNumber(qty * product.units_per_purchase_unit)} × {product.dispensing_unit}. </>
          )}
          {lastPrice != null && <>Dernier prix payé : {formatFcfa(lastPrice)} pour 1 {unit}. </>}
          {total != null && <>Total de la ligne : <strong>{formatFcfa(total)}</strong></>}
          {lastPrice != null && price != null && price > 3 * lastPrice && (
            <strong className="block text-amber-900">Ce prix dépasse trois fois le dernier : est-ce bien le prix pour 1 {unit} ?</strong>
          )}
        </span>
        {canRemove && !disabled && <button type="button" className="text-red-800 underline" onClick={onRemove}>Retirer l’article {index + 1}</button>}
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

/**
 * Demande d'achat. Nouvelle : ?type=sante pour les produits de la pharmacie (pharmacien), sinon tout
 * autre achat. Modification : /achats/demandes/:requestId/modifier.
 */
export function PurchaseRequestFormPage() {
  const { requestId = '' } = useParams()
  const [params] = useSearchParams()
  const { user } = useAuth()
  const pharmacist = useCan('pharmacy.manage_stock')
  const existing = useRequest(requestId, true)
  // Ouvre la saisie à la première relecture réussie, et ne la referme plus.
  const [opened, setOpened] = useState(false)
  if (!opened && existing.isFetchedAfterMount && existing.isSuccess && !existing.isFetching) setOpened(true)
  if (!requestId) {
    const kind: PurchaseKind = params.get('type') === 'sante' ? 'HEALTH' : 'GENERAL'
    if (kind === 'HEALTH' && !pharmacist) {
      return <PurchasingPage title="Achats : nouvelle demande"><ErrorText>Seul le pharmacien demande l’achat de produits de santé.</ErrorText></PurchasingPage>
    }
    return <RequestForm key={kind} kind={kind} existing={null} />
  }
  // On attend la relecture : partir d'une copie ancienne ferait refuser toute la saisie à l'envoi.
  // Une fois ouverte, la saisie reste à l'écran même si une relecture échoue.
  if (!opened || !existing.data) {
    return (
      <PurchasingPage title="Achats : modifier une demande">
        {existing.isError ? <ErrorText>{existing.error.message}</ErrorText> : <p className="text-slate-600">Chargement…</p>}
      </PurchasingPage>
    )
  }
  return <EditGate key={requestId} detail={existing.data} allowed={existing.data.request.kind === 'HEALTH' ? pharmacist : existing.data.request.requested_by === user?.userId} />
}

/** Vérifie une seule fois, à l'ouverture : un changement en cours de saisie est dit par la base à l'envoi. */
function EditGate({ detail, allowed }: { detail: RequestDetail; allowed: boolean }) {
  const [start] = useState(detail)
  const r = start.request
  if (!allowed || !EDITABLE_STATUSES.includes(r.status)) {
    return (
      <PurchasingPage title={`Achats : demande ${r.request_number}`}>
        <ErrorText>
          {allowed ? `Cette demande ne se modifie plus (état : ${REQUEST_STATUS_LABELS[r.status]}).` : 'Seule la personne qui a fait la demande peut la modifier.'}
        </ErrorText>
        <Link to={`/achats/demandes/${r.id}`} className="mt-3 inline-block text-sm underline">Voir la demande {r.request_number}</Link>
      </PurchasingPage>
    )
  }
  return <RequestForm kind={r.kind as PurchaseKind} existing={start} />
}

function RequestForm({ kind, existing }: { kind: PurchaseKind; existing: RequestDetail | null }) {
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
      price: String(i.estimated_unit_price), notes: i.notes ?? '',
    }))
    : [newLine()]))
  const [error, setError] = useState<string | null>(null)
  const busy = save.isPending
  const conflict = save.error instanceof ServiceError && save.error.code === '40001'
  const total = lines.reduce((sum, l) => sum + (lineTotal(l) ?? 0), 0)
  const threshold = settings.data?.highValueThreshold
  const lastReturn = r?.status === 'CHANGES_REQUESTED'
    ? existing?.approvals.filter((a) => a.decision === 'CHANGES_REQUESTED').at(-1) : undefined

  function edited() {
    // Après un refus de la base, une saisie modifiée repart avec un nouvel identifiant.
    if (save.error instanceof ServiceError && save.error.code !== null) {
      save.reset()
      setSubmissionId(crypto.randomUUID())
    }
  }

  function send() {
    if (inFlight.current) return
    if (!reason.trim()) return setError('Expliquez pourquoi cet achat est nécessaire : c’est ce que lira la personne qui valide.')
    if (neededBy && neededBy !== r?.needed_by && neededBy < todayIso()) return setError('La date souhaitée est déjà passée.')
    const problem = checkLines(kind, lines, products.data ?? [])
    if (problem) return setError(problem)
    setError(null)
    inFlight.current = true
    const input = {
      reason, serviceId: serviceId || null, neededBy: neededBy || null, priority,
      lines: lines.map((l) => ({
        productId: health ? l.productId : null, description: l.description, unitLabel: l.unitLabel,
        quantity: parseWhole(l.quantity) ?? 0, estimatedUnitPrice: parseWhole(l.price) ?? 0, notes: l.notes,
      })),
    }
    const sent = r
      ? update.mutateAsync({ ...input, id: r.id, expectedUpdatedAt: r.updated_at })
      : submit.mutateAsync({ ...input, facilityId, kind, submissionId })
    sent.then((saved) => navigate(`/achats/demandes/${saved.id}`, { replace: true }),
      // Seulement après un échec : enregistrée, la demande ne repart pas pendant le changement d'écran.
      () => { inFlight.current = false })
  }

  const title = r ? `Achats : modifier la demande ${r.request_number}`
    : health ? 'Achats : demander des produits de santé' : 'Achats : nouvelle demande d’achat'
  const loading = services.isPending || (health && products.isPending)
  const loadError = services.error ?? (health ? products.error : null)

  return (
    <PurchasingPage title={title}>
      {loading ? <p className="text-slate-600">Chargement…</p> : loadError ? <ErrorText>{loadError.message}</ErrorText> : (
        <form noValidate aria-label={r ? 'Modifier la demande d’achat' : 'Nouvelle demande d’achat'} className="max-w-5xl space-y-4"
          onSubmit={(e) => { e.preventDefault(); send() }} onChange={edited}>
          {lastReturn && (
            <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <strong>{lastReturn.decided_by_name ?? 'La direction'} vous a renvoyé cette demande</strong> : {lastReturn.reason}
            </p>
          )}
          {!health && <p className="text-sm">Pour les médicaments et le matériel de soins, adressez-vous au pharmacien : il fait la demande lui-même.</p>}
          <TextAreaField label="Pourquoi cet achat" rows={2} maxLength={500} value={reason} disabled={busy}
            placeholder={health ? 'ex. réapprovisionnement du mois' : 'ex. l’imprimante de l’accueil est en panne'} onChange={(e) => setReason(e.target.value)} />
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

          <p className="text-sm">Donnez des prix en FCFA, taxes comprises, même approximatifs.</p>
          <div className="space-y-3">
            {lines.map((l, i) => (
              <ArticleLine key={l.key} index={i} kind={kind} line={l} products={products.data ?? []}
                lastPrice={needs.data?.find((n) => n.product_id === l.productId)?.last_unit_cost ?? null} disabled={busy} canRemove={lines.length > 1}
                onChange={(patch) => setLines((all) => all.map((x) => (x.key === l.key ? { ...x, ...patch } : x)))}
                onRemove={() => { edited(); setLines((all) => all.filter((x) => x.key !== l.key)) }} />
            ))}
            {!busy && lines.length < 100 && (
              <Button variant="outline" icon="plus" onClick={() => { edited(); setLines((all) => [...all, newLine()]) }}>Ajouter un article</Button>
            )}
          </div>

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
            {!busy && <Link to={r ? `/achats/demandes/${r.id}` : '/achats/demandes'} className="inline-flex items-center px-3 text-sm underline">Annuler</Link>}
          </div>
        </form>
      )}
    </PurchasingPage>
  )
}
