import { useState, type ReactNode } from 'react'
import { Button } from '@/core/ui/Button'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'

interface Props {
  label: string
  /** Message si le motif est vide. */
  missing: string
  submitLabel: string
  cancelLabel?: string
  pending: boolean
  error?: string
  /** Ce que le geste entraîne. */
  children?: ReactNode
  onSubmit: (reason: string) => void
  onCancel: () => void
}

/** Petit formulaire « motif obligatoire » : examen à refaire, non réalisé… */
export function ReasonForm({ label, missing, submitLabel, cancelLabel = 'Retour', pending, error, children, onSubmit, onCancel }: Props) {
  const [reason, setReason] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  return (
    <form noValidate className="space-y-2 rounded-sm border border-slate-300 bg-slate-50 p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (reason.trim() === '') return setLocalError(missing)
        setLocalError(null)
        onSubmit(reason)
      }}>
      {children}
      <TextAreaField label={label} rows={2} maxLength={500} value={reason} disabled={pending} onChange={(e) => setReason(e.target.value)} />
      {(localError ?? error) && <p role="alert" className="text-sm text-red-800">{localError ?? error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="dark" disabled={pending}>{pending ? 'Enregistrement…' : submitLabel}</Button>
        {!pending && <Button variant="outline" onClick={onCancel}>{cancelLabel}</Button>}
      </div>
    </form>
  )
}
