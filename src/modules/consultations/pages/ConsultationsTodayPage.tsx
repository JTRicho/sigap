import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { consultationStatusLabel } from '../components/consultationStatus'
import { useTodayConsultations } from '../hooks/useConsultations'

/** Consultations du jour dans l'établissement. */
export function ConsultationsTodayPage() {
  const { user } = useAuth()
  const { data, isPending, isError, error } = useTodayConsultations(user?.facilityId ?? '')
  return (
    <ModulePage color="consultation" title="Consultations du jour" icon="stethoscope">
      <p className="mb-4 text-sm text-slate-700">
        Pour consulter un patient, appelez-le depuis la <Link to="/file-attente" className="underline">file d’attente</Link>.
      </p>
      {!user?.facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : data.length === 0 ? (
        <p className="text-slate-600">Aucune consultation aujourd’hui.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-slate-600">
            <tr><th className="py-1">Heure</th><th>Patient</th><th>Motif</th><th>Médecin</th><th>État</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.map((c) => (
              <tr key={c.id}>
                <td className="py-2">{formatDayTime(c.consultation_date)}</td>
                <td>
                  <Link to={`/consultations/${c.id}`} className="font-medium text-slate-900 underline">
                    {c.patient ? `${c.patient.last_name} ${c.patient.first_name}` : c.consultation_number}
                  </Link>
                </td>
                <td>{c.reason ?? '—'}</td>
                <td>{c.doctor?.display_name ?? '—'}</td>
                <td>{consultationStatusLabel(c.status)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ModulePage>
  )
}
