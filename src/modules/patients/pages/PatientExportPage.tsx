import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { patientFullName } from '../components/patientDisplay'
import { missingGroups } from '../components/timelineDisplay'
import { EXPORT_FORMAT_LABELS, EXPORT_REASON_LABELS, type ExportFormat, type ExportReason } from '../export/exportTypes'
import { useExportRecord, useExports } from '../hooks/useExport'
import { usePatient } from '../hooks/usePatients'

const FORMATS: { value: ExportFormat; label: string; help: string }[] = [
  { value: 'PDF', label: 'PDF', help: 'Pour lire ou imprimer : à remettre au patient ou à un confrère.' },
  { value: 'FHIR', label: 'Fichier d’échange', help: 'Pour un autre logiciel médical, qui pourra importer le dossier (norme internationale HL7 FHIR).' },
]
const REASONS = Object.entries(EXPORT_REASON_LABELS).map(([value, label]) => ({ value, label }))

function PastExports({ patientId }: { patientId: string }) {
  const { data, isPending, isError, error } = useExports(patientId)
  return (
    <section aria-labelledby="past-exports" className="rounded-sm border border-slate-200 p-4 text-sm">
      <h3 id="past-exports" className="text-base font-semibold text-slate-800">Exports déjà faits</h3>
      {isPending ? <p className="mt-2 text-slate-600">Chargement…</p>
        : isError ? <p role="alert" className="mt-2 text-red-800">{error.message}</p>
          : data.length === 0 ? <p className="mt-2 text-slate-600">Aucun export de ce dossier.</p> : (
            <ul className="mt-2 space-y-1">
              {data.map((e) => (
                <li key={e.id}>
                  {formatFullDayTime(e.exported_at)} · {EXPORT_FORMAT_LABELS[e.format]} · {e.author?.display_name} · {EXPORT_REASON_LABELS[e.reason]}
                  {e.recipient && ` · pour ${e.recipient}`}
                </li>
              ))}
            </ul>
          )}
    </section>
  )
}

/** Export du dossier médical : format, motif, destinataire, puis le fichier. */
export function PatientExportPage() {
  const { patientId = '' } = useParams()
  // Un autre patient : tout repart de zéro, y compris « Fichier prêt ».
  return <ExportForm key={patientId} patientId={patientId} />
}

function ExportForm({ patientId }: { patientId: string }) {
  const { user } = useAuth()
  const { data, isPending, isError, error } = usePatient(patientId)
  const [format, setFormat] = useState<ExportFormat>('PDF')
  const [reason, setReason] = useState<ExportReason | ''>('')
  const [recipient, setRecipient] = useState('')
  const exportRecord = useExportRecord(patientId)
  const patient = data?.patient
  const hidden = missingGroups((code) => user?.permissions.includes(code) ?? false)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (reason) exportRecord.mutate({ format, reason, recipient })
  }

  return (
    <ModulePage color="patients" title="Exporter le dossier" icon="folder">
      {isPending ? <p className="text-slate-600">Chargement…</p>
        : isError ? <p role="alert" className="text-red-800">{error.message}</p>
          : !patient ? <p className="text-slate-700">Ce patient est introuvable.</p> : (
            <div className="max-w-3xl space-y-5">
              <div>
                <h2 className="text-2xl font-light text-(--mod)">{patientFullName(patient)}</h2>
                <p className="text-sm text-slate-700">
                  <span className="font-mono">{patient.patient_number}</span> ·{' '}
                  <Link to={`/patients/${patient.id}`} className="text-(--mod) underline">Retour au dossier</Link>
                </p>
              </div>
              <form onSubmit={submit} className="space-y-4">
                <fieldset disabled={exportRecord.isPending} className="space-y-4">
                  <div role="radiogroup" aria-label="Format" className="grid gap-3 sm:grid-cols-2">
                    {FORMATS.map((f) => (
                      <label key={f.value} className={`flex cursor-pointer gap-3 rounded-sm border p-3 text-sm ${format === f.value ? 'border-(--mod) bg-[color-mix(in_oklab,var(--mod)_6%,white)]' : 'border-slate-300'}`}>
                        <input type="radio" name="format" value={f.value} checked={format === f.value} onChange={() => setFormat(f.value)} className="mt-0.5 accent-(--mod)" />
                        <span><span className="block font-semibold text-slate-900">{f.label}</span><span className="text-slate-700">{f.help}</span></span>
                      </label>
                    ))}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SelectField label="Motif" required placeholder="— choisir —" options={REASONS} value={reason} onChange={(e) => setReason(e.target.value as ExportReason | '')} />
                    <TextField label={reason === 'PATIENT_REQUEST' ? 'Destinataire (facultatif)' : 'Destinataire'} required={reason !== 'PATIENT_REQUEST'} maxLength={200}
                      value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="ex. Dr Sossa, CNHU de Cotonou" />
                  </div>
                  <div className="space-y-1 text-sm text-slate-700">
                    <p>Tout ce que vous pouvez lire du dossier est repris, y compris les résultats sensibles. Vérifiez que le patient est d’accord et que le destinataire est le bon : l’export est enregistré à votre nom.</p>
                    <p>Seuls les documents signés ou validés y sont. Les images de radiologie n’y sont pas : seulement leurs comptes rendus.</p>
                    {hidden.length > 0 && <p className="text-amber-900">Votre profil ne permet pas de lire : {hidden.join(', ')}. Le fichier le dira.</p>}
                  </div>
                  <Button type="submit" variant="module">{exportRecord.isPending ? 'Préparation du fichier…' : 'Exporter'}</Button>
                </fieldset>
              </form>
              {exportRecord.isError && <p role="alert" className="text-sm text-red-800">{exportRecord.error.message}</p>}
              {exportRecord.isSuccess && <p role="status" className="text-sm text-(--mod)">Fichier prêt : {exportRecord.data}, dans vos téléchargements.</p>}
              <PastExports patientId={patient.id} />
            </div>
          )}
    </ModulePage>
  )
}
