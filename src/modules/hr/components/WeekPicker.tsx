import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { addDays, mondayOf } from '@/modules/appointments/components/appointmentDisplay'

/** Semaine affichée, avec retour à la semaine en cours. */
export function WeekPicker({ monday, onChange }: { monday: string; onChange: (monday: string) => void }) {
  const current = mondayOf(todayIso())
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" onClick={() => onChange(addDays(monday, -7))}>Semaine d’avant</Button>
      <span className="text-sm font-medium" aria-live="polite">Du {formatDate(monday)} au {formatDate(addDays(monday, 6))}</span>
      <Button variant="outline" onClick={() => onChange(addDays(monday, 7))}>Semaine d’après</Button>
      {monday !== current && <Button variant="outline" onClick={() => onChange(current)}>Cette semaine</Button>}
    </div>
  )
}
