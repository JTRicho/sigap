import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { RequestStatusBadge, UrgentBadge } from '../components/Parts'
import { PharmacyNav } from '../components/PharmacyNav'
import { addDays } from '../components/pharmacyChecks'
import { patientLabel } from '../components/pharmacyDisplay'
import { useRequests } from '../hooks/usePharmacy'
import { REQUESTS_LIMIT } from '../services/pharmacyService'

const PERIODS = [
  { value: '30', label: '30 derniers jours' },
  { value: '90', label: '3 derniers mois' },
  { value: '365', label: '12 derniers mois' },
]

/**
 * Demandes des services : le demandeur voit les siennes ; la pharmacie et ceux qui la suivent voient
 * celles de l'établissement (les urgentes d'abord, puis les plus anciennes).
 */
export function PharmacyRequestsPage() {
  const { user } = useAuth()
  const canRequest = useCan('pharmacy.request')
  const canDispense = useCan('pharmacy.dispense')
  const canView = useCan('pharmacy.view')
  const seesPatients = useCan('patient.view')
  const seesAll = canDispense || canView
  const navigate = useNavigate()
  const [open, setOpen] = useState(true)
  const [days, setDays] = useState('30')
  const [mine, setMine] = useState(false)
  const since = addDays(todayIso(), -Number(days))
  const list = useRequests(user?.facilityId ?? '', open, since, seesAll && mine ? (user?.userId ?? null) : null)

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : demandes des services">
      <PharmacyNav />
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          {canRequest && (
            <Button variant="module" icon="plus" onClick={() => navigate('/pharmacie/demandes/nouvelle')}>Demande pour le service</Button>
          )}
          <div role="group" aria-label="Demandes à afficher" className="flex overflow-hidden rounded-sm border border-slate-300">
            {[{ v: true, l: 'En cours' }, { v: false, l: 'Terminées' }].map((t) => (
              <button key={t.l} type="button" aria-pressed={open === t.v} onClick={() => setOpen(t.v)}
                className={`px-3 py-2 text-sm ${open === t.v ? 'bg-(--mod) font-semibold text-white' : 'bg-white text-slate-800 hover:bg-slate-50'}`}>
                {t.l}
              </button>
            ))}
          </div>
          {!open && <SelectField label="Période" className="w-56" value={days} options={PERIODS} onChange={(e) => setDays(e.target.value)} />}
          {seesAll && canRequest && (
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Seulement mes demandes
            </label>
          )}
        </div>
        {!seesAll && (
          <p className="text-xs text-slate-600">
            Vous voyez vos demandes.{seesPatients && ' Pour un patient, faites la demande depuis son dossier (encadré « Pharmacie »).'}
          </p>
        )}
        {list.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : list.isError ? (
          <p role="alert" className="text-red-800">{list.error.message}</p>
        ) : list.data.length === 0 ? (
          <p className="text-slate-600">{open ? 'Aucune demande en cours.' : 'Aucune demande terminée sur cette période.'}</p>
        ) : (
          <>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="py-2 pr-3 font-medium">N°</th>
                  <th className="py-2 pr-3 font-medium">Demandée</th>
                  <th className="py-2 pr-3 font-medium">Service</th>
                  <th className="py-2 pr-3 font-medium">Pour</th>
                  <th className="py-2 pr-3 font-medium">Produits</th>
                  <th className="py-2 font-medium">État</th>
                </tr>
              </thead>
              <tbody>
                {list.data.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 align-top">
                    <td className="py-1.5 pr-3">
                      <Link className="font-medium text-(--mod) underline" to={`/pharmacie/demandes/${r.id}`}>{r.request_number}</Link>
                      {r.priority === 'URGENT' && <> <UrgentBadge /></>}
                    </td>
                    <td className="py-1.5 pr-3">
                      {formatDayTime(r.requested_at)}
                      <div className="text-xs text-slate-600">{r.requested_by_name}</div>
                    </td>
                    <td className="py-1.5 pr-3">{r.service_name ?? '—'}</td>
                    <td className="py-1.5 pr-3">{r.patient ? patientLabel(r.patient) : 'Le service'}</td>
                    <td className="py-1.5 pr-3">{r.item_count}</td>
                    <td className="py-1.5"><RequestStatusBadge status={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.data.length >= REQUESTS_LIMIT && (
              <p className="text-xs text-slate-600">Seules {REQUESTS_LIMIT} demandes sont affichées{open ? '' : ' : réduisez la période'}.</p>
            )}
          </>
        )}
      </div>
    </ModulePage>
  )
}
