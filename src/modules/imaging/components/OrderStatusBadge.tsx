import { ORDER_STATUS_TONES } from '@/modules/laboratory/components/labDisplay'
import type { ImagingOrderStatus } from '../types'
import { ORDER_STATUS_LABELS } from './imagingDisplay'

/** Mêmes couleurs que les demandes du laboratoire. */
export function OrderStatusBadge({ status }: { status: ImagingOrderStatus }) {
  return <span className={`rounded-sm px-1.5 py-0.5 text-xs font-semibold ${ORDER_STATUS_TONES[status]}`}>{ORDER_STATUS_LABELS[status]}</span>
}
