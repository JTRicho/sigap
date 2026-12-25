import { formatDate } from '@/core/format/dates'
import type { Absence, DayUnit, Leave, LeaveStatus, OvertimeState } from '../types'

const CLOSED_LABELS: Partial<Record<LeaveStatus, string>> = { APPROVED: 'Accepté', REFUSED: 'Refusé', CANCELLED: 'Annulé' }
/** Où en est la demande, et de qui elle dépend. */
export const statusText = (l: Pick<Leave, 'status' | 'manager_name' | 'for_direction'>) =>
  CLOSED_LABELS[l.status] ?? (l.status === 'REQUESTED' && l.manager_name ? 'Attend le responsable' : l.for_direction ? 'Attend la direction' : 'Attend les RH')
/** Congé annuel et permissions ont une durée fixe : le reste se prolonge. */
export const canExtend = (l: Pick<Leave, 'category'>) => l.category !== 'ANNUAL' && l.category !== 'FAMILY'

export const LEAVE_STATUS_TONES = { REQUESTED: 'amber', MANAGER_OK: 'amber', APPROVED: 'green', REFUSED: 'red', CANCELLED: 'slate' } as const

export const OVERTIME_LABELS: Record<OvertimeState, string> = {
  NONE: 'Aucune', RUNNING: 'Semaine en cours', TO_DECIDE: 'À valider', CHANGED: 'Heures changées, à revoir', APPROVED: 'Acceptées', REFUSED: 'Refusées',
}
export const OVERTIME_TONES = { NONE: 'slate', RUNNING: 'slate', TO_DECIDE: 'amber', CHANGED: 'amber', APPROVED: 'green', REFUSED: 'red' } as const

/** Code du travail, art. 145 : au-delà, l'inspecteur du travail doit donner son accord. */
export const YEARLY_LIMIT = 240 * 60
/** Art. 146 : pas plus de soixante heures par semaine. */
export const WEEKLY_LIMIT = 60 * 60

const decimal = (n: number) => String(n).replace('.', ',')

/** « 1 jour », « 4,5 jours » */
export const daysText = (n: number) => `${decimal(n)} jour${Math.abs(n) >= 2 ? 's' : ''}`

/** « 6 jours ouvrables », « 98 jours » */
export const durationInDays = (n: number, unit: DayUnit) => `${daysText(n)}${unit === 'WORKING' ? ` ouvrable${n >= 2 ? 's' : ''}` : ''}`

export const datesText = (from: string, to: string) => (from === to ? `le ${formatDate(from)}` : `du ${formatDate(from)} au ${formatDate(to)}`)

/** Le congé tombe-t-il ce jour-là ? */
export const isAbsent = (absences: Absence[], employeeId: string, day: string) => absences.some((a) => a.employee_id === employeeId && a.start_date <= day && a.end_date >= day)

/** Justificatif demandé et pas encore reçu. */
export const awaitsProof = (l: Pick<Leave, 'needs_proof' | 'proof_received_on' | 'status'>) => l.needs_proof && l.proof_received_on === null && l.status !== 'REFUSED' && l.status !== 'CANCELLED'

/** Solde du jour, congés déjà acceptés à part. */
export function balanceText({ balance, reserved }: { balance: number; reserved: number }): string {
  const left = balance < 0 ? `${daysText(-balance)} pris en trop` : daysText(balance)
  return reserved > 0 ? `${left}, dont ${daysText(reserved)} déjà réservé${reserved >= 2 ? 's' : ''}` : left
}

/** Jours et demi-jours, virgule ou point ; null si ce n'est pas un nombre lisible. */
export function parseDays(text: string): number | null {
  const t = text.trim().replace(',', '.')
  if (!/^-?\d{1,3}(\.[05])?$/.test(t)) return null
  return Number(t)
}
