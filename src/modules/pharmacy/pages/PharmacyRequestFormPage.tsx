import { type ReactNode, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { safeReturn } from '@/modules/laboratory/components/labPaths'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { PharmacyNav } from '../components/PharmacyNav'
import { EDITABLE_REQUEST_STATUSES, checkRequestLines, parseWhole, type RequestLineDraft as LineDraft } from '../components/pharmacyChecks'
import { REQUEST_STATUS_LABELS, formatQty, patientLabel } from '../components/pharmacyDisplay'
import { useAvailability, useCareServices, useRequest, useSubmitRequest, useUpdateRequest } from '../hooks/usePharmacy'
import type { AvailabilityRow, RequestDetail, RequestPriority } from '../types'

let counter = 0
function newLine(productId = '', quantity = '', note = ''): LineDraft {
  counter += 1
  return { key: `d${counter}`, productId, quantity, note }
}

function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function ProductLine({ index, line, products, disabled, canRemove, onChange, onRemove }: {
  index: number
  line: LineDraft
  products: AvailabilityRow[]
  disabled: boolean
  canRemove: boolean
  onChange: (patch: Partial<LineDraft>) => void
  onRemove: () => void
}) {
  const [search, setSearch] = useState('')
  const product = products.find((p) => p.product_id === line.productId)
  const q = fold(search.trim())
  const options = products.filter((p) => p.product_id === line.productId || !q || fold(`${p.name} ${p.code} ${p.inn ?? ''}`).includes(q))
  const qty = parseWhole(line.quantity)
  return (
    <fieldset aria-label={`Produit ${index + 1}`} className="space-y-2 rounded-sm border border-slate-200 p-3">
      <legend className="px-1 text-sm font-semibold text-slate-700">Produit {index + 1}</legend>
      <div className="grid items-end gap-3 sm:grid-cols-6">
        <TextField label="Chercher" className="sm:col-span-1" type="search" value={search} disabled={disabled}
          placeholder="nom, code, DCI" onChange={(e) => setSearch(e.target.value)} />
        <SelectField label="Produit" className="sm:col-span-3" value={line.productId} disabled={disabled}
          placeholder={options.length === 0 ? '— aucun produit trouvé —' : '— choisir —'}
          options={options.map((p) => ({ value: p.product_id, label: `${p.name} (${p.code})` }))}
          onChange={(e) => onChange({ productId: e.target.value })} />
        <TextField label={`Quantité${product ? ` (${product.dispensing_unit})` : ''}`} className="sm:col-span-1" inputMode="numeric"
          value={line.quantity} disabled={disabled} onChange={(e) => onChange({ quantity: e.target.value.replace(/[^0-9 ]/g, '') })} />
        <TextField label="Remarque (facult.)" className="sm:col-span-1" value={line.note} maxLength={300} disabled={disabled}
          onChange={(e) => onChange({ note: e.target.value })} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <span>
          {product && (
            <>
              Disponible à la pharmacie : <strong>{formatQty(product.quantity_available, product.dispensing_unit)}</strong>
              {product.requires_prescription && ' · sur prescription'}
              {qty != null && qty > product.quantity_available && (
                <strong className="text-amber-900"> · plus que le disponible : le pharmacien pourra n’en servir qu’une partie</strong>
              )}
            </>
          )}
        </span>
        {canRemove && !disabled && <button type="button" className="text-red-800 underline" onClick={onRemove}>Retirer le produit {index + 1}</button>}
      </div>
    </fieldset>
  )
}

/**
 * Demande à la pharmacie. Nouvelle : ?patient=… (et au plus ?venue=, ?intervention= ou ?accouchement=)
 * pour une demande individualisée, sinon demande générale du service ; ?retour=… : écran où revenir.
 * Modification (/pharmacie/demandes/:requestId/modifier) : motif, priorité et produits.
 */
export function PharmacyRequestFormPage() {
  const { requestId = '' } = useParams()
  const editing = requestId !== ''
  const { user } = useAuth()
  const existing = useRequest(requestId)
  if (editing) {
    if (existing.isPending) return <Shell><p className="text-slate-600">Chargement…</p></Shell>
    if (existing.isError) return <Shell><p role="alert" className="text-red-800">{existing.error.message}</p></Shell>
    const r = existing.data.request
    // Même règle que la base : seul le demandeur modifie, tant que le pharmacien n’a pas tranché.
    if (r.requested_by !== user?.userId || !EDITABLE_REQUEST_STATUSES.includes(r.status)) {
      return (
        <Shell>
          <p role="alert" className="text-slate-800">
            {r.requested_by !== user?.userId
              ? 'Seule la personne qui a fait la demande peut la modifier.'
              : `Cette demande ne se modifie plus (état : ${REQUEST_STATUS_LABELS[r.status]}).`}
          </p>
          <Link to={`/pharmacie/demandes/${r.id}`} className="mt-3 inline-block text-sm underline">Voir la demande {r.request_number}</Link>
        </Shell>
      )
    }
    // Clé = identifiant : un rechargement après conflit ne vide pas la saisie.
    return <RequestForm key={r.id} existing={existing.data} />
  }
  return <RequestForm existing={null} />
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : demande">
      <PharmacyNav />
      {children}
    </ModulePage>
  )
}

