import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { isNoAllergy } from '@/modules/hospitalization/components/hospitalizationDisplay'
import { Notice, StaleNotice } from '@/modules/hospitalization/components/Parts'
import { useNow } from '@/modules/queue/hooks/useQueues'
import {
  ARRIVAL_LABELS, arrivalPath, formatMinutes, groupBoard, identityPath, LEVEL_EDGES, minutesBetween, triagePath, visitName, visitSexAge, waitingLimit,
} from '../components/emergencyDisplay'
import { LevelBadge, UnknownBadge } from '../components/Parts'
import { recordPath } from '../components/recordDisplay'
import { OpenConsultationButton } from '../components/RecordPanels'
import { WaitingActions } from '../components/WaitingActions'
import { useBoard } from '../hooks/useEmergency'
import { usePendingOrders } from '../hooks/useRecord'
import type { ArrivalMode, BoardRow } from '../types'

const LINK_BUTTON = 'inline-flex min-h-9 items-center rounded-sm px-3 py-1.5 text-sm font-medium'

function VisitCard({ row, now, onDone }: { row: BoardRow; now: number; onDone: (message: string) => void }) {
  const canTriage = useCan('emergency.triage')
  const canTreat = useCan('emergency.treat')
  const canRegister = useCan('emergency.register')
  const canOpenPatient = useCan('patient.view')
  const canOpenRecord = useCan('emergency.view_record')
  const [acting, setActing] = useState(false)
  const name = visitName(row)
  const limit = waitingLimit(row, now)
  const waiting = row.status === 'WAITING'
  const canAct = waiting && (canTriage || canTreat || (canRegister && !row.triage_level))
  return (
    <li className={`rounded-sm border border-l-8 border-slate-200 bg-white p-3 ${LEVEL_EDGES[row.triage_level ?? 0]}`}>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
        <div className="min-w-64 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            {canOpenRecord || canOpenPatient
              ? <Link to={canOpenRecord ? recordPath(row.visit_id) : `/patients/${row.patient_id}`} className="font-semibold text-slate-900 underline">{name}</Link>
              : <span className="font-semibold text-slate-900">{name}</span>}
            <LevelBadge level={row.triage_level} name={row.triage_name} />
            {row.identity_pending && <UnknownBadge />}
          </p>
          <p className="text-xs text-slate-600">
            {visitSexAge(row)} · <span className="font-mono">{row.visit_number}</span>
          </p>
          <p className="mt-1 text-sm text-slate-800">{row.reason}</p>
          {row.allergies && (
            <p className={`text-sm ${isNoAllergy(row.allergies) ? 'text-slate-600' : 'font-semibold text-red-800'}`}>Allergies : {row.allergies}</p>
          )}
        </div>
        <div className="w-56 text-sm text-slate-700">
          <p>Arrivé le {formatDayTime(row.arrived_at)}</p>
          <p className="text-xs text-slate-600">{ARRIVAL_LABELS[row.arrival_mode as ArrivalMode]}</p>
          <p>Présent depuis {formatMinutes(minutesBetween(row.arrived_at, now))}</p>
          {limit && <p className={limit.late ? 'font-bold text-red-800' : 'font-medium text-slate-900'}>{limit.text}</p>}
        </div>
        <div className="w-44 text-sm text-slate-700">
          <p>{row.location ? `Place : ${row.location}` : 'Place non indiquée'}</p>
          {row.doctor_name && <p>{row.doctor_name}</p>}
          {row.observation_since && <p className="font-medium">En observation depuis {formatMinutes(minutesBetween(row.observation_since, now))}</p>}
          {row.reserved_bed && <p>Lit réservé : {row.reserved_bed}</p>}
        </div>
        <div className="flex flex-wrap items-start justify-end gap-2">
          {waiting && canTreat && <OpenConsultationButton mode="start" visit={{ id: row.visit_id, updatedAt: row.updated_at }} name={name} />}
          {canOpenRecord && !waiting && (
            <Link to={recordPath(row.visit_id)} aria-label={`Ouvrir le dossier : ${name}`} className={`${LINK_BUTTON} bg-(--mod) text-white hover:brightness-95`}>
              Ouvrir le dossier
            </Link>
          )}
          {canTriage && row.outcome !== 'DECEASED' && (
            <Link to={triagePath(row.visit_id)} aria-label={`${row.triage_level ? 'Trier de nouveau' : 'Trier'} : ${name}`}
              className={`${LINK_BUTTON} ${row.triage_level ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50' : 'bg-(--mod) text-white hover:brightness-95'}`}>
              {row.triage_level ? 'Trier de nouveau' : 'Trier'}
            </Link>
          )}
          {row.identity_pending && (canTriage || canTreat) && (
            <Link to={identityPath(row.visit_id)} aria-label={`Compléter l’identité : ${name}`}
              className={`${LINK_BUTTON} border border-slate-300 bg-white text-slate-800 hover:bg-slate-50`}>
              Compléter l’identité
            </Link>
          )}
          {canAct && !acting && <Button variant="outline" aria-label={`Autres actions : ${name}`} onClick={() => setActing(true)}>Autres actions</Button>}
        </div>
      </div>
      {canAct && acting && (
        <div className="mt-3 border-t border-slate-200 pt-3">
          <WaitingActions row={row} onDone={(m) => { setActing(false); onDone(m) }} onClose={() => setActing(false)} />
        </div>
      )}
    </li>
  )
}

