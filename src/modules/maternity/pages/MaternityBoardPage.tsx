import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { HivStatus } from '../components/HivBadge'
import { formatGestationalAge, formatGravidaParity, gestationalAgeDays, MODE_LABELS } from '../components/maternityDisplay'
import { DeliveryBadge, HighRiskBadge } from '../components/Parts'
import { useMaternityBoard } from '../hooks/useMaternity'
import type { DeliverySummary, PatientRef } from '../types'

function patientName(p: PatientRef | null, fallback: string): string {
  return p ? `${p.last_name} ${p.first_name}` : fallback
}

function DeliveryLink({ d }: { d: DeliverySummary }) {
  return (
    <Link to={`/maternite/accouchements/${d.id}`} className="font-medium text-slate-900 underline">
      {patientName(d.patient, d.delivery_number)}
    </Link>
  )
}

/** Tableau de la maternité : salle de naissance, grossesses suivies, sorties récentes. */
export function MaternityBoardPage() {
  const { user } = useAuth()
  const { data, isPending, isError, error } = useMaternityBoard(user?.facilityId ?? '')
  const today = todayIso()
  return (
    <ModulePage color="maternity" title="Maternité" icon="baby">
      <p className="mb-4 text-sm text-slate-700">
        Pour ouvrir un suivi de grossesse ou admettre une patiente en salle de naissance, ouvrez son dossier
        (menu <Link to="/patients" className="underline">Patients</Link>), encadré « Maternité ».
      </p>
      {!user?.facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : (
        <div className="space-y-6">
          <section aria-labelledby="mat-salle">
            <h3 id="mat-salle" className="mb-2 text-base font-semibold text-slate-800">
              Salle de naissance ({data.inRoom.length})
            </h3>
            {data.inRoom.length === 0 ? (
              <p className="text-sm text-slate-600">Aucune patiente en salle de naissance.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-slate-600">
                  <tr><th className="py-1">Salle</th><th>Patiente</th><th>Terme</th><th>G/P</th><th>VIH</th><th>Admise le</th><th>Début du travail</th><th>État</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.inRoom.map((d) => (
                    <tr key={d.id}>
                      <td className="py-2">{d.roomName ?? '—'}</td>
                      <td><DeliveryLink d={d} /> <HighRiskBadge high={d.pregnancy?.risk_level === 'HIGH'} /></td>
                      <td>{d.pregnancy ? formatGestationalAge(gestationalAgeDays(d.pregnancy.lmp_date, d.pregnancy.expected_due_date, today)) || '—' : '—'}</td>
                      <td>{d.pregnancy ? formatGravidaParity(d.pregnancy.gravida, d.pregnancy.parity) || '—' : '—'}</td>
                      <td><HivStatus status={d.pregnancy?.hiv_status ?? null} /></td>
                      <td>{formatDayTime(d.admitted_at)}</td>
                      <td>{d.labor_started_at ? formatDayTime(d.labor_started_at) : '—'}</td>
                      <td>
                        <DeliveryBadge status={d.status} />
                        {d.delivery_mode && <span className="ml-1 text-slate-600">{MODE_LABELS[d.delivery_mode]}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section aria-labelledby="mat-suivies">
            <h3 id="mat-suivies" className="mb-2 text-base font-semibold text-slate-800">
              Grossesses suivies ({data.ongoing.length})
            </h3>
            {data.ongoing.length === 0 ? (
              <p className="text-sm text-slate-600">Aucune grossesse en cours.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-slate-600">
                  <tr><th className="py-1">Patiente</th><th>Terme aujourd’hui</th><th>Terme prévu</th><th>CPN</th><th>Prochain RDV</th><th>Référent</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.ongoing.map((p) => {
                    const ga = gestationalAgeDays(p.lmp_date, p.expected_due_date, today)
                    return (
                    <tr key={p.id}>
                      <td className="py-2">
                        <Link to={`/maternite/grossesses/${p.id}`} className="font-medium text-slate-900 underline">
                          {patientName(p.patient, p.pregnancy_number)}
                        </Link>{' '}
                        <HighRiskBadge high={p.risk_level === 'HIGH'} />
                      </td>
                      <td>
                        {formatGestationalAge(ga) || '—'}
                        {ga !== null && ga >= 259 && <span className="ml-1 rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">À terme</span>}
                      </td>
                      <td>{formatDate(p.expected_due_date)}</td>
                      <td className={p.visitCount === 0 ? 'font-semibold text-red-800' : ''}>{p.visitCount}</td>
                      <td className={p.nextVisitDate && p.nextVisitDate < today ? 'font-semibold text-red-800' : ''}>
                        {p.nextVisitDate ? formatDate(p.nextVisitDate) : '—'}
                        {p.nextVisitDate && p.nextVisitDate < today && ' (dépassé)'}
                      </td>
                      <td>{p.referentName ?? '—'}</td>
                    </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </section>

          <section aria-labelledby="mat-recentes">
            <h3 id="mat-recentes" className="mb-2 text-base font-semibold text-slate-800">Sorties récentes (30 derniers jours)</h3>
            {data.recent.length === 0 ? (
              <p className="text-sm text-slate-600">Aucune.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {data.recent.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-2 py-1.5">
                    <span className="font-mono text-slate-600">{d.delivery_number}</span>
                    <DeliveryLink d={d} />
                    {d.delivery_mode && <span className="text-slate-700">{MODE_LABELS[d.delivery_mode]}</span>}
                    <span className="ml-auto"><DeliveryBadge status={d.status} /></span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </ModulePage>
  )
}
