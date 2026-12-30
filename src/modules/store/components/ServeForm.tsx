import { useRef, useState } from 'react'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { useReceivers, useServeRequest } from '../hooks/useStore'
import { useItemPlaces } from '../hooks/useStoreSettings'
import type { AvailabilityRow, RequestDetail } from '../types'
import { pickPlan } from './locations'
import { checkServe } from './storeChecks'

/** Remettre les articles à une personne du service, ou les envoyer à la pharmacie. */
export function ServeForm({ detail, availability }: { detail: RequestDetail; availability: AvailabilityRow[] }) {
  const { request } = detail
  const pharmacy = request.destination === 'PHARMACY'
  const receivers = useReceivers(request.facility_id, !pharmacy)
  const serve = useServeRequest()
  const inFlight = useRef(false)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const available = new Map(availability.map((a) => [a.item_id, a.quantity_available]))
  const items = detail.items.filter((i) => i.item_id && i.quantity_served < i.quantity_requested)
  const places = useItemPlaces(request.facility_id, items.flatMap((i) => i.item_id ?? []))
  // Proposé tant que rien n'est saisi : un stock qui bouge change la proposition, pas la saisie.
  const [typed, setValues] = useState<Record<string, string>>({})
  const values: Record<string, string> = Object.fromEntries(items.map((i) => [i.id,
    typed[i.id] ?? String(Math.min(i.quantity_requested - i.quantity_served, available.get(i.item_id ?? '') ?? 0))]))
  const [receiver, setReceiver] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (items.length === 0) {
    return (
      <p className="text-sm text-slate-700">
        Ce qu’il reste à remettre n’est pas tenu au magasin. Créez la fiche de l’article puis rattachez-la, ou terminez la demande en expliquant pourquoi au demandeur.
      </p>
    )
  }
  // Le demandeur est la personne la plus probable ; une autre du service peut venir.
  const people = receivers.data ?? []
  const receivedBy = receiver || (people.some((p) => p.user_id === request.requested_by) ? request.requested_by : '')
  const busy = serve.isPending
  const message = error ?? serve.error?.message
  return (
    <form noValidate aria-label={pharmacy ? 'Envoyer à la pharmacie' : 'Remettre au service'} className="max-w-4xl space-y-3 rounded-sm border border-(--mod) p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      const problem = checkServe(items, values, available) ?? (!pharmacy && !receivedBy ? 'Choisissez la personne qui reçoit les articles.' : null)
      setError(problem)
      if (problem) return
      inFlight.current = true
      serve.mutateAsync({
        id: request.id, receivedBy: pharmacy ? null : receivedBy, requestId,
        items: items.map((i) => ({ requestItemId: i.id, quantity: parseWhole(values[i.id] ?? '') ?? 0 })).filter((i) => i.quantity > 0),
      }).catch((e: unknown) => {
        // Seulement après un échec : remise, la demande ne repart pas pendant la relecture.
        inFlight.current = false
        if (e instanceof ServiceError && e.code !== null) setRequestId(crypto.randomUUID())
      })
    }}>
      <h2 className="font-semibold text-(--mod)">{pharmacy ? 'Envoyer à la pharmacie' : 'Remettre au service'}</h2>
      <p className="text-sm text-slate-700">
        {pharmacy ? 'Le lot qui périme le premier part le premier. Le pharmacien contrôle l’envoi à son arrivée.'
          : 'Notez ce que vous remettez vraiment. Le reste pourra être remis plus tard.'}
      </p>
      <div className="space-y-2">
        {items.map((i) => {
          const plan = pickPlan(places.data ?? [], i.item_id, parseWhole(values[i.id] ?? '') ?? 0)
          return (
          <div key={i.id} className="flex flex-wrap items-end gap-3">
            <TextField label={`${i.description} (${i.unit_label})`} className="w-72" inputMode="numeric" value={values[i.id] ?? ''} disabled={busy}
              onChange={(e) => setValues((v) => ({ ...v, [i.id]: numberInput(e.target.value) }))} />
            <p className="pb-2 text-xs text-slate-600">
              reste à remettre : {formatQty(i.quantity_requested - i.quantity_served, i.unit_label)} · au magasin : {formatQty(available.get(i.item_id ?? '') ?? 0, i.unit_label)}
              {plan.length > 0 && <><br /><strong className="font-medium text-slate-900">À prendre : {plan.map((p) => `${p.quantity} ${p.code ? `à ${p.code}` : 'pas encore rangés'}${p.batch ? ` (lot ${p.batch})` : ''}`).join(', ')}</strong></>}
            </p>
          </div>
          )
        })}
      </div>
      {places.isPending && <p className="text-sm text-slate-600">Recherche des emplacements…</p>}
      {places.isError && <ErrorText>{`Les emplacements ne s’affichent pas : ${places.error.message}`}</ErrorText>}
      {places.isSuccess && <p className="text-sm text-slate-700">SIGAP retire le stock des endroits indiqués. Si vous prenez ailleurs, déplacez d’abord le lot sur la fiche de l’article.</p>}
      {!pharmacy && (
        <SelectField label="Personne qui reçoit" className="max-w-md" value={receivedBy} disabled={busy || receivers.isPending} placeholder="— choisir —"
          options={people.map((p) => ({ value: p.user_id, label: `${p.display_name}${p.roles ? ` (${p.roles})` : ''}` }))} onChange={(e) => setReceiver(e.target.value)} />
      )}
      {receivers.isError && <ErrorText>{receivers.error.message}</ErrorText>}
      {message && <ErrorText>{message}</ErrorText>}
      <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : pharmacy ? 'Envoyer à la pharmacie' : 'Confirmer la remise'}</Button>
    </form>
  )
}
