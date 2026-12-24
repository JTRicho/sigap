import { useRef, useState, type ReactNode } from 'react'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { useMoveAssets, useServices } from '../hooks/useAssets'
import type { Asset, Condition, PlaceChanges } from '../types'
import { CONDITION_LABELS, options } from './assetDisplay'

const FORM = 'max-w-3xl space-y-2 rounded-sm border border-slate-300 p-3'

/** Déplacement, nouveau responsable, panne ou remise en marche d'un bien. */
export function MoveForm({ asset: a, onDone }: { asset: Asset; onDone: () => void }) {
  // La fiche telle qu'elle était à l'ouverture : seul ce que la personne change part, sans défaire ce qu'un collègue change entre-temps.
  const [first] = useState(a)
  const [place, setPlace] = useState({ serviceId: a.service_id ?? '', location: a.location ?? '', custodian: a.custodian ?? '', condition: a.condition })
  const services = useServices(a.facility_id)
  // Un service fermé depuis reste proposé, sinon le bien le perdrait sans qu'on l'ait voulu.
  const list = services.data ?? []
  const known = a.service_id && !list.some((s) => s.id === a.service_id) ? [{ id: a.service_id, name: a.service_name ?? 'Service actuel' }, ...list] : list
  const text = (v: string) => v.trim() || null
  const changes: PlaceChanges = {
    ...(place.serviceId !== (first.service_id ?? '') && { service_id: place.serviceId || null }), ...(text(place.location) !== first.location && { location: text(place.location) }),
    ...(text(place.custodian) !== first.custodian && { custodian: text(place.custodian) }), ...(place.condition !== first.condition && { condition: place.condition }),
  }
  return (
    <PlaceForm title="Déplacement ou changement d’état" intro="La fiche garde l’historique : où était le bien, qui en répondait, dans quel état." assets={[a]} onDone={onDone} submitLabel="Enregistrer"
      changes={changes} problem={Object.keys(changes).length === 0 ? 'Changez au moins une information.' : null}>
      <SelectField label="Service" className="w-52" placeholder="Non précisé" value={place.serviceId} options={known.map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setPlace({ ...place, serviceId: e.target.value })} />
      <TextField label="Emplacement" className="w-44" maxLength={150} value={place.location} onChange={(e) => setPlace({ ...place, location: e.target.value })} />
      <TextField label="Responsable" className="w-44" maxLength={150} value={place.custodian} onChange={(e) => setPlace({ ...place, custodian: e.target.value })} />
      <SelectField label="État" className="w-40" value={place.condition} placeholder="En marche" options={options(CONDITION_LABELS).slice(1)} onChange={(e) => setPlace({ ...place, condition: (e.target.value || 'WORKING') as Condition })} />
    </PlaceForm>
  )
}

/** Même déplacement pour plusieurs biens : un champ vide ne change rien. */
export function MoveManyForm({ assets, facilityId, onDone }: { assets: { id: string; updated_at: string }[]; facilityId: string; onDone: () => void }) {
  const [place, setPlace] = useState({ serviceId: '', location: '', custodian: '', condition: '' })
  const services = useServices(facilityId)
  const changes: PlaceChanges = {
    ...(place.serviceId && { service_id: place.serviceId }), ...(place.location.trim() && { location: place.location.trim() }),
    ...(place.custodian.trim() && { custodian: place.custodian.trim() }), ...(place.condition && { condition: place.condition as Condition }),
  }
  const same = 'Ne change pas'
  return (
    <PlaceForm title={`Déplacer ${assets.length} biens`} intro="Ce que vous laissez vide ne change pas. En changeant de service, pensez à l’emplacement : l’ancien resterait sur la fiche." assets={assets} onDone={onDone}
      submitLabel={`Déplacer les ${assets.length} biens`} changes={changes} problem={Object.keys(changes).length === 0 ? 'Indiquez au moins une information qui change.' : null}>
      <SelectField label="Service" className="w-52" placeholder={same} value={place.serviceId} options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setPlace({ ...place, serviceId: e.target.value })} />
      <TextField label="Emplacement" className="w-44" maxLength={150} placeholder={same} value={place.location} onChange={(e) => setPlace({ ...place, location: e.target.value })} />
      <TextField label="Responsable" className="w-44" maxLength={150} placeholder={same} value={place.custodian} onChange={(e) => setPlace({ ...place, custodian: e.target.value })} />
      <SelectField label="État" className="w-40" placeholder={same} value={place.condition} options={options(CONDITION_LABELS)} onChange={(e) => setPlace({ ...place, condition: e.target.value })} />
    </PlaceForm>
  )
}

function PlaceForm({ title, intro, assets, changes, problem, submitLabel, onDone, children }: {
  title: string
  intro: string
  assets: { id: string; updated_at: string }[]
  changes: PlaceChanges
  problem: string | null
  submitLabel: string
  onDone: () => void
  children: ReactNode
}) {
  const [date, setDate] = useState(todayIso())
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const move = useMoveAssets()
  const inFlight = useRef(false)
  const message = error ?? move.error?.message
  return (
    <form noValidate aria-label={title} className={FORM} onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (problem) return setError(problem)
      if (!date || date > todayIso()) return setError('La date est au plus tard aujourd’hui.')
      setError(null)
      inFlight.current = true
      move.mutateAsync({ assets, changes, date, note }).then(onDone, () => undefined).finally(() => { inFlight.current = false })
    }}>
      <p className="text-sm">{intro}</p>
      <div className="flex flex-wrap gap-2">
        {children}
        <TextField label="Depuis le" type="date" className="w-44" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField label="Remarque" className="w-72" maxLength={300} placeholder="ex. prêté le temps des travaux" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" disabled={move.isPending}>{move.isPending ? 'Envoi…' : submitLabel}</Button>
        <Button variant="outline" disabled={move.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}
