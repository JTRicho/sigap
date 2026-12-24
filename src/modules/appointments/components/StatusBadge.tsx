import type { AppointmentStatus } from '../types'
import { STATUS_LABELS, STATUS_STYLES } from './appointmentDisplay'

export function StatusBadge({ status }: { status: AppointmentStatus }) {
  return <span className={`inline-block rounded-sm px-1.5 py-0.5 text-xs font-semibold ${STATUS_STYLES[status]}`}>{STATUS_LABELS[status]}</span>
}
