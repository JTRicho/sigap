import { formatDate } from '@/core/format/dates'
import type { InsuranceStatus } from '../types'

export const TONES = {
  ok: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  warn: 'border-amber-300 bg-amber-50 text-amber-900',
  bad: 'border-red-300 bg-red-50 text-red-900',
}

/** Message de l'accueil selon l'état de la carte (rien pour un patient non assuré). */
export function insuranceMessage(s: InsuranceStatus): { tone: keyof typeof TONES; text: string } | null {
  const card = s.insurer_name ? `${s.insurer_name} (${s.insurer_code}), carte ${s.card_number}` : ''
  const next = s.next_valid_from ? ` Une nouvelle carte prend le relais le ${formatDate(s.next_valid_from)}.` : ''
  switch (s.state) {
    case 'UNINSURED':
      return null
    case 'VALID':
      return { tone: 'ok', text: `Assuré(e) : ${card}, valable jusqu’au ${formatDate(s.valid_to)}. Tarif assuré.${next}` }
    case 'EXPIRING':
      // Nouvelle carte déjà saisie : rien à demander au patient.
      if (s.next_valid_from) {
        return { tone: 'ok', text: `${card} : expire le ${formatDate(s.valid_to)}.${next}` }
      }
      if (s.attestation_reference && s.grace_until) {
        return {
          tone: 'warn',
          text: `${card} : expire le ${formatDate(s.valid_to)}. Attestation de renouvellement n° ${s.attestation_reference} notée : tarif assuré maintenu jusqu’au ${formatDate(s.grace_until)}. Demandez la nouvelle carte.`,
        }
      }
      return {
        tone: 'warn',
        text: `${card} : expire le ${formatDate(s.valid_to)} (dans ${s.days_left} jour${s.days_left === 1 ? '' : 's'}). Demandez la nouvelle carte au patient.`,
      }
    case 'RENEWAL_PENDING':
      return {
        tone: 'warn',
        text: `Carte expirée le ${formatDate(s.valid_to)} (${card}), tarif assuré maintenu sur attestation de renouvellement n° ${s.attestation_reference} jusqu’au ${formatDate(s.grace_until)} (encore ${s.days_left} jour${s.days_left === 1 ? '' : 's'}).${next || ' Saisissez la nouvelle carte dès que le patient l’apporte.'}`,
      }
    case 'EXPIRED':
      return {
        tone: 'bad',
        text: `Carte expirée depuis le ${formatDate(s.valid_to)} (${card}).${s.attestation_withdrawn ? ' La dérogation sur attestation a été retirée par le directeur financier.' : ''} Mettez-la à jour : sans nouvelle carte, le patient paie le tarif non assuré.`,
      }
    case 'NOT_YET':
      return { tone: 'warn', text: `${card} : valable seulement à partir du ${formatDate(s.valid_from)}. Tarif non assuré d’ici là.` }
    case 'INSURER_INACTIVE':
      return { tone: 'bad', text: `${card} : cet assureur est suspendu par la clinique. Tarif non assuré.` }
    case 'NO_CARD':
      return { tone: 'bad', text: 'Patient déclaré assuré, mais aucune carte n’est enregistrée : tarif non assuré. Saisissez sa carte.' }
  }
}
