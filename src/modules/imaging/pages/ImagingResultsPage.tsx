import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { PriorityBadge } from '@/modules/laboratory/components/Parts'
import { imagingOrderPath } from '../components/imagingPaths'
import { useImagingToRead } from '../hooks/useImaging'

const SCOPES = [{ all: false, label: 'Mes demandes' }, { all: true, label: 'Toute la clinique' }]

/** Accueil de la radiologie pour les médecins : ce qui n'a pas encore été lu, résultats graves en tête. */
export function ImagingResultsPage() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const [all, setAll] = useState(false)
  const facilityId = user?.facilityId ?? ''
  const toRead = useImagingToRead(facilityId, all ? null : (user?.userId ?? ''))
  const rows = toRead.data?.rows ?? []

  return (
    <ModulePage color="imaging" title="Radiologie : comptes rendus à voir" icon="scan">
      {!facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : (
        <div className="max-w-5xl space-y-4">
          <div role="group" aria-label="Quelles demandes" className="flex flex-wrap gap-2">
            {SCOPES.map((s) => (
              <button key={s.label} type="button" aria-pressed={all === s.all} onClick={() => setAll(s.all)}
                className={`min-h-9 rounded-sm border px-3 text-sm font-medium ${all === s.all ? 'border-(--mod) bg-(--mod) text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>
                {s.label}
              </button>
            ))}
          </div>
          {toRead.isError && toRead.data && <p role="alert" className="text-sm text-red-800">Liste non actualisée : {toRead.error.message}</p>}
          {toRead.isPending ? (
            <p className="text-slate-600">Chargement…</p>
          ) : toRead.isError && !toRead.data ? (
            <p role="alert" className="text-red-800">{toRead.error.message}</p>
          ) : rows.length === 0 ? (
            <p className="text-slate-700">Aucun compte rendu en attente de lecture.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Demandes à lire : résultats graves, comptes rendus annulés et urgences en tête</caption>
              <thead className="border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">Patient</th>
                  <th className="py-1.5 pr-3 font-medium">Demande</th>
                  <th className="py-1.5 pr-3 font-medium">À lire</th>
                  {all && <th className="py-1.5 font-medium">Prescripteur</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className={`align-top ${r.validated.some((v) => v.critical) || r.retracted.length > 0 ? 'bg-red-50' : ''}`}>
                    <td className="py-1.5 pr-3">
                      {r.patient ? (
                        <>
                          <Link to={`/patients/${r.patient.id}`} className="hover:underline">{r.patient.last_name} {r.patient.first_name}</Link>
                          <span className="block font-mono text-xs text-slate-600">{r.patient.patient_number}</span>
                        </>
                      ) : 'Patient illisible'}
                    </td>
                    <td className="py-1.5 pr-3">
                      <Link to={imagingOrderPath(r.id, pathname)} className="font-mono text-(--mod) underline">{r.order_number}</Link>
                      {' '}<PriorityBadge priority={r.priority} />
                      <span className="block text-xs text-slate-600">demandée le {formatDayTime(r.requested_at)}</span>
                    </td>
                    <td className="py-1.5 pr-3">
                      {r.retracted.length > 0 && <span className="block font-semibold text-red-800">Compte rendu ANNULÉ : {r.retracted.join(' ; ')}</span>}
                      {r.validated.map((v) => (
                        <span key={v.label} className="block">
                          {v.label}
                          {v.critical && <span className="ml-1 rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Résultat grave</span>}
                          {v.corrected && <span className="ml-1 rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">Nouvelle version</span>}
                        </span>
                      ))}
                      {r.not_done.length > 0 && <span className="block text-xs text-slate-700">Non réalisé : {r.not_done.join(' ; ')}</span>}
                      {r.pending_count > 0 && <span className="block text-xs text-slate-600">{r.pending_count} examen{r.pending_count > 1 ? 's' : ''} encore en cours</span>}
                    </td>
                    {all && <td className="py-1.5">{r.prescriber_name ?? ''}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {toRead.data?.truncated && (
            <p className="text-sm font-semibold text-amber-900">
              Seules 200 demandes sont affichées, il en reste d’autres : marquez comme vus les comptes rendus lus pour les voir.
            </p>
          )}
          <p className="text-sm text-slate-700">
            Ouvrez une demande pour lire le compte rendu, puis cliquez sur « J’ai vu les comptes rendus ». Pour demander une radio ou une
            échographie, ouvrez le dossier du patient (menu <Link to="/patients" className="underline">Patients</Link>) ou sa consultation.
          </p>
        </div>
      )}
    </ModulePage>
  )
}
