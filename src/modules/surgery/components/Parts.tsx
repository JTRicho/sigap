import { useId, type ReactNode, type TextareaHTMLAttributes } from 'react'
import type { SurgeryStatus, Urgency } from '../types'
import { STATUS_LABELS, STATUS_TONES } from './surgeryDisplay'

export function Notice({ tone, children }: { tone: 'info' | 'error'; children: ReactNode }) {
  return tone === 'error'
    ? <div role="alert" className="rounded-sm border border-red-200 bg-red-50 p-3 text-sm text-red-900">{children}</div>
    : <div role="status" className="rounded-sm border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">{children}</div>
}

export function StatusBadge({ status }: { status: SurgeryStatus }) {
  return (
    <span className={`rounded-sm px-1.5 py-0.5 text-xs font-semibold ${STATUS_TONES[status]}`}>{STATUS_LABELS[status]}</span>
  )
}

export function UrgencyBadge({ urgency }: { urgency: Urgency }) {
  if (urgency === 'ELECTIVE') return null
  return (
    <span className={`rounded-sm px-1.5 py-0.5 text-xs font-semibold ${urgency === 'EMERGENCY' ? 'bg-red-700 text-white' : 'bg-orange-100 text-orange-900'}`}>
      {urgency === 'EMERGENCY' ? 'Urgence vitale' : 'Urgente'}
    </span>
  )
}

interface TextAreaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string
}

export function TextAreaField({ label, className = '', rows = 3, ...rest }: TextAreaFieldProps) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-(--mod)">{label}</label>
      <textarea
        id={id}
        rows={rows}
        className="w-full rounded-sm border border-slate-300 bg-[color-mix(in_oklab,var(--mod)_6%,white)] px-3 py-2 text-slate-900 outline-none transition focus:border-(--mod) focus:bg-white focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)]"
        {...rest}
      />
    </div>
  )
}

/** Encadré d'une étape de l'intervention. */
export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="space-y-3 rounded-sm border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={id} className="text-base font-semibold text-slate-800">{title}</h3>
        {aside && <div className="ml-auto text-sm text-slate-600">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

/** Paire libellé / valeur en lecture. */
export function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="whitespace-pre-wrap text-sm text-slate-900">{value === null || value === undefined || value === '' ? '—' : value}</dd>
    </div>
  )
}
