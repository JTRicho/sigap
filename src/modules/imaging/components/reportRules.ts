import type { ReportText } from '../services/imagingService'
import type { ImagingItemDetail, ImagingReport } from '../types'

/** Même texte, sans tenir compte des espaces au bord (la base les retire). */
export function sameText(a: ReportText, b: ReportText): boolean {
  return a.technique.trim() === b.technique.trim() && a.findings.trim() === b.findings.trim() && a.conclusion.trim() === b.conclusion.trim()
    && a.isCritical === b.isCritical && (!a.isCritical || a.criticalNotice.trim() === b.criticalNotice.trim())
}

/** Ce qui empêche de valider (mêmes règles que la base). */
export function reportProblem(t: ReportText): string | null {
  if (!t.findings.trim() || !t.conclusion.trim()) return 'Un compte rendu validé contient les résultats et la conclusion.'
  if (`${t.technique}${t.findings}${t.conclusion}`.includes('___')) return 'Il reste des « ___ » : complétez ou effacez ces passages du modèle.'
  if (t.isCritical && !t.criticalNotice.trim()) return 'Résultat grave : écrivez qui a été prévenu et à quelle heure.'
  return null
}

/** Compte rendu validé dont l'examen a été noté « à refaire » ensuite : il ne compte plus. */
export function isCancelledReport(item: ImagingItemDetail, r: ImagingReport): boolean {
  return item.performances.some((p) => p.id === r.performance_id && p.status === 'REJECTED')
}

/** Compte rendu en vigueur : validé, dernière version, examen non refusé. */
export function currentReport(item: ImagingItemDetail): ImagingReport | undefined {
  return item.reports.find((r) => r.version === item.version && r.validated_at !== null && !isCancelledReport(item, r))
}
