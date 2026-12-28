import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatAge, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { CARE_LABELS } from '@/modules/hospitalization/components/careDisplay'
import { Notice, StaleNotice } from '@/modules/hospitalization/components/Parts'
import { careText, dueGroup, dueText, isFuture, rhythmText, type DueGroup } from '../components/careSheetDisplay'
import { NoteSessionForm } from '../components/NoteSessionForm'
import { useCareBoard } from '../hooks/useCareSheet'
import type { CareBoardRow } from '../types'

const GROUPS: { key: DueGroup; title: string; help?: string }[] = [
  { key: 'late', title: 'En retard' },
  { key: 'today', title: 'À faire aujourd’hui' },
  { key: 'missed', title: 'Pas revenu depuis plus de 3 jours', help: 'Le patient n’est peut-être pas revenu : appelez-le, ou prévenez le médecin, qui peut arrêter le soin.' },
  { key: 'later', title: 'À venir' },
]

function BoardLine({ row: r, facilityId, onDone, onHold }: {
  row: CareBoardRow
  facilityId: string
  onDone: (message: string) => void
  onHold: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const canRequest = useCan('pharmacy.request')
  const name = `${r.last_name} ${r.first_name}`
  // Articles utilisés pour ce soin (registre n°102) : demande à la pharmacie liée au soin.
  const supplies = `/pharmacie/demandes/nouvelle?${new URLSearchParams({
    patient: r.patient_id, soin: r.care_id, soinLibelle: careText(r), retour: '/feuille-de-soins' }).toString()}`
  const later = isFuture(r.due_at)
  const toggle = (next: boolean) => { setOpen(next); onHold(next) }
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p>
            <Link to={`/feuille-de-soins/${r.patient_id}`} className="font-semibold text-(--mod) underline">{name}</Link>{' '}
            <span className="text-sm text-slate-600"><span className="font-mono">{r.patient_number}</span> · {formatAge(r.birth_date)}</span>
          </p>
          <p className="text-slate-900">
            <span className="mr-2 text-xs font-semibold text-(--mod)">{CARE_LABELS[r.care_type]}</span>
            <strong>{careText(r)}</strong> <span className="text-slate-700">· {rhythmText(r)}</span>
          </p>
          {r.instructions && <p className="text-sm text-slate-700">Consignes : {r.instructions}</p>}
          <p className="text-xs text-slate-600">
            {r.sessions_done} sur {r.sessions_planned} fait{r.sessions_done > 1 ? 's' : ''}
            {r.last_done_at && ` · dernier le ${formatDayTime(r.last_done_at)}`} · <strong className="text-slate-900">prévu {!r.last_done_at && !later ? 'dès maintenant' : `le ${dueText(r.due_at, r.interval_hours, formatDayTime)}`}</strong>
            {' · '}{r.doctor_name}
          </p>
          {r.ward_name && (
            <p className="text-sm font-medium text-amber-900">
              Hospitalisé ({r.ward_name}) : regardez aussi son plan de soins, le même traitement peut y être prescrit.
            </p>
          )}
          {r.phone && dueGroup(r.due_at, r.interval_hours) === 'missed' && <p className="text-sm text-slate-700">Téléphone : {r.phone}</p>}
          {r.last_not_done_at && <p className="text-sm font-medium text-amber-900">Pas fait le {formatDayTime(r.last_not_done_at)} : {r.last_not_done_reason}</p>}
        </div>
        {!open && (
          <div className="flex flex-wrap gap-2">
            {canRequest && (
              <Link to={supplies} aria-label={`Articles pour ce soin : ${r.label}, ${name}`}
                className="inline-flex min-h-10 items-center rounded-sm border border-(--mod) px-3 text-sm font-medium text-(--mod) hover:bg-slate-50">
                Articles pour ce soin
              </Link>
            )}
            <Button variant="module" aria-label={`Noter : ${r.label}, ${name}`} onClick={() => toggle(true)}>Noter le soin</Button>
          </div>
        )}
      </div>
      {open && (
        <NoteSessionForm care={{ ...r, id: r.care_id }} patientId={r.patient_id} patientName={name} facilityId={facilityId}
          onDone={(m) => { toggle(false); onDone(m) }} onClose={() => toggle(false)} />
      )}
    </li>
  )
}

/** Feuille de soins : ce que les médecins ont prescrit en consultation et qui reste à faire, tous patients confondus. */
export function CareSheetPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const board = useCareBoard(facilityId)
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  // Lignes en cours de saisie : gardées à l'écran même si un collègue note le soin entre-temps.
  const [held, setHeld] = useState<Record<string, CareBoardRow | undefined>>({})
  const status = useRef<HTMLDivElement>(null)
  const wanted = search.trim().toLowerCase()
  const fresh = board.data ?? []
  const kept = Object.values(held).filter((h): h is CareBoardRow => !!h && !fresh.some((r) => r.care_id === h.care_id))
  const rows = [...fresh, ...kept].filter((r) => held[r.care_id]
    || `${r.last_name} ${r.first_name} ${r.patient_number}`.toLowerCase().includes(wanted))
  // Une ligne en cours de saisie reste dans son groupe, même si un collègue vient de noter le soin.
  const groupOf = (r: CareBoardRow) => {
    const shown = held[r.care_id] ?? r
    return dueGroup(shown.due_at, shown.interval_hours)
  }
  return (
    <ModulePage color="consultation" title="Feuille de soins" icon="clipboard-check">
      {!facilityId ? <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p> : (
        <div className="space-y-5">
          <p className="text-sm text-slate-700">Soins prescrits en consultation et pas encore terminés. Les soins des patients hospitalisés sont dans le plan de soins de l’hospitalisation.</p>
          <TextField className="max-w-sm" label="Chercher un patient" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div ref={status} tabIndex={-1} role="status" className="outline-none">{message && <Notice tone="info">{message}</Notice>}</div>
          <StaleNotice query={board} />
          {board.isPending ? <p className="text-slate-600">Chargement…</p>
            : !board.data ? <Notice tone="error">{board.error?.message}</Notice>
              : rows.length === 0 ? <p className="text-slate-700">{wanted ? 'Aucun soin à faire pour ce patient.' : 'Aucun soin à faire.'}</p>
                : GROUPS.map(({ key, title, help }) => {
                    const list = rows.filter((r) => groupOf(r) === key)
                    return list.length > 0 && (
                      <section key={key} aria-labelledby={`group-${key}`}>
                        <h2 id={`group-${key}`} className="text-base font-semibold text-slate-800">{title} ({list.length})</h2>
                        {help && <p className="text-sm text-slate-600">{help}</p>}
                        <ul className="divide-y divide-slate-100">
                          {list.map((r) => (
                            <BoardLine key={r.care_id} row={r} facilityId={facilityId}
                              onHold={(open) => setHeld((h) => ({ ...h, [r.care_id]: open ? r : undefined }))}
                              onDone={(m) => { setMessage(m); status.current?.focus() }} />
                          ))}
                        </ul>
                      </section>
                    )
                  })}
        </div>
      )}
    </ModulePage>
  )
}
