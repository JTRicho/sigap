import { useRef, useState } from 'react'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from './Parts'

/** Action qui demande un motif (retirer, clore). */
export function ReasonForm({ title, label, placeholder, submitLabel, missing, warning, action, onDone }: {
  title: string
  label: string
  placeholder: string
  submitLabel: string
  /** Message si le motif est vide. */
  missing: string
  /** Ce que l'action a de définitif. */
  warning: string
  action: { mutateAsync: (reason: string) => Promise<unknown>; isPending: boolean; error: Error | null }
  onDone: () => void
}) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const message = error ?? action.error?.message
  return (
    <form noValidate aria-label={title} className="max-w-xl space-y-2 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (!reason.trim()) return setError(missing)
      setError(null)
      inFlight.current = true
      action.mutateAsync(reason).then(onDone, () => undefined).finally(() => { inFlight.current = false })
    }}>
      <p className="text-sm">{warning}</p>
      <TextField label={label} value={reason} maxLength={300} disabled={action.isPending} placeholder={placeholder}
        onChange={(e) => setReason(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={action.isPending}>{action.isPending ? 'Envoi…' : submitLabel}</Button>
        {!action.isPending && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}
