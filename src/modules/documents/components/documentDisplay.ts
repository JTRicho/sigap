import { formatDate, formatFullDayTime, formatTimestampDate, todayIso } from '@/core/format/dates'
import type { DocumentKind, DocumentContent, DocumentStatus, PrintKind } from '../types'

export const GROUPS = ['Documents courants', 'Grossesse et accouchement', 'Aptitude, blessures et travail', 'Comptes rendus'] as const
export const KINDS: { kind: DocumentKind; label: string; help: string; group: (typeof GROUPS)[number] }[] = [
  { kind: 'GENERAL', group: 'Documents courants', label: 'Certificat médical', help: 'Ce que vous avez constaté pendant votre examen.' },
  { kind: 'REST', group: 'Documents courants', label: 'Certificat de repos', help: 'Arrêt de travail ou d’école, premier certificat ou prolongation.' },
  { kind: 'HOSPITALIZATION', group: 'Documents courants', label: 'Attestation d’hospitalisation', help: 'Dates d’entrée et de sortie lues dans le séjour.' },
  { kind: 'CARE', group: 'Documents courants', label: 'Attestation de soins', help: 'Jours où le patient a été soigné ici.' },
  { kind: 'PRESENCE', group: 'Documents courants', label: 'Attestation de présence', help: 'Heures d’arrivée et de départ, sans motif ni service.' },
  { kind: 'DEATH', group: 'Documents courants', label: 'Certificat de décès', help: 'Constat du décès déjà déclaré dans le dossier.' },
  { kind: 'PREGNANCY', group: 'Grossesse et accouchement', label: 'Certificat de grossesse', help: 'Âge de la grossesse et terme prévu.' },
  { kind: 'DELIVERY', group: 'Grossesse et accouchement', label: 'Certificat d’accouchement', help: 'Date, sexe de l’enfant, né vivant ou mort-né.' },
  { kind: 'FITNESS', group: 'Aptitude, blessures et travail', label: 'Certificat d’aptitude', help: 'Aptitude à un sport ou à un poste de travail.' },
  { kind: 'INJURY', group: 'Aptitude, blessures et travail', label: 'Certificat de constatation', help: 'Coups et blessures : ce qui est déclaré et ce que vous constatez.' },
  { kind: 'WORK_ACCIDENT', group: 'Aptitude, blessures et travail', label: 'Certificat d’accident du travail', help: 'Date de l’accident et lésions constatées.' },
  { kind: 'WORK_RETURN', group: 'Aptitude, blessures et travail', label: 'Certificat de reprise du travail', help: 'Date de reprise, avec ou sans réserves.' },
  { kind: 'MEDICAL_REPORT', group: 'Comptes rendus', label: 'Compte rendu médical', help: 'Copie d’une de vos consultations signées.' },
  { kind: 'OPERATIVE_REPORT', group: 'Comptes rendus', label: 'Compte rendu opératoire', help: 'Copie du compte rendu que vous avez signé au bloc.' },
]
const MATERNITY: string[] = ['PREGNANCY', 'DELIVERY']
export const isReport = (kind: string) => kind === 'MEDICAL_REPORT' || kind === 'OPERATIVE_REPORT'
/** Droit qui permet de délivrer ce document. */
export const issuePermission = (kind: DocumentKind) =>
  kind === 'PRESENCE' ? 'document.issue_presence' : MATERNITY.includes(kind) ? 'document.issue_maternity' : 'document.issue_medical'
export const KIND_LABELS = Object.fromEntries([...KINDS.map((k) => [k.kind, k.label]), ['OTHER', 'Document médical']]) as Record<DocumentKind | 'OTHER', string>

export const STATUS_LABELS: Record<DocumentStatus, string> = { ISSUED: 'Délivré', CANCELLED: 'Annulé' }
export const PRINT_LABELS: Record<PrintKind, string> = { ORIGINAL: 'Original', REPRINT: 'Original refait (feuille ratée)', DUPLICATE: 'Duplicata' }

export const documentPath = (id: string) => `/documents/${id}`
/** origin : l'examen, le séjour ou la venue d'où l'on part, déjà choisi dans le formulaire. */
export function newDocumentPath(patientId: string, origin: { consultation?: string; sejour?: string; venue?: string; remplace?: string; accouchement?: string; intervention?: string; grossesse?: string } = {}) {
  const query = new URLSearchParams(Object.entries(origin).filter(([, v]) => v)).toString()
  return `/patients/${patientId}/documents/nouveau${query ? `?${query}` : ''}`
}

/** « 08:42 », à l'heure du Bénin. */
export const timeOf = (timestamp: string) => formatFullDayTime(timestamp).split(' ')[1]
/** « 28/12/2026 à 08:42 » */
export const dayAndTime = (timestamp: string) => `${formatTimestampDate(timestamp)} à ${timeOf(timestamp)}`
/** Ouvert le jour même : le signataire peut encore refaire une feuille ratée. */
export const isToday = (timestamp: string) => todayIso(new Date(timestamp)) === todayIso()

/** Moins de 15 minutes : la feuille vient de sortir. */
export const isRecent = (timestamp: string) => Date.now() - Date.parse(timestamp) < 15 * 60_000

/** Accord au féminin selon le sexe noté : « e », rien, ou « (e) ». */
export const feminine = (gender: string) => (gender === 'F' ? 'e' : gender === 'M' ? '' : '(e)')

export function birthText(p: DocumentContent['patient']): string {
  const e = feminine(p.gender)
  const when = p.birth_date_is_estimated ? `né${e} vers ${p.birth_date.slice(0, 4)}` : `né${e} le ${formatDate(p.birth_date)}`
  return p.birth_place ? `${when} à ${p.birth_place}` : when
}

export function presenceText(facts: DocumentContent['facts']): string {
  if (!facts.arrived_at) return ''
  const day = formatTimestampDate(facts.arrived_at)
  const from = timeOf(facts.arrived_at)
  if (facts.present_at) return `le ${day} depuis ${from}, et l’est encore à ${timeOf(facts.present_at)}`
  if (!facts.left_at) return `le ${day} à partir de ${from}`
  return formatTimestampDate(facts.left_at) === day
    ? `le ${day} de ${from} à ${timeOf(facts.left_at)}`
    : `du ${day} à ${from} au ${dayAndTime(facts.left_at)}`
}

/** « 24 semaines d’aménorrhée et 3 jours » */
export function pregnancyAge(days: number): string {
  const rest = days % 7
  const weeks = Math.floor(days / 7)
  return `${weeks} semaine${weeks > 1 ? 's' : ''} d’aménorrhée${rest ? ` et ${rest} jour${rest > 1 ? 's' : ''}` : ''}`
}

export function babyText(b: { born_at: string; sex: string; alive: boolean }): string {
  const e = b.sex === 'F' ? 'e' : ''
  const who = b.sex === 'F' ? 'une fille' : b.sex === 'M' ? 'un garçon' : 'un enfant de sexe non déterminé'
  return `${who}, ${b.alive ? `né${e} vivant${e}` : `mort-né${e}`} le ${dayAndTime(b.born_at)}`
}
