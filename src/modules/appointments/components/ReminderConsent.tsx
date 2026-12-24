import { useAuth, useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useReminderConsent, useReminderSettings, useSetReminderConsent } from '../hooks/useAppointments'

const CHOICES = [
  { value: true, label: 'Accepte' },
  { value: false, label: 'Refuse' },
]

/** Le patient accepte-t-il un rappel par WhatsApp ou SMS ? Sans son accord, aucun message ne part. */
export function ReminderConsent({ patientId }: { patientId: string }) {
  const { user } = useAuth()
  const canUpdate = useCan('patient.update')
  const canManage = useCan('appointment.manage')
  const canManageOwn = useCan('appointment.manage_own')
  const canSet = canUpdate || canManage || canManageOwn
  const settings = useReminderSettings(user?.facilityId ?? '')
  const consent = useReminderConsent(patientId)
  const save = useSetReminderConsent()
  const data = consent.data
  // Le patient avait répondu STOP : la base demande de confirmer.
  const stopped = save.error instanceof ServiceError && save.error.hint === 'CONFIRM:STOPPED'

  function choose(accepts: boolean, confirmed = false) {
    if (save.isPending || (data?.accepts === accepts && !consent.isError)) return
    save.mutate({ patientId, accepts, confirmed })
  }

  if (!data) {
    return consent.isError
      ? <p role="alert" className="text-sm text-red-800">{consent.error.message}</p>
      : <p className="text-sm text-slate-600">Chargement…</p>
  }
  return (
    <div className="space-y-1 text-sm">
      {canSet ? (
        <div role="group" aria-label="Rappel par WhatsApp ou SMS" className="flex flex-wrap items-center gap-2">
          <span className="text-slate-800">Rappel la veille par WhatsApp ou SMS :</span>
          {CHOICES.map(({ value, label }) => (
            <button key={label} type="button" aria-pressed={data.accepts === value} aria-disabled={save.isPending} onClick={() => choose(value)}
              className={`min-h-9 rounded-sm border px-3 ${data.accepts === value ? 'border-(--mod) bg-(--mod) font-semibold text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>
              {label}
            </button>
          ))}
          <span role="status" className={data.accepts === null ? 'text-amber-900' : 'text-slate-700'}>
            {save.isPending ? 'Enregistrement…' : data.accepts === null ? 'à demander au patient' : save.isSuccess ? 'Noté' : ''}
          </span>
        </div>
      ) : (
        <p className="text-slate-800">Rappel la veille par WhatsApp ou SMS : {data.accepts === null ? 'pas encore demandé' : data.accepts ? 'accepté' : 'refusé'}</p>
      )}
      {data.stopped_at && <p className="text-slate-700">Ce numéro a répondu STOP le {formatFullDayTime(data.stopped_at)}.</p>}
      {data.accepts && !data.phone_ok && <p className="text-amber-900">Aucun message ne partira sans un numéro du Bénin dans la fiche du patient.</p>}
      {canSet && settings.data?.is_enabled === false && <p className="text-slate-600">Les rappels automatiques sont éteints : la réponse est seulement notée, ne promettez pas de message.</p>}
      {stopped ? (
        <div role="alert" className="space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-amber-950">
          <p>{save.error?.message}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="dark" disabled={save.isPending} onClick={() => choose(true, true)}>Le patient les redemande</Button>
            <Button variant="outline" onClick={() => save.reset()}>Laisser le refus</Button>
          </div>
        </div>
      ) : (save.error ?? consent.error) && (
        <p role="alert" className="text-red-800">{save.error ? save.error.message : `Non actualisé : ${consent.error?.message}`}</p>
      )}
    </div>
  )
}
