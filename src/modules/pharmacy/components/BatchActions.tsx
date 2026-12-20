import { useState } from 'react'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { useRecordStockExit, useSetBatchStatus } from '../hooks/usePharmacy'
import type { BatchRow, BatchStatus, ExitType } from '../types'
import { BATCH_STATUS_LABELS, batchStatusChoices, EXIT_LABELS, exitChoices, formatQty } from './pharmacyDisplay'

const STATUS_HELP: Record<BatchStatus, string> = {
  AVAILABLE: 'Le lot redevient utilisable pour les services.',
  QUARANTINE: 'Le lot est mis de côté en attendant un contrôle : il ne sort plus.',
  SUSPENDED: 'Le lot est suspendu (doute, enquête) : il ne sort plus.',
  RECALLED: 'Rappel du fabricant ou des autorités : définitif. Son reste sortira ensuite par « rappel ou retrait ».',
  DAMAGED: 'Lot détérioré (chaleur, humidité…) : définitif. Son reste sortira ensuite par « casse ».',
}

const IRREVERSIBLE: BatchStatus[] = ['RECALLED', 'DAMAGED']

/** Date ISO 90 jours avant (la base refuse un constat plus ancien). */
function ninetyDaysBefore(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 90)
  return d.toISOString().slice(0, 10)
}

/** Changer le statut d'un lot, avec un motif ; confirmation pour un statut définitif. */
export function BatchStatusForm({ batch, onDone }: { batch: BatchRow; onDone: () => void }) {
  const change = useSetBatchStatus()
  const choices = batchStatusChoices(batch.status as BatchStatus, batch.expiry_date < todayIso())
  const [status, setStatus] = useState<BatchStatus | ''>('')
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function send() {
    if (!status) return
    change.mutateAsync({ batchId: batch.id, status, reason, expectedUpdatedAt: batch.updated_at })
      .then(onDone, () => setConfirming(false))
  }

  return (
    <form noValidate className="space-y-2" aria-label={`Statut du lot ${batch.batch_number}`} onSubmit={(e) => {
      e.preventDefault()
      if (!status) return setError('Choisissez le nouveau statut.')
      if (!reason.trim()) return setError('Indiquez le motif (constat, contrôle, avis de rappel…).')
      setError(null)
      if (IRREVERSIBLE.includes(status)) return setConfirming(true)
      send()
    }}>
      <SelectField label="Nouveau statut" value={status} disabled={change.isPending || confirming}
        options={choices.map((s) => ({ value: s, label: BATCH_STATUS_LABELS[s] }))} placeholder="— choisir —"
        onChange={(e) => setStatus(e.target.value as BatchStatus | '')} />
      {status && <p className="text-xs text-slate-600">{STATUS_HELP[status]}</p>}
      <TextAreaField label="Motif" rows={2} maxLength={300} value={reason} disabled={change.isPending || confirming}
        placeholder="ex. contrôle à réception terminé, avis de rappel n° …" onChange={(e) => setReason(e.target.value)} />
      {(error ?? change.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? change.error?.message}</p>}
      {confirming && status ? (
        <div role="alertdialog" aria-label="Confirmer" className="space-y-2 rounded-sm border border-red-300 bg-red-50 p-3">
          <p className="text-sm text-red-900">
            Le lot {batch.batch_number} sera marqué « {BATCH_STATUS_LABELS[status].toLowerCase()} ». C’est définitif : il ne pourra plus redevenir disponible.
          </p>
          <div className="flex gap-2">
            <Button variant="dark" disabled={change.isPending} onClick={send}>{change.isPending ? 'Envoi…' : 'Oui, confirmer'}</Button>
            {!change.isPending && <Button variant="outline" onClick={() => setConfirming(false)}>Revenir</Button>}
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button type="submit" variant="module" disabled={change.isPending}>{change.isPending ? 'Envoi…' : 'Changer le statut'}</Button>
          {!change.isPending && <Button variant="outline" onClick={onDone}>Annuler</Button>}
        </div>
      )}
    </form>
  )
}

