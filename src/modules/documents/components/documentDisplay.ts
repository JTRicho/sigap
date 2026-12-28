import { formatDate, formatFullDayTime, formatTimestampDate, todayIso } from '@/core/format/dates'
import type { DocumentKind, DocumentContent, DocumentStatus, PrintKind } from '../types'

export const KINDS: { kind: DocumentKind; label: string; help: string }[] = [
  { kind: 'GENERAL', label: 'Certificat médical', help: 'Ce que vous avez constaté pendant votre examen.' },
  { kind: 'REST', label: 'Certificat de repos', help: 'Arrêt de travail ou d’école, premier certificat ou prolongation.' },
  { kind: 'HOSPITALIZATION', label: 'Attestation d’hospitalisation', help: 'Dates d’entrée et de sortie lues dans le séjour.' },
  { kind: 'CARE', label: 'Attestation de soins', help: 'Jours où le patient a été soigné ici.' },
  { kind: 'PRESENCE', label: 'Attestation de présence', help: 'Heures d’arrivée et de départ, sans motif ni service.' },
  { kind: 'DEATH', label: 'Certificat de décès', help: 'Constat du décès déjà déclaré dans le dossier.' },
]
export const KIND_LABELS = Object.fromEntries(KINDS.map((k) => [k.kind, k.label])) as Record<DocumentKind, string>

export const STATUS_LABELS: Record<DocumentStatus, string> = { ISSUED: 'Délivré', CANCELLED: 'Annulé' }
export const PRINT_LABELS: Record<PrintKind, string> = { ORIGINAL: 'Original', REPRINT: 'Original refait (feuille ratée)', DUPLICATE: 'Duplicata' }

export const documentPath = (id: string) => `/documents/${id}`
/** origin : l'examen, le séjour ou la venue d'où l'on part, déjà choisi dans le formulaire. */
export function newDocumentPath(patientId: string, origin: { consultation?: string; sejour?: string; venue?: string; remplace?: string } = {}) {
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
