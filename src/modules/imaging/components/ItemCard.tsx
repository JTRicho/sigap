import { useCallback, useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useMarkNotDone, usePregnancyCheck, useRedoExam, useRestoreItem } from '../hooks/useImaging'
import type { ImagingItemDetail, ImagingPerformance } from '../types'
import { AttachFiles } from './AttachFiles'
import { FileList } from './FileList'
import { currentFiles } from './fileRules'
import { ITEM_STATUS_LABELS, examLabel } from './imagingDisplay'
import { PerformForm } from './PerformForm'
import { ReasonForm } from './ReasonForm'
import { ReportForm } from './ReportForm'
import { currentReport, isCancelledReport } from './reportRules'
import { ReportView } from './ReportView'

const PREGNANCY_LABELS: Record<string, string> = { NO: 'non', POSSIBLE: 'peut-être', YES: 'oui' }

function PerformanceLine({ p }: { p: ImagingPerformance }) {
  const facts = [
    p.images_count ? `${p.images_count} image${p.images_count > 1 ? 's' : ''}` : '',
    p.dose ? `dose ${p.dose}` : '',
    p.pregnancy ? `grossesse : ${PREGNANCY_LABELS[p.pregnancy]}${p.pregnancy_note ? ` (${p.pregnancy_note})` : ''}` : '',
    p.contrast_product ? `contraste : ${p.contrast_product}` : '',
  ].filter(Boolean)
  return (
    <div className="text-xs text-slate-700">
      <p>Réalisé le {formatFullDayTime(p.performed_at)}{p.performed_by_name ? ` par ${p.performed_by_name}` : ''}{facts.length > 0 ? ` · ${facts.join(' · ')}` : ''}</p>
      {p.note && <p className="text-sm text-slate-900"><strong>Remarque du manipulateur :</strong> {p.note}</p>}
      {p.status === 'REJECTED' && (
        <p className="font-semibold text-red-800">À refaire{p.rejected_at ? `, noté le ${formatFullDayTime(p.rejected_at)}` : ''} : {p.reject_reason}</p>
      )}
    </div>
  )
}

interface Props {
  item: ImagingItemDetail
  patientId: string
  facilityId: string
  patientLine: string
  clinicalInfo: string
  /** Payée, dispensée ou urgente. */
  payable: boolean
  waitingReason: string
  active: boolean
  /** Un compte rendu ou des images non enregistrés sont à l'écran (l'écran prévient avant de partir). */
  onDirty: (itemId: string, dirty: boolean) => void
}

type Panel = 'perform' | 'not-done' | 'redo' | null

