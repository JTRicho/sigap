import { useId, type TextareaHTMLAttributes } from 'react'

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
