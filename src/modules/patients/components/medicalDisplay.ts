import type { Allergy, MedicalMention, MedicalSummary, MedicalTopic } from '../medicalTypes'

export type AllergyState =
  | { kind: 'KNOWN'; allergies: Allergy[] }
  | { kind: 'NONE'; since: string }
  | { kind: 'UNKNOWN' }

/** Allergies connues, « aucune connue » (dit et daté), ou pas encore demandées : trois cas à ne pas confondre. */
export function allergyState(summary: MedicalSummary): AllergyState {
  const active = summary.allergies.filter((a) => a.status === 'ACTIVE')
  if (active.length > 0) {
    const rank = (a: Allergy) => ['SEVERE', 'MODERATE', 'MILD'].indexOf(a.severity ?? 'MILD')
    return { kind: 'KNOWN', allergies: [...active].sort((a, b) => rank(a) - rank(b)) }
  }
  return summary.none?.no_known_allergies_at ? { kind: 'NONE', since: summary.none.no_known_allergies_at } : { kind: 'UNKNOWN' }
}

const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[’']/g, ' ').toLowerCase()
  .replace(/\([^)]*\)/g, ' ').replace(/[.\s]+/g, ' ').trim()
/** Mots qui n'apprennent rien à côté du nom de l'allergie (« allergique à la pénicilline »). */
const FILLER = /\b(allergi(e|es|que)|connue?s?|a|au|aux|la|le|les|l|de|du|des|grave)\b/g

/** Vrai si le texte ne dit rien de plus que les lignes données : au moindre mot inconnu, il reste affiché. */
function covered(content: string, known: string[]): boolean {
  const text = normalize(content)
  if (known.includes(text)) return true
  return text.split(/[,;+/]| et /).map((part) => part.trim()).filter(Boolean).every((part) =>
    known.some((k) => k !== '' && ` ${part} `.includes(` ${k} `) && ` ${part} `.replace(` ${k} `, ' ').replace(FILLER, '').trim() === ''))
}

/**
 * Textes écrits dans un autre document et qui apportent quelque chose : ni « aucune », ni un texte
 * identique plus ancien, ni une information déjà reportée. Une ligne close ne couvre que ce qui a été
 * écrit avant sa clôture : une allergie écartée puis constatée à nouveau réapparaît.
 */
export function usefulMentions(summary: MedicalSummary, topic: MedicalTopic): MedicalMention[] {
  const rows = topic === 'ALLERGIES' ? summary.allergies.map((a) => ({ text: a.substance, closedAt: a.closed_at }))
    : topic === 'HISTORY' ? summary.history.map((h) => ({ text: h.label, closedAt: null }))
      : summary.treatments.map((t) => ({ text: t.medication?.name ?? t.free_text ?? '', closedAt: t.closed_at }))
  const seen = new Set<string>()
  return summary.mentions.filter((m) => {
    if (m.topic !== topic || m.says_none) return false
    const content = normalize(m.content)
    if (seen.has(content)) return false
    seen.add(content)
    const known = rows.filter((r) => r.closedAt === null || new Date(r.closedAt) >= new Date(m.noted_at)).map((r) => normalize(r.text))
    return !covered(m.content, known)
  })
}
