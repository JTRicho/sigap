import { useState } from 'react'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { isoToLocalInput, localInputToIso } from '@/modules/laboratory/components/labTime'
import { useScheduleOrder } from '../hooks/useImaging'

interface Props {
  orderId: string
  updatedAt: string
  scheduledAt: string | null
  note: string | null
}

/** Rendez-vous facultatif : le donner, le changer ou le retirer. */
export function ScheduleSection({ orderId, updatedAt, scheduledAt, note }: Props) {
  const schedule = useScheduleOrder()
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState('')
  const [text, setText] = useState('')
  // Version lue à l'ouverture : un rendez-vous changé entre-temps par un autre n'est pas écrasé.
  const [base, setBase] = useState(updatedAt)
  const [error, setError] = useState<string | null>(null)

  function send(value: string | null, noteText: string) {
    setError(null)
    schedule.mutateAsync({ orderId, expectedUpdatedAt: base, scheduledAt: value, note: noteText })
      .then(() => setOpen(false), () => undefined)
  }

  const message = error ?? schedule.error?.message
  return (
    <section aria-labelledby="imaging-schedule" className="space-y-2 rounded-sm border border-slate-200 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <h3 id="imaging-schedule" className="font-semibold text-(--mod)">Rendez-vous</h3>
        <p className="mr-auto text-sm text-slate-800">
          {scheduledAt ? <><strong>{formatDayTime(scheduledAt)}</strong>{note ? ` : ${note}` : ''}</> : 'Aucun (facultatif).'}
        </p>
        {!open && (
          <Button variant="outline" onClick={() => {
            schedule.reset()
            setAt(scheduledAt ? isoToLocalInput(scheduledAt) : '')
            setText(note ?? '')
            setBase(updatedAt)
            setOpen(true)
          }}>{scheduledAt ? 'Changer le rendez-vous' : 'Donner un rendez-vous'}</Button>
        )}
      </div>
      {open && (
        <form noValidate className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!at) return setError('Indiquez la date et l’heure du rendez-vous.')
            send(localInputToIso(at), text)
          }}>
          <TextField label="Date et heure" type="datetime-local" value={at} disabled={schedule.isPending} onChange={(e) => setAt(e.target.value)} />
          <TextField label="Consigne (facultatif)" className="min-w-64 flex-1" value={text} maxLength={500} autoComplete="off"
            placeholder="ex. venir à jeun" disabled={schedule.isPending} onChange={(e) => setText(e.target.value)} />
          <Button type="submit" variant="module" disabled={schedule.isPending}>{schedule.isPending ? 'Enregistrement…' : 'Enregistrer'}</Button>
          {scheduledAt && <Button variant="outline" disabled={schedule.isPending} onClick={() => send(null, '')}>Retirer le rendez-vous</Button>}
          <Button variant="outline" disabled={schedule.isPending} onClick={() => setOpen(false)}>Fermer</Button>
        </form>
      )}
      {open && message && <p role="alert" className="text-sm text-red-800">{message}</p>}
    </section>
  )
}
