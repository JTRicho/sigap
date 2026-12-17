import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { labOrderPath } from '../components/labPaths'
import { PriorityBadge } from '../components/Parts'
import { useResultsToSee } from '../hooks/useLab'

/**
 * Accueil du laboratoire pour les médecins : les résultats validés qui n'ont pas encore été vus
 * (les leurs, ou ceux de toute la clinique), valeurs critiques en tête.
 */
export function LabHomePage() {
  const { user } = useAuth()
  const canRequest = useCan('lab.request')
  const [all, setAll] = useState(false)
  const toSee = useResultsToSee(user?.facilityId ?? '', all ? null : (user?.userId ?? null), canRequest)
  const rows = toSee.data?.rows ?? []

  return (
    <ModulePage color="lab" title="Laboratoire : résultats à voir" icon="flask">
      <div className="max-w-5xl space-y-4">
        {canRequest ? (
          <>
            <div role="group" aria-label="Quelles demandes" className="flex flex-wrap gap-2">
              {[{ key: false, label: 'Mes demandes' }, { key: true, label: 'Toute la clinique' }].map((t) => (
                <button key={String(t.key)} type="button" aria-pressed={all === t.key} onClick={() => setAll(t.key)}
                  className={`min-h-9 rounded-sm border px-3 text-sm font-medium ${all === t.key ? 'border-(--mod) bg-(--mod) text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>
                  {t.label}
                </button>
              ))}
            </div>
            {toSee.isPending ? (
              <p className="text-slate-600">Chargement…</p>
            ) : toSee.isError ? (
              <p role="alert" className="text-red-800">{toSee.error.message}</p>
            ) : rows.length === 0 ? (
              <p className="text-slate-700">Aucun résultat en attente de lecture.</p>
            ) : (
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Demandes dont les résultats n’ont pas encore été vus, valeurs critiques et urgences en tête</caption>
                <thead className="border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">Patient</th>
                    <th className="py-1.5 pr-3 font-medium">Demande</th>
                    <th className="py-1.5 pr-3 font-medium">Résultats validés</th>
                    {all && <th className="py-1.5 font-medium">Prescripteur</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => (
                    <tr key={r.id} className={`align-top ${r.critical ? 'bg-red-50' : ''}`}>
                      <td className="py-1.5 pr-3">
                        {r.patient ? (
                          <>
                            <Link to={`/patients/${r.patient.id}`} className="hover:underline">{r.patient.last_name} {r.patient.first_name}</Link>
                            <span className="block font-mono text-xs text-slate-600">{r.patient.patient_number}</span>
                          </>
                        ) : '—'}
                      </td>
                      <td className="py-1.5 pr-3">
                        <Link to={labOrderPath(r.id, '/laboratoire')} className="font-mono text-(--mod) underline">{r.order_number}</Link>
                        {' '}<PriorityBadge priority={r.priority} />
                        {r.critical && <span className="ml-1 rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Valeur critique</span>}
                        <span className="block text-xs text-slate-600">demandée le {formatDayTime(r.requested_at)}</span>
                      </td>
                      <td className="py-1.5 pr-3">
                        {r.validated_tests.join(', ')}
                        {r.not_done_tests.length > 0 && (
                          <span className="block text-xs text-slate-700">Non réalisé : {r.not_done_tests.join(', ')}</span>
                        )}
                        {r.pending_count > 0 && <span className="block text-xs text-slate-600">{r.pending_count} examen{r.pending_count > 1 ? 's' : ''} encore en cours</span>}
                      </td>
                      {all && <td className="py-1.5">{r.prescriber_name ?? ''}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {toSee.data?.truncated && (
              <p className="text-sm font-semibold text-amber-900">
                Seules les 200 demandes les plus récentes sont affichées : marquez les résultats lus comme vus pour voir les plus anciennes.
              </p>
            )}
            <p className="text-sm text-slate-700">
              Ouvrez une demande pour lire les résultats, puis cliquez sur « J’ai vu les résultats ». Pour demander des examens,
              ouvrez le dossier du patient (menu <Link to="/patients" className="underline">Patients</Link>), sa consultation, sa CPN
              ou son intervention, puis « Demander des examens ».
            </p>
          </>
        ) : (
          <p className="text-slate-700">Ouvrez le dossier d’un patient pour voir ses demandes d’examens et leurs résultats validés.</p>
        )}
      </div>
    </ModulePage>
  )
}
