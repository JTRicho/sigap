import { useState } from 'react'
import { formatTimestampDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { usePastPrescriptions } from '../hooks/useConsultations'
import type { PastPrescription } from '../types'
import { medicationName, posology } from './consultationForm'

const SHOWN = 3

/** Ordonnances signées du patient, à renouveler en un clic dans la consultation en cours. */
export function PastPrescriptions({ patientId, onRenew }: { patientId: string; onRenew: (p: PastPrescription) => void }) {
  const { data, isPending, error } = usePastPrescriptions(patientId)
  const [all, setAll] = useState(false)
  if (error) return <p role="alert" className="text-sm text-red-800">Ordonnances précédentes : {error.message}</p>
  if (isPending) return <p className="text-sm text-slate-600">Chargement des ordonnances précédentes…</p>
  if (data.length === 0) return <p className="text-sm text-slate-600">Aucune ordonnance précédente.</p>
  return (
    <section aria-label="Ordonnances précédentes" className="space-y-2">
      <h4 className="text-sm font-semibold text-slate-800">Ordonnances précédentes ({data.length === 50 ? 'les 50 dernières' : data.length})</h4>
      <ul className="space-y-2">
        {(all ? data : data.slice(0, SHOWN)).map((p) => {
          const date = p.prescription_date ? formatTimestampDate(p.prescription_date) : ''
          return (
            <li key={p.id} className="flex flex-wrap items-start justify-between gap-2 rounded-sm bg-slate-50 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1 basis-60">
                <p className="text-slate-700">{date}, {p.prescriberName ?? 'médecin inconnu'} <span className="font-mono text-xs">{p.prescription_number}</span></p>
                <ul className="list-disc pl-5 text-slate-900">
                  {p.items.map((i) => (
                    <li key={i.id}>{i.medication ? medicationName(i.medication) : i.free_text}{posology(i) && ` : ${posology(i)}`}</li>
                  ))}
                </ul>
              </div>
              <Button variant="outline" aria-label={`Renouveler l’ordonnance du ${date}`} onClick={() => onRenew(p)}>Renouveler</Button>
            </li>
          )
        })}
      </ul>
      {data.length > SHOWN && (
        <button type="button" className="text-sm text-(--mod) underline" onClick={() => setAll(!all)}>
          {all ? 'Montrer seulement les dernières' : `Voir les ${data.length} ordonnances`}
        </button>
      )}
    </section>
  )
}
