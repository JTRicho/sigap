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

const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/**
 * Textes écrits dans un autre document et qui apportent quelque chose : ni « aucune », ni un texte
 * identique plus ancien, ni une allergie déjà reportée dans le dossier (active ou écartée).
 */
export function usefulMentions(summary: MedicalSummary, topic: MedicalTopic): MedicalMention[] {
  const known = summary.allergies.map((a) => normalize(a.substance))
  const seen = new Set<string>()
  return summary.mentions.filter((m) => {
    if (m.topic !== topic || m.says_none) return false
    const content = normalize(m.content)
    if (seen.has(content)) return false
    seen.add(content)
    if (topic !== 'ALLERGIES') return true
    // Chaque morceau du texte (« pénicilline, arachide ») doit déjà être dans le dossier pour être masqué.
    return !content.split(/[,;]| et /).map((part) => part.replace(/\(grave\)/g, '').trim()).filter(Boolean)
      .every((part) => known.includes(part))
  })
}
