import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { safeReturn } from '@/modules/laboratory/components/labPaths'
import { localInputToIso } from '@/modules/laboratory/components/labTime'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { useNow } from '@/modules/queue/hooks/useQueues'
import {
  addDays, confirmCodes, dayOf, formatAppointmentAt, formatLongDay, isIsoDay, isUpcoming, minutesBetween, TYPE_LABELS,
} from '../components/appointmentDisplay'
import { appointmentPath } from '../components/appointmentPaths'
import { PatientPicker } from '../components/PatientPicker'
import { SlotPicker } from '../components/SlotPicker'
import { useAppointments, useBookAppointment, usePractitioners, useRescheduleAppointment } from '../hooks/useAppointments'
import type { Appointment, AppointmentType, ConfirmCode } from '../types'

const DURATIONS = [10, 15, 20, 30, 40, 45, 60, 90, 120]

/** « Donner un rendez-vous » : le patient d'abord (choisi ici ou venu de sa fiche). */
export function BookingPage() {
  const [params, setParams] = useSearchParams()
  const patientId = params.get('patient') ?? ''
  const backTo = safeReturn(params.get('retour'), patientId ? `/patients/${patientId}` : '/rendez-vous')
  return (
    <ModulePage color="appointment" title="Donner un rendez-vous" icon="calendar">
      {patientId ? (
        <BookingForm key={patientId} patientId={patientId} backTo={backTo} />
      ) : (
        <PatientPicker onPick={(id) => setParams((old) => {
          const next = new URLSearchParams(old)
          next.set('patient', id)
          return next
        })} />
      )}
    </ModulePage>
  )
}

/** « Déplacer » : même écran ; l'ancien rendez-vous reste, relié au nouveau. */
export function ReschedulePage() {
  const { appointmentId = '' } = useParams()
  const [params] = useSearchParams()
  const { user } = useAuth()
  const query = useAppointments(user?.facilityId ?? '', { appointmentId }, appointmentId !== '')
  // Version lue à l'ouverture : la relecture automatique ne remplace pas ce que l'utilisateur a vu.
  const [opened, setOpened] = useState<Appointment | null>(null)
  const current = query.data?.[0]
  if (current && !opened) setOpened(current)
  const a = opened
  const reload = async () => {
    const fresh = (await query.refetch()).data?.[0]
    if (fresh) setOpened(fresh)
  }
  const backTo = safeReturn(params.get('retour'), appointmentPath(appointmentId))
  return (
    <ModulePage color="appointment" title="Déplacer un rendez-vous" icon="calendar">
      {query.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : query.isError && !a ? (
        <p role="alert" className="text-red-800">{query.error.message}</p>
      ) : !a ? (
        <p className="text-slate-700">Ce rendez-vous est introuvable.</p>
      ) : !(isUpcoming(a) || a.status === 'NO_SHOW') || a.replaced_by_id || !a.can_manage ? (
        <p className="text-slate-700">Ce rendez-vous ne peut plus être déplacé. <Link to={appointmentPath(a.id)} className="text-(--mod) underline">Voir le rendez-vous</Link></p>
      ) : (
        <BookingForm patientId={a.patient_id} backTo={backTo} moving={a} onReload={reload} key={a.updated_at} />
      )}
    </ModulePage>
  )
}

interface FormProps {
  patientId: string
  backTo: string
  /** Rendez-vous à déplacer. */
  moving?: Appointment
  /** Le rendez-vous a changé entre-temps : repartir de sa version actuelle. */
  onReload?: () => void
}

