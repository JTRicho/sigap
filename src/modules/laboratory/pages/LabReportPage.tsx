import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { DEMO_FACILITY_NAME } from '@/core/config/app'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { SAMPLE_LABELS } from '../components/labDisplay'
import { labOrderPath, safeReturn } from '../components/labPaths'
import { FLAG_LABELS, formatBounds, formatNumber, isCritical } from '../components/labResults'
import { useOrderDetail } from '../hooks/useLab'
import type { LabItemDetail, LabResultFlag } from '../types'

function ItemReport({ item }: { item: LabItemDetail }) {
  const params = new Map(item.parameters.map((p) => [p.id, p]))
  const rows = item.results.filter((r) => r.version === item.version)
    .sort((a, b) => (params.get(a.parameter_id)?.display_order ?? 0) - (params.get(b.parameter_id)?.display_order ?? 0))
  const note = item.notes.find((n) => n.version === item.version)
  return (
    <section className="break-inside-avoid space-y-1">
      <h3 className="border-b border-slate-400 font-semibold">{item.test.name}</h3>
      {item.status === 'NOT_DONE' ? (
        <p>Non réalisé{item.not_done_reason ? ` : ${item.not_done_reason}` : ''}.</p>
      ) : item.status !== 'VALIDATED' ? (
        <p className="italic">Résultat en cours, non encore validé.</p>
      ) : (
        <>
          <table className="w-full text-left">
            <thead className="text-xs text-slate-600">
              <tr>
                <th className="w-2/5 py-0.5 pr-2 font-medium">Paramètre</th>
                <th className="py-0.5 pr-2 font-medium">Résultat</th>
                <th className="py-0.5 pr-2 font-medium">Valeurs de référence</th>
                <th className="py-0.5 font-medium"><span className="sr-only">Signalement</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const flagged = r.flag && r.flag !== 'NORMAL'
                return (
                  <tr key={r.id}>
                    <td className="py-0.5 pr-2">{params.get(r.parameter_id)?.name ?? ''}</td>
                    <td className={`py-0.5 pr-2 ${flagged ? 'font-bold' : ''}`}>
                      {r.value_numeric !== null ? formatNumber(r.value_numeric) : r.value_text}{r.unit ? ` ${r.unit}` : ''}
                    </td>
                    <td className="py-0.5 pr-2">{r.reference_text ?? formatBounds(r.reference_low, r.reference_high)}</td>
                    <td className={`py-0.5 ${isCritical(r.flag) ? 'font-bold uppercase' : ''}`}>
                      {flagged ? FLAG_LABELS[r.flag as LabResultFlag] : ''}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {note && <p><span className="font-semibold">Commentaire :</span> {note.comment}</p>}
          <p className="text-xs text-slate-700">
            Validé le {item.validated_at ? formatDayTime(item.validated_at) : ''}{item.validated_by_name ? ` par ${item.validated_by_name}` : ''}
            {item.version > 1 ? ` — résultat corrigé (version ${item.version})${item.correction_reason ? ` : ${item.correction_reason}` : ''}` : ''}
          </p>
        </>
      )}
    </section>
  )
}

/** Compte rendu d'examens imprimable : seulement les résultats validés. */
export function LabReportPage() {
  const { orderId = '' } = useParams()
  const [search] = useSearchParams()
  const { user } = useAuth()
  const [printedAt] = useState(() => new Date().toISOString())
  const { data, isPending, isError, error } = useOrderDetail(orderId)
  const patient = usePatient(data?.order.patient_id ?? '').data?.patient
  const backTo = safeReturn(search.get('retour'), labOrderPath(orderId))
  const order = data?.order
  const firstCollected = data?.samples.filter((s) => s.status !== 'REJECTED').map((s) => s.collected_at).sort()[0]
  const samples = [...new Set((data?.samples ?? []).filter((s) => s.status !== 'REJECTED').map((s) => SAMPLE_LABELS[s.sample_type] ?? s.sample_type))]
  const anyValidated = data?.items.some((i) => i.status === 'VALIDATED') ?? false

  return (
    <ModulePage
      color="lab"
      title="Compte rendu d’examens"
      icon="flask"
      actions={anyValidated ? <Button variant="ghost" onClick={() => window.print()}>Imprimer</Button> : undefined}
      footer={<Link to={backTo} className="text-sm font-medium text-(--mod) underline">Retour à la demande</Link>}
    >
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !data || !order ? (
        <p className="text-slate-700">Cette demande d’examens est introuvable.</p>
      ) : !anyValidated ? (
        <p className="text-slate-700">Aucun résultat validé pour l’instant : rien à imprimer.</p>
      ) : (
        <article className="sigap-print mx-auto max-w-2xl space-y-4 text-sm text-slate-900">
          <header className="flex flex-wrap justify-between gap-2 border-b-2 border-slate-800 pb-2">
            <div>
              <p className="text-base font-semibold">{user?.facilityName ?? DEMO_FACILITY_NAME}</p>
              <p className="text-slate-700">Laboratoire</p>
            </div>
            <div className="text-right">
              <p className="text-lg font-semibold">Compte rendu d’examens</p>
              <p className="font-mono">{order.order_number}</p>
              {order.priority === 'URGENT' && <p className="font-semibold">URGENT</p>}
            </div>
          </header>
          <dl className="grid grid-cols-[10rem_1fr] gap-y-0.5">
            <dt className="text-slate-600">Patient</dt>
            <dd className="font-semibold">{patient ? `${patientFullName(patient)} (${patient.patient_number})` : '…'}</dd>
            {patient && (
              <>
                <dt className="text-slate-600">Sexe, âge</dt>
                <dd>{patientSexAge(patient)}{patient.birth_date ? `, né(e) le ${formatDate(patient.birth_date)}${patient.birth_date_is_estimated ? ' (estimé)' : ''}` : ''}</dd>
              </>
            )}
            <dt className="text-slate-600">Prescripteur</dt><dd>{data.prescriber_name ?? '—'}</dd>
            <dt className="text-slate-600">Demandé le</dt><dd>{formatDayTime(order.requested_at)}</dd>
            {firstCollected && (<><dt className="text-slate-600">Prélevé le</dt><dd>{formatDayTime(firstCollected)} ({samples.join(', ')})</dd></>)}
            {order.clinical_info && (<><dt className="text-slate-600">Renseignements</dt><dd className="whitespace-pre-line">{order.clinical_info}</dd></>)}
          </dl>
          {data.items.map((i) => <ItemReport key={i.id} item={i} />)}
          <footer className="border-t border-slate-400 pt-2 text-xs text-slate-700">
            Imprimé le {formatDayTime(printedAt)}{user?.displayName ? ` par ${user.displayName}` : ''}.
            Les valeurs de référence sont celles du jour de la saisie.
          </footer>
        </article>
      )}
    </ModulePage>
  )
}
