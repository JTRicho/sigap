import { Link } from 'react-router'
import { formatTime } from '@/modules/appointments/components/appointmentDisplay'
import { useMyConsultationsToday } from '../hooks/useConsultations'
import { consultationStatusLabel } from './consultationStatus'

/** Accueil du médecin : les patients qu'il a vus aujourd'hui, pour rouvrir vite un dossier. */
export function MyConsultationsToday({ facilityId, doctorId }: { facilityId: string; doctorId: string }) {
  const { data, isPending, isError, error } = useMyConsultationsToday(facilityId, doctorId)
  return (
    <section aria-labelledby="mes-consultations">
      <h3 id="mes-consultations" className="mb-2 font-semibold text-(--mod)">Mes consultations du jour{data && data.length > 0 ? ` (${data.length})` : ''}</h3>
      {isPending ? (
        <p className="text-sm text-slate-600">Chargement…</p>
      ) : isError && !data ? (
        <p role="alert" className="text-sm text-red-800">{error.message}</p>
      ) : data.length === 0 ? (
        <p className="text-sm text-slate-600">Aucune consultation pour l’instant. Appelez un patient depuis la <Link to="/file-attente" className="underline">file d’attente</Link>.</p>
      ) : (
        <div className="max-h-60 overflow-y-auto">
          <table aria-labelledby="mes-consultations" className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-600">
              <tr>{['Heure', 'Patient', 'Motif', 'État'].map((h) => <th key={h} className="py-1.5 pr-3 font-medium">{h}</th>)}<th className="py-1.5"><span className="sr-only">Ouvrir</span></th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((c) => {
                const name = c.patient ? `${c.patient.last_name} ${c.patient.first_name}` : c.consultation_number
                return (
                  <tr key={c.id}>
                    <td className="py-1.5 pr-3">{formatTime(c.consultation_date)}</td>
                    <td className="py-1.5 pr-3">
                      <Link to={`/patients/${c.patient_id}`} className="font-medium underline">{name}</Link>
                      {c.patient && <span className="block font-mono text-xs text-slate-600">{c.patient.patient_number}</span>}
                    </td>
                    <td className="py-1.5 pr-3">{c.reason ?? '—'}</td>
                    <td className="py-1.5 pr-3">{consultationStatusLabel(c.status)}</td>
                    <td className="py-1.5 text-right"><Link to={`/consultations/${c.id}`} aria-label={`Ouvrir la consultation de ${name}`} className="whitespace-nowrap text-(--mod) underline">Ouvrir la consultation</Link></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
