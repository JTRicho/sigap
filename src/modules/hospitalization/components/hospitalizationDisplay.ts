import type { AdmissionStatus, AdmissionType, BedRow, Occupancy, RoomType } from '../types'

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

/** « 2 femmes, 1 homme » : qui est déjà dans la chambre (vide si personne). */
export function roommates(beds: BedRow[], exceptAdmissionId: string): string {
  const others = beds.filter((b) => b.occupancy === 'OCCUPIED' && b.admission_id !== exceptAdmissionId)
  const women = others.filter((b) => b.patient_gender === 'F').length
  const men = others.length - women
  return [
    women > 0 && `${women} femme${women > 1 ? 's' : ''}`,
    men > 0 && `${men} homme${men > 1 ? 's' : ''}`,
  ].filter(Boolean).join(', ')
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
export const installPath = (admissionId: string) => `/hospitalisation/demandes/${admissionId}/lit`
export const requestPath = (patientId: string, origin: { surgeryId?: string; deliveryId?: string } = {}) => {
  const params = new URLSearchParams({ patient: patientId })
  if (origin.surgeryId) params.set('intervention', origin.surgeryId)
  if (origin.deliveryId) params.set('accouchement', origin.deliveryId)
  return `/hospitalisation/demande?${params}`
}
