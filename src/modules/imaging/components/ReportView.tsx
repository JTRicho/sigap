import { formatFullDayTime } from '@/core/format/dates'
import type { ImagingReport } from '../types'

/** Lecture d'un compte rendu validé. */
export function ReportView({ report, cancelled = false, replaced = false }: { report: ImagingReport; cancelled?: boolean; replaced?: boolean }) {
  return (
    <div className={`space-y-2 rounded-sm border p-3 text-sm ${cancelled || replaced ? 'border-slate-300 bg-slate-50 text-slate-700' : 'border-slate-300'}`}>
      {cancelled && <p className="font-bold text-red-800">ANNULÉ : l’examen a été noté « à refaire ». Ne tenez plus compte de ce compte rendu.</p>}
      {replaced && !cancelled && <p className="font-semibold text-amber-900">Remplacé par une version plus récente.</p>}
      {report.is_critical && (
        <p className={cancelled || replaced ? 'font-semibold' : 'rounded-sm bg-red-700 px-2 py-1 font-semibold text-white'}>Résultat grave. Appel au médecin : {report.critical_notice}</p>
      )}
      {report.correction_reason && <p className="text-amber-900"><strong>Version {report.version}, motif :</strong> {report.correction_reason}</p>}
      {report.technique && <div><h5 className="font-semibold">Technique</h5><p className="whitespace-pre-line">{report.technique}</p></div>}
      <div><h5 className="font-semibold">Résultats</h5><p className="whitespace-pre-line">{report.findings}</p></div>
      <div><h5 className="font-semibold">Conclusion</h5><p className="whitespace-pre-line font-medium">{report.conclusion}</p></div>
      {report.validated_at && (
        <p className="text-xs text-slate-600">Validé le {formatFullDayTime(report.validated_at)}{report.validated_by_name ? ` par ${report.validated_by_name}` : ''}</p>
      )}
    </div>
  )
}
