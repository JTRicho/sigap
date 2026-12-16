import { useRef, useState } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useCaesareans, useMaternityStaff, useRecordDelivery } from '../hooks/useMaternity'
import type { NewbornPayload } from '../services/maternityService'
import type { DeliveryDetail, DeliveryMode, Perineum, PlaceOfBirth } from '../types'
import {
  deliveryAlerts, gestationalAgeDays, isLowBirthWeight, MODE_LABELS, options, parseOptionalInt, parseYesNo, PERINEUM_LABELS,
  PLACE_LABELS, PRESENTATION_LABELS, SEX_LABELS, STILLBIRTH_LABELS, YES_NO_OPTIONS,
} from './maternityDisplay'
import { emptyBaby, toNewbornPayload, type BabyRow } from './newbornForm'
import { Notice, Section, TextAreaField } from './Parts'

function BabyFields({ baby, rank, onChange, onRemove }: {
  baby: BabyRow
  rank: number
  onChange: (patch: Partial<BabyRow>) => void
  onRemove?: () => void
}) {
  const live = baby.outcome === 'LIVE_BIRTH'
  return (
    <fieldset className="space-y-3 rounded-sm border border-slate-200 p-3">
      <legend className="px-1 font-semibold text-(--mod)">Enfant {rank}</legend>
      <div className="grid gap-3 sm:grid-cols-4">
        <TextField label="Heure de naissance" type="datetime-local" value={baby.bornAt} onChange={(e) => onChange({ bornAt: e.target.value })} />
        <SelectField label="Sexe" placeholder="— choisir —" value={baby.sex} options={options(SEX_LABELS)}
          onChange={(e) => onChange({ sex: e.target.value })} />
        <SelectField label="Issue" placeholder="— choisir —" value={baby.outcome}
          options={[{ value: 'LIVE_BIRTH', label: 'Vivant' }, { value: 'STILLBIRTH', label: 'Mort-né' }]}
          onChange={(e) => onChange({ outcome: e.target.value || 'LIVE_BIRTH' })} />
        {!live && (
          <SelectField label="Type de mort-né" placeholder="— choisir —" value={baby.stillbirthType} options={options(STILLBIRTH_LABELS)}
            onChange={(e) => onChange({ stillbirthType: e.target.value })} />
        )}
        <SelectField label="Présentation" value={baby.presentation} options={options(PRESENTATION_LABELS)}
          onChange={(e) => onChange({ presentation: e.target.value })} />
        <div>
          <TextField label="Poids (g)" inputMode="numeric" value={baby.weight} onChange={(e) => onChange({ weight: e.target.value })} />
          {isLowBirthWeight(Number.isNaN(parseOptionalInt(baby.weight)) ? null : parseOptionalInt(baby.weight)) && (
            <p className="mt-1 text-xs font-semibold text-red-800">Faible poids de naissance</p>
          )}
        </div>
        <TextField label="Taille (cm)" inputMode="decimal" value={baby.length} onChange={(e) => onChange({ length: e.target.value })} />
        <TextField label="Périmètre crânien (cm)" inputMode="decimal" value={baby.head} onChange={(e) => onChange({ head: e.target.value })} />
        {live && (
          <>
            <TextField label="Apgar 1 min" inputMode="numeric" value={baby.apgar1} onChange={(e) => onChange({ apgar1: e.target.value })} />
            <TextField label="Apgar 5 min" inputMode="numeric" value={baby.apgar5} onChange={(e) => onChange({ apgar5: e.target.value })} />
            <TextField label="Apgar 10 min" inputMode="numeric" value={baby.apgar10} onChange={(e) => onChange({ apgar10: e.target.value })} />
          </>
        )}
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-800">
        <input type="checkbox" checked={baby.resuscitation} onChange={(e) => onChange({ resuscitation: e.target.checked })} />
        Réanimation néonatale
      </label>
      <TextAreaField label="Remarques" rows={2} maxLength={1000} value={baby.notes} onChange={(e) => onChange({ notes: e.target.value })} />
      {onRemove && <Button type="button" variant="outline" onClick={onRemove}>Retirer l’enfant {rank}</Button>}
    </fieldset>
  )
}

