import { Icon } from '@/core/ui/Icon'
import type { InsuranceStatus } from '../types'
import { insuranceMessage, TONES } from './insuranceMessage'

export function InsuranceStatusBanner({ status }: { status: InsuranceStatus }) {
  const message = insuranceMessage(status)
  if (!message) return null
  return (
    <p role="status" className={`flex items-start gap-2 rounded-sm border px-3 py-2 text-sm ${TONES[message.tone]}`}>
      <Icon name={message.tone === 'ok' ? 'user' : 'alert'} className="mt-0.5 size-4 shrink-0" />
      <span>{message.text}</span>
    </p>
  )
}
