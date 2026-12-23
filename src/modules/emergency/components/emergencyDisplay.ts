import { ageInYears, formatAge } from '@/core/format/dates'
import { GENDER_LABELS, type Gender } from '@/modules/patients/types'
import type { ArrivalMode, BoardRow, Consciousness, SignCategory, TriageSign } from '../types'

export const ARRIVAL_LABELS: Record<ArrivalMode, string> = {
  WALK_IN: 'Venu par ses propres moyens',
  AMBULANCE: 'Ambulance',
  RESCUE: 'Pompiers ou SAMU',
  POLICE: 'Police ou gendarmerie',
  REFERRED: 'Envoyé par un autre centre de santé',
  OTHER: 'Autre',
}

export const CONSCIOUSNESS_LABELS: Record<Consciousness, string> = {
  ALERT: 'Bien réveillé',
  VOICE: 'Réagit quand on lui parle',
  PAIN: 'Réagit seulement à la douleur',
  UNRESPONSIVE: 'Ne réagit pas',
}

export const CATEGORY_LABELS: Record<SignCategory, string> = {
  VITAL: 'Signes vitaux menacés',
  MEDICAL: 'Maladie',
  TRAUMA: 'Blessure, accident',
  CHILD: 'Enfant',
  PREGNANCY: 'Grossesse',
  LOCAL: 'Fréquent dans la région',
}

export const LEVEL_COLORS = ['', 'Rouge', 'Orange', 'Jaune', 'Vert', 'Bleu']
/** Pastille d'un niveau ; son nom est toujours écrit aussi. */
export const LEVEL_TONES = [
  'border border-slate-400 bg-white text-slate-800', 'bg-red-700 text-white', 'bg-orange-300 text-slate-900',
  'bg-yellow-300 text-slate-900', 'bg-green-700 text-white', 'bg-blue-700 text-white',
]
/** Bord gauche d'une ligne du tableau. */
export const LEVEL_EDGES = [
  'border-l-slate-400', 'border-l-red-700', 'border-l-orange-400', 'border-l-yellow-400', 'border-l-green-700', 'border-l-blue-700',
]

type Person = Pick<BoardRow, 'last_name' | 'first_name' | 'gender' | 'birth_date' | 'birth_date_is_estimated'> & { middle_name: string | null }

export const visitName = (r: Person) => [r.last_name, r.first_name, r.middle_name].filter(Boolean).join(' ')
export const visitSexAge = (r: Person) =>
  `${GENDER_LABELS[r.gender as Gender] ?? r.gender}, ${formatAge(r.birth_date, r.birth_date_is_estimated)}`

/** « 45 min », « 2 h », « 2 h 05 ». */
export function formatMinutes(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes))
  if (m < 60) return `${m} min`
  return m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}
export const minutesBetween = (from: string, now: number) => (now - Date.parse(from)) / 60_000

/** Attente d'un patient trié : délai dépassé, ou temps restant avant la limite. */
export function waitingLimit(row: Pick<BoardRow, 'status' | 'see_before'>, now: number): { late: boolean; text: string } | null {
  if (row.status !== 'WAITING' || !row.see_before) return null
  const left = (Date.parse(row.see_before) - now) / 60_000
  return left <= 0
    ? { late: true, text: left > -1 ? 'À voir maintenant' : `Délai dépassé de ${formatMinutes(-left)}` }
    : { late: false, text: `À voir dans ${formatMinutes(Math.ceil(left))} au plus` }
}

export interface BoardGroup {
  key: string
  title: string
  empty: string
  rows: BoardRow[]
}

/** Quatre groupes, dans l'ordre où il faut s'occuper des patients ; l'ordre dans un groupe vient de la base. */
export function groupBoard(rows: BoardRow[]): BoardGroup[] {
  return [
    { key: 'triage', title: 'À trier', empty: 'Personne n’attend le tri.', rows: rows.filter((r) => r.status === 'WAITING' && !r.triage_level) },
    { key: 'waiting', title: 'Attendent le médecin', empty: 'Personne n’attend le médecin.', rows: rows.filter((r) => r.status === 'WAITING' && r.triage_level) },
    { key: 'care', title: 'Pris en charge', empty: 'Aucun patient pris en charge.', rows: rows.filter((r) => r.status === 'IN_CARE') },
    { key: 'leaving', title: 'Suite décidée, départ à venir', empty: 'Aucun départ à venir.', rows: rows.filter((r) => r.status === 'ORIENTED') },
  ]
}

const CATEGORY_ORDER: SignCategory[] = ['VITAL', 'CHILD', 'PREGNANCY', 'MEDICAL', 'TRAUMA', 'LOCAL']

/** Signes par groupe ; « enfant » et « grossesse » seulement quand cela peut concerner ce patient. */
export function signGroups(signs: TriageSign[], person: Pick<Person, 'gender' | 'birth_date'>) {
  const age = ageInYears(person.birth_date)
  return CATEGORY_ORDER
    .filter((c) => (c !== 'CHILD' || age < 15) && (c !== 'PREGNANCY' || (person.gender !== 'M' && age >= 10 && age < 60)))
    .map((category) => ({ category, signs: signs.filter((s) => s.category === category) }))
    .filter((g) => g.signs.length > 0)
}

export const arrivalPath = (patientId?: string) => `/urgences/arrivee${patientId ? `?patient=${patientId}` : ''}`
export const triagePath = (visitId: string) => `/urgences/${visitId}/tri`
export const identityPath = (visitId: string) => `/urgences/${visitId}/identite`
