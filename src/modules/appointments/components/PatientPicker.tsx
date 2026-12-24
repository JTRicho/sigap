import { useState } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { TextField } from '@/core/ui/TextField'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { useDebounced, usePatientList } from '@/modules/patients/hooks/usePatients'

/** Choix du patient quand on part de l'agenda. */
export function PatientPicker({ onPick }: { onPick: (patientId: string) => void }) {
  const canCreate = useCan('patient.create')
  const [search, setSearch] = useState('')
  const query = useDebounced(search.trim())
  const searching = query.length >= 2
  const { data, isPending, isError, error } = usePatientList(query)
  const found = searching ? (data ?? []).filter((p) => p.status !== 'DECEASED').slice(0, 8) : []
  return (
    <div className="max-w-2xl space-y-3">
      <TextField label="Pour quel patient ?" type="search" autoFocus autoComplete="off" value={search}
        placeholder="Nom, téléphone ou n° de dossier" onChange={(e) => setSearch(e.target.value)} />
      {!searching ? (
        <p className="text-sm text-slate-600">Tapez au moins deux lettres.</p>
      ) : isPending ? (
        <p className="text-sm text-slate-600">Recherche…</p>
      ) : isError ? (
        <p role="alert" className="text-sm text-red-800">{error.message}</p>
      ) : found.length === 0 ? (
        <p className="text-sm text-slate-700">Aucun patient trouvé.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-sm border border-slate-200">
          {found.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p.id)} className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-(--mod)">
                <span className="font-medium text-slate-900">{patientFullName(p)}</span>
                <span className="block text-slate-600"><span className="font-mono">{p.patient_number}</span> · {patientSexAge(p)}{p.phone ? ` · ${p.phone}` : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {canCreate && (
        <p className="text-sm text-slate-700">Nouveau patient ? <Link to="/patients/nouveau" className="text-(--mod) underline">Créez d’abord son dossier</Link>, puis donnez le rendez-vous depuis sa fiche.</p>
      )}
    </div>
  )
}
