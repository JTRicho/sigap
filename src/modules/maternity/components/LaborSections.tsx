import { useRef, useState } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useCancelAdmission, useCorrectDeliveryMode, useDeliveryRooms, useDischargeDelivery, useUpdateLabor } from '../hooks/useMaternity'
import type { CancelType, Delivery, DischargeDestination, NewbornOutcome, NewbornWithRecord } from '../types'
import {
  CANCEL_TYPE_LABELS, DESTINATION_LABELS, isoToLocalInput, localInputToIso, MODE_LABELS, NEWBORN_OUTCOME_LABELS, options,
  SEX_LABELS,
} from './maternityDisplay'
import { Notice, Section, TextAreaField } from './Parts'
import type { Sex } from '../types'

/** Pendant le travail : salle, début du travail, remarques. */
export function LaborSection({ delivery, onSaved }: { delivery: Delivery; onSaved: () => void }) {
  const { user } = useAuth()
  const rooms = useDeliveryRooms(user?.facilityId ?? '')
  const update = useUpdateLabor(delivery.id)
  const inFlight = useRef(false)
  const [open, setOpen] = useState(false)
  const [room, setRoom] = useState(delivery.delivery_room_id ?? '')
  const [laborAt, setLaborAt] = useState(isoToLocalInput(delivery.labor_started_at))
  const [notes, setNotes] = useState(delivery.admission_notes ?? '')
  const [version, setVersion] = useState(delivery.updated_at)

  function start() {
    setVersion(delivery.updated_at)
    setRoom(delivery.delivery_room_id ?? '')
    setLaborAt(isoToLocalInput(delivery.labor_started_at))
    setNotes(delivery.admission_notes ?? '')
    update.reset()
    setOpen(true)
  }

  function submit() {
    if (inFlight.current) return
    inFlight.current = true
    update.mutateAsync({ version, input: { roomId: room || null, laborStartedAt: localInputToIso(laborAt), notes } })
      .then(() => { setOpen(false); onSaved() }, () => undefined).finally(() => { inFlight.current = false })
  }

  if (!open) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={start}>Changer de salle, noter le début du travail</Button>
      </div>
    )
  }
  return (
    <Section title="Travail">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={update.isPending} className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Salle de naissance" placeholder="— aucune —" value={room}
            options={(rooms.data ?? []).map((r) => ({ value: r.id, label: r.name }))} onChange={(e) => setRoom(e.target.value)} />
          <TextField label="Début du travail" type="datetime-local" value={laborAt} onChange={(e) => setLaborAt(e.target.value)} />
          <TextAreaField className="sm:col-span-2" label="Remarques d’admission" maxLength={1000} value={notes}
            onChange={(e) => setNotes(e.target.value)} />
        </fieldset>
        {update.error && <Notice tone="error">{update.error.message}</Notice>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="module" disabled={update.isPending}>Enregistrer</Button>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annuler</Button>
        </div>
      </form>
    </Section>
  )
}

/** Fin d'admission sans naissance : faux travail, évacuation, décès, erreur. */
export function CancelAdmissionSection({ deliveryId, onDone }: { deliveryId: string; onDone: () => void }) {
  const cancel = useCancelAdmission(deliveryId)
  const inFlight = useRef(false)
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<CancelType | ''>('')
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  function submit() {
    if (inFlight.current || !type) return
    inFlight.current = true
    cancel.mutateAsync({ type, reason }).then(onDone, () => setConfirm(false)).finally(() => { inFlight.current = false })
  }

  if (!open) {
    return <Button variant="outline" onClick={() => setOpen(true)}>Sortie sans accouchement…</Button>
  }
  return (
    <Section title="Sortie de salle de naissance sans accouchement">
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault()
        if (!type) return setFormError('Indiquez pourquoi.')
        if (reason.trim() === '') return setFormError('Indiquez le motif.')
        setFormError(null)
        setConfirm(true)
      }}>
        <fieldset disabled={cancel.isPending || confirm} className="space-y-3">
          <SelectField label="Pourquoi ?" placeholder="— choisir —" value={type} options={options(CANCEL_TYPE_LABELS)}
            onChange={(e) => setType(e.target.value as CancelType | '')} />
          <TextAreaField label="Motif" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
        </fieldset>
        {(formError || cancel.error) && <Notice tone="error">{formError ?? cancel.error?.message}</Notice>}
        {confirm ? (
          <div className="space-y-2">
            <Notice tone="info">
              {type === 'MATERNAL_DEATH'
                ? 'La patiente sera enregistrée comme décédée. En cas d’erreur, vous ou le médecin-chef pourrez corriger.'
                : type === 'REFERRED'
                  ? 'L’admission sera close et le suivi de grossesse noté « suivi ailleurs ».'
                  : 'L’admission sera close. Cette action est définitive.'}
            </Notice>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="module" disabled={cancel.isPending} onClick={submit}>Confirmer</Button>
              <Button type="button" variant="outline" onClick={() => setConfirm(false)}>Retour</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="module">Continuer</Button>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annuler</Button>
          </div>
        )}
      </form>
    </Section>
  )
}

