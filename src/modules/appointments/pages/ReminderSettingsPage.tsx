import { useState } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { AppointmentNav } from '../components/AppointmentNav'
import { useReminderSettings, useSaveReminderSettings } from '../hooks/useAppointments'
import type { ReminderSettings } from '../types'

const HOURS = Array.from({ length: 12 }, (_, i) => `${String(i + 7).padStart(2, '0')}:00`)

/** Rappels automatiques des rendez-vous (admin.manage_settings). */
export function ReminderSettingsPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const query = useReminderSettings(facilityId, true)
  // Gardé ici : après un refus, le formulaire repart de la version relue, mais le message reste.
  const save = useSaveReminderSettings()
  const [message, setMessage] = useState<string | null>(null)
  const s = query.data
  return (
    <ModulePage color="appointment" title="Rappels automatiques" icon="calendar">
      <div className="max-w-3xl space-y-4">
        <AppointmentNav />
        <p className="text-slate-800">
          La veille du rendez-vous, le patient reçoit un message WhatsApp, ou un SMS si WhatsApp ne passe pas. L’accueil l’appelle aussi.
        </p>
        {message && <p role="status" className="rounded-sm border border-green-300 bg-green-50 p-2 text-sm text-green-950">{message}</p>}
        {facilityId === '' ? (
          <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement.</p>
        ) : s ? (
          <>
            {query.isError && <p role="alert" className="text-sm text-red-800">Non actualisé : {query.error.message}</p>}
            <SendingState settings={s} />
            {/* Après un enregistrement, ou si un collègue a changé les réglages, on repart de la version lue. */}
            <SettingsForm key={s.updated_at ?? 'new'} facilityId={facilityId} settings={s} save={save} onSaved={setMessage} />
            <MessagePreview facilityName={user?.facilityName ?? 'la clinique'} phone={s.facility_phone} />
          </>
        ) : query.isError ? (
          <p role="alert" className="text-red-800">{query.error.message}</p>
        ) : (
          <p className="text-slate-600">Chargement…</p>
        )}
      </div>
    </ModulePage>
  )
}

function SendingState({ settings: s }: { settings: ReminderSettings }) {
  if (!s.connected) {
    return (
      <div className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
        <p className="font-semibold">Aucun message ne peut partir pour l’instant. Il manque :</p>
        <ul className="mt-1 list-disc pl-5">
          <li>l’autorisation de l’APDP, l’autorité béninoise de protection des données ;</li>
          <li>le compte WhatsApp Business de la clinique, relié à SIGAP ;</li>
          <li>le fournisseur de SMS, pour le secours.</li>
        </ul>
        <p className="mt-1">L’accueil peut déjà noter l’accord des patients.</p>
      </div>
    )
  }
  const problems = [s.whatsapp_problem && `WhatsApp : ${s.whatsapp_problem}`, s.sms_problem && `SMS : ${s.sms_problem}`].filter(Boolean)
  return (
    <div className="text-sm">
      {problems.length > 0 && (
        <p role="alert" className="rounded-sm border border-red-300 bg-red-50 p-3 text-red-900">
          Le compte refuse l’envoi, les messages attendent. {problems.join(' ; ')}
        </p>
      )}
      <p className="mt-1 text-slate-700">{s.last_run_at ? `Dernier envoi : ${formatFullDayTime(s.last_run_at)}` : 'Aucun message envoyé pour l’instant.'}</p>
    </div>
  )
}

interface FormProps {
  facilityId: string
  settings: ReminderSettings
  save: ReturnType<typeof useSaveReminderSettings>
  onSaved: (message: string | null) => void
}

function SettingsForm({ facilityId, settings: s, save, onSaved }: FormProps) {
  const [isEnabled, setEnabled] = useState(s.is_enabled)
  const [sendFrom, setSendFrom] = useState(s.send_from.slice(0, 5))
  const [phone, setPhone] = useState(s.facility_phone ?? '')
  const conflict = save.error instanceof ServiceError && save.error.code === '40001'
  function edit(change: () => void) {
    onSaved(null)
    save.reset()
    change()
  }
  return (
    <form noValidate className="space-y-3 rounded-sm border border-slate-200 p-4" onSubmit={(e) => {
      e.preventDefault()
      if (save.isPending) return
      onSaved(null)
      save.mutate({ facilityId, isEnabled, sendFrom, phone, updatedAt: s.updated_at }, {
        onSuccess: () => onSaved(isEnabled ? 'Réglages enregistrés. Les rappels sont allumés.' : 'Réglages enregistrés. Les rappels sont éteints.'),
      })
    }}>
      <label className="flex min-h-9 items-center gap-2">
        {/* Éteindre reste toujours possible. */}
        <input type="checkbox" className="size-4 accent-(--mod)" checked={isEnabled} disabled={save.isPending || (!s.connected && !isEnabled)}
          onChange={(e) => edit(() => setEnabled(e.target.checked))} />
        Envoyer les rappels automatiques
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Envoyer la veille à partir de" value={sendFrom} disabled={save.isPending} placeholder="—"
          options={[...new Set([...HOURS, sendFrom])].sort().map((h) => ({ value: h, label: h }))}
          onChange={(e) => edit(() => setSendFrom(e.target.value || '09:00'))} />
        <TextField label="Téléphone de l’établissement" type="tel" maxLength={30} autoComplete="off" value={phone} disabled={save.isPending}
          onChange={(e) => edit(() => setPhone(e.target.value))} />
      </div>
      <p className="text-xs text-slate-600">Ce numéro est donné au patient dans le message et sur le bulletin. Aucun message ne part après 20 h.</p>
      {save.error && (
        <p role="alert" className="text-sm text-red-800">
          {conflict ? 'Un collègue venait de changer ces réglages. L’écran est maintenant à jour : vérifiez, puis recommencez.' : save.error.message}
        </p>
      )}
      <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Enregistrement…' : 'Enregistrer'}</Button>
    </form>
  )
}

function MessagePreview({ facilityName, phone }: { facilityName: string; phone: string | null }) {
  return (
    <section aria-labelledby="preview-title">
      <h2 id="preview-title" className="font-semibold text-(--mod)">Le message reçu par le patient</h2>
      <blockquote className="mt-1 max-w-xl rounded-sm border border-slate-200 bg-slate-50 p-3 text-slate-900">
        Bonjour, {facilityName} vous rappelle votre rendez-vous du lundi 4 janvier à 08:20. Pour le déplacer ou l’annuler, appelez le {phone ?? '(téléphone à indiquer)'}. Répondez STOP pour ne plus recevoir ces messages.
      </blockquote>
      <p className="mt-1 text-sm text-slate-700">Il ne donne jamais le nom du patient, le motif ni le service. Il ne part qu’aux patients qui ont accepté.</p>
    </section>
  )
}
