import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { EntryList } from '@/core/ui/EntryList'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { safeReturn } from '@/modules/laboratory/components/labPaths'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { useAvailability, useCareServices, useSubmitRequest, useUpdateRequest } from '../hooks/usePharmacy'
import type { AvailabilityRow, RequestDetail, RequestPriority } from '../types'
import { checkRequestLines, parseWhole, requestLineIssue, type RequestLineDraft as LineDraft } from './pharmacyChecks'
import { formatQty, patientLabel } from './pharmacyDisplay'

let counter = 0
function newLine(productId = '', quantity = '', note = ''): LineDraft {
  counter += 1
  return { key: `d${counter}`, productId, quantity, note }
}

function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function isBlank(l: LineDraft): boolean {
  return !l.productId && !l.quantity.trim() && !l.note.trim()
}

/** Demandé plus que le disponible : à lire aussi quand la ligne est repliée. */
function isShort(line: LineDraft, product: AvailabilityRow | undefined): boolean {
  return product !== undefined && (parseWhole(line.quantity) ?? 0) > product.quantity_available
}

function ProductLine({ rank, line, products, medicinesHidden, onChange }: {
  rank: number
  line: LineDraft
  products: AvailabilityRow[]
  /** Les médicaments existent peut-être, mais ne sont pas montrés. */
  medicinesHidden: boolean
  onChange: (patch: Partial<LineDraft>) => void
}) {
  const [search, setSearch] = useState('')
  const product = products.find((p) => p.product_id === line.productId)
  const q = fold(search.trim())
  const options = products.filter((p) => p.product_id === line.productId || !q || fold(`${p.name} ${p.code} ${p.inn ?? ''}`).includes(q))
  return (
    <fieldset aria-label={`Produit ${rank}`} className="space-y-2">
      <legend className="mb-2 text-sm font-semibold text-slate-800">Produit {rank}</legend>
      <div className="grid items-end gap-3 sm:grid-cols-6">
        <TextField label="Chercher" className="sm:col-span-1" type="search" value={search}
          placeholder="nom, code, DCI" onChange={(e) => setSearch(e.target.value)} />
        <SelectField label="Produit" className="sm:col-span-3" value={line.productId}
          placeholder={options.length === 0 ? '— aucun produit trouvé —' : '— choisir —'}
          options={options.map((p) => ({ value: p.product_id, label: `${p.name} (${p.code})` }))}
          onChange={(e) => onChange({ productId: e.target.value })} />
        <TextField label={`Quantité${product ? ` (${product.dispensing_unit})` : ''}`} className="sm:col-span-1" inputMode="numeric"
          value={line.quantity} onChange={(e) => onChange({ quantity: e.target.value.replace(/[^0-9 ]/g, '') })} />
        <TextField label="Remarque (facult.)" className="sm:col-span-1" value={line.note} maxLength={300}
          onChange={(e) => onChange({ note: e.target.value })} />
      </div>
      <p className="text-xs text-slate-600">
        {options.length === 0 && (medicinesHidden
          ? 'C’est un médicament ? Cochez « Montrer aussi les médicaments ». Sinon, demandez au pharmacien de l’ajouter. '
          : 'Absent de la liste ? Demandez au pharmacien de l’ajouter. ')}
        {product && (
          <>
            Disponible à la pharmacie : <strong>{formatQty(product.quantity_available, product.dispensing_unit)}</strong>
            {product.requires_prescription && ' · sur prescription'}
            {isShort(line, product) && (
              <strong className="text-amber-900"> · plus que le disponible : le pharmacien pourra n’en servir qu’une partie</strong>
            )}
          </>
        )}
      </p>
    </fieldset>
  )
}

/**
 * Formulaire d'une demande à la pharmacie, sans son cadre. Pour un patient : ?patient=… (et au plus ?venue=,
 * ?intervention= ou ?accouchement=) ; ?soin=…&soinLibelle=… : articles d'un soin du plan de soins ;
 * ?retour=… : écran où revenir.
 */
