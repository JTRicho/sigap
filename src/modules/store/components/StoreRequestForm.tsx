import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { EntryList } from '@/core/ui/EntryList'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { fold, numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { useAvailability, usePharmacyNeeds, useServices, useSubmitRequest } from '../hooks/useStore'
import type { AvailabilityRow, Counted, Destination, PharmacyNeed, Priority } from '../types'
import { categoryOptions, inCategory } from './storeDisplay'
import { UnitSelect } from './UnitSelect'
import { countedOf, countedText } from './units'
import { requestLineIssue, type RequestLineDraft } from './storeChecks'

let counter = 0
function newLine(values: Partial<RequestLineDraft> = {}): RequestLineDraft {
  counter += 1
  return { key: `m${counter}`, itemId: '', free: false, description: '', unitLabel: '', unit: '', quantity: '', note: '', ...values }
}
const isBlank = (l: RequestLineDraft) => !l.itemId && !l.description.trim() && !l.quantity.trim() && !l.note.trim()

/** Unité de distribution de l'article, s'il se remet autrement qu'à l'unité. */
const issueUnits = (i: AvailabilityRow | undefined): Counted[] => (i?.issue_unit && i.units_per_issue_unit > 1 ? [{ unit: i.issue_unit, units: i.units_per_issue_unit }] : [])

function LineFields({ line, items, allowFree, onChange }: {
  line: RequestLineDraft
  items: AvailabilityRow[]
  allowFree: boolean
  onChange: (patch: Partial<RequestLineDraft>) => void
}) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const item = items.find((i) => i.item_id === line.itemId)
  const q = fold(search.trim())
  const options = items.filter((i) => i.item_id === line.itemId || ((!q || fold(i.name).includes(q)) && inCategory(i, category)))
  const units = line.free ? [] : issueUnits(item)
  const counted = countedOf(units, line.unit)
  const wanted = (parseWhole(line.quantity) ?? 0) * (counted?.units ?? 1)
  return (
    <div className="space-y-2">
      <div className="grid items-end gap-3 sm:grid-cols-6">
        {line.free ? (
          <>
            <TextField label="Article dont vous avez besoin" className="sm:col-span-3" value={line.description} maxLength={200} placeholder="ex. multiprise 5 prises"
              onChange={(e) => onChange({ description: e.target.value })} />
            <TextField label="Unité (facult.)" className="sm:col-span-1" value={line.unitLabel} maxLength={30} placeholder="ex. pièce" onChange={(e) => onChange({ unitLabel: e.target.value })} />
          </>
        ) : (
          <>
            <TextField label="Chercher" className="sm:col-span-1" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
            <SelectField label="Catégorie" className="sm:col-span-2" value={category} placeholder="Toutes" options={categoryOptions(items)} onChange={(e) => setCategory(e.target.value)} />
            <SelectField label="Article" className="sm:col-span-3" value={line.itemId} placeholder={options.length === 0 ? '— aucun article trouvé —' : '— choisir —'}
              options={options.map((i) => ({ value: i.item_id, label: i.name }))} onChange={(e) => onChange({ itemId: e.target.value, unit: issueUnits(items.find((i) => i.item_id === e.target.value))[0]?.unit ?? '', quantity: '' })} />
            {item && <UnitSelect className="sm:col-span-2" units={units} stockUnit={item.unit_label} value={counted?.unit ?? ''} onChange={(unit) => onChange({ unit })} />}
          </>
        )}
        <TextField label={`Quantité${item && !line.free ? ` (${counted?.unit ?? item.unit_label})` : ''}`} className={line.free ? 'sm:col-span-1' : 'sm:col-span-2'} inputMode="numeric" value={line.quantity}
          onChange={(e) => onChange({ quantity: numberInput(e.target.value) })} />
        <TextField label="Précision (facult.)" className={line.free ? 'sm:col-span-1' : 'sm:col-span-2'} value={line.note} maxLength={300} onChange={(e) => onChange({ note: e.target.value })} />
      </div>
      {item && !line.free && (
        <p className="text-xs text-slate-600">
          Au magasin : <strong>{formatQty(item.quantity_available, item.unit_label)}</strong>
          {item.quantity_awaited > 0 && <>, dont d’autres demandes attendent {formatQty(item.quantity_awaited, item.unit_label)}</>}
          {counted && wanted > 0 && <> · vous demandez {formatQty(wanted, item.unit_label)}</>}
          {wanted > item.quantity_available && <strong className="text-amber-900"> · plus que le stock : le reste viendra plus tard</strong>}
        </p>
      )}
      {allowFree && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={line.free} onChange={(e) => onChange({ free: e.target.checked, itemId: '', unit: '', description: e.target.checked ? search : '' })} />
          L’article n’est pas dans la liste
        </label>
      )}
    </div>
  )
}