/** Sortir une quantité d'un lot (perte, casse, péremption, rappel), toujours confirmée. */
export function StockExitForm({ batch, productStatus, unit, onDone }: {
  batch: BatchRow
  productStatus: string
  unit: string
  onDone: () => void
}) {
  const exit = useRecordStockExit()
  const today = todayIso()
  const choices = exitChoices(batch, productStatus, today)
  const [type, setType] = useState<ExitType | ''>('')
  const [quantity, setQuantity] = useState('')
  const [reason, setReason] = useState('')
  const [occurredOn, setOccurredOn] = useState(today)
  const [reference, setReference] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Un formulaire = une opération : un second envoi (double clic, réponse perdue) ne sort rien de
  // plus ; si la saisie a changé entre-temps, la base refuse au lieu de sortir une deuxième fois.
  const [requestId] = useState(() => crypto.randomUUID())
  const wholeBatch = type === 'EXPIRY' || type === 'RECALL'
  const qty = wholeBatch && quantity.trim() === '' ? batch.quantity_available : Number(quantity)

  function check(): string | null {
    if (!type) return 'Choisissez le type de sortie.'
    if (!wholeBatch && quantity.trim() === '') return 'Indiquez la quantité à sortir.'
    if (!Number.isInteger(qty) || qty < 1) return 'La quantité doit être un nombre entier d’au moins 1.'
    if (qty > batch.quantity_available) return `Il ne reste que ${formatQty(batch.quantity_available, unit)} dans ce lot.`
    if (type !== 'EXPIRY' && !reason.trim()) return 'Indiquez le motif (nature de l’incident).'
    if (occurredOn && (occurredOn > today || occurredOn < ninetyDaysBefore(today))) {
      return 'Date du constat : aujourd’hui ou dans les 90 derniers jours.'
    }
    return null
  }

  return (
    <form noValidate className="space-y-2" aria-label={`Sortie du lot ${batch.batch_number}`} onSubmit={(e) => {
      e.preventDefault()
      const problem = check()
      setError(problem)
      if (!problem) setConfirming(true)
    }}>
      <SelectField label="Type de sortie" value={type} disabled={exit.isPending || confirming} placeholder="— choisir —"
        options={choices.map((t) => ({ value: t, label: EXIT_LABELS[t] }))}
        onChange={(e) => setType(e.target.value as ExitType | '')} />
      <div className="grid gap-2 sm:grid-cols-2">
        <TextField label={`Quantité (${unit})`} inputMode="numeric" value={quantity} disabled={exit.isPending || confirming}
          placeholder={wholeBatch ? `tout le lot : ${batch.quantity_available}` : ''}
          onChange={(e) => setQuantity(e.target.value.replace(/[^0-9]/g, ''))} />
        <TextField label="Date du constat" type="date" value={occurredOn} max={today} min={ninetyDaysBefore(today)}
          disabled={exit.isPending || confirming}
          onChange={(e) => setOccurredOn(e.target.value)} />
      </div>
      <TextAreaField label={type === 'EXPIRY' ? 'Motif (facultatif)' : 'Motif'} rows={2} maxLength={300} value={reason}
        disabled={exit.isPending || confirming} placeholder="ex. flacon tombé, carton mouillé, avis de rappel…"
        onChange={(e) => setReason(e.target.value)} />
      <TextField label="Référence du justificatif (facultatif)" maxLength={100} value={reference}
        disabled={exit.isPending || confirming} placeholder="ex. procès-verbal n° …" onChange={(e) => setReference(e.target.value)} />
      {(error ?? exit.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? exit.error?.message}</p>}
      {confirming && type ? (
        <div role="alertdialog" aria-label="Confirmer la sortie" className="space-y-2 rounded-sm border border-red-300 bg-red-50 p-3">
          <p className="text-sm text-red-900">
            Sortir {formatQty(qty, unit)} du lot {batch.batch_number} pour « {EXIT_LABELS[type].toLowerCase()} » ?
            Une sortie enregistrée ne s’efface pas.
          </p>
          <div className="flex gap-2">
            <Button variant="dark" disabled={exit.isPending} onClick={() => {
              exit.mutateAsync({
                batchId: batch.id, type, quantity: wholeBatch && quantity.trim() === '' ? null : qty, reason,
                occurredOn: occurredOn || null, documentReference: reference, requestId,
              }).then(onDone, () => setConfirming(false))
            }}>{exit.isPending ? 'Envoi…' : 'Oui, sortir du stock'}</Button>
            {!exit.isPending && <Button variant="outline" onClick={() => setConfirming(false)}>Revenir</Button>}
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button type="submit" variant="module" disabled={exit.isPending}>Sortir du stock</Button>
          {!exit.isPending && <Button variant="outline" onClick={onDone}>Annuler</Button>}
        </div>
      )}
    </form>
  )
}