export function PharmacyRequestForm({ existing }: { existing: RequestDetail | null }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const facilityId = user?.facilityId ?? ''
  const patientId = existing ? (existing.request.patient_id ?? '') : (params.get('patient') ?? '')
  const context = existing ? null : {
    encounterId: params.get('venue'),
    surgeryId: params.get('intervention'),
    deliveryId: params.get('accouchement'),
    careId: params.get('soin'),
    careLabel: params.get('soinLibelle'),
  }
  const backTo = existing
    ? `/pharmacie/demandes/${existing.request.id}`
    : safeReturn(params.get('retour'), patientId ? `/patients/${patientId}` : '/demandes')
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
  const [reason, setReason] = useState(existing?.request.reason
    ?? (context?.careId && context.careLabel ? `Articles pour le soin : ${context.careLabel}`.slice(0, 500) : ''))
  const [lines, setLines] = useState<LineDraft[]>(() => (existing
    ? existing.items.map((i) => newLine(i.product_id, String(i.quantity_requested), i.note ?? ''))
    : [newLine()]))
  const [error, setError] = useState<string | null>(null)
  // Version de la demande au moment où la saisie a commencé : un changement entre-temps est signalé (40001).
  const [expectedUpdatedAt] = useState(existing?.request.updated_at ?? '')
  const conflict = save.error instanceof ServiceError && save.error.code === '40001'

  const available = useMemo(() => products.data ?? [], [products.data])
  // Pour le service : les consommables. Les médicaments de l'armoire du service s'affichent sur demande.
  const [withMedicines, setWithMedicines] = useState(false)
  const shown = patientId || withMedicines ? available
    : available.filter((a) => a.category !== 'MEDICATION' || lines.some((l) => l.productId === a.product_id))
  const busy = save.isPending

  const issueOf = (l: LineDraft) => requestLineIssue(l, lines.filter((x) => x.key !== l.key), available)

  function summary(l: LineDraft) {
    const product = available.find((a) => a.product_id === l.productId)
    const known = product?.name ?? existing?.items.find((i) => i.product_id === l.productId)?.product_name
    return {
      title: known ?? 'Produit à choisir',
      details: [formatQty(parseWhole(l.quantity) ?? 0, product?.dispensing_unit), l.note.trim()].filter(Boolean).join(', '),
      missing: issueOf(l) ?? undefined,
    }
  }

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
    // Une dernière ligne ouverte mais laissée vide ne compte pas.
    const kept = lines.length > 1 && isBlank(lines[lines.length - 1]) ? lines.slice(0, -1) : lines
    // Un produit suspendu ou retiré depuis la demande n’est plus proposé : on le nomme.
    const gone = kept.findIndex((l) => l.productId !== '' && !available.some((a) => a.product_id === l.productId))
    if (gone >= 0) {
      const name = existing?.items.find((i) => i.product_id === kept[gone].productId)?.product_name ?? 'ce produit'
      return setError(`Ligne ${gone + 1} (${name}) : ce produit n’est plus disponible à la demande, retirez-le.`)
    }
    const problem = checkRequestLines(kept, available)
    if (problem) return setError(problem)
    setError(null)
    inFlight.current = true
    const payload = kept.map((l) => ({ productId: l.productId, quantity: parseWhole(l.quantity) ?? 0, note: l.note }))
    const sent = existing
      ? update.mutateAsync({ id: existing.request.id, reason, priority, lines: payload, expectedUpdatedAt })
      : submit.mutateAsync({
        facilityId, serviceId, reason, priority, lines: payload, requestId: clientId,
        patientId: patientId || null,
        encounterId: context?.encounterId ?? null, surgeryId: context?.surgeryId ?? null, deliveryId: context?.deliveryId ?? null,
        careId: context?.careId ?? null,
      })
    sent.then((r) => navigate(`/pharmacie/demandes/${r.id}`, { replace: true }), () => undefined)
      .finally(() => { inFlight.current = false })
  }

  const loading = products.isPending || (!existing && services.isPending) || (patientId !== '' && patient.isPending)
  // Une relecture qui échoue ne remplace pas la saisie : les listes déjà lues restent.
  const loadError = [products, ...(existing ? [] : [services]), ...(patientId ? [patient] : [])].find((q) => q.isLoadingError)?.error
  const p = patient.data?.patient

  if (loading) return <p className="text-slate-600">Chargement…</p>
  if (loadError) return <p role="alert" className="text-red-800">{loadError.message}</p>
  return (
    <form noValidate aria-label={existing ? 'Modifier la demande' : 'Nouvelle demande'} className="max-w-5xl space-y-4"
      onSubmit={(e) => { e.preventDefault(); send() }} onChange={edited}>
      {existing?.request.status === 'CHANGES_REQUESTED' && existing.request.review_note && (
        <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <strong>Le pharmacien demande une modification</strong> ({existing.request.reviewed_by_name ?? 'pharmacie'}) : {existing.request.review_note}
        </p>
      )}
      <p className="text-sm">
        {p ? <>Pour le patient <strong>{patientLabel(p)}</strong>{context?.surgeryId ? ', pour son intervention' : context?.deliveryId ? ', pour son accouchement'
          : context?.careId ? <>, pour le soin <strong>{context.careLabel ?? 'prescrit'}</strong></> : ''}.</>
          : <>Demande générale du service (réapprovisionnement), sans patient.</>}
        {p && ' Les produits remis restent à administrer et à noter au dossier.'}
        {p && !context?.surgeryId && !context?.deliveryId && ' Les articles qui ont un prix se paient à la caisse avant la remise, sauf urgence ou patient hospitalisé (payés ensuite).'}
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

      {!patientId && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={withMedicines} disabled={busy} onChange={(e) => setWithMedicines(e.target.checked)} />
          Montrer aussi les médicaments, pour l’armoire du service
        </label>
      )}
      <fieldset disabled={busy} aria-label="Produits demandés" className="min-w-0">
        <EntryList
          entries={lines}
          onChange={(next) => { edited(); setLines(next) }}
          create={newLine}
          startOpen={!existing}
          confirmOnEnter
          max={50}
          noun="produit"
          confirmLabel="Ajouter à la demande"
          problemOf={issueOf}
          summaryOf={summary}
          // Ligne ouverte : le formulaire le dit déjà.
          noticeOf={(l, folded) => {
            const product = folded ? available.find((a) => a.product_id === l.productId) : undefined
            return isShort(l, product) && product && (
              <p className="text-xs font-semibold text-amber-900">
                Disponible à la pharmacie : {formatQty(product.quantity_available, product.dispensing_unit)}. Le pharmacien pourra n’en servir qu’une partie.
              </p>
            )
          }}
          renderForm={(l, rank, change) => (
            <ProductLine rank={rank} line={l} products={shown} medicinesHidden={!patientId && !withMedicines}
              onChange={(patch) => change({ ...l, ...patch })} />
          )}
        />
      </fieldset>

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
  )
}