/** Produits de la pharmacie sous leur stock minimum : une proposition à ajuster. */
function PharmacySuggestions({ needs, onAdd }: { needs: PharmacyNeed[]; onAdd: () => void }) {
  if (needs.length === 0) return null
  const many = needs.length > 1
  return (
    <div className="space-y-2 rounded-sm border border-slate-300 bg-slate-50 p-3 text-sm">
      <p><strong>{many ? `${needs.length} produits sont` : 'Un produit est'} sous le stock minimum de la pharmacie</strong> et pas encore demandé{many && 's'} en quantité suffisante :</p>
      <ul className="list-disc pl-5 text-xs text-slate-700">
        {needs.slice(0, 8).map((n) => (
          <li key={n.item_id}>{n.name} : {formatQty(n.quantity_available, n.unit_label)} à la pharmacie pour un minimum de {n.minimum_stock}, à demander : {formatQty(n.suggested_quantity, n.unit_label)}</li>
        ))}
        {needs.length > 8 && <li>et {needs.length - 8} autres</li>}
      </ul>
      <Button variant="outline" icon="plus" onClick={onAdd}>{many ? 'Ajouter ces produits' : 'Ajouter ce produit'}</Button>
    </div>
  )
}

/** Demande au magasin, sans son cadre : fournitures d'un service, ou réassort de la pharmacie. */
export function StoreRequestForm({ destination }: { destination: Destination }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const facilityId = user?.facilityId ?? ''
  const pharmacy = destination === 'PHARMACY'
  const items = useAvailability(facilityId, destination)
  const services = useServices(facilityId, !pharmacy)
  const needs = usePharmacyNeeds(facilityId, pharmacy)
  const submit = useSubmitRequest()
  const inFlight = useRef(false)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [serviceId, setServiceId] = useState('')
  const [priority, setPriority] = useState<Priority>('NORMAL')
  const [reason, setReason] = useState('')
  const [lines, setLines] = useState<RequestLineDraft[]>(() => [newLine()])
  const [error, setError] = useState<string | null>(null)
  const list = items.data ?? []
  const busy = submit.isPending
  const suggested = (needs.data ?? []).filter((n) => n.suggested_quantity > 0 && list.some((i) => i.item_id === n.item_id) && !lines.some((l) => l.itemId === n.item_id))
  const issueOf = (l: RequestLineDraft) => requestLineIssue(l, lines.filter((x) => x.key !== l.key), list)

  function edited() {
    // Après un refus de la base, une saisie modifiée repart avec un nouvel identifiant.
    if (submit.error instanceof ServiceError && submit.error.code !== null) {
      submit.reset()
      setRequestId(crypto.randomUUID())
    }
  }

  function send() {
    if (inFlight.current) return
    const kept = lines.length > 1 && isBlank(lines[lines.length - 1]) ? lines.slice(0, -1) : lines
    const bad = kept.findIndex((l) => issueOf(l) !== null)
    const problem = !pharmacy && !serviceId ? 'Choisissez le service qui demande.'
      : !reason.trim() ? 'Indiquez pourquoi vous faites cette demande.'
        : kept.length === 0 ? 'Ajoutez au moins un article.'
          : bad >= 0 ? `Article ${bad + 1} : ${issueOf(kept[bad])}` : null
    setError(problem)
    if (problem) return
    inFlight.current = true
    submit.mutateAsync({
      facilityId, destination, serviceId: pharmacy ? null : serviceId, priority, reason, requestId,
      lines: kept.map((l) => ({
        itemId: l.free ? null : l.itemId, description: l.description, unitLabel: l.unitLabel, quantity: parseWhole(l.quantity) ?? 0, note: l.note,
        counted: l.free ? null : countedOf(issueUnits(list.find((i) => i.item_id === l.itemId)), l.unit),
      })),
    }).then((r) => navigate(`/magasin/demandes/${r.id}`, { replace: true }), () => { inFlight.current = false })
  }

  const loadError = [items, ...(pharmacy ? [] : [services])].find((x) => x.isLoadingError)?.error
  if (loadError) return <ErrorText>{loadError.message}</ErrorText>
  if (items.isPending || (!pharmacy && services.isPending)) return <p className="text-slate-600">Chargement…</p>
  const message = error ?? submit.error?.message
  return (
    <form noValidate aria-label="Nouvelle demande au magasin" className="max-w-5xl space-y-4" onChange={edited} onSubmit={(e) => { e.preventDefault(); send() }}>
      <div className="grid gap-3 sm:grid-cols-3">
        {!pharmacy && (
          <SelectField label="Service qui demande" value={serviceId} disabled={busy} placeholder="— choisir —"
            options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setServiceId(e.target.value)} />
        )}
        <SelectField label="Priorité" value={priority} disabled={busy} placeholder={null}
          options={[{ value: 'NORMAL', label: 'Normale' }, { value: 'URGENT', label: 'Urgente' }]} onChange={(e) => setPriority(e.target.value as Priority)} />
      </div>
      <TextAreaField label="Pourquoi cette demande" rows={2} maxLength={500} value={reason} disabled={busy}
        placeholder="ex. réapprovisionnement du mois" onChange={(e) => setReason(e.target.value)} />
      {!busy && (
        <PharmacySuggestions needs={suggested} onAdd={() => {
          edited()
          setLines((all) => [...all.filter((l) => !isBlank(l)), ...suggested.map((n) => newLine({ itemId: n.item_id, quantity: String(n.suggested_quantity) }))].slice(0, 50))
        }} />
      )}
      {needs.isError && <p className="text-xs text-slate-600">Les produits sous leur stock minimum n’ont pas pu être lus : ajoutez-les à la main.</p>}
      <fieldset disabled={busy} aria-label="Articles demandés" className="min-w-0">
        <EntryList entries={lines} onChange={(next) => { edited(); setLines(next) }} create={newLine} startOpen confirmOnEnter max={50} noun="article"
          confirmLabel="Ajouter à la demande" problemOf={issueOf}
          summaryOf={(l) => {
            const item = list.find((i) => i.item_id === l.itemId)
            const counted = l.free ? null : countedOf(issueUnits(item), l.unit)
            return {
              title: l.free ? (l.description.trim() || 'Article à préciser') : (item?.name ?? 'Article à choisir'),
              details: [countedText((parseWhole(l.quantity) ?? 0) * (counted?.units ?? 1), l.free ? (l.unitLabel.trim() || 'pièce') : (item?.unit_label ?? 'unité'), counted?.unit, counted?.units), l.free && 'pas tenu au magasin', l.note.trim()].filter(Boolean).join(', '),
              missing: issueOf(l) ?? undefined,
            }
          }}
          renderForm={(l, _rank, change) => <LineFields line={l} items={list} allowFree={!pharmacy} onChange={(patch) => change({ ...l, ...patch })} />} />
      </fieldset>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Envoyer la demande'}</Button>
        {!busy && <Link to="/demandes" className="inline-flex items-center px-3 text-sm underline">Annuler</Link>}
      </div>
    </form>
  )
}
