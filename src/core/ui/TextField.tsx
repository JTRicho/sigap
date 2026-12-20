import { useId, type InputHTMLAttributes } from 'react'

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
}

/** Champ de saisie : libellé dans la couleur du module, fond légèrement teinté. */
export function TextField({ label, className = '', ...rest }: TextFieldProps) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-(--mod)">
        {label}
      </label>
      <input
        id={id}
        className="w-full rounded-sm border border-slate-300 bg-[color-mix(in_oklab,var(--mod)_6%,white)] px-3 py-2 text-slate-900 outline-none transition focus:border-(--mod) focus:bg-white focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
        {...rest}
      />
    </div>
  )
}
