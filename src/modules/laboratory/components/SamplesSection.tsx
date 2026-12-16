import { useState } from 'react'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useRejectSample } from '../hooks/useLab'
import type { LabItemDetail, LabSample } from '../types'
import { SAMPLE_LABELS } from './labDisplay'
import { TextAreaField } from './TextAreaField'

function RejectForm({ sample, onDone }: { sample: LabSample; onDone: () => void }) {
  const reject = useRejectSample()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <form noValidate className="mt-2 space-y-2" onSubmit={(e) => {
      e.preventDefault()
      if (!reason.trim()) return setError('Indiquez pourquoi le prélèvement n’est pas conforme.')
      setError(null)
      reject.mutateAsync({ sampleId: sample.id, reason }).then(onDone, () => undefined)
    }}>
      <TextAreaField label={`Pourquoi le tube ${sample.sample_number} n’est-il pas conforme ?`} rows={2} maxLength={500} value={reason}
        placeholder="ex. hémolysé, quantité insuffisante, coagulé, mal identifié" disabled={reject.isPending}
        onChange={(e) => setReason(e.target.value)} />
      <p className="text-xs text-slate-600">Les examens de ce tube qui ne sont pas encore validés repassent « à prélever » ; leur saisie est effacée.</p>
      {(error ?? reject.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? reject.error?.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={reject.isPending}>{reject.isPending ? 'Envoi…' : 'Confirmer : non conforme'}</Button>
        {!reject.isPending && <Button variant="outline" onClick={onDone}>Garder le tube</Button>}
      </div>
    </form>
  )
}

/** Tubes prélevés (et refusés) ; refus d'un tube avec motif. */
export function SamplesSection({ samples, items, canReject }: { samples: LabSample[]; items: LabItemDetail[]; canReject: boolean }) {
  const [rejecting, setRejecting] = useState<string | null>(null)
  if (samples.length === 0) return null
  return (
    <section aria-labelledby="lab-samples">
      <h3 id="lab-samples" className="mb-1 font-semibold text-(--mod)">Tubes</h3>
      {samples.some((s) => s.status !== 'REJECTED') && (
        <p className="mb-1 text-xs text-slate-700">Écrivez sur chaque tube son numéro et le nom du patient.</p>
      )}
      <ul className="divide-y divide-slate-100 rounded-sm border border-slate-200 text-sm">
        {samples.map((s) => {
          const open = items.some((i) => i.sample_id === s.id && (i.status === 'COLLECTED' || i.status === 'ENTERED'))
          return (
            <li key={s.id} className="px-3 py-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono">{s.sample_number}</span>
                <span>{SAMPLE_LABELS[s.sample_type] ?? s.sample_type}</span>
                <span className="text-slate-600">prélevé le {formatDayTime(s.collected_at)}{s.collector_name ? ` par ${s.collector_name}` : ''}</span>
                {s.status === 'REJECTED' ? (
                  <span className="ml-auto rounded-sm bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-slate-700">Non conforme</span>
                ) : canReject && open && rejecting !== s.id ? (
                  <button type="button" onClick={() => setRejecting(s.id)} className="ml-auto text-xs text-(--mod) underline">
                    Non conforme<span className="sr-only"> {s.sample_number}</span>
                  </button>
                ) : null}
              </div>
              {s.status === 'REJECTED' && s.reject_reason && <p className="text-xs text-slate-600">Motif : {s.reject_reason}</p>}
              {rejecting === s.id && <RejectForm sample={s} onDone={() => setRejecting(null)} />}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
