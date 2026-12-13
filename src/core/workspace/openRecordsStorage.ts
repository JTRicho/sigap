import type { OpenRecord } from './openRecordsContext'

/** Dossiers ouverts gardés dans le navigateur, le temps de la session (sessionStorage). */
export interface Stored {
  records: OpenRecord[]
  activeKey: string | null
}

const EMPTY: Stored = { records: [], activeKey: null }

function storageKey(userId: string) {
  return `sigap.open-records.${userId}`
}

export function load(userId: string): Stored {
  try {
    const raw = sessionStorage.getItem(storageKey(userId))
    const parsed = raw ? (JSON.parse(raw) as Stored) : EMPTY
    return Array.isArray(parsed.records) ? parsed : EMPTY
  } catch {
    return EMPTY
  }
}

export function save(userId: string, value: Stored) {
  try {
    sessionStorage.setItem(storageKey(userId), JSON.stringify(value))
  } catch {
    // Stockage indisponible (navigation privée…) : les onglets restent en mémoire.
  }
}

/** Efface les dossiers ouverts d'un utilisateur (à la déconnexion, poste partagé). */
export function clearOpenRecords(userId: string) {
  try {
    sessionStorage.removeItem(storageKey(userId))
  } catch {
    // rien à faire
  }
}
