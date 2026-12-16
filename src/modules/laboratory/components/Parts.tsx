import type { LabOrderStatus, LabPriority } from '../types'
import { ORDER_STATUS_LABELS, ORDER_STATUS_TONES } from './labDisplay'

export function OrderStatusBadge({ status }: { status: LabOrderStatus }) {
  return <span className={`rounded-sm px-1.5 py-0.5 text-xs font-semibold ${ORDER_STATUS_TONES[status]}`}>{ORDER_STATUS_LABELS[status]}</span>
}

export function PriorityBadge({ priority }: { priority: LabPriority }) {
  if (priority !== 'URGENT') return null
  return <span className="rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Urgent</span>
}
