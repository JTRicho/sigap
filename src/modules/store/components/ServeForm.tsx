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
import type { AvailabilityRow, Counted, RequestDetail, StoreRequestItemRow } from '../types'
import { pickPlan } from './locations'
import { checkServe } from './storeChecks'
import { UnitSelect } from './UnitSelect'
import { countedText, sameCount, sameUnit, unitIssue } from './units'

/** Unités dans lesquelles on peut remettre une ligne : celle de la demande, et l'unité de distribution d'aujourd'hui. */
function serveUnits(i: StoreRequestItemRow, a: AvailabilityRow | undefined): Counted[] {
  const asked = i.asked_unit && i.asked_factor && i.asked_factor > 1 ? [{ unit: i.asked_unit, units: i.asked_factor }] : []
  const issue = a?.issue_unit && a.units_per_issue_unit > 1 ? [{ unit: a.issue_unit, units: a.units_per_issue_unit }] : []
  return [...asked, ...issue.filter((u) => !sameCount(u, asked[0] ?? null))]
}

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
  const [typed, setTyped] = useState<Record<string, { counted: Counted | null; text: string }>>({})
  const rows = items.map((item) => {
    const units = serveUnits(item, availability.find((a) => a.item_id === item.item_id))
    const proposed = Math.min(item.quantity_requested - item.quantity_served, available.get(item.item_id ?? '') ?? 0)
    // Proposé dans l'unité de la demande quand le compte est rond ; si son contenu a changé depuis, on compte à l'unité.
    const changed = units.length > 1 && sameUnit(units[0].unit, units[1].unit)
    const usual = proposed > 0 && !changed && item.asked_unit && proposed % units[0]?.units === 0 ? units[0] : null
    const entry = typed[item.id] ?? { counted: usual, text: String(usual ? proposed / usual.units : proposed) }
    const counted = entry.counted
    const n = parseWhole(entry.text)
    return { item, units, proposed, entry, counted, value: n == null ? entry.text : String(n * (counted?.units ?? 1)) }
  })
  // En unités de stock, comme la base les attend.
  const values: Record<string, string> = Object.fromEntries(rows.map((r) => [r.item.id, r.value]))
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
      const problem = rows.map((r) => unitIssue(r.counted, r.units)).find((x) => x) ?? checkServe(items, values, available) ?? (!pharmacy && !receivedBy ? 'Choisissez la personne qui reçoit les articles.' : null)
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
        {rows.map(({ item: i, units, proposed, entry, counted }) => {
          const quantity = parseWhole(values[i.id] ?? '') ?? 0
          const plan = pickPlan(places.data ?? [], i.item_id, quantity)
          return (
          <div key={i.id} className="flex flex-wrap items-end gap-3">
            <TextField label={`${i.description} (${counted?.unit ?? i.unit_label})`} className="w-72" inputMode="numeric" value={entry.text} disabled={busy}
              onChange={(e) => { const text = numberInput(e.target.value); setTyped((v) => ({ ...v, [i.id]: { counted: entry.counted, text } })) }} />
            <UnitSelect className="w-64" units={units} stockUnit={i.unit_label} value={counted} disabled={busy}
              onChange={(unit) => setTyped((v) => ({ ...v, [i.id]: { counted: unit, text: String(Math.floor(proposed / (unit?.units ?? 1))) } }))} />
            <p className="pb-2 text-xs text-slate-600">
              {counted && quantity > 0 && <><strong className="font-medium text-slate-900">soit {formatQty(quantity, i.unit_label)}</strong> · </>}
              reste à remettre : {countedText(i.quantity_requested - i.quantity_served, i.unit_label, i.asked_unit, i.asked_factor)} · au magasin : {formatQty(available.get(i.item_id ?? '') ?? 0, i.unit_label)}
              {plan.length > 0 && <><br /><strong className="font-medium text-slate-900">À prendre : {plan.map((p) => `${countedText(p.quantity, i.unit_label, counted?.unit, counted?.units)} ${p.code ? `à ${p.code}` : 'pas encore rangés'}${p.batch ? ` (lot ${p.batch})` : ''}`).join(', ')}</strong></>}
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
