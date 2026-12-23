import { todayIso } from '@/core/format/dates'
import { CARE_LABELS } from '@/modules/hospitalization/components/careDisplay'
import { ROOM_TYPE_LABELS } from '@/modules/hospitalization/components/hospitalizationDisplay'
import type { ForfaitToBill, StayToBill, StayToBillItem } from '../types'
import { nightsText } from './nights'

export type StayPart = 'all' | 'nights' | 'cares'

/** Borne d'avant tout séjour : aucune nuit, ou aucun soin, sur cette facture. */
const NONE = '1900-01-01'

const count = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

/** « Salle commune : 3 nuits, du 20/12 au 23/12/2026 », « Pansement simple : 2 soins » */
export function stayItemText(i: StayToBillItem): string {
  if (i.kind === 'CARE') return `${i.name ?? (i.care_type ? CARE_LABELS[i.care_type] : 'Soins')} : ${count(i.quantity, 'soin', 'soins')}`
  return `${i.room_type ? ROOM_TYPE_LABELS[i.room_type] : 'Chambre'} : ${count(i.quantity, 'nuit', 'nuits')}, ${nightsText(i.nights ?? [])}`
}

/** Patient qui n'a pas (encore) passé minuit : une nuit est due quand même. */
export function isMinimumNight(t: StayToBill): boolean {
  const nights = stayNights(t)
  return nights.length === 1 && nights[0] === todayIso(new Date(t.admitted_at)) && nights[0] === todayIso(new Date(t.discharged_at ?? t.as_of))
}

/** Dates des nuits à encaisser, de la plus ancienne à la plus récente. */
export const stayNights = (t: StayToBill): string[] => t.items.flatMap((i) => (i.kind === 'NIGHT' ? (i.nights ?? []) : [])).sort()

/** Pourquoi une ligne ne peut pas être encaissée, ou null. */
export function stayItemProblem(i: StayToBillItem): string | null {
  if (i.service_id === null) {
    return `Aucun prix réglé pour : ${i.kind === 'NIGHT' ? `nuit en « ${i.room_type ? ROOM_TYPE_LABELS[i.room_type] : '?'} »` : `soin « ${i.care_type ? CARE_LABELS[i.care_type] : '?'} »`}`
  }
  return i.service_active ? null : `« ${i.name} » est retiré du catalogue`
}

const ofPart = (t: StayToBill, part: StayPart) =>
  t.items.filter((i) => part === 'all' || i.kind === (part === 'nights' ? 'NIGHT' : 'CARE'))

/**
 * Parties du séjour qu'on peut encaisser tout de suite : un prix manquant pour un soin ne bloque pas les nuits.
 * Une partie gratuite n'est pas proposée seule (la base refuse une facture à 0 FCFA).
 */
export function payableParts(t: StayToBill): StayPart[] {
  const ready = (part: StayPart) => {
    const items = ofPart(t, part)
    return items.every((i) => stayItemProblem(i) === null) && items.some((i) => (i.unit_price ?? 0) > 0 || (i.insured_price ?? 0) > 0)
  }
  const both = t.items.some((i) => i.kind === 'NIGHT') && t.items.some((i) => i.kind === 'CARE')
  return ((both ? ['all', 'nights', 'cares'] : ['all']) as StayPart[]).filter(ready)
}

/** Prépare la facture : lignes fixes, limitées à ce que la liste a montré (et aux nuits jusqu'à « until »). */
export function stayToForfait(t: StayToBill, part: StayPart, until?: string): ForfaitToBill {
  const items = ofPart(t, part).flatMap((i) => {
    if (i.kind === 'CARE' || !until) return [i]
    const nights = (i.nights ?? []).filter((n) => n <= until)
    return nights.length > 0 ? [{ ...i, nights, quantity: nights.length }] : []
  })
  const billable = items.flatMap((i) => (i.service_id ? [{ ...i, service_id: i.service_id }] : []))
  const nights = items.flatMap((i) => (i.kind === 'NIGHT' ? (i.nights ?? []) : [])).sort()
  const later = stayNights(t).filter((n) => !nights.includes(n))
  const left = [
    later.length > 0 && (part === 'cares' ? 'les nuits' : `${later.length > 1 ? 'les nuits' : 'la nuit'} ${nightsText(later)}`),
    part === 'nights' && t.items.some((i) => i.kind === 'CARE') && 'les soins',
    t.remaining > 0 && 'le reste du séjour (100 nuits ou soins d’un même type au plus par facture)',
  ].filter(Boolean).join(' et ')
  return {
    kind: 'stay', id: t.admission_id, number: t.admission_number,
    // Un acte sans prix laisse la liste vide : l'écran explique au lieu de facturer une partie sans le dire.
    serviceIds: billable.length === items.length ? billable.map((i) => i.service_id) : [],
    quantities: Object.fromEntries(billable.map((i) => [i.service_id, i.quantity])),
    details: Object.fromEntries(billable.map((i) => [i.service_id, i.kind === 'NIGHT' ? nightsText(i.nights ?? []) : ''])),
    stay: {
      lastNight: nights.at(-1) ?? NONE,
      caresUntil: items.some((i) => i.kind === 'CARE') ? t.as_of : `${NONE}T00:00:00Z`,
      left: left || null,
    },
  }
}

/** Montant au tarif non assuré, taxe comprise (sans les lignes sans prix). */
export const stayTotal = (t: StayToBill) =>
  t.items.reduce((sum, i) => sum + Math.round(((i.unit_price ?? 0) * i.quantity * (100 + (i.tax_rate ?? 0))) / 100), 0)
