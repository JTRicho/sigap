import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { ageInYears, formatDate, formatDayTime } from '@/core/format/dates'
import { usePatientMaternity } from '../hooks/useMaternity'
import { MODE_LABELS } from './maternityDisplay'
import { DeliveryBadge, HighRiskBadge, PregnancyBadge } from './Parts'

/** Encadré « Maternité » de la fiche patient : grossesses, accouchements, naissance ici. */
export function PatientMaternityCard({ patientId, gender, birthDate, deceased }: {
  patientId: string
  gender: string
  birthDate: string
  deceased: boolean
}) {
  const canView = useCan('maternity.view')
  const canFollow = useCan('maternity.follow_pregnancy')
  const canDeliver = useCan('maternity.record_delivery')
  const { data, isPending, isError, error } = usePatientMaternity(patientId, canView)
  if (!canView) return null
  // Un homme n'a d'encadré que s'il est né ici.
  if (gender !== 'F' && (isPending || isError || !data.birth)) return null
  const ongoing = data?.pregnancies.find((p) => p.status === 'ONGOING')
  const open = data?.deliveries.find((d) => d.status === 'IN_LABOR' || d.status === 'DELIVERED')
  // Pas de suivi de grossesse proposé pour une enfant (nouveau-née comprise).
  const female = gender === 'F' && !deceased && ageInYears(birthDate) >= 10
  return (
    <section aria-labelledby="maternity-title" className="rounded-sm border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 id="maternity-title" className="text-base font-semibold text-slate-800">Maternité</h3>
        {data && female && canFollow && !ongoing && !open && (
          <Link to={`/maternite/grossesses/nouvelle?patient=${patientId}`} className="ml-auto text-sm text-(--mod) underline">
            Ouvrir un suivi de grossesse
          </Link>
        )}
        {data && female && canDeliver && !open && (
          <Link to={`/maternite/admission?patient=${patientId}`} className={`${ongoing || !canFollow ? 'ml-auto' : ''} text-sm text-(--mod) underline`}>
            Admettre en salle de naissance
          </Link>
        )}
      </div>
      {isPending ? (
        <p className="mt-2 text-sm text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="mt-2 text-sm text-red-800">{error.message}</p>
      ) : (
        <div className="mt-2 space-y-2 text-sm">
          {data.birth && (
            <div className="space-y-1 text-slate-800">
              <p>
                Né(e) à la clinique le {formatDayTime(data.birth.born_at)} : accouchement{' '}
                <Link to={`/maternite/accouchements/${data.birth.delivery_id}`} className="font-mono text-(--mod) underline">
                  {data.birth.delivery_number}
                </Link>
                {data.birth.mother && (
                  <>
                    {' '}· mère{' '}
                    <Link to={`/patients/${data.birth.mother.id}`} className="underline">
                      {data.birth.mother.last_name} {data.birth.mother.first_name}
                    </Link>
                  </>
                )}
              </p>
              <p className="text-slate-700">
                {[data.birth.birth_weight_g !== null ? `${data.birth.birth_weight_g} g` : '',
                  data.birth.apgar_1 !== null ? `Apgar ${data.birth.apgar_1}/${data.birth.apgar_5 ?? '?'}` : '',
                  data.birth.gestational_age_weeks ? `${data.birth.gestational_age_weeks} SA` : ''].filter(Boolean).join(' · ')}
              </p>
            </div>
          )}
          {data.pregnancies.length === 0 && data.deliveries.length === 0 && !data.birth && (
            <p className="text-slate-600">Aucun suivi de grossesse.</p>
          )}
          {data.pregnancies.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {data.pregnancies.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 py-1.5">
                  <Link to={`/maternite/grossesses/${p.id}`} className="font-mono text-(--mod) underline">{p.pregnancy_number}</Link>
                  <span className="text-slate-700">
                    {p.expected_due_date ? `terme prévu ${formatDate(p.expected_due_date)}` : ''} · {p.visitCount} CPN
                  </span>
                  <HighRiskBadge high={p.risk_level === 'HIGH' && p.status === 'ONGOING'} />
                  <span className="ml-auto"><PregnancyBadge status={p.status} /></span>
                </li>
              ))}
            </ul>
          )}
          {data.deliveries.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {data.deliveries.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-2 py-1.5">
                  <Link to={`/maternite/accouchements/${d.id}`} className="font-mono text-(--mod) underline">{d.delivery_number}</Link>
                  <span className="text-slate-700">
                    {formatDayTime(d.delivered_at ?? d.admitted_at)}{d.delivery_mode ? ` · ${MODE_LABELS[d.delivery_mode]}` : ''}
                  </span>
                  <span className="ml-auto"><DeliveryBadge status={d.status} /></span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
