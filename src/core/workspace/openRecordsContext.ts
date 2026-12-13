import { createContext } from 'react'

/** Un dossier ouvert (patient pour l'instant), affiché en onglet dans le menu de gauche. */
export interface OpenRecord {
  /** Clé unique, ex. « patient:<id> ». */
  key: string
  /** Libellé complet, ex. « HOUNKPÈ Aïcha ». */
  title: string
  /** Première ligne de l'onglet, ex. « HOUNKPÈ ». */
  shortTitle: string
  /** Seconde ligne de l'onglet, ex. « Aïcha ». */
  tabLine: string
  /** Ligne secondaire, ex. le numéro patient. */
  subtitle: string
  /** Lignes d'information du panneau de droite (sexe, âge, téléphone…). */
  details: string[]
  /** Adresse de la fiche. */
  path: string
}

export interface OpenRecordsState {
  records: OpenRecord[]
  /** Dossier en cours (affiché dans le panneau de droite), ou null. */
  active: OpenRecord | null
  /** Ouvre (ou met à jour) un dossier et en fait le dossier en cours. */
  open: (record: OpenRecord) => void
  close: (key: string) => void
}

export const OpenRecordsContext = createContext<OpenRecordsState | null>(null)

/** Nombre maximal d'onglets : au-delà, le plus ancien se ferme. */
export const MAX_OPEN_RECORDS = 6
