import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import type { CarePlanRow } from '../types'
import {
  asNeededState, asNeededText, canNote, CARE_LABELS, groupOf, homonyms, isStopped, lateText, rowKey, sameDose, SOURCE_LABELS, type PlanGroup,
} from './careDisplay'
import { isNoAllergy, rowName, rowSexAge, stayPath } from './hospitalizationDisplay'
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
        {r.dose_given && (sameDose(r.dose_given, r.dose)
          ? ` · ${r.dose_given}` : <strong className="text-red-800"> · donné {r.dose_given}, prescrit {r.dose}</strong>)}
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

interface CareProps {
  row: CarePlanRow
  group: PlanGroup
  showPatient: boolean
  homonym: boolean
  facilityId: string
  serviceId: string
  open: boolean
  /** La ligne a disparu du plan pendant la saisie (notée par un collègue, prescription changée). */
  gone: boolean
  onOpen: () => void
  onClose: (saved: boolean) => void
}

function Care({ row: r, group, showPatient, homonym, facilityId, serviceId, open, gone, onOpen, onClose }: CareProps) {
  const canCare = useCan('hospitalization.care')
  const stopped = !r.performance_id && isStopped(r)
  const need = r.schedule_type === 'AS_NEEDED' && !r.performance_id && !stopped ? asNeededState(r) : null
  return (
    <li className="py-2">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="w-24 shrink-0">
          <p className="font-semibold tabular-nums">{r.planned_at ? formatDayTime(r.planned_at) : 'Si besoin'}</p>
          {group === 'overdue' && r.planned_at && <p className="text-xs font-semibold text-red-800">{lateText(r.planned_at)}</p>}
        </div>
        <div className="min-w-0 flex-1">
          {showPatient && (
            <p className="text-sm">
              <span className="font-mono text-xs font-semibold">{r.bed_code ?? '—'}</span>{' '}
              <Link to={stayPath(r.admission_id)} className="font-semibold underline">{rowName(r)}</Link>
              <span className="ml-1 text-xs text-slate-600">{rowSexAge(r)}</span>
              {homonym && <span className="ml-1 rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">Homonyme : {r.patient_number}</span>}
              {r.patient_deceased && <> <DeceasedBadge /></>}
              {r.allergies === null
                ? <span className="ml-2 font-semibold text-amber-900">Allergies pas demandées</span>
                : !isNoAllergy(r.allergies) && <span className="ml-2 font-semibold text-red-800">Allergie : {r.allergies}</span>}
            </p>
          )}
          {stopped && <p className="text-sm font-bold text-red-800">ARRÊTÉ : ne pas donner</p>}
          <p className="text-sm text-slate-900">
            <strong>{r.label}</strong>{r.dose && `, ${r.dose}`}{r.route && `, ${r.route}`}
            <span className="ml-1 text-xs text-slate-600">{CARE_LABELS[r.care_type]}</span>
          </p>
          {r.schedule_type === 'AS_NEEDED' && !r.performance_id && <p className="text-xs text-slate-700">{asNeededText(r)}</p>}
          {need && <p className={`text-sm font-semibold ${need.ok ? 'text-emerald-900' : 'text-red-800'}`}>{need.text}</p>}
          {r.instructions && !r.performance_id && <p className="text-xs text-slate-700">{r.instructions}</p>}
          {r.last_done_at && !r.performance_id && <p className="text-xs text-slate-600">Dernière fois : {formatDayTime(r.last_done_at)}</p>}
          {r.performance_id && <Outcome row={r} />}
        </div>
        {canCare && !open && (!r.performance_id || (r.outcome === 'NOT_DONE' && r.planned_at)) && canNote(r) && (
          <Button variant={stopped || r.performance_id ? 'outline' : 'module'} onClick={onOpen}
            aria-label={`${r.performance_id ? 'Fait finalement' : 'Noter'} : ${r.label}${r.planned_at ? `, ${formatDayTime(r.planned_at)}` : ''}, ${r.patient_last_name} ${r.patient_first_name}`}>
            {r.performance_id ? 'Fait finalement' : 'Noter'}
          </Button>
        )}
      </div>
      {open && canCare && <PerformForm row={r} facilityId={facilityId} serviceId={serviceId} gone={gone} onClose={onClose} />}
    </li>
  )
}

const GROUPS: { id: PlanGroup; title: string; tone?: string; help?: string }[] = [
  { id: 'overdue', title: 'En retard', tone: 'text-red-800' },
  { id: 'now', title: 'À faire maintenant' },
  { id: 'later', title: 'Plus tard' },
  { id: 'asNeeded', title: 'Si besoin' },
  { id: 'stopped', title: 'Arrêtés', tone: 'text-red-800', help: 'Ne plus donner. Notez seulement un soin déjà donné avant l’arrêt.' },
  { id: 'noted', title: 'Notés', tone: 'text-emerald-900' },
]

/** Plan de soins rangé pour agir : en retard, à faire, si besoin, arrêté, puis ce qui est noté. */
export function CarePlanList({ rows, facilityId, serviceId, showPatient, serviceName }: {
  rows: CarePlanRow[]
  facilityId: string
  serviceId: string
  showPatient: boolean
  serviceName?: string
}) {
  // La ligne en cours de saisie garde sa place : le plan relu chaque minute ne doit pas vider le formulaire.
  const [open, setOpen] = useState<{ row: CarePlanRow; group: PlanGroup } | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const openKey = open && rowKey(open.row)
  const gone = open !== null && !rows.some((r) => rowKey(r) === openKey)
  const placed = (gone ? [open.row, ...rows] : rows).map((row) => ({ row, group: rowKey(row) === openKey && open ? open.group : groupOf(row) }))
  const same = showPatient ? homonyms(rows) : new Set<string>()
  return (
    <div className="space-y-4">
      <div role="status">{saved && <p className="rounded-sm border border-emerald-300 bg-emerald-50 p-2 text-sm font-semibold text-emerald-900">{saved}</p>}</div>
      {rows.length > 0 && rows[0].total_count > rows.length && (
        <p role="alert" className="text-sm font-semibold text-red-800">
          Liste coupée : {rows.length} lignes sur {rows[0].total_count}. {showPatient ? 'Ouvrez les patients un par un pour tout voir.' : 'Choisissez une période plus courte.'}
        </p>
      )}
      {placed.length === 0 && <p className="text-sm text-slate-600">Aucun soin prévu ni noté sur cette période{serviceName && ` pour ${serviceName}`}.</p>}
      {GROUPS.map(({ id, title, tone = 'text-slate-800', help }) => {
        const items = placed.filter((p) => p.group === id)
        if (id === 'noted') items.reverse()
        return items.length > 0 && (
          <div key={id}>
            <h4 className={`text-sm font-semibold ${tone}`}>{title} ({items.length})</h4>
            {help && <p className="text-xs text-slate-600">{help}</p>}
            <ul className="divide-y divide-slate-100">
              {items.map(({ row, group }) => {
                const key = rowKey(row)
                return (
                  <Care key={key} row={row} group={group} showPatient={showPatient} homonym={same.has(row.patient_id)} facilityId={facilityId}
                    serviceId={serviceId} open={key === openKey} gone={gone && key === openKey}
                    onOpen={() => { setSaved(null); setOpen({ row, group }) }}
                    onClose={(ok) => { setOpen(null); setSaved(ok ? `Noté : ${row.label}, ${rowName(row)}.` : null) }} />
                )
              })}
            </ul>
          </div>
        )
      })}
    </div>
  )
}
