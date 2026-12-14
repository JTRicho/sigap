import type { ScreeningResult } from '../types'
import { SCREENING_LABELS } from './maternityDisplay'

/** Statut VIH bien visible tant qu'il n'est pas négatif (question de la PTME). */
export function HivStatus({ status }: { status: string | null }) {
  const label = status ? SCREENING_LABELS[status as ScreeningResult] : 'non renseigné'
  return (
    <span className={status === 'NEGATIVE' ? 'text-slate-800' : 'font-semibold text-red-800'}>VIH : {label.toLowerCase()}</span>
  )
}
