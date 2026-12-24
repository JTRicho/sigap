import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { DEMO_FACILITY_NAME } from '@/core/config/app'
import { formatDate, formatFullDayTime, formatTimestampDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { safeReturn } from '@/modules/laboratory/components/labPaths'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { reportedFiles } from '../components/fileRules'
import { examLabel } from '../components/imagingDisplay'
import { imagingOrderPath } from '../components/imagingPaths'
import { currentReport } from '../components/reportRules'
import { isRetracted, itemsToRead } from '../components/seenRules'
import { useImagingOrder } from '../hooks/useImaging'
import type { ImagingItemDetail } from '../types'

const BOX = 'border-2 border-slate-800 px-2 py-1 font-semibold'

function ItemReport({ item }: { item: ImagingItemDetail }) {
  const report = currentReport(item)
  const previous = item.reports.findLast((r) => r.validated_at !== null && r.version < item.version)
  const performance = item.performances.find((p) => p.id === item.performance_id)
  const files = reportedFiles(item).length
  return (
    <section className="space-y-1.5">
      <h3 className="break-after-avoid border-b border-slate-400 font-semibold">{examLabel(item.exam_name, item.side)}</h3>
      {isRetracted(item) && <p className={BOX}>Un compte rendu précédent de cet examen{previous?.validated_at ? `, du ${formatTimestampDate(previous.validated_at)},` : ''} est ANNULÉ : si vous l’avez reçu, n’en tenez plus compte.</p>}
      {item.status === 'NOT_DONE' ? (
        <p>Non réalisé{item.not_done_reason ? ` : ${item.not_done_reason}` : ''}.</p>
      ) : !report ? (
        <p className="italic">Compte rendu pas encore validé.</p>
      ) : (
        <>
          {performance && (
            <p className="text-xs text-slate-700">
              Réalisé le {formatFullDayTime(performance.performed_at)}
              {performance.contrast_product ? `, avec produit de contraste : ${performance.contrast_product}` : ''}
              {performance.dose ? `, dose : ${performance.dose}` : ''}
            </p>
          )}
          {report.version > 1 && <p className={BOX}>Version {report.version} : elle annule et remplace le compte rendu précédent{previous?.validated_at ? ` du ${formatFullDayTime(previous.validated_at)}` : ''}.</p>}
          {report.is_critical && <p className={BOX}>Résultat important : à montrer à un médecin sans attendre.</p>}
          {report.technique && <div><h4 className="font-semibold">Technique</h4><p className="whitespace-pre-line">{report.technique}</p></div>}
          <div><h4 className="font-semibold">Résultats</h4><p className="whitespace-pre-line">{report.findings}</p></div>
          <div className="break-inside-avoid"><h4 className="font-semibold">Conclusion</h4><p className="whitespace-pre-line font-medium">{report.conclusion}</p></div>
          {files > 0 && <p className="text-xs text-slate-700">{files === 1 ? '1 image ou document joint' : `${files} images ou documents joints`} au dossier du patient dans SIGAP.</p>}
          <p className="text-xs text-slate-700">
            Validé le {report.validated_at ? formatFullDayTime(report.validated_at) : ''}{report.validated_by_name ? ` par ${report.validated_by_name}` : ''}
          </p>
        </>
      )}
    </section>
  )
}

/** Compte rendu imprimable : seulement ce que le radiologue a validé et qui est encore en vigueur. */
export function ImagingReportPage() {
  const { orderId = '' } = useParams()
  const [search] = useSearchParams()
  const { user } = useAuth()
  const { data: order, isPending, isError, isFetching, error, refetch, dataUpdatedAt } = useImagingOrder(orderId)
  // Avant d'imprimer, on relit la demande ; l'impression part une fois cette relecture affichée.
  const [wanted, setWanted] = useState(0)
  const printed = useRef(0)
  const patientQuery = usePatient(order?.patient_id ?? '')
  const patient = patientQuery.data?.patient
  const patientFetching = patientQuery.isFetching
  const items = order?.items ?? []
  const nothing = order?.status === 'CANCELLED' || itemsToRead(items).length === 0
  const pending = items.filter((i) => i.status !== 'VALIDATED' && i.status !== 'NOT_DONE').length
  const backTo = safeReturn(search.get('retour'), imagingOrderPath(orderId))
  // Pas d'impression d'une copie qui n'a pas pu être relue : elle est peut-être annulée.
  const ready = order != null && !nothing && patient !== undefined && !isError && !patientQuery.isError

  useEffect(() => {
    if (!ready || isFetching || patientFetching || wanted === 0 || printed.current === wanted || dataUpdatedAt < wanted) return
    printed.current = wanted
    window.print()
  }, [ready, isFetching, patientFetching, wanted, dataUpdatedAt])

  async function onPrint() {
    const [fresh, freshPatient] = await Promise.all([refetch(), patientQuery.refetch()])
    // Rien à imprimer après la relecture : ne pas laisser une impression en attente.
    if (!fresh.isSuccess || !freshPatient.isSuccess || !fresh.data) return
    if (fresh.data.status === 'CANCELLED' || itemsToRead(fresh.data.items).length === 0) return
    setWanted(fresh.dataUpdatedAt)
  }

  return (
    <ModulePage color="imaging" title="Compte rendu de radiologie" icon="scan"
      actions={ready ? <Button variant="ghost" disabled={isFetching || patientFetching} onClick={() => void onPrint()}>Imprimer</Button> : undefined}
      footer={<Link to={backTo} className="text-sm font-medium text-(--mod) underline">Retour à la demande</Link>}>
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <div role="alert" className="space-y-2 text-red-800">
          <p>Impossible de relire le compte rendu : {error.message}</p>
          <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>Réessayer</Button>
        </div>
      ) : !order ? (
        <p className="text-slate-700">Cette demande de radiologie est introuvable.</p>
      ) : nothing ? (
        <p className="text-slate-700">Aucun compte rendu validé pour l’instant : rien à imprimer.</p>
      ) : patientQuery.isError ? (
        <p role="alert" className="text-red-800">Le dossier du patient est illisible : impression impossible. {patientQuery.error.message}</p>
      ) : !patient ? (
        <p className="text-slate-600">Chargement du patient…</p>
      ) : (
        <article className="sigap-print mx-auto max-w-2xl text-sm text-slate-900">
          {/* En-tête de tableau : répété en haut de chaque feuille imprimée. */}
          <table role="presentation" className="w-full">
            <thead><tr><td className="pb-2 text-xs text-slate-700">{patientFullName(patient)} · {patient.patient_number} · {order.order_number}</td></tr></thead>
            <tbody><tr><td className="space-y-4">
              <header className="flex flex-wrap justify-between gap-2 border-b-2 border-slate-800 pb-2">
                <div>
                  <p className="text-base font-semibold">{order.facility?.name ?? user?.facilityName ?? DEMO_FACILITY_NAME}</p>
                  {order.facility?.address && <p className="text-xs text-slate-700">{order.facility.address}</p>}
                  {order.facility?.phone && <p className="text-xs text-slate-700">Tél. {order.facility.phone}</p>}
                  <p className="text-slate-700">Radiologie</p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-semibold">Compte rendu de radiologie</p>
                  <p className="font-mono">{order.order_number}</p>
                  {order.priority === 'URGENT' && <p className="font-semibold">URGENT</p>}
                </div>
              </header>
              {pending > 0 && (
                <p className={BOX}>COMPTE RENDU PARTIEL : {pending} examen{pending > 1 ? 's' : ''} en attente.</p>
              )}
              <dl className="grid grid-cols-[10rem_1fr] gap-y-0.5">
                <dt className="text-slate-600">Patient</dt>
                <dd className="font-semibold">{patientFullName(patient)} ({patient.patient_number})</dd>
                <dt className="text-slate-600">Sexe, âge</dt>
                <dd>{patientSexAge(patient)}{patient.birth_date ? `, né(e) le ${formatDate(patient.birth_date)}${patient.birth_date_is_estimated ? ' (estimé)' : ''}` : ''}</dd>
                <dt className="text-slate-600">Prescripteur</dt><dd>{order.prescriber_name ?? '—'}</dd>
                <dt className="text-slate-600">Demandé le</dt><dd>{formatFullDayTime(order.requested_at)}</dd>
                <dt className="text-slate-600">Motif</dt><dd className="whitespace-pre-line">{order.clinical_info}</dd>
              </dl>
              {items.map((i) => <ItemReport key={i.id} item={i} />)}
              {items.some((i) => i.status === 'VALIDATED') && (
                <p className="break-inside-avoid pt-2 pb-16 text-right">Signature et cachet du radiologue</p>
              )}
              <footer className="border-t border-slate-400 pt-2 text-xs text-slate-700">
                État du dossier au {formatFullDayTime(new Date(dataUpdatedAt).toISOString())}{user?.displayName ? `, imprimé par ${user.displayName}` : ''}.
              </footer>
            </td></tr></tbody>
          </table>
        </article>
      )}
    </ModulePage>
  )
}