function RequestForm({ existing }: { existing: RequestDetail | null }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const facilityId = user?.facilityId ?? ''
  const patientId = existing ? (existing.request.patient_id ?? '') : (params.get('patient') ?? '')
  const context = existing ? null : {
    encounterId: params.get('venue'),
    surgeryId: params.get('intervention'),
    deliveryId: params.get('accouchement'),
  }
  const backTo = existing
    ? `/pharmacie/demandes/${existing.request.id}`
    : safeReturn(params.get('retour'), patientId ? `/patients/${patientId}` : '/pharmacie/demandes')
  const patient = usePatient(patientId)
  const products = useAvailability(facilityId)
  const services = useCareServices(facilityId)
  const submit = useSubmitRequest()
  const update = useUpdateRequest()
  const save = existing ? update : submit
  const inFlight = useRef(false)
  const [clientId, setClientId] = useState(() => crypto.randomUUID())
  const [serviceId, setServiceId] = useState(existing?.request.service_id ?? '')
  const [priority, setPriority] = useState<RequestPriority>((existing?.request.priority as RequestPriority | undefined) ?? 'NORMAL')
  const [reason, setReason] = useState(existing?.request.reason ?? '')
  const [lines, setLines] = useState<LineDraft[]>(() => (existing
    ? existing.items.map((i) => newLine(i.product_id, String(i.quantity_requested), i.note ?? ''))
    : [newLine()]))
  const [error, setError] = useState<string | null>(null)
  // Version de la demande au moment où la saisie a commencé : un changement entre-temps est signalé (40001).
  const [expectedUpdatedAt] = useState(existing?.request.updated_at ?? '')
  const conflict = save.error instanceof ServiceError && save.error.code === '40001'

  const available = useMemo(() => products.data ?? [], [products.data])
  const busy = save.isPending

  function edited() {
    // Après un refus de la base, une saisie modifiée repart avec un nouvel identifiant.
    if (save.error instanceof ServiceError && save.error.code !== null) {
      save.reset()
      setClientId(crypto.randomUUID())
    }
  }

  function send() {
    if (inFlight.current) return
    if (!existing && !serviceId) return setError('Choisissez le service qui demande.')
    if (!reason.trim()) return setError('Indiquez le motif de la demande (ex. réapprovisionnement de la semaine, soins du patient).')
    // Un produit suspendu ou retiré depuis la demande n’est plus proposé : on le nomme.
    const gone = lines.findIndex((l) => l.productId !== '' && !available.some((a) => a.product_id === l.productId))
    if (gone >= 0) {
      const name = existing?.items.find((i) => i.product_id === lines[gone].productId)?.product_name ?? 'ce produit'
      return setError(`Ligne ${gone + 1} (${name}) : ce produit n’est plus disponible à la demande, retirez-le.`)
    }
    const problem = checkRequestLines(lines, available)
    if (problem) return setError(problem)
    setError(null)
    inFlight.current = true
    const payload = lines.map((l) => ({ productId: l.productId, quantity: parseWhole(l.quantity) ?? 0, note: l.note }))
    const sent = existing
      ? update.mutateAsync({ id: existing.request.id, reason, priority, lines: payload, expectedUpdatedAt })
      : submit.mutateAsync({
        facilityId, serviceId, reason, priority, lines: payload, requestId: clientId,
        patientId: patientId || null,
        encounterId: context?.encounterId ?? null, surgeryId: context?.surgeryId ?? null, deliveryId: context?.deliveryId ?? null,
      })
    sent.then((r) => navigate(`/pharmacie/demandes/${r.id}`, { replace: true }), () => undefined)
      .finally(() => { inFlight.current = false })
  }

  const loading = products.isPending || (!existing && services.isPending) || (patientId !== '' && patient.isPending)
  const loadError = products.error ?? (existing ? null : services.error) ?? (patientId ? patient.error : null)
  const title = existing ? `Pharmacie : modifier la demande ${existing.request.request_number}` : 'Pharmacie : nouvelle demande'
  const p = patient.data?.patient

  return (
    <ModulePage color="pharmacy" icon="pill" title={title}>
      <PharmacyNav />
      {loading ? <p className="text-slate-600">Chargement…</p> : loadError ? <p role="alert" className="text-red-800">{loadError.message}</p> : (
        <form noValidate aria-label={existing ? 'Modifier la demande' : 'Nouvelle demande'} className="max-w-5xl space-y-4"
          onSubmit={(e) => { e.preventDefault(); send() }} onChange={edited}>
          {existing?.request.status === 'CHANGES_REQUESTED' && existing.request.review_note && (
            <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <strong>Le pharmacien demande une modification</strong> ({existing.request.reviewed_by_name ?? 'pharmacie'}) : {existing.request.review_note}
            </p>
          )}
          <p className="text-sm">
            {p ? <>Pour le patient <strong>{patientLabel(p)}</strong>{context?.surgeryId ? ', pour son intervention' : context?.deliveryId ? ', pour son accouchement' : ''}.</>
              : <>Demande générale du service (réapprovisionnement), sans patient.</>}
            {' '}Les produits remis restent à administrer et à noter au dossier.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {existing ? (
              <p className="text-sm"><span className="block text-xs text-slate-600">Service</span>{existing.request.service_name}</p>
            ) : (
              <SelectField label="Service qui demande" value={serviceId} disabled={busy} placeholder="— choisir —"
                options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setServiceId(e.target.value)} />
            )}
            <SelectField label="Priorité" value={priority} disabled={busy}
              options={[{ value: 'NORMAL', label: 'Normale' }, { value: 'URGENT', label: 'Urgente' }]}
              onChange={(e) => setPriority(e.target.value as RequestPriority)} />
          </div>
          <TextAreaField label="Motif" rows={2} maxLength={500} value={reason} disabled={busy}
            placeholder={p ? 'ex. antibiothérapie post-opératoire' : 'ex. réapprovisionnement de la semaine'} onChange={(e) => setReason(e.target.value)} />

          <div className="space-y-3">
            {lines.map((l, i) => (
              <ProductLine key={l.key} index={i} line={l} products={available} disabled={busy} canRemove={lines.length > 1}
                onChange={(patch) => setLines((all) => all.map((x) => (x.key === l.key ? { ...x, ...patch } : x)))}
                onRemove={() => { edited(); setLines((all) => all.filter((x) => x.key !== l.key)) }} />
            ))}
            {!busy && lines.length < 50 && (
              <Button variant="outline" icon="plus" onClick={() => { edited(); setLines((all) => [...all, newLine()]) }}>Ajouter un produit</Button>
            )}
          </div>

          {(error ?? save.error?.message) && (
            <p role="alert" className="text-sm text-red-800">
              {error ?? save.error?.message}
              {conflict && existing && (
                <> Votre saisie est gardée ici ; <Link to={`/pharmacie/demandes/${existing.request.id}`} className="underline">ouvrez la demande</Link> pour voir son état actuel, puis revenez la modifier.</>
              )}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" variant="module" disabled={busy}>
              {busy ? 'Envoi…' : existing ? 'Renvoyer la demande' : 'Envoyer la demande'}
            </Button>
            {!busy && <Link to={backTo} className="inline-flex items-center px-3 text-sm underline">Annuler</Link>}
          </div>
        </form>
      )}
    </ModulePage>
  )
}
