import { TextField } from '@/core/ui/TextField'
import { formatFcfa, parseAmount } from './money'

/** Forfait : tout payer, ou un versement aujourd'hui et le reste plus tard. */
export function InstallmentChoice({ due, split, amountText, onSplit, onAmount }: {
  due: number
  split: boolean
  amountText: string
  onSplit: (split: boolean) => void
  onAmount: (text: string) => void
}) {
  const amount = parseAmount(amountText)
  return (
    <fieldset className="space-y-1 text-sm">
      <legend className="mb-1 font-semibold text-(--mod)">Règlement du forfait</legend>
      <label className="flex items-center gap-2">
        <input type="radio" name="installment" checked={!split} onChange={() => onSplit(false)} className="accent-(--mod)" />
        En une fois : {formatFcfa(due)}
      </label>
      <label className="flex items-center gap-2">
        <input type="radio" name="installment" checked={split} onChange={() => onSplit(true)} className="accent-(--mod)" />
        En plusieurs fois
      </label>
      {split && (
        <div className="space-y-1 pt-1">
          <TextField label="Versement d’aujourd’hui (FCFA)" inputMode="numeric" autoComplete="off" value={amountText} onChange={(e) => onAmount(e.target.value)} />
          <p aria-live="polite" className="min-h-5 text-slate-700">
            {amount !== null && amount > 0 && amount < due ? `Restera à payer : ${formatFcfa(due - amount)}` : ''}
          </p>
        </div>
      )}
    </fieldset>
  )
}