function BookingForm({ patientId, backTo, moving, onReload }: FormProps) {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const patientQuery = usePatient(patientId)
  const patient = patientQuery.data?.patient
  const practitioners = usePractitioners(facilityId)
  const known = useAppointments(facilityId, { patientId }, patientId !== '')
  const book = useBookAppointment()
  const reschedule = useRescheduleAppointment()
  const request = moving ? reschedule : book
  const inFlight = useRef(false)
  // Parti pendant l'enregistrement : on ne ramène pas l'utilisateur ici de force.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const now = useNow()
  // Un identifiant par écran : un double clic ou une coupure réseau ne créent qu'un rendez-vous.
  const [requestId] = useState(() => crypto.randomUUID())
  const [picked, setPicked] = useState(moving?.practitioner_id ?? params.get('praticien') ?? '')
  // En déplaçant, on part de la semaine du rendez-vous actuel.
  const dayParam = moving ? dayOf(moving.starts_at) : params.get('jour')
  const [day, setDay] = useState(isIsoDay(dayParam) && dayParam > todayIso() ? dayParam : todayIso())
  const [startsAt, setStartsAt] = useState('')
  const [otherTime, setOtherTime] = useState(false)
  const typeParam = params.get('type')
  const [type, setType] = useState<AppointmentType>(typeParam && typeParam in TYPE_LABELS ? (typeParam as AppointmentType) : 'CONSULTATION')
  const [reason, setReason] = useState(typeParam === 'FOLLOW_UP' ? 'Contrôle' : '')
  const [notes, setNotes] = useState('')
  const [duration, setDuration] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const choices = (practitioners.data ?? []).filter((p) => p.can_manage && p.receives && p.is_active)
  // Un praticien donne d'abord ses propres rendez-vous.
  const own = choices.find((p) => p.practitioner_id === user?.userId)
  const practitioner = choices.find((p) => p.practitioner_id === picked) ?? (picked ? undefined : own)
  const practitionerId = practitioner?.practitioner_id ?? ''
  const usual = moving ? minutesBetween(moving.starts_at, moving.ends_at) : practitioner?.slot_minutes
  const upcoming = (known.data ?? []).filter((a) => isUpcoming(a) && a.id !== moving?.id && Date.parse(a.ends_at) > now)

  const toConfirm = request.error instanceof ServiceError ? confirmCodes(request.error.hint) : null
  // Réponse perdue : le rendez-vous a peut-être été enregistré. On ne peut que renvoyer la même demande.
  const uncertain = request.isError && !(request.error instanceof ServiceError && request.error.code !== null)
  const locked = request.isPending || uncertain
  const outdated = request.error instanceof ServiceError && request.error.code === '40001' && onReload !== undefined
  const [otherInput, setOtherInput] = useState('')

  /** Toute modification fait tomber la confirmation demandée : elle valait pour l'ancien choix. */
  function edit(change: () => void) {
    setFormError(null)
    if (request.isError) request.reset()
    change()
  }

  function submit(confirmed: ConfirmCode[] = []) {
    if (inFlight.current) return
    if (!practitioner) return setFormError('Choisissez le praticien.')
    if (!startsAt) return setFormError('Choisissez une heure dans la semaine, ou indiquez une autre heure.')
    if (!moving && reason.trim() === '') return setFormError('Indiquez le motif.')
    setFormError(null)
    inFlight.current = true
    const common = { practitionerId, startsAt, durationMinutes: duration ? Number(duration) : null, confirmed, requestId }
    const sent = moving
      ? reschedule.mutateAsync({ ...common, id: moving.id, updatedAt: moving.updated_at })
      : book.mutateAsync({ ...common, facilityId, patientId, type, reason, notes })
    sent
      .then((a) => {
        if (mounted.current) navigate(appointmentPath(a.id, backTo), { replace: true, state: { given: true } })
      }, () => undefined)
      .finally(() => { inFlight.current = false })
  }

  if (patientQuery.isPending || practitioners.isPending) return <p className="text-slate-600">Chargement…</p>
  // Une relecture ratée ne remplace jamais le formulaire : « Renvoyer » doit rester accessible.
  if (patientQuery.isError && !patientQuery.data) return <p role="alert" className="text-red-800">{patientQuery.error.message}</p>
  if (practitioners.isError && !practitioners.data) return <p role="alert" className="text-red-800">{practitioners.error.message}</p>
  if (!patient) return <p className="text-slate-700">Ce patient est introuvable.</p>
  if (patient.status === 'DECEASED') return <p className="text-slate-700">Ce patient est enregistré comme décédé : aucun rendez-vous n’est possible.</p>
  if (choices.length === 0) return <p className="text-slate-700">Aucun agenda ouvert : les horaires du praticien doivent d’abord être enregistrés.</p>

  return (
    <form noValidate className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <div className="min-w-0 space-y-4">
        <div>
          <h2 className="text-2xl font-light text-(--mod)">{patientFullName(patient)}</h2>
          <p className="text-sm text-slate-700">
            <span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)} · {patient.phone ?? <strong>pas de téléphone</strong>}
          </p>
        </div>
        {moving && <p className="rounded-sm border border-slate-300 bg-slate-50 p-2 text-sm text-slate-800">Rendez-vous actuel : <strong>{formatAppointmentAt(moving.starts_at)}</strong>, {moving.practitioner_name}. Motif : {moving.reason}.</p>}
        {upcoming.length > 0 && (
          <div className="rounded-sm border border-amber-300 bg-amber-50 p-2 text-sm text-amber-950">
            Ce patient a déjà : {upcoming.map((a) => `${formatAppointmentAt(a.starts_at)} (${a.practitioner_name})`).join(' ; ')}.
          </div>
        )}
        <SelectField label="Praticien" className="max-w-md" placeholder="— choisir —" value={practitionerId} disabled={locked}
          options={choices.map((p) => ({ value: p.practitioner_id, label: p.service_name ? `${p.display_name} (${p.service_name})` : p.display_name }))}
          onChange={(e) => edit(() => { setPicked(e.target.value); setStartsAt('') })} />
        {practitionerId && (
          <SlotPicker practitionerId={practitionerId} facilityId={facilityId} day={day} onDayChange={setDay} disabled={locked}
            value={startsAt} onChange={(v) => edit(() => { setStartsAt(v); setOtherTime(false) })} />
        )}
        {practitionerId && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-(--mod)" checked={otherTime} disabled={locked}
                onChange={(e) => edit(() => { setOtherTime(e.target.checked); setStartsAt(''); setOtherInput('') })} />
              Autre heure (hors de la liste)
            </label>
            {otherTime && (
              <TextField label="Date et heure" type="datetime-local" min={`${todayIso()}T00:00`} max={`${addDays(todayIso(), 730)}T23:59`} value={otherInput} disabled={locked}
                onChange={(e) => edit(() => {
                  // Une année en cours de frappe (« 0002 », « 20260 ») n'est pas encore une date.
                  const typed = e.target.value
                  const valid = /^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(typed) && isIsoDay(typed.slice(0, 10))
                  setOtherInput(typed)
                  setStartsAt(valid ? localInputToIso(typed) : '')
                  if (valid && typed.slice(0, 10) >= todayIso()) setDay(typed.slice(0, 10))
                })} />
            )}
          </div>
        )}
      </div>

      <aside className="space-y-3 self-start rounded-sm border border-slate-200 p-4 lg:sticky lg:top-0">
        <p aria-live="polite" className="font-semibold text-(--mod)">
          {startsAt ? <><span className="block first-letter:uppercase">{formatLongDay(dayOf(startsAt))}</span><span className="text-2xl">{formatAppointmentAt(startsAt).split(' à ').at(-1)}</span></> : 'Aucune heure choisie'}
        </p>
        {!moving && (
          <>
            <SelectField label="Type" value={type} disabled={locked} placeholder="—"
              options={Object.entries(TYPE_LABELS).filter(([key]) => key !== 'ANTENATAL' || patient.gender === 'F').map(([value, label]) => ({ value, label }))}
              onChange={(e) => edit(() => setType((e.target.value || 'CONSULTATION') as AppointmentType))} />
            <div>
              <TextField label="Motif" maxLength={200} autoComplete="off" value={reason} disabled={locked} placeholder="ex. contrôle, douleurs au dos"
                onChange={(e) => edit(() => setReason(e.target.value))} />
              <p className="mt-1 text-xs text-slate-600">Lu par l’accueil : n’écrivez pas de diagnostic.</p>
            </div>
            <TextField label="Remarque (facultatif)" maxLength={500} autoComplete="off" value={notes} disabled={locked}
              onChange={(e) => edit(() => setNotes(e.target.value))} />
          </>
        )}
        <SelectField label="Durée" value={duration} disabled={locked} placeholder={usual ? `${moving ? 'Inchangée' : 'Habituelle'} (${usual} min)` : 'Habituelle'}
          options={DURATIONS.filter((d) => d !== usual).map((d) => ({ value: String(d), label: `${d} min` }))}
          onChange={(e) => edit(() => setDuration(e.target.value))} />
        {toConfirm ? (
          <div role="alert" className="space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <p>{request.error?.message}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="dark" disabled={request.isPending} onClick={() => submit(toConfirm)}>{moving ? 'Déplacer quand même' : 'Donner quand même'}</Button>
              <Button variant="outline" onClick={() => edit(() => setStartsAt(''))}>Choisir une autre heure</Button>
            </div>
          </div>
        ) : (
          <>
            {(formError ?? request.error) && (
              <p role="alert" className="text-sm text-red-800">
                {formError ?? request.error?.message}
                {uncertain && ' Le rendez-vous a peut-être été enregistré : renvoyez, il ne sera pas créé deux fois.'}
              </p>
            )}
            {outdated && <Button variant="dark" className="w-full" onClick={onReload}>Recharger le rendez-vous</Button>}
            <Button type="submit" variant="module" className="w-full" disabled={request.isPending || outdated}>
              {request.isPending ? 'Enregistrement…' : uncertain ? 'Renvoyer' : moving ? 'Déplacer le rendez-vous' : 'Donner ce rendez-vous'}
            </Button>
          </>
        )}
        <Link to={backTo} className="block text-center text-sm text-slate-700 underline">Retour</Link>
      </aside>
    </form>
  )
}
