import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useCareOrders, useCarePlan, useStopOrder, useUnlinked } from '../hooks/useCare'
import type { Admission, CareOrder } from '../types'
import { CARE_LABELS, PERIOD_LABELS, scheduleText, STAY_PERIODS, type PlanPeriod } from './careDisplay'
import { CarePlanList } from './CarePlanList'
import { canStillWrite } from './hospitalizationDisplay'
import { Notice, Section, StaleNotice, WriteError } from './Parts'
import { PrescribeForm } from './PrescribeForm'

function StopForm({ order, mine, onClose }: { order: CareOrder; mine: boolean; onClose: () => void }) {
  const stop = useStopOrder()
  const [version, setVersion] = useState(order.updated_at)
  const [reason, setReason] = useState('')
  const [wrong, setWrong] = useState(order.status === 'STOPPED')
  const [formError, setFormError] = useState<string | null>(null)
  return (
    <form noValidate aria-label={`Arrêter : ${order.label}`} className="mt-2 space-y-2" onSubmit={(e) => {
      e.preventDefault()
      if (stop.isPending) return
      if (reason.trim() === '') return setFormError('Indiquez le motif.')
      setFormError(null)
      stop.mutate({ order: { id: order.id, updatedAt: version }, reason, enteredInError: wrong }, { onSuccess: onClose })
    }}>
      <TextField label="Motif" maxLength={500} autoFocus value={reason} placeholder="ex. traitement terminé, changé pour un autre" onChange={(e) => setReason(e.target.value)} />
      {mine && (
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={wrong} disabled={order.status === 'STOPPED'} onChange={(e) => setWrong(e.target.checked)} />
          Écrite par erreur (mauvais patient, mauvais produit) et jamais donnée
        </label>
      )}
      <WriteError message={formError} error={stop.error} onResume={() => { setVersion(order.updated_at); stop.reset() }} />
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={stop.isPending}>{wrong ? 'Signaler comme erronée' : 'Arrêter ce soin'}</Button>
        <Button variant="outline" onClick={onClose}>Fermer</Button>
      </div>
    </form>
  )
}

function Order({ order: o, writable }: { order: CareOrder; writable: boolean }) {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const mine = o.prescribed_by === user?.userId
  const [now] = useState(() => Date.now())
  const over = o.status === 'ACTIVE' && o.end_at !== null && Date.parse(o.end_at) <= now
  return (
    <li className="py-2 text-sm">
      <div className="flex flex-wrap items-start gap-2">
        <div className={`min-w-0 flex-1 ${o.status === 'ENTERED_IN_ERROR' ? 'text-slate-500 line-through' : 'text-slate-900'}`}>
          <p>
            <strong>{o.label}</strong>{o.dose && `, ${o.dose}`}{o.route && `, ${o.route}`} : {scheduleText(o)}
            <span className="ml-1 text-xs text-slate-600">{CARE_LABELS[o.care_type]}</span>
          </p>
          {o.instructions && <p className="text-slate-700">{o.instructions}</p>}
          <p className="text-xs text-slate-600">
            Par {o.prescriberName ?? '—'} · à partir du {formatDayTime(o.start_at)}
            {o.end_at && (over ? ` · terminé le ${formatDayTime(o.end_at)}` : ` · jusqu’au ${formatDayTime(o.end_at)}`)}
          </p>
        </div>
        {writable && !open && o.status !== 'ENTERED_IN_ERROR' && (o.status === 'ACTIVE' || mine) && (
          <Button variant="outline" aria-label={`${o.status === 'ACTIVE' ? 'Arrêter' : 'Signaler une erreur'} : ${o.label}`} onClick={() => setOpen(true)}>
            {o.status === 'ACTIVE' ? 'Arrêter' : 'Signaler une erreur'}
          </Button>
        )}
      </div>
      {o.stopped_at && (
        <p className="text-xs text-red-800">
          {o.status === 'STOPPED' ? 'Arrêté' : 'Signalé comme erroné'} le {formatDayTime(o.stopped_at)} par {o.stoppedByName ?? '—'} : {o.stop_reason}
        </p>
      )}
      {open && <StopForm order={o} mine={mine} onClose={() => setOpen(false)} />}
    </li>
  )
}