/** Ordres oraux donnés en mon nom, à confirmer même si le patient est parti. */
function PendingOrders({ doctorId }: { doctorId: string }) {
  const { data = [], isError, error } = usePendingOrders(doctorId, true)
  if (isError) return <Notice tone="error">Ordres oraux à confirmer illisibles : {error.message}</Notice>
  if (data.length === 0) return null
  return (
    <section aria-labelledby="pending-orders" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-slate-900">
      <h2 id="pending-orders" className="font-semibold">Ordres oraux donnés en votre nom, à confirmer ({data.length})</h2>
      <ul className="list-disc pl-5">
        {data.map((o) => (
          <li key={o.id}><Link to={recordPath(o.visitId)} className="underline">{o.patientName}</Link> : {o.label}, le {formatDayTime(o.performedAt)}</li>
        ))}
      </ul>
    </section>
  )
}

/** Tableau des urgences : à trier, en attente du médecin (du plus grave au moins grave), pris en charge, sur le départ. */
export function EmergencyBoardPage() {
  const { user } = useAuth()
  const canRegister = useCan('emergency.register')
  const canTreat = useCan('emergency.treat')
  const canSet = useCan('admin.manage_settings')
  const facilityId = user?.facilityId ?? ''
  const board = useBoard(facilityId)
  const now = useNow(15_000)
  // Message de l'écran précédent, montré une fois (il ne doit pas revenir au rechargement).
  const arrived = (useLocation().state as { message?: string } | null)?.message
  const navigate = useNavigate()
  const [message, setMessage] = useState(arrived)
  useEffect(() => {
    if (arrived) void navigate('.', { replace: true, state: null })
  }, [arrived, navigate])
  return (
    <ModulePage color="emergency" title="Urgences" icon="alert">
      {!facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : (
        <div className="space-y-6">
          {message && <Notice tone="info">{message}</Notice>}
          <div className="flex flex-wrap items-center gap-3">
            {canRegister && (
              <>
                <Link to={arrivalPath()} className={`${LINK_BUTTON} bg-(--mod) text-white hover:brightness-95`}>Enregistrer une arrivée</Link>
                <Link to="/urgences/inconnu" className={`${LINK_BUTTON} border border-slate-300 bg-white text-slate-800 hover:bg-slate-50`}>Patient inconnu</Link>
              </>
            )}
            {canSet && <Link to="/urgences/reglages" className="text-sm underline">Réglages du tri</Link>}
            {board.data && <p className="ml-auto text-sm text-slate-700">{board.data.length} patient{board.data.length > 1 ? 's' : ''} aux urgences</p>}
          </div>
          {canTreat && user && <PendingOrders doctorId={user.userId} />}
          <StaleNotice query={board} />
          {board.isError && !board.data && <Notice tone="error">{board.error.message}</Notice>}
          {board.isPending && <p className="text-sm text-slate-600">Chargement…</p>}
          {board.data && groupBoard(board.data).map((g) => (
            <section key={g.key} aria-labelledby={`urg-${g.key}`}>
              <h2 id={`urg-${g.key}`} className="mb-2 text-base font-semibold text-slate-800">{g.title} ({g.rows.length})</h2>
              {g.rows.length === 0
                ? <p className="text-sm text-slate-600">{g.empty}</p>
                : <ul className="space-y-2">{g.rows.map((r) => <VisitCard key={r.visit_id} row={r} now={now} onDone={setMessage} />)}</ul>}
            </section>
          ))}
        </div>
      )}
    </ModulePage>
  )
}
