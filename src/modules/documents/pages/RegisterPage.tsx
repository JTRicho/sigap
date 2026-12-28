import { useState } from 'react'
import { Link } from 'react-router'
import { formatFullDayTime, todayIso } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { KINDS, KIND_LABELS, STATUS_LABELS, documentPath } from '../components/documentDisplay'
import { useDocumentRegister } from '../hooks/useDocuments'

/** Registre des documents délivrés. Le nom du patient n'est montré qu'aux soignants. */
export function RegisterPage() {
  const today = todayIso()
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`)
  const [to, setTo] = useState(today)
  const [kind, setKind] = useState('')
  const valid = from !== '' && to !== '' && from <= to
  const { data, isPending, isError, error } = useDocumentRegister(from, to, valid)
  const rows = (data ?? []).filter((r) => !kind || r.kind === kind)
  const named = rows.some((r) => r.patient_name)
  const cancelled = rows.filter((r) => r.status === 'CANCELLED').length
  return (
    <ModulePage color="patients" title="Certificats et attestations" icon="folder">
      <div className="space-y-4">
        <div className="grid max-w-3xl gap-4 sm:grid-cols-3">
          <TextField label="Du" type="date" max={today} value={from} onChange={(e) => setFrom(e.target.value)} />
          <TextField label="Au" type="date" max={today} value={to} onChange={(e) => setTo(e.target.value)} />
          <SelectField label="Document" value={kind} placeholder="Tous" options={KINDS.map((k) => ({ value: k.kind, label: k.label }))} onChange={(e) => setKind(e.target.value)} />
        </div>
        {!valid ? <p role="alert" className="text-sm text-red-800">Choisissez une date de début, puis une date de fin qui la suit.</p>
          : isPending ? <p className="text-slate-600">Chargement…</p>
          : isError ? <p role="alert" className="text-red-800">{error.message}</p>
          : rows.length === 0 ? <p className="text-slate-700">Aucun document délivré pendant cette période.</p>
          : (
            <>
              <p role="status" className="text-sm text-slate-700">{rows.length} document{rows.length > 1 ? 's' : ''}{cancelled > 0 && `, dont ${cancelled} annulé${cancelled > 1 ? 's' : ''}`}.</p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-300 text-xs text-(--mod)">
                    <tr>{['Numéro', 'Délivré le', 'Document', ...(named ? ['Patient'] : []), 'Signataire', 'Site', 'Impressions', 'État'].map((h) => <th key={h} scope="col" className="py-2 pr-3 font-semibold">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r) => (
                      <tr key={r.id} className={r.status === 'CANCELLED' ? 'text-slate-500' : ''}>
                        <td className="whitespace-nowrap py-2 pr-3 font-mono">{r.can_open ? <Link to={documentPath(r.id)} className="text-(--mod) underline">{r.document_number}</Link> : r.document_number}</td>
                        <td className="py-2 pr-3">{formatFullDayTime(r.signed_at)}</td>
                        <td className="py-2 pr-3">{KIND_LABELS[r.kind]}</td>
                        {named && <td className="py-2 pr-3">{r.patient_name}</td>}
                        <td className="py-2 pr-3">{r.signer_name}</td>
                        <td className="py-2 pr-3">{r.facility_name}</td>
                        <td className="py-2 pr-3">{r.prints}</td>
                        <td className="py-2 pr-3">{STATUS_LABELS[r.status]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
      </div>
    </ModulePage>
  )
}