/** Enregistrement de la naissance (une ou plusieurs naissances, voie basse ou césarienne). */
export function DeliveryForm({ detail, onDone }: { detail: DeliveryDetail; onDone: () => void }) {
  const { user } = useAuth()
  const d = detail.delivery
  const record = useRecordDelivery(d.id)
  const staff = useMaternityStaff(user?.facilityId ?? '', 'maternity.record_delivery')
  const inFlight = useRef(false)
  const preg = detail.pregnancy
  const ga = preg ? gestationalAgeDays(preg.lmp_date, preg.expected_due_date, todayIso()) : null
  const [mode, setMode] = useState<DeliveryMode | ''>('')
  const [place, setPlace] = useState<PlaceOfBirth>('FACILITY')
  const [weeks, setWeeks] = useState(ga !== null && ga >= 140 && ga <= 315 ? String(Math.floor(ga / 7)) : '')
  const [surgeryId, setSurgeryId] = useState('')
  // Vide = l'utilisateur lui-même (la base retient alors son compte).
  const [by, setBy] = useState('')
  const [bloodLoss, setBloodLoss] = useState('')
  const [perineum, setPerineum] = useState('')
  const [oxytocin, setOxytocin] = useState('')
  const [placenta, setPlacenta] = useState('')
  const [complications, setComplications] = useState('')
  const [notes, setNotes] = useState('')
  const [babies, setBabies] = useState<BabyRow[]>(() => [emptyBaby()])
  const [formError, setFormError] = useState<string | null>(null)
  const caesareans = useCaesareans(d.id, mode === 'CESAREAN')
  const here = place === 'FACILITY'

  function submit() {
    if (inFlight.current) return
    if (!mode) return setFormError('Indiquez le mode d’accouchement.')
    const w = parseOptionalInt(weeks)
    const loss = parseOptionalInt(bloodLoss)
    if (Number.isNaN(w) || Number.isNaN(loss)) return setFormError('Vérifiez les nombres saisis.')
    if (w === null) return setFormError('Indiquez le terme à l’accouchement (en semaines).')
    if (mode === 'CESAREAN' && !surgeryId) return setFormError('Césarienne : choisissez l’intervention du bloc.')
    if (mode === 'CESAREAN' && !here) return setFormError('Une césarienne a lieu ici : lieu de naissance « dans l’établissement ».')
    if (mode !== 'CESAREAN' && !perineum) return setFormError('Indiquez l’état du périnée.')
    const payload: NewbornPayload[] = []
    for (const [i, b] of babies.entries()) {
      const r = toNewbornPayload(b, i + 1, here)
      if (typeof r === 'string') return setFormError(r)
      payload.push(r)
    }
    setFormError(null)
    inFlight.current = true
    record.mutateAsync({
      version: d.updated_at,
      input: {
        mode,
        newborns: payload,
        gestationalAgeWeeks: w,
        placeOfBirth: place,
        surgeryId: mode === 'CESAREAN' ? surgeryId : null,
        bloodLossMl: loss,
        perineum: mode === 'CESAREAN' ? null : ((perineum || null) as Perineum | null),
        oxytocinGiven: parseYesNo(oxytocin),
        placentaComplete: parseYesNo(placenta),
        complications,
        notes,
        deliveredBy: by || null,
      },
    }).then(onDone, () => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <Section title="Enregistrer la naissance">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={record.isPending} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField label="Mode d’accouchement" placeholder="— choisir —" value={mode} options={options(MODE_LABELS)}
              onChange={(e) => setMode(e.target.value as DeliveryMode | '')} />
            <SelectField label="Lieu de naissance" placeholder="— choisir —" value={place} options={options(PLACE_LABELS)}
              onChange={(e) => setPlace((e.target.value || 'FACILITY') as PlaceOfBirth)} />
            <TextField label="Terme (semaines)" inputMode="numeric" value={weeks} onChange={(e) => setWeeks(e.target.value)} />
            {mode === 'CESAREAN' && (
              <SelectField label="Intervention du bloc" placeholder="— choisir —" value={surgeryId}
                options={(caesareans.data ?? []).map((c) => ({
                  value: c.surgery_id,
                  label: `${c.surgery_number}${c.patient_in_room_at ? ` · entrée en salle ${formatDayTime(c.patient_in_room_at)}` : ''}`,
                }))}
                onChange={(e) => setSurgeryId(e.target.value)} />
            )}
            <SelectField label="Accouchement réalisé par" placeholder={`Moi-même (${user?.displayName ?? ''})`} value={by}
              options={(staff.data ?? []).filter((s) => s.user_id !== user?.userId).map((s) => ({ value: s.user_id, label: s.display_name }))}
              onChange={(e) => setBy(e.target.value)} />
            <TextField label="Pertes sanguines (ml)" inputMode="numeric" value={bloodLoss} onChange={(e) => setBloodLoss(e.target.value)} />
            {mode !== 'CESAREAN' && (
              <SelectField label="Périnée" value={perineum} options={options(PERINEUM_LABELS)} onChange={(e) => setPerineum(e.target.value)} />
            )}
            <SelectField label="Ocytocine donnée (GATPA)" value={oxytocin} options={YES_NO_OPTIONS} onChange={(e) => setOxytocin(e.target.value)} />
            <SelectField label="Placenta complet" value={placenta} options={YES_NO_OPTIONS} onChange={(e) => setPlacenta(e.target.value)} />
          </div>
          {deliveryAlerts(
            Number.isNaN(parseOptionalInt(bloodLoss)) ? null : parseOptionalInt(bloodLoss),
            Number.isNaN(parseOptionalInt(weeks)) ? null : parseOptionalInt(weeks),
          ).map((a) => <p key={a} role="note" className="rounded-sm bg-red-50 px-2 py-1 text-sm font-semibold text-red-900">{a}</p>)}
          {mode === 'CESAREAN' && caesareans.data?.length === 0 && (
            <Notice tone="info">Aucune césarienne commencée au bloc pour cette patiente : elle doit d’abord être opérée au bloc.</Notice>
          )}
          {caesareans.isError && <Notice tone="error">{caesareans.error.message}</Notice>}
          {babies.map((b, i) => (
            <BabyFields key={b.key} baby={b} rank={i + 1}
              onChange={(patch) => setBabies(babies.map((x) => (x.key === b.key ? { ...x, ...patch } : x)))}
              onRemove={babies.length > 1 ? () => setBabies(babies.filter((x) => x.key !== b.key)) : undefined} />
          ))}
          {babies.length < 6 && (
            <Button type="button" variant="dark" onClick={() => setBabies([...babies, emptyBaby()])}>+ Ajouter un enfant (jumeaux…)</Button>
          )}
          <TextAreaField label="Complications" maxLength={2000} value={complications} onChange={(e) => setComplications(e.target.value)} />
          <TextAreaField label="Remarques" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </fieldset>
        {(formError || record.error) && <Notice tone="error">{formError ?? record.error?.message}</Notice>}
        <p className="text-sm text-slate-700">
          Chaque enfant né vivant reçoit automatiquement un dossier patient « Bébé de … ». Une fois enregistrée, la naissance
          ne se modifie plus (corrections par avenant).
        </p>
        <Button type="submit" variant="module" disabled={record.isPending}>Enregistrer la naissance</Button>
      </form>
    </Section>
  )
}
