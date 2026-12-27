import { ageInYears, formatAge, formatDayTime, formatTimestampDate } from '@/core/format/dates'
import { GENDER_LABELS, type Gender } from '@/modules/patients/types'
import type { AdmissionOrigin, AdmissionStatus, AdmissionType, BedRow, DischargeType, Occupancy, RoomType } from '../types'

export const STATUS_LABELS: Record<AdmissionStatus, string> = {
  REQUESTED: 'En attente d’un lit',
  ADMITTED: 'Hospitalisé',
  DISCHARGE_ORDERED: 'Sortie décidée',
  DISCHARGED: 'Sorti',
  CANCELLED: 'Annulée',
}
export const STATUS_TONES: Record<AdmissionStatus, string> = {
  REQUESTED: 'bg-amber-100 text-amber-900',
  ADMITTED: 'bg-emerald-100 text-emerald-900',
  DISCHARGE_ORDERED: 'bg-sky-100 text-sky-900',
  DISCHARGED: 'bg-slate-200 text-slate-800',
  CANCELLED: 'bg-slate-200 text-slate-600',
}

export const TYPE_LABELS: Record<AdmissionType, string> = { SCHEDULED: 'Programmée', URGENT: 'Urgente' }

export const ROOM_TYPE_LABELS: Record<RoomType, string> = {
  WARD: 'Salle commune',
  DOUBLE: 'Chambre à deux lits',
  PRIVATE: 'Chambre individuelle',
  VIP: 'Chambre VIP',
  INTENSIVE_CARE: 'Soins intensifs',
}

export const OCCUPANCY_LABELS: Record<Occupancy, string> = {
  AVAILABLE: 'Libre',
  OCCUPIED: 'Occupé',
  RESERVED: 'Réservé',
  CLEANING: 'À nettoyer',
  MAINTENANCE: 'En réparation',
  OUT_OF_SERVICE: 'Hors service',
}
/** Bord et fond de la case d'un lit ; l'état est toujours écrit en toutes lettres aussi. */
export const OCCUPANCY_TONES: Record<Occupancy, string> = {
  AVAILABLE: 'border-emerald-300 bg-emerald-50',
  OCCUPIED: 'border-slate-300 bg-white',
  RESERVED: 'border-amber-300 bg-amber-50',
  CLEANING: 'border-sky-300 bg-sky-50',
  MAINTENANCE: 'border-slate-300 bg-slate-100',
  OUT_OF_SERVICE: 'border-slate-300 bg-slate-100',
}

export interface RoomGroup {
  roomId: string
  roomName: string
  roomType: RoomType
  floor: string | null
  beds: BedRow[]
}
export interface ServiceGroup {
  serviceId: string
  serviceName: string
  rooms: RoomGroup[]
}

/** Lits rangés par service puis par chambre, dans l'ordre donné par la base. */
export function groupBeds(rows: BedRow[]): ServiceGroup[] {
  const services: ServiceGroup[] = []
  for (const row of rows) {
    let service = services.find((s) => s.serviceId === row.service_id)
    if (!service) services.push(service = { serviceId: row.service_id, serviceName: row.service_name, rooms: [] })
    let room = service.rooms.find((r) => r.roomId === row.room_id)
    if (!room) {
      service.rooms.push(room = { roomId: row.room_id, roomName: row.room_name, roomType: row.room_type as RoomType,
                                  floor: row.room_floor, beds: [] })
    }
    room.beds.push(row)
  }
  return services
}

/** Un lit peut-il recevoir cette hospitalisation : libre, ou réservé pour elle. */
export function canReceive(bed: BedRow, admissionId: string): boolean {
  return bed.occupancy === 'AVAILABLE' || (bed.occupancy === 'RESERVED' && bed.admission_id === admissionId)
}

/** « HOUNKPÈ Aïcha Mireille » : toujours le nom complet, pour ne pas confondre deux patients. */
export function rowName(r: Pick<BedRow, 'patient_last_name' | 'patient_first_name' | 'patient_middle_name'>): string {
  return [r.patient_last_name, r.patient_first_name, r.patient_middle_name].filter(Boolean).join(' ')
}

/** « Féminin, 36 ans », « Masculin, env. 40 ans ». */
export function rowSexAge(r: Pick<BedRow, 'patient_gender' | 'patient_birth_date' | 'patient_birth_estimated'>): string {
  const gender = GENDER_LABELS[r.patient_gender as Gender] ?? 'Sexe non renseigné'
  return r.patient_birth_date ? `${gender}, ${formatAge(r.patient_birth_date, r.patient_birth_estimated)}` : gender
}

