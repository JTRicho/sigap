import { formatFcfa } from '@/modules/cash/components/money'

/** « Aucun écart », « Manque 2 000 FCFA » ou « Excédent 500 FCFA ». */
export function DifferenceText({ value }: { value: number | null }) {
  if (value === null) return <span className="text-slate-500">—</span>
  if (value === 0) return <span className="text-emerald-800">Aucun écart</span>
  return value < 0
    ? <span className="font-semibold text-red-800">Manque {formatFcfa(-value)}</span>
    : <span className="font-semibold text-amber-900">Excédent {formatFcfa(value)}</span>
}
