import { useRef, useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { parseWhole } from '@/modules/pharmacy/components/pharmacyChecks'
import { useAvailability } from '@/modules/pharmacy/hooks/usePharmacy'
import { usePrescribeCare } from '../hooks/useCare'
import { useRequestId } from '../hooks/useStayRecord'
import type { Admission, CareOrder, CareType, ScheduleType } from '../types'
import { CARE_LABELS, firstDailyTime, isDrug, SCHEDULE_LABELS, scheduleText } from './careDisplay'
import { isNoAllergy, optionalTime } from './hospitalizationDisplay'
import { Notice, Section, TextAreaField, WriteError } from './Parts'

const PRESETS: [string, string[]][] = [
  ['1 fois', ['08:00']], ['2 fois', ['08:00', '20:00']], ['3 fois', ['06:00', '14:00', '22:00']], ['4 fois', ['06:00', '12:00', '18:00', '00:00']],
]
const ROUTES = ['Par la bouche', 'Intraveineuse', 'Intramusculaire', 'Sous-cutanée', 'Rectale', 'Inhalée', 'Sur la peau']

/** « 6 » ou « 1,5 » heures → minutes ; null si illisible. */
function hoursToMinutes(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'))
  return text.trim() !== '' && Number.isFinite(n) && n > 0 ? Math.round(n * 60) : null
}

/** Prescription d'un soin. Elle ne se modifie pas ensuite : on l'arrête et on en écrit une autre. */
export function PrescribeForm({ admission, active, late, onDone, onClose }: {
  admission: Admission
  /** Prescriptions en cours, rappelées pour éviter un doublon. */
  active: CareOrder[]
  /** Patient parti ou décédé : seul un soin déjà donné sur ordre oral peut encore être écrit. */
  late: boolean
  onDone: (message: string) => void
  onClose: () => void
}) {
  const canSeeProducts = useCan('pharmacy.request')
  const products = useAvailability(canSeeProducts ? admission.facility_id : '')
  const prescribe = usePrescribeCare()
  const request = useRequestId(prescribe)
  const inFlight = useRef(false)
  const [type, setType] = useState<CareType | ''>('')
  const [productId, setProductId] = useState('')
  const [label, setLabel] = useState('')
  const [dose, setDose] = useState('')
  const [route, setRoute] = useState('')
  const [instructions, setInstructions] = useState('')
  const [chosen, setSchedule] = useState<ScheduleType | ''>('')
  const schedule = late ? 'ONCE' : chosen
  const [times, setTimes] = useState<string[]>(['08:00'])
  const [every, setEvery] = useState('')
  const [reason, setReason] = useState('')
  const [gap, setGap] = useState('')
  const [max, setMax] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [openedAt] = useState(() => new Date().toISOString())
  const busy = prescribe.isPending
  const drug = type !== '' && isDrug(type)
  const duplicate = prescribe.error instanceof ServiceError && prescribe.error.hint === 'CONFIRM_DUPLICATE'
  const allergic = admission.allergies !== null && !isNoAllergy(admission.allergies)
  const sortedTimes = [...new Set(times.filter((t) => t !== ''))].sort()
  const drugs = (products.data ?? []).filter((p) => p.category === 'MEDICATION')

  const edit = <T,>(set: (v: T) => void) => (v: T) => { request.onEdit(); set(v) }

  /** Premier problème, ou null. */
  function problem(): string | null {
    if (type === '') return 'Choisissez le type de soin.'
    if (label.trim() === '') return drug ? 'Indiquez le médicament.' : 'Indiquez le soin à faire.'
    if (drug && dose.trim() === '') return 'Indiquez la dose.'
    if (drug && /^[\d\s.,/]+$/.test(dose)) return 'Écrivez l’unité de la dose : g, mg, ml, comprimé…'
    if (drug && route.trim() === '') return 'Indiquez la voie : par la bouche, intraveineuse…'
    if (schedule === '') return 'Choisissez quand faire le soin.'
    if (late && start === '') return 'Indiquez l’heure à laquelle le soin a été donné.'
    if (schedule === 'DAILY_TIMES' && sortedTimes.length === 0) return 'Indiquez au moins une heure.'
    if (schedule === 'INTERVAL' && hoursToMinutes(every) === null) return 'Indiquez toutes les combien d’heures.'
    if (schedule === 'AS_NEEDED') {
      if (reason.trim() === '') return 'Indiquez dans quel cas faire ce soin.'
      if (drug && gap.trim() === '') return 'Médicament si besoin : indiquez le délai minimum entre deux prises.'
      if (gap.trim() !== '' && hoursToMinutes(gap) === null) return 'Délai minimum : un nombre d’heures.'
      if (max.trim() !== '' && !parseWhole(max)) return 'Maximum en 24 heures : un nombre entier.'
    }
    return null
  }

  function send(confirmDuplicate: boolean) {
    if (inFlight.current) return
    const issue = problem()
    setFormError(issue)
    if (issue || type === '' || schedule === '') return
    inFlight.current = true
    prescribe.mutateAsync({
      admissionId: admission.id, type, label, schedule, startAt: optionalTime(start), endAt: schedule === 'ONCE' ? undefined : optionalTime(end),
      dailyTimes: schedule === 'DAILY_TIMES' ? sortedTimes : undefined,
      intervalMinutes: schedule === 'INTERVAL' ? hoursToMinutes(every) ?? undefined : undefined,
      asNeededReason: schedule === 'AS_NEEDED' ? reason : undefined,
      minIntervalMinutes: schedule === 'AS_NEEDED' ? hoursToMinutes(gap) ?? undefined : undefined,
      maxPer24h: schedule === 'AS_NEEDED' ? parseWhole(max) ?? undefined : undefined,
      productId: drug && productId ? productId : undefined, dose: drug ? dose : undefined, route: drug ? route : undefined,
      instructions, requestId: request.id, confirmDuplicate,
    }).then(() => onDone('Soin prescrit : il est dans le plan de soins.'), () => undefined).finally(() => { inFlight.current = false })
  }

  // La phrase que l'infirmier lira : le médecin la vérifie avant d'envoyer.
  const summary = problem() === null && schedule !== '' && [
    label.trim(), drug && dose.trim(), drug && route.trim(),
    scheduleText({
      schedule_type: schedule, daily_times: sortedTimes, interval_minutes: hoursToMinutes(every), as_needed_reason: reason.trim(),
      min_interval_minutes: hoursToMinutes(gap), max_per_24h: parseWhole(max), start_at: optionalTime(start) ?? openedAt,
    }),
  ].filter(Boolean).join(', ')
  const startAt = optionalTime(start) ?? openedAt
  const first = schedule === 'DAILY_TIMES' ? firstDailyTime(sortedTimes, startAt) : startAt

  return (
    <Section title="Prescrire un soin" focusOnOpen>
      {allergic && <Notice tone="error"><strong>Allergie : {admission.allergies}</strong></Notice>}
      {admission.allergies === null && <p className="text-sm font-semibold text-amber-900">Les allergies n’ont pas encore été demandées au patient.</p>}
      {late && <Notice tone="info">Patient parti ou décédé : écrivez seulement un soin déjà donné sur votre ordre oral, avec son heure.</Notice>}
      {active.length > 0 && (
        <p className="text-sm text-slate-700">Déjà prescrits : {active.map((o) => [o.label, o.dose].filter(Boolean).join(' ')).join(' ; ')}.</p>
      )}
      <form noValidate aria-label="Prescription" className="space-y-4" onSubmit={(e) => { e.preventDefault(); send(false) }}>
        <fieldset disabled={busy} className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <SelectField label="Type de soin" value={type} placeholder="— choisir —"
              options={(Object.keys(CARE_LABELS) as CareType[]).map((t) => ({ value: t, label: CARE_LABELS[t] }))}
              onChange={(e) => {
                const next = e.target.value as CareType | ''
                edit(setType)(next)
                // Un pansement n'a pas de produit prescrit : le nom repris du produit part avec lui.
                if (productId && !(next && isDrug(next))) { setProductId(''); setLabel('') }
              }} />
            {drug && canSeeProducts && (
              <SelectField label="Produit de la pharmacie (facultatif)" value={productId}
                placeholder={products.isPending ? 'Chargement…' : products.isError ? 'Liste illisible' : '— pas dans la liste —'}
                options={drugs.map((p) => ({ value: p.product_id, label: `${p.name}${p.quantity_available > 0 ? '' : ' (plus en stock)'}` }))}
                onChange={(e) => {
                  const p = drugs.find((d) => d.product_id === e.target.value)
                  edit(setProductId)(e.target.value)
                  // Le nom suit le produit : l'un ne doit pas contredire l'autre.
                  setLabel(p?.name ?? '')
                }} />
            )}
            <TextField label={drug ? 'Médicament' : 'Soin à faire'} maxLength={200} value={label} readOnly={drug && productId !== ''}
              placeholder={drug ? 'ex. Paracétamol' : 'ex. Refaire le pansement du genou'} onChange={(e) => edit(setLabel)(e.target.value)} />
            {drug && <TextField label="Dose à chaque fois" maxLength={100} value={dose} placeholder="ex. 1 g ; 500 ml en 4 heures" onChange={(e) => edit(setDose)(e.target.value)} />}
            {drug && <TextField label="Voie" maxLength={50} placeholder="ex. Intraveineuse" list="care-routes" value={route} onChange={(e) => edit(setRoute)(e.target.value)} />}
            {drug && productId === '' && (
              <p className="text-xs text-slate-600 md:col-span-2">Écrivez le nom du principe actif (ex. « Paracétamol », pas la marque) : c’est lui qui sert à repérer une double prescription.</p>
            )}
            <datalist id="care-routes">{ROUTES.map((r) => <option key={r} value={r} />)}</datalist>
          </div>
          {!late && (
            <SelectField label="Quand" className="md:max-w-sm" value={schedule} placeholder="— choisir —"
              options={(Object.keys(SCHEDULE_LABELS) as ScheduleType[]).map((s) => ({ value: s, label: SCHEDULE_LABELS[s] }))}
              onChange={(e) => edit(setSchedule)(e.target.value as ScheduleType | '')} />
          )}
          {schedule === 'DAILY_TIMES' && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                Par jour :
                {PRESETS.map(([name, preset]) => <Button key={name} variant="outline" onClick={() => edit(setTimes)(preset)}>{name}</Button>)}
              </div>
              <div className="flex flex-wrap items-end gap-2">
                {times.map((t, i) => (
                  <div key={i} className="flex items-end gap-1">
                    <TextField label={`Heure ${i + 1}`} type="time" value={t} onChange={(e) => edit(setTimes)(times.map((x, j) => (j === i ? e.target.value : x)))} />
                    {times.length > 1 && (
                      <button type="button" className="pb-2 text-sm underline" aria-label={`Retirer l’heure ${i + 1}`}
                        onClick={() => edit(setTimes)(times.filter((_, j) => j !== i))}>Retirer</button>
                    )}
                  </div>
                ))}
                {times.length < 12 && <Button variant="outline" onClick={() => edit(setTimes)([...times, ''])}>Ajouter une heure</Button>}
              </div>
            </div>
          )}
          {schedule === 'INTERVAL' && (
            <TextField label="Toutes les combien d’heures" inputMode="decimal" className="max-w-xs" value={every} placeholder="ex. 6" onChange={(e) => edit(setEvery)(e.target.value)} />
          )}
          {schedule === 'AS_NEEDED' && (
            <div className="grid gap-3 md:grid-cols-3">
              <TextField label="Dans quel cas" maxLength={200} value={reason} placeholder="ex. douleur forte, fièvre au-dessus de 38,5 °C" onChange={(e) => edit(setReason)(e.target.value)} />
              <TextField label={`Délai minimum entre deux, en heures${drug ? '' : ' (facultatif)'}`} inputMode="decimal" value={gap} placeholder="ex. 6" onChange={(e) => edit(setGap)(e.target.value)} />
              <TextField label="Maximum en 24 heures (facultatif)" inputMode="numeric" value={max} placeholder="ex. 4" onChange={(e) => edit(setMax)(e.target.value)} />
            </div>
          )}
          {schedule !== '' && (
            <div className="grid gap-3 md:grid-cols-2">
              <TextField label={late ? 'Heure à laquelle le soin a été donné' : schedule === 'ONCE' ? 'Heure (vide = maintenant)' : 'Début (vide = maintenant)'}
                type="datetime-local" value={start} onChange={(e) => edit(setStart)(e.target.value)} />
              {schedule !== 'ONCE' && (
                <TextField label="Fin (vide = jusqu’à l’arrêt)" type="datetime-local" value={end} onChange={(e) => edit(setEnd)(e.target.value)} />
              )}
            </div>
          )}
          <TextAreaField label="Consignes pour l’infirmier (facultatif)" rows={2} maxLength={1000} value={instructions}
            onChange={(e) => edit(setInstructions)(e.target.value)} />
        </fieldset>
        {summary && (
          <div className="rounded-sm border border-slate-300 bg-slate-50 p-3 text-sm text-slate-900">
            <p>L’infirmier lira : <strong>{summary}</strong></p>
            {instructions.trim() && <p>Consignes : {instructions.trim()}</p>}
            {schedule !== 'ONCE' && first && (
              <p>
                {schedule === 'AS_NEEDED' ? 'Possible à partir du' : 'Première fois : le'} <strong>{formatDayTime(first)}</strong>
                {optionalTime(end) ? <>, fin le <strong>{formatDayTime(optionalTime(end)!)}</strong> (rien à cette heure-là ni après)</> : ', jusqu’à l’arrêt'}.
              </p>
            )}
          </div>
        )}
        <WriteError message={formError} error={prescribe.error} onResume={() => prescribe.reset()} />
        <div className="flex flex-wrap gap-2">
          {duplicate && !formError
            ? <Button variant="dark" disabled={busy} onClick={() => send(true)}>J’ai vérifié : prescrire quand même</Button>
            : <Button type="submit" variant="module" disabled={busy}>Prescrire</Button>}
          <Button variant="outline" disabled={busy} onClick={onClose}>Fermer</Button>
        </div>
      </form>
    </Section>
  )
}
