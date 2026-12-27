import { formatDate, formatTimestampDate } from '@/core/format/dates'
import { ALLERGY_CATEGORIES, ALLERGY_SEVERITIES, HISTORY_CATEGORIES, type MedicalSummary, type MedicalTopic } from '../medicalTypes'

const labelOf = (options: { value: string; label: string }[], value: string | null) => options.find((o) => o.value === value)?.label

export interface MedicalLine { id: string; main: string; detail: string; closed: string | null; recorded: string; tone?: 'danger' }

/** Lignes d'une rubrique du résumé médical, pour l'écran et pour l'export. */
export function linesOf(topic: MedicalTopic, data: MedicalSummary): MedicalLine[] {
  const by = (row: { recorded_at: string; recorder: { display_name: string } | null }) =>
    `noté le ${formatTimestampDate(row.recorded_at)}${row.recorder ? ` par ${row.recorder.display_name}` : ''}`
  const closed = (row: { status: string; closed_at: string | null; close_reason: string | null }, word: string) =>
    row.status === 'ACTIVE' ? null : `${word} le ${formatTimestampDate(row.closed_at)} : ${row.close_reason}`
  if (topic === 'ALLERGIES') {
    return data.allergies.map((a) => ({
      id: a.id, main: a.substance, tone: 'danger',
      detail: [labelOf(ALLERGY_CATEGORIES, a.category)?.split(' (')[0], a.reaction, a.severity && `allergie ${labelOf(ALLERGY_SEVERITIES, a.severity)?.toLowerCase()}`].filter(Boolean).join(' · '),
      closed: closed(a, 'écartée'), recorded: by(a),
    }))
  }
  if (topic === 'HISTORY') {
    return data.history.map((h) => ({
      id: h.id, main: h.diagnosis ? `${h.label} (${h.diagnosis.code})` : h.label,
      detail: [labelOf(HISTORY_CATEGORIES, h.category)?.split(' (')[0], h.onset_year && `${h.category === 'SURGICAL' ? 'en' : 'depuis'} ${h.onset_year}`, h.notes].filter(Boolean).join(' · '),
      closed: closed(h, 'terminé'), recorded: by(h),
    }))
  }
  return data.treatments.map((t) => ({
    id: t.id, main: t.medication?.name ?? t.free_text ?? '',
    detail: [t.posology, t.reason && `pour : ${t.reason}`, t.started_on && `depuis le ${formatDate(t.started_on)}`].filter(Boolean).join(' · '),
    closed: closed(t, 'arrêté'), recorded: by(t),
  }))
}

/** Date à laquelle le patient a répondu « aucun », ou null. */
export function noneSince(topic: MedicalTopic, data: MedicalSummary): string | null {
  if (!data.none) return null
  if (topic === 'ALLERGIES') return data.none.no_known_allergies_at
  return topic === 'HISTORY' ? data.none.no_known_history_at : data.none.no_current_treatments_at
}
