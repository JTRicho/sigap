/** Heure du Bénin (UTC+1, sans heure d'été). */
const BENIN_OFFSET = '+01:00'

/** « 2026-12-14T08:30 » (champ date et heure, heure du Bénin) → horodatage. */
export function localInputToIso(value: string): string {
  return `${value}:00${BENIN_OFFSET}`
}

/** Horodatage → « 2026-12-14T08:30 » pour un champ date et heure (heure du Bénin). */
export function isoToLocalInput(iso: string): string {
  const date = new Date(new Date(iso).getTime() + 60 * 60 * 1000)
  return date.toISOString().slice(0, 16)
}
