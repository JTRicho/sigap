import type { NewbornPayload } from '../services/maternityService'
import { parseOptionalDecimal, parseOptionalInt } from './maternityDisplay'

export interface BabyRow {
  key: string
  bornAt: string
  sex: string
  outcome: string
  stillbirthType: string
  presentation: string
  weight: string
  length: string
  head: string
  apgar1: string
  apgar5: string
  apgar10: string
  resuscitation: boolean
  notes: string
}

let nextKey = 1
export function emptyBaby(): BabyRow {
  return {
    key: `enfant-${nextKey++}`, bornAt: '', sex: '', outcome: 'LIVE_BIRTH', stillbirthType: '', presentation: '', weight: '', length: '',
    head: '', apgar1: '', apgar5: '', apgar10: '', resuscitation: false, notes: '',
  }
}

/** Contrôle et conversion d'un enfant saisi ; renvoie un message d'erreur ou la donnée à envoyer. */
export function toNewbornPayload(b: BabyRow, rank: number, here: boolean): NewbornPayload | string {
  const r = checkNewborn(b, here)
  return typeof r === 'string' ? `Enfant ${rank} : ${r}` : r
}

/** Même contrôle, sans nommer l'enfant dans le message. */
export function checkNewborn(b: BabyRow, here: boolean): NewbornPayload | string {
  if (b.bornAt === '') return 'indiquez l’heure de naissance.'
  // Une année tapée avec cinq chiffres passe le champ du navigateur.
  if (!/^\d{4}-/.test(b.bornAt)) return 'vérifiez la date de naissance.'
  if (!b.sex) return 'indiquez le sexe.'
  const weight = parseOptionalInt(b.weight)
  const apgar = [parseOptionalInt(b.apgar1), parseOptionalInt(b.apgar5), parseOptionalInt(b.apgar10)]
  const length = parseOptionalDecimal(b.length)
  const head = parseOptionalDecimal(b.head)
  if ([weight, length, head, ...apgar].some((n) => Number.isNaN(n))) return 'vérifiez les nombres saisis.'
  if (weight === null) return 'indiquez le poids de naissance (en grammes).'
  const live = b.outcome === 'LIVE_BIRTH'
  if (!live && !b.stillbirthType) return 'précisez le type de mort-né.'
  if (live && here && (apgar[0] === null || apgar[1] === null)) return 'indiquez l’Apgar à 1 et 5 minutes.'
  if (apgar.some((n) => n !== null && n > 10)) return 'l’Apgar va de 0 à 10.'
  const optional = <T,>(v: T | null) => (v === null ? undefined : v)
  return {
    born_at: b.bornAt,
    sex: b.sex,
    outcome: b.outcome,
    stillbirth_type: live ? undefined : b.stillbirthType,
    presentation: b.presentation || undefined,
    birth_weight_g: weight,
    length_cm: optional(length),
    head_circumference_cm: optional(head),
    apgar_1: live ? optional(apgar[0]) : undefined,
    apgar_5: live ? optional(apgar[1]) : undefined,
    apgar_10: live ? optional(apgar[2]) : undefined,
    resuscitation: b.resuscitation,
    notes: b.notes.trim() || undefined,
  }
}
