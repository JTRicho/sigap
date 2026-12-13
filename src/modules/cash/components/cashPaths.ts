/** Adresse de la facture à payer, en gardant le passage dans la file et le retour. */
export function invoiceDuePath(invoiceId: string, ticketId: string | undefined, nextName: string | null, backTo: string): string {
  const params = new URLSearchParams({ retour: backTo })
  if (ticketId) params.set('ticket', ticketId)
  if (nextName) params.set('suite', nextName)
  return `/caisse/factures/${invoiceId}?${params.toString()}`
}

/** Refus venant de la fin du passage dans la file (et non de la facture). */
export function isTicketError(message: string | undefined): boolean {
  return !!message && (message.includes('prise en charge') || message.includes('servir les patients'))
}

/** Lien de retour interne seulement : « /chemin » sans « // », barre inverse ni espace. */
export function safeReturn(value: string | null): string {
  return value && /^\/(?![/\\])[^\s\\]*$/.test(value) ? value : '/caisse'
}