const BED_TYPE_LABELS: Record<string, string> = { PEDIATRIC: 'lit enfant', INTENSIVE: 'lit de soins intensifs' }
/** Vide pour un lit ordinaire. */
export const bedTypeLabel = (type: string): string => BED_TYPE_LABELS[type] ?? ''

/** Âge en dessous duquel un voisin de chambre est annoncé « enfant » (provisoire, au registre des questions). */
const CHILD_UNDER = 15

function countPeople(beds: BedRow[]): string {
  let children = 0, women = 0, men = 0, unknown = 0
  for (const b of beds) {
    if (b.patient_birth_date && ageInYears(b.patient_birth_date) < CHILD_UNDER) children += 1
    else if (b.patient_gender === 'F') women += 1
    else if (b.patient_gender === 'M') men += 1
    else unknown += 1
  }
  const part = (n: number, word: string) => n > 0 && `${n} ${word}${n > 1 ? 's' : ''}`
  return [part(women, 'femme'), part(men, 'homme'), part(children, 'enfant'), unknown > 0 && `${unknown} de sexe indéterminé`]
    .filter(Boolean).join(', ')
}

/** « déjà installés : 1 femme, 1 enfant · réservé pour : 1 homme » (vide si personne d'autre). */
export function roommates(beds: BedRow[], exceptAdmissionId: string): string {
  const others = beds.filter((b) => b.patient_id && b.admission_id !== exceptAdmissionId)
  const installed = countPeople(others.filter((b) => b.occupancy === 'OCCUPIED'))
  const expected = countPeople(others.filter((b) => b.occupancy !== 'OCCUPIED'))
  return [installed && `déjà installés : ${installed}`, expected && `réservé pour : ${expected}`].filter(Boolean).join(' · ')
}

const HOUR = 3_600_000
/** Une installation faite par erreur s'annule dans les 24 h qui suivent sa saisie. */
export function canStillUndo(beds: { status: string; created_at: string }[], now: number = Date.now()): boolean {
  const entries = beds.filter((b) => b.status !== 'CANCELLED').map((b) => new Date(b.created_at).getTime())
  return entries.length > 0 && now - Math.min(...entries) < 24 * HOUR
}

/** Champ « date et heure » (heure du Bénin, UTC+1 toute l'année) → horodatage ; vide = maintenant. */
export function optionalTime(value: string): string | undefined {
  return value === '' ? undefined : `${value}:00+01:00`
}

export const stayPath = (admissionId: string) => `/hospitalisation/sejours/${admissionId}`
export const reportPath = (admissionId: string) => `${stayPath(admissionId)}/compte-rendu`
export const installPath = (admissionId: string) => `/hospitalisation/demandes/${admissionId}/lit`
export const requestPath = (patientId: string, origin: AdmissionOrigin = {}, backTo?: string) => {
  const params = new URLSearchParams({ patient: patientId })
  if (origin.encounterId) params.set('venue', origin.encounterId)
  if (origin.surgeryId) params.set('intervention', origin.surgeryId)
  if (origin.deliveryId) params.set('accouchement', origin.deliveryId)
  if (backTo) params.set('retour', backTo)
  return `/hospitalisation/demande?${params}`
}

export const DISCHARGE_LABELS: Record<DischargeType, string> = {
  HOME: 'Retour à domicile',
  TRANSFERRED: 'Transfert vers un autre établissement',
  AGAINST_ADVICE: 'Sortie contre avis médical',
  ABSCONDED: 'Parti sans prévenir',
  DECEASED: 'Décès',
}

/** « 23/12/2026 à 10:05 », avec l'année : pour un document qui se garde. */
export function formatFullDateTime(timestamp: string): string {
  return `${formatTimestampDate(timestamp)} à ${formatDayTime(timestamp).slice(-5)}`
}

/** « Aucune connue » et rien d'autre : au moindre mot en plus, on affiche comme une allergie. */
export function isNoAllergy(text: string): boolean {
  return /^(aucune?( allergie)?( connue)?|néant|ras)[\s.]*$/i.test(text.trim())
}

/** Visites et transmissions : pendant le séjour, puis encore 24 h après le départ (oublis). */
export function canStillWrite(a: { status: string; updated_at: string }, now = Date.now()): boolean {
  return a.status === 'ADMITTED' || a.status === 'DISCHARGE_ORDERED'
    || (a.status === 'DISCHARGED' && now - Date.parse(a.updated_at) < 24 * HOUR)
}

/** L'heure d'installation se corrige dans les 48 h qui suivent sa première saisie. */
export function canCorrectTime(beds: { status: string; start_at: string; created_at: string }[], now = Date.now()): boolean {
  const first = beds.filter((b) => b.status !== 'CANCELLED').sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at))[0]
  return first !== undefined && now - Date.parse(first.created_at) < 48 * HOUR
}
