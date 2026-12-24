import type { ImagingFile, ImagingItemStatus } from '../types'

/** Mêmes limites que la base et l'espace de rangement. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024
export const MAX_FILES = 30
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' } as const
export type ImagingMime = keyof typeof EXTENSIONS

/** Type du fichier : celui du navigateur, sinon d'après le nom (certains postes ne le donnent pas). */
export function fileMime(file: { name: string; type: string }): ImagingMime | null {
  if (file.type in EXTENSIONS) return file.type as ImagingMime
  if (file.type !== '') return null
  if (/\.jpe?g$/i.test(file.name)) return 'image/jpeg'
  if (/\.png$/i.test(file.name)) return 'image/png'
  return /\.pdf$/i.test(file.name) ? 'application/pdf' : null
}

/** Pourquoi ce fichier ne peut pas être joint (null : il peut l'être). */
export function fileProblem(file: { name: string; type: string; size: number }): string | null {
  if (fileMime(file) === null) return 'ce type de fichier n’est pas accepté. Enregistrez-le en JPEG, PNG ou PDF'
  if (file.size === 0) return 'fichier vide'
  if (file.size > MAX_FILE_BYTES) return 'trop lourd : 20 Mo au plus'
  return null
}

/** Chemin de rangement : la réalisation, puis un nom tiré au hasard (jamais le nom du patient). */
export function newFilePath(performanceId: string, mime: ImagingMime): string {
  return `${performanceId}/${crypto.randomUUID()}.${EXTENSIONS[mime]}`
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`
}

interface WithFiles { status: ImagingItemStatus; performance_id: string | null; files: ImagingFile[] }

/** Fichiers en vigueur de l'examen : réalisation en cours, non retirés. */
export function currentFiles(item: WithFiles): ImagingFile[] {
  return item.files.filter((f) => f.performance_id === item.performance_id && f.status === 'ACTIVE')
}

/** Fichiers lus avec le compte rendu validé (même règle que la base pour « J'ai vu »). */
export function reportedFiles(item: WithFiles): ImagingFile[] {
  return item.status === 'VALIDATED' ? currentFiles(item) : []
}