/** Sortie de la mère, avec le devenir de chaque enfant né vivant. */
export function DischargeSection({ delivery, newborns, onDone }: { delivery: Delivery; newborns: NewbornWithRecord[]; onDone: () => void }) {
  const discharge = useDischargeDelivery(delivery.id)
  const inFlight = useRef(false)
  const live = newborns.filter((n) => n.outcome === 'LIVE_BIRTH')
  const [destination, setDestination] = useState<DischargeDestination | ''>('')
  const [outcomes, setOutcomes] = useState<Record<string, NewbornOutcome | ''>>({})
  const [at, setAt] = useState('')
  const [notes, setNotes] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Sortie d'une mère vivante moins de 24 h après la naissance : signalée à la confirmation.
  const [early, setEarly] = useState(false)

  function check(): boolean {
    if (!destination) { setFormError('Indiquez où va la mère.'); return false }
    for (const n of live) {
      const o = outcomes[n.id]
      if (!o) { setFormError(`Indiquez le devenir de l’enfant ${n.birth_order}.`); return false }
      if (o === 'WITH_MOTHER' && destination === 'DECEASED') {
        setFormError(`Enfant ${n.birth_order} : il ne peut pas sortir avec sa mère décédée.`)
        return false
      }
    }
    setFormError(null)
    const leaveAt = at === '' ? Date.now() : new Date(localInputToIso(at) as string).getTime()
    setEarly(destination !== 'DECEASED' && delivery.delivered_at !== null
      && leaveAt - new Date(delivery.delivered_at).getTime() < 24 * 3600 * 1000)
    return true
  }

  function submit() {
    if (inFlight.current || !destination) return
    inFlight.current = true
    discharge.mutateAsync({
      version: delivery.updated_at,
      input: {
        destination,
        newbornOutcomes: live.map((n) => ({ newborn_id: n.id, outcome: outcomes[n.id] as NewbornOutcome })),
        dischargedAt: localInputToIso(at),
        notes,
      },
    }).then(onDone, () => setConfirm(false)).finally(() => { inFlight.current = false })
  }

  return (
    <Section title="Sortie de la mère">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (check()) setConfirm(true) }}>
        <fieldset disabled={discharge.isPending || confirm} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="La mère" placeholder="— choisir —" value={destination} options={options(DESTINATION_LABELS)}
              onChange={(e) => setDestination(e.target.value as DischargeDestination | '')} />
            <TextField label="Heure de sortie (si pas maintenant)" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
            {live.map((n) => (
              <SelectField key={n.id} placeholder="— choisir —" value={outcomes[n.id] ?? ''} options={options(NEWBORN_OUTCOME_LABELS)}
                label={`Enfant ${n.birth_order} (${SEX_LABELS[n.sex as Sex]}${n.record ? `, ${n.record.patient_number}` : ''})`}
                onChange={(e) => setOutcomes({ ...outcomes, [n.id]: e.target.value as NewbornOutcome | '' })} />
            ))}
          </div>
          <TextAreaField label="Remarques de sortie" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </fieldset>
        {(formError || discharge.error) && <Notice tone="error">{formError ?? discharge.error?.message}</Notice>}
        {confirm ? (
          <div className="space-y-2">
            <Notice tone="info">
              {early && <strong className="block text-red-900">Sortie moins de 24 h après l’accouchement : confirmez que c’est voulu.</strong>}
              La sortie est définitive.
              {(destination === 'DECEASED' || Object.values(outcomes).includes('DECEASED'))
                && ' Les décès seront enregistrés dans les dossiers patients.'}
            </Notice>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="module" disabled={discharge.isPending} onClick={submit}>Confirmer la sortie</Button>
              <Button type="button" variant="outline" onClick={() => setConfirm(false)}>Retour</Button>
            </div>
          </div>
        ) : (
          <Button type="submit" variant="module">Enregistrer la sortie</Button>
        )}
      </form>
    </Section>
  )
}

type VaginalMode = 'VAGINAL' | 'ASSISTED'

/**
 * Correction du mode d'accouchement (voie basse simple ou assistée), tant que le forfait n'est pas
 * facturé : le mode fixe le prix du forfait. Un avenant automatique garde la trace de la correction.
 */
export function CorrectModeSection({ delivery, onDone }: { delivery: Delivery; onDone: () => void }) {
  const correct = useCorrectDeliveryMode(delivery.id)
  const inFlight = useRef(false)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const current = delivery.delivery_mode as VaginalMode
  const next: VaginalMode = current === 'VAGINAL' ? 'ASSISTED' : 'VAGINAL'

  if (!open) {
    return <Button variant="outline" onClick={() => setOpen(true)}>Corriger le mode d’accouchement…</Button>
  }
  return (
    <Section title="Corriger le mode d’accouchement">
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault()
        if (inFlight.current) return
        if (reason.trim() === '') return setFormError('Indiquez pourquoi le mode est corrigé.')
        setFormError(null)
        inFlight.current = true
        correct.mutateAsync({ version: delivery.updated_at, mode: next, reason: reason.trim() })
          .then(() => { setOpen(false); setReason(''); onDone() }, () => undefined)
          .finally(() => { inFlight.current = false })
      }}>
        <p className="text-sm text-slate-700">
          Mode enregistré : <strong>{MODE_LABELS[current]}</strong>. Nouveau mode : <strong>{MODE_LABELS[next]}</strong>.
          Le forfait facturé à la caisse suivra ce mode. La correction est gardée dans les avenants.
        </p>
        <fieldset disabled={correct.isPending} className="space-y-3">
          <TextAreaField label="Pourquoi corriger ?" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </fieldset>
        {(formError || correct.error) && <Notice tone="error">{formError ?? correct.error?.message}</Notice>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="module" disabled={correct.isPending}>Corriger en « {MODE_LABELS[next]} »</Button>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annuler</Button>
        </div>
      </form>
    </Section>
  )
}
