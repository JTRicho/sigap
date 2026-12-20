import { useRef, useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { localInputToIso } from '@/modules/maternity/components/maternityDisplay'
import {
  useCareServices, useItemBatches, useMarkAdministrationError, usePatientAdministrations, usePatientItems,
  useRecordAdministration, useServiceItems,
} from '../hooks/usePharmacy'
import type { PatientAdministration } from '../types'
import { parseWhole } from './pharmacyChecks'
import { formatQty } from './pharmacyDisplay'

/** Ligne remise qu'on peut administrer : d'une demande pour ce patient ou de la dotation d'un service. */
interface Line {
  request_item_id: string
  request_number: string
  product_name: string
  dispensing_unit: string
  remaining: number
}

/** Formulaire « noter l'administration » d'une ligne remise, pour ce patient. */
function AdministerForm({ line, patientId, deceased, onDone }: { line: Line; patientId: string; deceased: boolean; onDone: () => void }) {
  const batches = useItemBatches(line.request_item_id)
  const record = useRecordAdministration()
  const inFlight = useRef(false)
  const [clientId, setClientId] = useState(() => crypto.randomUUID())
  const [quantity, setQuantity] = useState('1')
  const [at, setAt] = useState('')
  const [picked, setPicked] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const lots = batches.data ?? []
  // Un seul lot au service : il est pris d'office.
  const batchId = lots.length === 1 ? lots[0].batch_id : picked
  const lot = lots.find((b) => b.batch_id === batchId)
  const max = lot ? Number(lot.remaining) : line.remaining
  const busy = record.isPending
  const unit = line.dispensing_unit

  function edited() {
    // Après un refus de la base, une saisie modifiée repart avec un nouvel identifiant.
    if (record.error instanceof ServiceError && record.error.code !== null) {
      record.reset()
      setClientId(crypto.randomUUID())
    }
  }

  function send() {
    if (inFlight.current) return
    const qty = parseWhole(quantity)
    if (lots.length > 1 && !batchId) return setError('Ce produit a été remis en plusieurs lots : choisissez le lot utilisé (voir la boîte).')
    if (qty == null || qty < 1 || qty > max) return setError(`Quantité administrée entre 1 et ${formatQty(max, unit)}.`)
    const when = localInputToIso(at)
    if (deceased && !when) return setError('Patient décédé : indiquez la date et l’heure de l’administration, avant le décès.')
    if (when && new Date(when).getTime() > Date.now() + 5 * 60 * 1000) return setError('L’heure d’administration ne peut pas être dans le futur.')
    if (note.trim().length > 300) return setError('Remarque de 300 caractères au plus.')
    setError(null)
    inFlight.current = true
    record.mutateAsync({
      requestItemId: line.request_item_id, quantity: qty, patientId, administeredAt: when, note, batchId: batchId || null, requestId: clientId,
    }).then(onDone, () => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <form noValidate aria-label={`Administration : ${line.product_name}`} className="mt-2 space-y-2 rounded-sm border border-slate-200 bg-slate-50 p-3"
      onSubmit={(e) => { e.preventDefault(); send() }} onChange={edited}>
      {batches.isPending ? <p className="text-sm text-slate-600">Chargement des lots…</p>
        : batches.isError ? <p role="alert" className="text-sm text-red-800">{batches.error.message}</p>
          : lots.length > 1 ? (
            <SelectField label="Lot utilisé" value={picked} disabled={busy} placeholder="— voir le numéro sur la boîte —"
              options={lots.map((b) => ({ value: b.batch_id, label: `${b.batch_number} (périme le ${formatDate(b.expiry_date)}, reste ${formatQty(Number(b.remaining), unit)})` }))}
              onChange={(e) => setPicked(e.target.value)} />
          ) : lot && <p className="text-sm text-slate-700">Lot {lot.batch_number}, périme le {formatDate(lot.expiry_date)}.</p>}
      <div className="grid gap-2 sm:grid-cols-3">
        <TextField label={`Quantité (${unit})`} inputMode="numeric" value={quantity} disabled={busy} onChange={(e) => setQuantity(e.target.value)} />
        <TextField label={deceased ? 'Date et heure (avant le décès)' : 'Date et heure (si ce n’est pas maintenant)'} type="datetime-local" value={at} disabled={busy} onChange={(e) => setAt(e.target.value)} />
        <TextField label="Remarque (facultatif)" maxLength={300} value={note} disabled={busy} placeholder="ex. voie IV, 2e dose"
          onChange={(e) => setNote(e.target.value)} />
      </div>
      {(error ?? record.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? record.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy || batches.isPending}>{busy ? 'Envoi…' : 'Confirmer l’administration'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Fermer</Button>}
      </div>
    </form>
  )
}

/** Liste de lignes remises, chacune avec son bouton « Noter l'administration ». */
function Lines({ lines, patientId, canAdminister, deceased, empty }: { lines: Line[]; patientId: string; canAdminister: boolean; deceased: boolean; empty: string }) {
  const [open, setOpen] = useState<string | null>(null)
  if (lines.length === 0) return <p className="text-sm text-slate-600">{empty}</p>
  return (
    <ul className="divide-y divide-slate-100 text-sm">
      {lines.map((l) => (
        <li key={l.request_item_id} className="py-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <strong>{l.product_name}</strong>
            <span className="text-slate-600">reste au service : {formatQty(Number(l.remaining), l.dispensing_unit)}</span>
            <span className="font-mono text-xs text-slate-500">{l.request_number}</span>
            {canAdminister && open !== l.request_item_id && (
              <Button variant="outline" className="ml-auto" onClick={() => setOpen(l.request_item_id)}>Noter l’administration</Button>
            )}
          </div>
          {open === l.request_item_id && (
            <AdministerForm key={l.request_item_id} line={l} patientId={patientId} deceased={deceased} onDone={() => setOpen(null)} />
          )}
        </li>
      ))}
    </ul>
  )
}

/** Utilisation pour ce patient de la dotation d'un service (produits remis sans patient). */
function ServiceStock({ patientId, facilityId, deceased }: { patientId: string; facilityId: string; deceased: boolean }) {
  const services = useCareServices(facilityId)
  const [serviceId, setServiceId] = useState('')
  const items = useServiceItems(serviceId)
  return (
    <div className="space-y-2">
      <SelectField label="Stock du service (dotation)" className="max-w-xs" value={serviceId} placeholder="— choisir le service —"
        options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setServiceId(e.target.value)} />
      {serviceId !== '' && (items.isPending ? <p className="text-sm text-slate-600">Chargement…</p>
        : items.isError ? <p role="alert" className="text-sm text-red-800">{items.error.message}</p>
          : <Lines lines={items.data} patientId={patientId} canAdminister deceased={deceased} empty="Rien de remis à ce service en ce moment." />)}
    </div>
  )
}

/** Déclaration d'erreur par l'auteur, avec un motif. */
function ErrorForm({ row, onDone }: { row: PatientAdministration; onDone: () => void }) {
  const mark = useMarkAdministrationError()
  const inFlight = useRef(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <form noValidate aria-label="Déclarer la saisie erronée" className="mt-1 flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (!reason.trim()) return setError('Indiquez pourquoi la saisie est erronée.')
      setError(null)
      inFlight.current = true
      mark.mutateAsync({ id: row.id, reason, expectedUpdatedAt: row.updated_at }).then(onDone, () => undefined)
        .finally(() => { inFlight.current = false })
    }}>
      <TextField label="Motif de l’erreur" className="min-w-64 flex-1" maxLength={300} value={reason} disabled={mark.isPending}
        placeholder="ex. mauvais patient, quantité fausse" onChange={(e) => setReason(e.target.value)} />
      <Button type="submit" variant="dark" disabled={mark.isPending}>{mark.isPending ? 'Envoi…' : 'Déclarer erronée'}</Button>
      {!mark.isPending && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      {(error ?? mark.error?.message) && (
        <p role="alert" className="w-full text-sm text-red-800">
          {error ?? (mark.error instanceof ServiceError && mark.error.code === '40001'
            ? 'Cette administration a été modifiée entre-temps : vérifiez-la, puis recommencez.'
            : mark.error?.message)}
        </p>
      )}
    </form>
  )
}

/** Administrations déjà notées au dossier. */
function History({ rows, userId, canAdminister }: { rows: PatientAdministration[]; userId: string; canAdminister: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  if (rows.length === 0) return <p className="text-sm text-slate-600">Aucune administration notée.</p>
  return (
    <ul className="divide-y divide-slate-100 text-sm">
      {rows.map((a) => {
        const wrong = a.status === 'ENTERED_IN_ERROR'
        return (
          <li key={a.id} className="py-1.5">
            <div className={`flex flex-wrap items-center gap-2 ${wrong ? 'text-slate-500 line-through' : ''}`}>
              <span>{formatDayTime(a.administered_at)}</span>
              <strong>{a.product_name}</strong>
              <span>{formatQty(a.quantity, a.dispensing_unit)}</span>
              <span className="text-slate-600">lot {a.batch_number}</span>
              <span className="text-slate-600">par {a.administered_by_name}</span>
              {a.note && <span className="text-slate-600">· {a.note}</span>}
            </div>
            {wrong && <p className="text-xs text-red-800">Saisie déclarée erronée : {a.error_reason}</p>}
            {!wrong && canAdminister && a.administered_by === userId && (open === a.id
              ? <ErrorForm row={a} onDone={() => setOpen(null)} />
              : <button type="button" className="text-xs text-red-800 underline" onClick={() => setOpen(a.id)}>Saisie erronée…</button>)}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Encadré « Produits remis et administrations » du dossier patient : ce que la pharmacie a remis pour ce
 * patient et reste au service, la dotation d'un service, et les administrations notées.
 * Noter une administration : pharmacy.administer ; consulter : aussi la pharmacie.
 */
export function PharmacyAdministrationsCard({ patientId, deceased }: { patientId: string; deceased: boolean }) {
  const { user } = useAuth()
  const canAdminister = useCan('pharmacy.administer')
  const canDispense = useCan('pharmacy.dispense')
  const canView = useCan('pharmacy.view')
  const facilityId = user?.facilityId ?? ''
  const items = usePatientItems(patientId, facilityId, canAdminister || canDispense)
  const history = usePatientAdministrations(patientId, facilityId, canAdminister || canDispense || canView)
  const [fromService, setFromService] = useState(false)
  if (!canAdminister && !canDispense && !canView) return null
  // Après un décès, on peut encore noter ce qui a été administré avant (produits déjà remis).
  const writable = canAdminister
  const id = `pharmacy-admin-${patientId}`
  return (
    <section aria-labelledby={id} className="space-y-3 rounded-sm border border-slate-200 p-4">
      <h3 id={id} className="text-base font-semibold text-slate-800">Produits remis et administrations</h3>
      {deceased && writable && (
        <p role="status" className="text-sm text-amber-900">
          Patient décédé : ne notez que ce qui a été administré avant le décès ; rapportez le reste à la pharmacie.
        </p>
      )}
      {(canAdminister || canDispense) && (items.isPending ? <p className="text-sm text-slate-600">Chargement…</p>
        : items.isError ? <p role="alert" className="text-sm text-red-800">{items.error.message}</p>
          : <Lines lines={items.data} patientId={patientId} canAdminister={writable} deceased={deceased}
            empty="Rien de remis par la pharmacie pour ce patient qui reste à administrer." />)}
      {writable && (fromService ? <ServiceStock patientId={patientId} facilityId={facilityId} deceased={deceased} /> : (
        <button type="button" className="text-sm text-(--mod) underline" onClick={() => setFromService(true)}>
          Utiliser un produit du stock d’un service (dotation)…
        </button>
      ))}
      <div>
        <h4 className="text-sm font-semibold text-slate-700">Administrations notées</h4>
        {history.isPending ? <p className="text-sm text-slate-600">Chargement…</p>
          : history.isError ? <p role="alert" className="text-sm text-red-800">{history.error.message}</p>
            : <History rows={history.data} userId={user?.userId ?? ''} canAdminister={canAdminister} />}
      </div>
    </section>
  )
}
