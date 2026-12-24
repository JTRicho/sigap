import { useCan } from '@/core/auth/useAuth'
import { useReminderConsent, useSetReminderConsent } from '../hooks/useAppointments'

const CHOICES = [
  { value: true, label: 'Accepte' },
  { value: false, label: 'Refuse' },
]

/** Le patient accepte-t-il un rappel par WhatsApp ou SMS ? Sans son accord, aucun message ne part. */
export function ReminderConsent({ patientId }: { patientId: string }) {
  const canUpdate = useCan('patient.update')
  const canManage = useCan('appointment.manage')
  const canManageOwn = useCan('appointment.manage_own')
  const canSet = canUpdate || canManage || canManageOwn
  const consent = useReminderConsent(patientId)
  const save = useSetReminderConsent()
  const error = save.error ?? consent.error
  const accepts = consent.data
  return (
    <div className="text-sm">
      {accepts === undefined ? (
        !consent.isError && <p className="text-slate-600">Chargement…</p>
      ) : canSet ? (
        <div role="group" aria-label="Rappel par WhatsApp ou SMS" className="flex flex-wrap items-center gap-2">
          <span className="text-slate-800">Rappel la veille par WhatsApp ou SMS :</span>
          {CHOICES.map(({ value, label }) => (
            <button key={label} type="button" aria-pressed={accepts === value} disabled={save.isPending}
              onClick={() => { if (accepts !== value) save.mutate({ patientId, accepts: value }) }}
              className={`min-h-9 rounded-sm border px-3 ${accepts === value ? 'border-(--mod) bg-(--mod) font-semibold text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>
              {label}
            </button>
          ))}
          {accepts === null && <span className="text-amber-900">à demander au patient</span>}
        </div>
      ) : (
        <p className="text-slate-800">Rappel la veille par WhatsApp ou SMS : {accepts === null ? 'pas encore demandé' : accepts ? 'accepté' : 'refusé'}</p>
      )}
      {error && <p role="alert" className="mt-1 text-red-800">{error.message}</p>}
    </div>
  )
}