/** Plan de soins et prescriptions du patient, sur la page de son séjour. */
export function CareSection({ admission: a, ended }: { admission: Admission; ended: boolean }) {
  const canPrescribe = useCan('hospitalization.prescribe_care')
  const [period, setPeriod] = useState<PlanPeriod>('now')
  const [prescribing, setPrescribing] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const plan = useCarePlan(a.facility_id, period, { admissionId: a.id })
  const orders = useCareOrders(a.id)
  const unlinked = useUnlinked(a.id)
  const writable = canPrescribe && canStillWrite(a)
  const active = (orders.data ?? []).filter((o) => o.status === 'ACTIVE')
  const stopped = (orders.data ?? []).filter((o) => o.status !== 'ACTIVE')
  return (
    <>
      <div role="status">{message && <Notice tone="info">{message}</Notice>}</div>
      {prescribing && writable && (
        <PrescribeForm admission={a} active={active} late={ended} onClose={() => setPrescribing(false)} onDone={(m) => { setPrescribing(false); setMessage(m) }} />
      )}
      <Section title="Plan de soins">
        <SelectField label="Période" className="max-w-sm" value={period} placeholder="— choisir —"
          options={STAY_PERIODS.map((p) => ({ value: p, label: PERIOD_LABELS[p] }))}
          onChange={(e) => setPeriod((e.target.value || 'now') as PlanPeriod)} />
        <StaleNotice query={plan} />
        {unlinked.isError && <Notice tone="error">Produits notés dans la pharmacie illisibles : vérifiez avant de donner un médicament. {unlinked.error.message}</Notice>}
        {unlinked.data && unlinked.data.length > 0 && (
          <div className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-slate-900">
            <p className="font-semibold">Produits déjà donnés, notés seulement dans la pharmacie. Vérifiez avant de redonner :</p>
            <ul className="list-disc pl-5">
              {unlinked.data.map((u) => (
                <li key={u.administration_id}>
                  {formatDayTime(u.administered_at)} : {u.product_name} × {u.quantity}, par {u.administered_by_name}{u.note && ` (${u.note})`}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs">Pour en rattacher un : « Noter » le soin prévu, puis le choisir dans « Produit utilisé ».</p>
          </div>
        )}
        {plan.data
          ? <CarePlanList key={period} rows={plan.data} facilityId={a.facility_id} serviceId={a.service_id} showPatient={false} />
          : plan.isError ? <Notice tone="error">{plan.error.message}</Notice> : <p className="text-sm text-slate-600">Chargement…</p>}
      </Section>
      <Section title="Prescriptions" aside={writable && !prescribing && (
        <Button variant="module" onClick={() => { setMessage(null); setPrescribing(true) }}>Prescrire un soin</Button>
      )}>
        <StaleNotice query={orders} />
        {orders.isPending ? <p className="text-sm text-slate-600">Chargement…</p>
          : !orders.data ? <Notice tone="error">{orders.error?.message}</Notice>
            : active.length === 0 ? <p className="text-sm text-slate-600">Aucun soin prescrit en ce moment.</p>
              : <ul className="divide-y divide-slate-100">{active.map((o) => <Order key={o.id} order={o} writable={writable} />)}</ul>}
        {stopped.length > 0 && (
          <details className="text-sm">
            <summary>Prescriptions arrêtées ({stopped.length})</summary>
            <ul className="divide-y divide-slate-100">{stopped.map((o) => <Order key={o.id} order={o} writable={writable} />)}</ul>
          </details>
        )}
      </Section>
    </>
  )
}
