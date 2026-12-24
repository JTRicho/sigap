import { useState } from 'react'
import { formatFullDayTime } from '@/core/format/dates'
import { useWithdrawFile } from '../hooks/useImaging'
import type { ImagingFile } from '../types'
import { formatFileSize } from './fileRules'
import { FileViewer } from './FileViewer'
import { ReasonForm } from './ReasonForm'

interface Props {
  files: ImagingFile[]
  heading: string
  warning?: string
  /** Le radiologue peut retirer un fichier joint par erreur. */
  canWithdraw?: boolean
  /** Nombre de lignes montrées ; les suivantes s'ouvrent dans la fenêtre des images. */
  limit?: number
}

/** Fichiers joints à un examen : ouvrir, retirer ; un fichier retiré garde sa ligne et son motif. */
export function FileList({ files, heading, warning, canWithdraw = false, limit = Infinity }: Props) {
  const withdraw = useWithdrawFile()
  const [openId, setOpenId] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const active = files.filter((f) => f.status === 'ACTIVE')
  const withdrawn = files.filter((f) => f.status === 'WITHDRAWN')
  if (files.length === 0) return null
  return (
    <div className="space-y-1 text-sm">
      {active.length > 0 && (
        <ul aria-label="Images et documents joints" className="space-y-1">
          {active.slice(0, limit).map((f) => (
            <li key={f.id} className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-3">
                <button type="button" onClick={() => setOpenId(f.id)} className="min-h-6 text-left break-all text-(--mod) underline"
                  aria-label={`Voir ${f.file_name}`}>
                  {f.mime_type === 'application/pdf' ? 'PDF' : 'Image'} : {f.file_name}
                </button>
                <span className="text-xs text-slate-600">{formatFileSize(f.size_bytes)}, ajouté le {formatFullDayTime(f.added_at)}</span>
                {canWithdraw && removingId !== f.id && (
                  <button type="button" aria-label={`Retirer ${f.file_name}`} className="min-h-6 text-xs text-slate-700 underline"
                    onClick={() => { withdraw.reset(); setRemovingId(f.id) }}>Retirer</button>
                )}
              </div>
              {canWithdraw && removingId === f.id && (
                <ReasonForm label="Pourquoi ce fichier est retiré" missing="Indiquez pourquoi le fichier est retiré." submitLabel="Retirer le fichier"
                  pending={withdraw.isPending} error={withdraw.error?.message} onCancel={() => setRemovingId(null)}
                  onSubmit={(reason) => withdraw.mutate({ fileId: f.id, reason }, { onSuccess: () => setRemovingId(null) })}>
                  <p className="text-sm text-slate-800">Plus personne ne pourra ouvrir « {f.file_name} ». Le motif reste visible.</p>
                </ReasonForm>
              )}
            </li>
          ))}
          {active.length > limit && (
            <li>
              <button type="button" className="min-h-6 text-(--mod) underline" onClick={() => setOpenId(active[limit].id)}>
                {active.length - limit === 1 ? 'Voir le fichier suivant' : `Voir les ${active.length - limit} fichiers suivants`}
              </button>
            </li>
          )}
        </ul>
      )}
      {withdrawn.map((f) => (
        <p key={f.id} className="text-red-800">
          {/* Le nom peut être celui d'un autre patient : pour le radiologue seulement. */}
          Fichier retiré{f.withdrawn_at ? ` le ${formatFullDayTime(f.withdrawn_at)}` : ''}{canWithdraw ? ` (${f.file_name})` : ''} : {f.withdraw_reason}
        </p>
      ))}
      {openId !== null && <FileViewer files={active} startId={openId} heading={heading} warning={warning} onClose={() => setOpenId(null)} />}
    </div>
  )
}