/** Un examen de la demande : réalisation, compte rendu, et ce que chacun a le droit d'y faire. */
export function ItemCard({ item, patientId, facilityId, patientLine, clinicalInfo, payable, waitingReason, active, onDirty }: Props) {
  const canPerform = useCan('imaging.perform') && active
  const canReport = useCan('imaging.report') && active
  // Un panneau ouvert se ferme de lui-même quand l'examen change d'état (ici ou sur un autre poste).
  const [opened, setOpened] = useState<{ panel: Panel; status: string }>({ panel: null, status: '' })
  const panel = opened.status === item.status ? opened.panel : null
  const [reload, setReload] = useState(0)
  // Un texte non enregistré reste à l'écran même si l'examen change d'état sur un autre poste.
  const [dirty, setDirty] = useState(false)
  const [correcting, setCorrecting] = useState(false)
  const { id } = item
  // Fermer la correction : l'état « non enregistré » part avec elle.
  const closeCorrection = useCallback(() => { setCorrecting(false); setDirty(false) }, [])
  if (correcting && !dirty && item.status !== 'VALIDATED') setCorrecting(false)
  const reportDirty = useCallback((d: boolean) => { setDirty(d); onDirty(id, d) }, [id, onDirty])
  const redo = useRedoExam()
  const notDone = useMarkNotDone()
  const restore = useRestoreItem()
  const [pendingFiles, setPendingFiles] = useState(0)
  const filesPending = useCallback((n: number) => { setPendingFiles(n); onDirty(`${id}:files`, n > 0) }, [id, onDirty])
  const heading = `${patientLine} · ${examLabel(item.exam_name, item.side)}`
  const filesOf = (performanceId: string | null) => item.files.filter((f) => f.performance_id === performanceId)
  const ref = { itemId: item.id, expectedUpdatedAt: item.updated_at }
  const performance = item.performances.find((p) => p.id === item.performance_id)
  const rejected = item.performances.filter((p) => p.status === 'REJECTED')
  const report = currentReport(item)
  const draft = item.reports.find((r) => r.version === item.version && r.validated_at === null)
  const oldReports = item.reports.filter((r) => r.validated_at !== null && r.id !== report?.id)
  const cancelledReport = !report && oldReports.some((r) => isCancelledReport(item, r))
  // Après le début du compte rendu, seul le radiologue fait refaire l'examen.
  const canRedo = canPerform && (item.status === 'PERFORMED' || (canReport && (item.status === 'REPORTED' || item.status === 'VALIDATED')))
  const writing = !correcting && canReport && (item.status === 'PERFORMED' || item.status === 'REPORTED' || dirty)
  const showCorrection = correcting && canReport && (item.status === 'VALIDATED' || dirty)
  const beforeExam = item.status === 'PENDING' && canPerform
  const pregnancy = usePregnancyCheck(patientId, facilityId, beforeExam && item.exam.uses_radiation !== false)
  const lastRejected = rejected.at(-1)
  const open = (p: Panel) => { redo.reset(); notDone.reset(); restore.reset(); setOpened({ panel: p, status: item.status }) }
  const drop = () => setReload((n) => n + 1)
  const close = () => setOpened({ panel: null, status: '' })

  return (
    <li aria-label={examLabel(item.exam_name, item.side)} className="space-y-2 px-3 py-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <h4 className="font-medium text-slate-900">{examLabel(item.exam_name, item.side)}</h4>
        {item.uses_contrast && <span className="text-xs text-slate-700">avec produit de contraste</span>}
        {active && <span className="ml-auto text-slate-700">{ITEM_STATUS_LABELS[item.status]}</span>}
      </div>
      {item.status === 'PENDING' && active && item.preparation && <p className="text-xs text-slate-600">À dire au patient : {item.preparation}</p>}
      {item.not_done_reason && <p className="text-sm text-slate-800">Non réalisé : {item.not_done_reason}</p>}
      {performance && <PerformanceLine p={performance} />}
      {cancelledReport && (
        <p role="alert" className="text-sm font-semibold text-red-800">
          Le compte rendu précédent est ANNULÉ : {item.status === 'NOT_DONE' ? 'l’examen n’a pas pu être refait.' : item.status === 'PENDING' ? 'l’examen est à refaire.' : 'le nouveau compte rendu est en attente.'}
        </p>
      )}
      {item.status === 'PENDING' && active && lastRejected && (
        <p className="text-sm font-semibold text-red-800">À REFAIRE : {lastRejected.reject_reason}</p>
      )}
      {beforeExam && (
        <>
          {item.exam.uses_radiation !== false && (pregnancy.data?.known ? (
            <p role="alert" className="rounded-sm border border-red-300 bg-red-50 px-2 py-1 text-sm font-semibold text-red-950">
              Avant l’examen : une grossesse en cours est suivie à la clinique. Pas de rayons X sans l’accord d’un médecin.
            </p>
          ) : (pregnancy.data?.question || pregnancy.isError) && (
            <p className="rounded-sm border border-amber-300 bg-amber-50 px-2 py-1 text-sm text-amber-950">
              Avant l’examen : demandez à la patiente si elle est ou peut être enceinte.
            </p>
          ))}
          {item.uses_contrast && (
            <p className="rounded-sm border border-amber-300 bg-amber-50 px-2 py-1 text-sm text-amber-950">
              Avant le produit de contraste : grossesse, allergies, maladie des reins, diabète traité par metformine.
            </p>
          )}
          {item.exam.modality === 'MRI' && (
            <p className="rounded-sm border border-amber-300 bg-amber-50 px-2 py-1 text-sm text-amber-950">
              Avant l’IRM : pacemaker, implants et objets métalliques.
            </p>
          )}
        </>
      )}
      {report && !showCorrection && <ReportView report={report} />}

      {performance && <FileList files={filesOf(performance.id)} heading={heading} canWithdraw={canReport} />}
      {performance && canReport && (
        <AttachFiles key={performance.id} itemId={item.id} performanceId={performance.id} patientLine={patientLine}
          count={currentFiles(item).length} onPending={filesPending} />
      )}

      {writing && (
        <ReportForm key={`draft-${reload}`} item={item} current={draft} patientLine={patientLine} clinicalInfo={clinicalInfo} pendingFiles={pendingFiles}
          onDirty={reportDirty} onReload={drop} />
      )}
      {showCorrection && (
        <ReportForm key={`correct-${reload}`} item={item} current={report} correcting patientLine={patientLine} clinicalInfo={clinicalInfo} pendingFiles={pendingFiles}
          onDirty={reportDirty} onDone={closeCorrection} onReload={() => { closeCorrection(); drop() }} />
      )}
      {panel === 'perform' && item.status === 'PENDING' && canPerform && payable && (
        <PerformForm item={item} patientId={patientId} facilityId={facilityId} patientLine={patientLine} onCancel={close} />
      )}
      {panel === 'not-done' && item.status === 'PENDING' && canPerform && (
        <ReasonForm label="Pourquoi l’examen n’a pas été réalisé" missing="Indiquez pourquoi l’examen n’a pas été réalisé."
          submitLabel="Noter « non réalisé »" pending={notDone.isPending} error={notDone.error?.message} onCancel={close}
          onSubmit={(reason) => notDone.mutate({ ...ref, reason }, { onSuccess: close })}>
          <p className="text-sm text-slate-700">Le médecin verra ce motif. Si l’examen est déjà payé, un remboursement passe par le directeur financier.</p>
        </ReasonForm>
      )}
      {panel === 'redo' && canRedo && (
        <ReasonForm label="Pourquoi l’examen est à refaire" missing="Indiquez pourquoi l’examen est à refaire."
          submitLabel="Noter « à refaire »" pending={redo.isPending} error={redo.error?.message} onCancel={close}
          onSubmit={(reason) => redo.mutate({ ...ref, reason }, { onSuccess: () => { close(); closeCorrection(); drop() } })}>
          <p className="text-sm text-slate-800">
            {item.status === 'VALIDATED'
              ? <strong>Le compte rendu validé sera ANNULÉ. Prévenez le médecin qui l’a peut-être déjà lu.</strong>
              : item.status === 'REPORTED' ? <strong>Le brouillon du compte rendu sera effacé.</strong> : 'Le patient ne paie pas une deuxième fois.'}
            {pendingFiles > 0 && <strong> Les fichiers choisis ne seront pas joints.</strong>}
            {performance && currentFiles(item).length > 0 && ' Les images déjà jointes restent dans l’historique : si elles sont d’un autre patient, retirez-les.'}
            {dirty && <strong> Le texte pas encore enregistré sera perdu aussi.</strong>}
          </p>
        </ReasonForm>
      )}

      {panel === null && !showCorrection && (
        <div className="flex flex-wrap items-center gap-2">
          {item.status === 'PENDING' && canPerform && (payable ? (
            <Button variant="module" onClick={() => open('perform')}>Noter l’examen réalisé</Button>
          ) : (
            <span className="text-sm font-semibold text-amber-900">{waitingReason}</span>
          ))}
          {item.status === 'PENDING' && canPerform && <Button variant="outline" onClick={() => open('not-done')}>Examen non réalisé</Button>}
          {item.status === 'VALIDATED' && canReport && <Button variant="outline" onClick={() => setCorrecting(true)}>Corriger le compte rendu</Button>}
          {canRedo && <Button variant="outline" onClick={() => open('redo')}>Examen à refaire</Button>}
          {item.status === 'NOT_DONE' && canPerform && (
            <Button variant="outline" disabled={restore.isPending} onClick={() => restore.mutate(ref)}>
              {restore.isPending ? 'Enregistrement…' : 'Remettre à réaliser'}
            </Button>
          )}
          {restore.error && <span role="alert" className="text-sm text-red-800">{restore.error.message}</span>}
        </div>
      )}

      {(rejected.length > 0 || oldReports.length > 0) && (
        <details className="text-sm">
          <summary className="cursor-pointer text-(--mod) underline">Historique de cet examen</summary>
          <div className="mt-2 space-y-2">
            {rejected.map((p) => (
              <div key={p.id} className="space-y-1">
                <PerformanceLine p={p} />
                <FileList files={filesOf(p.id)} heading={heading} warning="Examen noté « à refaire » : ne tenez plus compte de ces images." canWithdraw={canReport} />
              </div>
            ))}
            {[...oldReports].reverse().map((r) => <ReportView key={r.id} report={r} cancelled={isCancelledReport(item, r)} replaced />)}
          </div>
        </details>
      )}
    </li>
  )
}
