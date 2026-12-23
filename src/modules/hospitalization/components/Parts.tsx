import { useEffect, useId, useRef, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { ServiceError } from '@/core/data/serviceError'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import type { AdmissionStatus } from '../types'
import { STATUS_LABELS, STATUS_TONES } from './hospitalizationDisplay'

export function Notice({ tone, children }: { tone: 'info' | 'error'; children: ReactNode }) {
  return tone === 'error'
    ? <div role="alert" className="rounded-sm border border-red-200 bg-red-50 p-3 text-sm text-red-900">{children}</div>
    : <div role="status" className="rounded-sm border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">{children}</div>
}

/** Relecture en échec alors que des données sont affichées : elles peuvent être dépassées. */
export function StaleNotice({ query }: { query: { isError: boolean; data: unknown; dataUpdatedAt: number } }) {
  if (!query.isError || !query.data) return null
  return (
    <Notice tone="error">
      Actualisation impossible : ces informations datent du {formatDayTime(new Date(query.dataUpdatedAt).toISOString())}. Vérifiez le réseau.
    </Notice>
  )
}

/** Refus d'une écriture ; si le dossier a changé entre-temps, propose de repartir de la dernière version. */
export function WriteError({ message, error, onResume }: { message: string | null; error: Error | null; onResume: () => void }) {
  if (!message && !error) return null
  return (
    <Notice tone="error">
      <p>{message ?? error?.message}</p>
      {!message && error instanceof ServiceError && error.code === '40001' && (
        <Button className="mt-2" variant="outline" onClick={onResume}>Reprendre avec la dernière version</Button>
      )}
    </Notice>
  )
}

export function StatusBadge({ status }: { status: AdmissionStatus }) {
  return (
    <span className={`rounded-sm px-1.5 py-0.5 text-xs font-semibold ${STATUS_TONES[status]}`}>{STATUS_LABELS[status]}</span>
  )
}

export function UrgentBadge() {
  return <span className="rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Urgente</span>
}

export function DeceasedBadge() {
  return <span className="rounded-sm bg-slate-800 px-1.5 py-0.5 text-xs font-semibold text-white">Décédé(e)</span>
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

/** Encadré ; « focusOnOpen » pour un panneau ouvert par un bouton qui disparaît (clavier, lecteur d'écran). */
export function Section({ title, aside, focusOnOpen, children }: {
  title: string
  aside?: ReactNode
  focusOnOpen?: boolean
  children: ReactNode
}) {
  const id = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focusOnOpen) heading.current?.focus()
  }, [focusOnOpen])
  return (
    <section aria-labelledby={id} className="space-y-3 rounded-sm border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={id} ref={heading} tabIndex={focusOnOpen ? -1 : undefined} className="text-base font-semibold text-slate-800">{title}</h3>
        {aside && <div className="ml-auto text-sm text-slate-600">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

export function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="whitespace-pre-wrap text-sm text-slate-900">{value === null || value === undefined || value === '' ? '—' : value}</dd>
    </div>
  )
}
