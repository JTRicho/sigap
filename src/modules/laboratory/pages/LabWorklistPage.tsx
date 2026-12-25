import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatAge, formatDayTime, todayIso } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { paymentDisplay } from '../components/labDisplay'
import { labOrderPath } from '../components/labPaths'
import { OrderStatusBadge, PriorityBadge } from '../components/Parts'
import { useWorklist } from '../hooks/useLab'
import type { LabBillingStatus, LabOrderStatus, LabPriority, LabWorklistRow } from '../types'

type Filter = 'todo' | 'collect' | 'enter' | 'validate' | 'payment' | 'done'

const FILTERS: { key: Filter; label: string; test: (r: LabWorklistRow) => boolean }[] = [
  // Le travail faisable tout de suite : ce qui n'attend que le paiement a son propre onglet.
  { key: 'todo', label: 'À faire', test: (r) => r.status !== 'COMPLETED'
    && (r.collected_count > 0 || r.entered_count > 0 || (r.pending_count > 0 && r.can_collect)) },
  { key: 'collect', label: 'À prélever', test: (r) => r.pending_count > 0 && r.can_collect },
  { key: 'enter', label: 'À saisir', test: (r) => r.collected_count > 0 },
  { key: 'validate', label: 'À valider', test: (r) => r.entered_count > 0 },
  { key: 'payment', label: 'Attendent le paiement', test: (r) => r.pending_count > 0 && !r.can_collect && r.status !== 'COMPLETED' },
  { key: 'done', label: 'Terminées', test: (r) => r.status === 'COMPLETED' },
]

/** Ce qu'il reste à faire sur une demande, en clair. */
function todo(r: LabWorklistRow): string[] {
  const out: string[] = []
  if (r.pending_count > 0) out.push(r.can_collect ? `${r.pending_count} à prélever` : `${r.pending_count} attendent le paiement`)
  if (r.collected_count > 0) out.push(`${r.collected_count} à saisir`)
  if (r.entered_count > 0) out.push(`${r.entered_count} à valider`)
  if (r.not_done_count > 0) out.push(`${r.not_done_count} non réalisé${r.not_done_count > 1 ? 's' : ''}`)
  if (r.status === 'COMPLETED' && r.not_done_count === 0) out.push('Terminée')
  return out
}

/** Aucun examen réalisable : rien n'est facturé. */
function allNotDone(r: LabWorklistRow): boolean {
  return r.not_done_count > 0 && r.pending_count + r.collected_count + r.entered_count + r.validated_count === 0
}

function sexAge(r: LabWorklistRow): string {
  const sex = r.patient_gender === 'F' ? 'F' : r.patient_gender === 'M' ? 'H' : ''
  const age = r.patient_birth_date ? formatAge(r.patient_birth_date) : ''
  return [sex, age].filter(Boolean).join(', ')
}

/** Recherche sans accents ni casse, sur le nom, le n° de dossier ou le n° de demande. */
function normalize(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** Liste de travail du laboratoire : urgentes d'abord, puis par heure de demande. */
export function LabWorklistPage() {
  const { user } = useAuth()
  const [since, setSince] = useState(() => todayIso())
  // Un compteur du tableau de bord ouvre son onglet (`?filtre=`).
  const [params] = useSearchParams()
  const [filter, setFilter] = useState<Filter>(FILTERS.find((f) => f.key === params.get('filtre'))?.key ?? 'todo')
  const [search, setSearch] = useState('')
  const canManageCatalog = useCan('lab.manage_catalog')
  const worklist = useWorklist(user?.facilityId ?? '', since)
  const rows = worklist.data ?? []
  const current = FILTERS.find((f) => f.key === filter)!
  const q = normalize(search.trim())
  const shown = rows.filter(current.test).filter((r) => !q
    || normalize(`${r.patient_name} ${r.patient_number} ${r.order_number}`).includes(q))

  return (
    <ModulePage color="lab" title="Laboratoire : liste de travail" icon="flask">
      <div className="space-y-4">
        <div role="tablist" aria-label="Filtrer les demandes" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => {
            const count = rows.filter(f.test).length
            const active = f.key === filter
            return (
              <button key={f.key} type="button" role="tab" aria-selected={active} onClick={() => setFilter(f.key)}
                className={`min-h-9 rounded-sm border px-3 text-sm font-medium ${active ? 'border-(--mod) bg-(--mod) text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'}`}>
                {f.label} <span className="font-mono">({count})</span>
              </button>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm">
          <span className="font-semibold text-(--mod)">Rechercher</span>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={60}
            placeholder="Nom, n° de dossier ou de demande" className="w-72 rounded-sm border border-slate-300 px-2 py-1" />
        </label>
        {canManageCatalog && <Link to="/laboratoire/catalogue" className="ml-auto text-sm underline">Catalogue des examens</Link>}
        {filter === 'done' && (
          <label className="flex items-center gap-2 text-sm">
            <span className="font-semibold text-(--mod)">Terminées depuis le</span>
            <input type="date" value={since} max={todayIso()} onChange={(e) => setSince(e.target.value || todayIso())}
              className="rounded-sm border border-slate-300 px-2 py-1" />
          </label>
        )}
        </div>
        {worklist.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : worklist.isError ? (
          <p role="alert" className="text-red-800">{worklist.error.message}</p>
        ) : shown.length === 0 ? (
          <p className="text-slate-600">Aucune demande ici.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Demande</th>
                <th className="py-1.5 pr-3 font-medium">Patient</th>
                <th className="py-1.5 pr-3 font-medium">Paiement</th>
                <th className="py-1.5 pr-3 font-medium">À faire</th>
                <th className="py-1.5 font-medium">État</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((r) => {
                const payment = paymentDisplay(r.payment as LabBillingStatus, allNotDone(r))
                return (
                <tr key={r.lab_order_id} className="align-top">
                  <td className="py-1.5 pr-3">
                    <Link to={labOrderPath(r.lab_order_id, '/laboratoire')} className="font-mono text-(--mod) underline">{r.order_number}</Link>
                    {' '}<PriorityBadge priority={r.priority as LabPriority} />
                    <span className="block text-xs text-slate-600">{formatDayTime(r.requested_at)} · {r.prescriber_name}</span>
                  </td>
                  <td className="py-1.5 pr-3">
                    <Link to={labOrderPath(r.lab_order_id, '/laboratoire')} className="hover:underline">{r.patient_name}</Link>
                    <span className="block text-xs text-slate-600">
                      <span className="font-mono">{r.patient_number}</span>{sexAge(r) ? ` · ${sexAge(r)}` : ''}
                    </span>
                  </td>
                  <td className="py-1.5 pr-3">
                    <span className={payment.toPay ? 'font-semibold text-amber-900' : 'text-slate-700'}>
                      {payment.label}
                    </span>
                    {r.priority === 'URGENT' && r.payment !== 'PAID' && r.payment !== 'WAIVED' && r.status !== 'COMPLETED' && (
                      <span className="block text-xs text-slate-600">Urgent : prélever sans attendre</span>
                    )}
                  </td>
                  <td className="py-1.5 pr-3">{todo(r).join(' · ')}</td>
                  <td className="py-1.5"><OrderStatusBadge status={r.status as LabOrderStatus} /></td>
                </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </ModulePage>
  )
}
