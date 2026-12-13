import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { VitalsTable } from '../components/VitalsTable'
import { useTodayVitals } from '../hooks/useVitals'
import type { TodayVitals } from '../services/vitalsService'
import { ageInYears } from '@/core/format/dates'

/** Constantes prises aujourd'hui dans l'établissement. */
export function VitalsTodayPage() {
  const { user } = useAuth()
  const { data, isPending, isError, error } = useTodayVitals(user?.facilityId ?? '')

  return (
    <ModulePage color="vitals" title="Constantes du jour" icon="pulse">
      <p className="mb-4 text-sm text-slate-600">
        Pour saisir les constantes d’un patient, appelez-le depuis la{' '}
        <Link to="/file-attente" className="font-medium text-(--mod) underline">file d’attente</Link>, ou ouvrez sa fiche.
      </p>
      {!user?.facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : data.length === 0 ? (
        <p className="text-slate-700">Aucune constante prise aujourd’hui.</p>
      ) : (
        <VitalsTable
          rows={data}
          caption="Constantes prises aujourd’hui"
          isAdult={(row) => {
            const p = (row as TodayVitals).patient
            return p ? ageInYears(p.birth_date) >= 15 : false
          }}
          leading={{
            header: 'Patient',
            render: (row) => {
              const p = (row as TodayVitals).patient
              return p ? (
                <Link to={`/patients/${row.patient_id}`} className="font-medium text-slate-900 hover:underline">
                  {p.last_name} {p.first_name}
                </Link>
              ) : '—'
            },
          }}
        />
      )}
    </ModulePage>
  )
}
