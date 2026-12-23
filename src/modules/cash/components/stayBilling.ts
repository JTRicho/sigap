import { formatDate } from '@/core/format/dates'
import { CARE_LABELS } from '@/modules/hospitalization/components/careDisplay'
import { ROOM_TYPE_LABELS } from '@/modules/hospitalization/components/hospitalizationDisplay'
import type { ForfaitToBill, StayToBill, StayToBillItem } from '../types'

export type StayPart = 'all' | 'nights' | 'cares'

/** Borne d'avant tout séjour : aucune nuit, ou aucun soin, sur cette facture. */
const NONE = '1900-01-01'

const count = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

/** « Salle commune : 3 nuits, du 20/12/2026 au 22/12/2026 », « Pansement : 2 soins » */
export function stayItemText(i: StayToBillItem): string {
  if (i.kind === 'CARE') return `${i.care_type ? CARE_LABELS[i.care_type] : 'Soins'} : ${count(i.quantity, 'soin', 'soins')}`
  return `${i.room_type ? ROOM_TYPE_LABELS[i.room_type] : 'Chambre'} : ${count(i.quantity, 'nuit', 'nuits')}, ${nightsText(i)}`
}

function nightsText(i: StayToBillItem): string {
  return i.first_night === i.last_night ? `le soir du ${formatDate(i.first_night ?? null)}` : `soirs du ${formatDate(i.first_night ?? null)} au ${formatDate(i.last_night ?? null)}`
}

/** Pourquoi une ligne ne peut pas être encaissée, ou null. */
export function stayItemProblem(i: StayToBillItem): string | null {
  const what = i.kind === 'NIGHT' ? `nuit en « ${i.room_type ? ROOM_TYPE_LABELS[i.room_type] : '?'} »` : `soin « ${i.care_type ? CARE_LABELS[i.care_type] : '?'} »`
  if (i.service_id === null) return `Aucun prix réglé pour : ${what}`
  if (!i.service_active) return `« ${i.name} » est retiré du catalogue (${what})`
  return null
}

const ofPart = (t: StayToBill, part: StayPart) =>
  t.items.filter((i) => part === 'all' || i.kind === (part === 'nights' ? 'NIGHT' : 'CARE'))

/** Parties du séjour qu'on peut encaisser tout de suite : un prix manquant pour un soin ne bloque pas les nuits. */
export function payableParts(t: StayToBill): StayPart[] {
  const ready = (part: StayPart) => {
    const items = ofPart(t, part)
    return items.length > 0 && items.every((i) => stayItemProblem(i) === null)
  }
  if (ready('all')) {
    const both = t.items.some((i) => i.kind === 'NIGHT') && t.items.some((i) => i.kind === 'CARE')
    return both ? ['all', 'nights'] : ['all']
  }
  return (['nights', 'cares'] as const).filter(ready)
}

/** Prépare la facture : lignes fixes, limitées à ce que la liste a montré. */
export function stayToForfait(t: StayToBill, part: StayPart): ForfaitToBill {
  const items = ofPart(t, part)
  const billable = items.flatMap((i) => (i.service_id ? [{ ...i, service_id: i.service_id }] : []))
  const nights = items.flatMap((i) => (i.kind === 'NIGHT' && i.last_night ? [i.last_night] : []))
  const others = t.items.length > items.length
  const left = [
    others && (part === 'nights' ? 'les soins' : 'les nuits'),
    t.remaining > 0 && 'le reste du séjour (100 nuits ou soins par ligne au plus)',
  ].filter(Boolean).join(' et ')
  return {
    kind: 'stay', id: t.admission_id, number: t.admission_number,
    // Un acte sans prix laisse la liste vide : l'écran explique au lieu de facturer une partie sans le dire.
    serviceIds: billable.length === items.length ? billable.map((i) => i.service_id) : [],
    quantities: Object.fromEntries(billable.map((i) => [i.service_id, i.quantity])),
    details: Object.fromEntries(billable.map((i) => [i.service_id, i.kind === 'NIGHT' ? nightsText(i) : ''])),
    stay: {
      lastNight: nights.sort().at(-1) ?? NONE,
      caresUntil: items.some((i) => i.kind === 'CARE') ? t.as_of : `${NONE}T00:00:00Z`,
      left: left || null,
    },
  }
}

/** Montant au tarif non assuré, taxe comprise (sans les lignes sans prix). */
export const stayTotal = (t: StayToBill) =>
  t.items.reduce((sum, i) => sum + Math.round(((i.unit_price ?? 0) * i.quantity * (100 + (i.tax_rate ?? 0))) / 100), 0)
