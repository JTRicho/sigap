/** Messages fermés par une personne, gardés le temps de sa connexion (sessionStorage) : ils reviennent à la suivante. */
const storageKey = (userId: string) => `sigap.dismissed.${userId}`

function read(userId: string): string[] {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(storageKey(userId)) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function isDismissed(userId: string, notice: string): boolean {
  return read(userId).includes(notice)
}

export function dismiss(userId: string, notice: string) {
  try {
    sessionStorage.setItem(storageKey(userId), JSON.stringify([...new Set([...read(userId), notice])]))
  } catch {
    // Stockage indisponible (navigation privée…) : le message reviendra au rechargement.
  }
}

/** À la fin de la connexion. */
export function clearDismissed(userId: string) {
  try {
    sessionStorage.removeItem(storageKey(userId))
  } catch {
    // rien à faire
  }
}
