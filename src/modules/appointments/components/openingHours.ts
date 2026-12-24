import type { OpeningHours } from '../types'

export const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche']

/** « Lundi au vendredi 08:00–12:00, 15:00–18:00 » : les jours qui se suivent avec les mêmes heures sont réunis. */
export function summarizeHours(hours: OpeningHours[]): string[] {
  const groups: { first: number; last: number; text: string }[] = []
  for (let day = 1; day <= 7; day++) {
    const text = hours.filter((h) => h.weekday === day).map((h) => `${h.start}–${h.end}`).sort().join(', ')
    if (!text) continue
    const previous = groups.at(-1)
    if (previous && previous.last === day - 1 && previous.text === text) previous.last = day
    else groups.push({ first: day, last: day, text })
  }
  return groups.map((g) => {
    const name = g.first === g.last ? WEEKDAYS[g.first - 1] : `${WEEKDAYS[g.first - 1]} au ${WEEKDAYS[g.last - 1].toLowerCase()}`
    return `${name} ${g.text}`
  })
}

/** Première erreur de saisie, dans l'ordre de la semaine. */
export function hoursError(hours: OpeningHours[], slotMinutes: number): string | null {
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
  if (hours.length === 0) return 'Indiquez au moins une plage de consultation.'
  for (let day = 1; day <= 7; day++) {
    const name = WEEKDAYS[day - 1]
    const list = hours.filter((h) => h.weekday === day)
    if (list.some((h) => !h.start || !h.end)) return `${name} : indiquez le début et la fin de chaque plage.`
    if (list.some((h) => minutes(h.start) % 5 !== 0 || minutes(h.end) % 5 !== 0)) return `${name} : heures par pas de 5 minutes.`
    if (list.some((h) => minutes(h.end) <= minutes(h.start))) return `${name} : la fin doit suivre le début.`
    if (list.some((h) => minutes(h.end) - minutes(h.start) < slotMinutes)) return `${name} : une plage est plus courte qu’un rendez-vous (${slotMinutes} min).`
    const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start))
    if (sorted.some((h, i) => i > 0 && h.start < sorted[i - 1].end)) return `${name} : deux plages se chevauchent.`
  }
  return null
}
