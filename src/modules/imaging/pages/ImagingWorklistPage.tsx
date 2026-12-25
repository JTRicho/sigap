import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatAge, formatDayTime, formatDate, formatTimestampDate, todayIso } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { PriorityBadge } from '@/modules/laboratory/components/Parts'
import { ITEM_STATUS_LABELS, examLabel, paymentDisplay } from '../components/imagingDisplay'
import { imagingOrderPath } from '../components/imagingPaths'
import { useImagingWorklist } from '../hooks/useImaging'
import type { ImagingWorklistRow } from '../types'

type Filter = 'perform' | 'today' | 'unpaid' | 'report' | 'write' | 'validate' | 'done' | 'all'

const has = (r: ImagingWorklistRow, ...statuses: string[]) => r.items.some((i) => statuses.includes(i.status))
const FILTERS: { key: Filter; label: string; test: (r: ImagingWorklistRow) => boolean }[] = [
  { key: 'perform', label: 'À réaliser', test: (r) => r.can_perform },
  // Payés ou non : le patient peut arriver avant d'être passé à la caisse.
  { key: 'today', label: 'Rendez-vous du jour', test: (r) => has(r, 'PENDING') && formatTimestampDate(r.scheduled_at) === formatDate(todayIso()) },
  { key: 'unpaid', label: 'Attendent le paiement', test: (r) => has(r, 'PENDING') && !r.can_perform },
  { key: 'report', label: 'Comptes rendus à faire', test: (r) => has(r, 'PERFORMED', 'REPORTED') },
  { key: 'write', label: 'À écrire', test: (r) => has(r, 'PERFORMED') },
  { key: 'validate', label: 'À valider', test: (r) => has(r, 'REPORTED') },
  { key: 'done', label: 'Terminées', test: (r) => r.status === 'COMPLETED' },
  { key: 'all', label: 'Toutes', test: () => true },
]

/** Recherche sans accents ni casse, sur le nom, le n° de dossier ou le n° de demande. */
function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

function sexAge(r: ImagingWorklistRow): string {
  const sex = r.patient_gender === 'F' ? 'F' : r.patient_gender === 'M' ? 'H' : ''
  return [sex, r.patient_birth_date ? formatAge(r.patient_birth_date) : ''].filter(Boolean).join(', ')
}

/** Liste de travail de la radiologie : urgentes d'abord, puis par rendez-vous ou heure de demande. */
export function ImagingWorklistPage() {
  const { user } = useAuth()
  const canPerform = useCan('imaging.perform')
  const canReport = useCan('imaging.report')
  const canRequest = useCan('imaging.request')
  const canManage = useCan('imaging.manage_catalog')
  // Un compteur du tableau de bord ouvre son onglet (`?filtre=`).
  const [params] = useSearchParams()
  const asked = FILTERS.find((f) => f.key === params.get('filtre'))?.key
  const [filter, setFilter] = useState<Filter>(asked ?? (canReport ? 'report' : canPerform ? 'perform' : 'all'))
  const [since, setSince] = useState(() => todayIso())
  const [search, setSearch] = useState('')
  const worklist = useImagingWorklist(user?.facilityId ?? '', since)
  const rows = worklist.data ?? []
  const q = normalize(search.trim())
  // Une recherche porte sur toutes les demandes : le patient cherché n'a peut-être pas encore payé.
  const shown = q ? rows.filter((r) => normalize(`${r.patient_name} ${r.patient_number} ${r.order_number}`).includes(q))
    : rows.filter(FILTERS.find((f) => f.key === filter)!.test)

  return (
    <ModulePage color="imaging" title="Radiologie : liste de travail" icon="scan">
      {!user?.facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : (
        <div className="space-y-4">
          <div role="tablist" aria-label="Filtrer les demandes" className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button key={f.key} type="button" role="tab" aria-selected={f.key === filter} onClick={() => setFilter(f.key)}
                className={`min-h-9 rounded-sm border px-3 text-sm font-medium ${f.key === filter ? 'border-(--mod) bg-(--mod) text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>
                {f.label} <span className="font-mono">({rows.filter(f.test).length})</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm">
              <span className="font-semibold text-(--mod)">Rechercher</span>
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={60}
                placeholder="Nom, n° de dossier ou de demande" className="w-72 rounded-sm border border-slate-300 px-2 py-1" />
            </label>
            {(filter === 'done' || filter === 'all') && (
              <label className="flex items-center gap-2 text-sm">
                <span className="font-semibold text-(--mod)">Terminées depuis le</span>
                <input type="date" value={since} max={todayIso()} onChange={(e) => setSince(e.target.value || todayIso())}
                  className="rounded-sm border border-slate-300 px-2 py-1" />
              </label>
            )}
            {canRequest && <Link to="/radiologie/a-voir" className="ml-auto text-sm underline">Mes comptes rendus à voir</Link>}
            {canManage && <Link to="/radiologie/catalogue" className={`text-sm underline ${canRequest ? '' : 'ml-auto'}`}>Catalogue des examens</Link>}
          </div>
          {q && <p className="text-xs text-slate-600">La recherche porte sur toutes les demandes affichées dans « Toutes ».</p>}
          {worklist.isError && worklist.data && (
            <p role="alert" className="text-sm text-red-800">Liste non actualisée : {worklist.error.message}</p>
          )}
          {worklist.isPending ? (
            <p className="text-slate-600">Chargement…</p>
          ) : worklist.isError && !worklist.data ? (
            <p role="alert" className="text-red-800">{worklist.error.message}</p>
          ) : shown.length === 0 ? (
            <p className="text-slate-600">Aucune demande ici.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">Demande</th>
                  <th className="py-1.5 pr-3 font-medium">Patient</th>
                  <th className="py-1.5 pr-3 font-medium">Examens</th>
                  <th className="py-1.5 font-medium">Paiement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((r) => {
                  const payment = paymentDisplay(r.payment, r.items)
                  return (
                    <tr key={r.imaging_order_id} className="align-top">
                      <td className="py-1.5 pr-3">
                        <Link to={imagingOrderPath(r.imaging_order_id, '/radiologie')} className="font-mono text-(--mod) underline">{r.order_number}</Link>{' '}
                        <PriorityBadge priority={r.priority} />
                        <span className="block text-xs text-slate-600">{formatDayTime(r.requested_at)}{r.prescriber_name ? ` · ${r.prescriber_name}` : ''}</span>
                        {r.scheduled_at && has(r, 'PENDING') && (
                          <span className="block text-xs font-semibold text-slate-800">Rendez-vous : {formatDayTime(r.scheduled_at)}</span>
                        )}
                      </td>
                      <td className="py-1.5 pr-3">
                        {r.patient_name}
                        <span className="block text-xs text-slate-600"><span className="font-mono">{r.patient_number}</span>{sexAge(r) ? ` · ${sexAge(r)}` : ''}</span>
                      </td>
                      <td className="py-1.5 pr-3">
                        <ul>
                          {r.items.map((i) => (
                            <li key={i.id}>{examLabel(i.name, i.side)} <span className="text-xs text-slate-600">({ITEM_STATUS_LABELS[i.status].toLowerCase()})</span></li>
                          ))}
                        </ul>
                      </td>
                      <td className="py-1.5">
                        <span className={payment.toPay ? 'font-semibold text-amber-900' : 'text-slate-700'}>{payment.label}</span>
                        {payment.toPay && r.can_perform && <span className="block text-xs text-slate-600">Urgent : réaliser sans attendre</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </ModulePage>
  )
}
