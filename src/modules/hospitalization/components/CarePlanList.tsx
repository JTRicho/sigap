import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import type { CarePlanRow } from '../types'
import { asNeededText, canNote, CARE_LABELS, groupPlan, rowKey, SOURCE_LABELS } from './careDisplay'
import { isNoAllergy, stayPath } from './hospitalizationDisplay'
import { DeceasedBadge } from './Parts'
import { PerformForm } from './PerformForm'
import { MarkError } from './RecordSections'

function Outcome({ row: r }: { row: CarePlanRow }) {
  const { user } = useAuth()
  const done = r.outcome === 'DONE'
  return (
    <div className="mt-0.5 space-y-0.5 text-sm">
      <p>
        <span className={`rounded-sm px-1.5 py-0.5 text-xs font-semibold ${done ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>
          {done ? 'Fait' : 'Pas fait'}
        </span>{' '}
        {r.performed_at && formatDayTime(r.performed_at)} par {r.performer_name ?? '—'}
        {r.dose_given && ` · ${r.dose_given}`}
        {r.result && <strong> · {r.result}</strong>}
        {!done && ` : ${r.not_done_reason ?? ''}`}
      </p>
      {r.given_products
        ? <p className="text-xs text-slate-600">{r.given_products.map((p) => `${p.name} × ${p.quantity} (lot ${p.batch_number})`).join(' ; ')}</p>
        : r.product_source && r.product_source !== 'PHARMACY' && <p className="text-xs text-slate-600">{SOURCE_LABELS[r.product_source]}</p>}
      {r.note && <p className="text-slate-700">{r.note}</p>}
      {r.earlier_not_done_reason && <p className="text-xs text-slate-600">D’abord noté « pas fait » : {r.earlier_not_done_reason}</p>}
      {r.override_reason && (
        <p className="text-xs font-semibold text-red-800">
          {r.outside_prescription ? 'Donné hors prescription' : 'Écart avec la prescription'} : {r.override_reason}
        </p>
      )}
      {r.is_after_death && <p className="text-xs font-semibold text-red-800">Noté après l’heure du décès : à vérifier.</p>}
      {r.performed_by === user?.userId && r.performance_id && r.performance_updated_at && (
        <MarkError kind="PERFORMANCE" entry={{ id: r.performance_id, updated_at: r.performance_updated_at }} />
      )}
    </div>
  )
}

function Care({ row: r, showPatient, facilityId, serviceId, open, onOpen }: {
  row: CarePlanRow
  showPatient: boolean
  facilityId: string
  serviceId: string
  open: boolean
  onOpen: (key: string | null) => void
}) {
  const canCare = useCan('hospitalization.care')
  return (
    <li className="py-2">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <span className="w-24 shrink-0 font-semibold tabular-nums">{r.planned_at ? formatDayTime(r.planned_at) : 'Si besoin'}</span>
        <div className="min-w-0 flex-1">
          {showPatient && (
            <p className="text-sm">
              <span className="font-mono text-xs font-semibold">{r.bed_code ?? '—'}</span>{' '}
              <Link to={stayPath(r.admission_id)} className="font-semibold underline">{r.patient_last_name} {r.patient_first_name}</Link>
              {r.patient_deceased && <> <DeceasedBadge /></>}
              {r.allergies && !isNoAllergy(r.allergies) && <span className="ml-2 font-semibold text-red-800">Allergie : {r.allergies}</span>}
            </p>
          )}
          <p className="text-sm text-slate-900">
            <strong>{r.label}</strong>{r.dose && `, ${r.dose}`}{r.route && `, ${r.route}`}
            <span className="ml-1 text-xs text-slate-600">{CARE_LABELS[r.care_type]}</span>
          </p>
          {r.schedule_type === 'AS_NEEDED' && !r.performance_id && <p className="text-xs text-slate-700">{asNeededText(r)}</p>}
          {r.instructions && !r.performance_id && <p className="text-xs text-slate-700">{r.instructions}</p>}
          {r.last_done_at && !r.performance_id && <p className="text-xs text-slate-600">Dernière fois : {formatDayTime(r.last_done_at)}</p>}
          {r.performance_id && <Outcome row={r} />}
        </div>
        {canCare && !open && (!r.performance_id || (r.outcome === 'NOT_DONE' && r.planned_at)) && canNote(r) && (
          <Button variant={r.is_closed || r.performance_id ? 'outline' : 'module'} onClick={() => onOpen(rowKey(r))}
            aria-label={`${r.performance_id ? 'Fait finalement' : 'Noter'} : ${r.label}${r.planned_at ? `, ${formatDayTime(r.planned_at)}` : ''}, ${r.patient_last_name} ${r.patient_first_name}`}>
            {r.performance_id ? 'Fait finalement' : 'Noter'}
          </Button>
        )}
      </div>
      {open && canCare && <PerformForm row={r} facilityId={facilityId} serviceId={serviceId} onDone={() => onOpen(null)} />}
    </li>
  )
}

/** Plan de soins rangé pour agir : en retard, à faire, si besoin, puis ce qui est noté. */
export function CarePlanList({ rows, facilityId, serviceId, showPatient }: {
  rows: CarePlanRow[]
  facilityId: string
  serviceId: string
  showPatient: boolean
}) {
  const [open, setOpen] = useState<string | null>(null)
  const g = groupPlan(rows)
  const list = (items: CarePlanRow[]) => (
    <ul className="divide-y divide-slate-100">
      {items.map((r) => (
        <Care key={rowKey(r)} row={r} showPatient={showPatient} facilityId={facilityId} serviceId={serviceId}
          open={open === rowKey(r)} onOpen={setOpen} />
      ))}
    </ul>
  )
  const block = (title: string, items: CarePlanRow[], tone = 'text-slate-800', help?: ReactNode) => items.length > 0 && (
    <div>
      <h4 className={`text-sm font-semibold ${tone}`}>{title} ({items.length})</h4>
      {help && <p className="text-xs text-slate-600">{help}</p>}
      {list(items)}
    </div>
  )
  return (
    <div className="space-y-4">
      {rows.length > 0 && rows[0].total_count > rows.length && (
        <p role="alert" className="text-sm font-semibold text-red-800">
          Liste coupée : {rows.length} lignes sur {rows[0].total_count}. Ouvrez les patients un par un pour tout voir.
        </p>
      )}
      {rows.length === 0 && <p className="text-sm text-slate-600">Aucun soin prévu ni noté sur cette période.</p>}
      {block('En retard', g.overdue, 'text-red-800')}
      {block('À faire', g.todo)}
      {block('Si besoin', g.asNeeded)}
      {block('Arrêtés', g.closed, 'text-slate-600', 'Plus à faire. Notez seulement un soin déjà donné.')}
      {block('Notés', g.noted, 'text-emerald-900')}
    </div>
  )
}
