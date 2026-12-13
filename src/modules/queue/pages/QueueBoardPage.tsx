import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { moduleColorVar, type ModuleColor } from '@/core/navigation/modules'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { formatWait, ticketPatientName, ticketSexAge } from '../components/queueDisplay'
import { useCallNext, useNow, useQueueBoard, useQueueList, useTicketAction } from '../hooks/useQueues'
import type { BoardTicket, Queue } from '../types'

/** Couleur de chaque poste, reprise des modules correspondants. */
const QUEUE_COLORS: Record<string, ModuleColor> = {
  VITALS: 'vitals',
  CASHIER: 'cash',
  CONSULTATION: 'consultation',
}

function UrgentBadge() {
  return <span className="rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-bold text-white">URGENT</span>
}

interface ColumnProps {
  queue: Queue
  nextQueue: Queue | null
  tickets: BoardTicket[]
  canServe: boolean
  userId: string
  now: number
  onMessage: (message: string | null) => void
}

function QueueColumn({ queue, nextQueue, tickets, canServe, userId, now, onMessage }: ColumnProps) {
  const callNext = useCallNext()
  const action = useTicketAction()
  const busy = callNext.isPending || action.isPending
  const active = tickets.filter((t) => t.status !== 'WAITING')
  const waiting = tickets.filter((t) => t.status === 'WAITING')
  const mine = active.find((t) => t.called_by === userId)
  const style = { '--mod': moduleColorVar(QUEUE_COLORS[queue.code] ?? 'queue') } as CSSProperties
  const completeLabel = nextQueue ? `Terminer, envoyer à : ${nextQueue.name}` : 'Terminer la venue'

  function run(kind: 'call' | 'start' | 'requeue' | 'complete', ticketId: string) {
    onMessage(null)
    action.mutate({ action: kind, ticketId }, { onError: (e) => onMessage(e.message) })
  }

  function handleCallNext() {
    onMessage(null)
    callNext.mutate(queue.id, {
      onSuccess: (ticket) => !ticket && onMessage(`Personne n’attend à : ${queue.name}.`),
      onError: (e) => onMessage(e.message),
    })
  }

  return (
    <section style={style} aria-labelledby={`queue-${queue.id}`} className="flex min-h-0 flex-col rounded-sm border border-slate-200">
      <header className="flex items-center gap-2 bg-(--mod) px-3 py-2 text-white">
        <h2 id={`queue-${queue.id}`} className="font-semibold">{queue.name}</h2>
        <span className="ml-auto text-sm">{waiting.length} en attente</span>
      </header>

      {canServe && (
        <div className="border-b border-slate-200 p-3">
          {mine ? (
            <div className="space-y-2">
              <p className="text-sm text-slate-700">
                Votre patient : <span className="font-semibold text-slate-900">N° {mine.daily_number} · {ticketPatientName(mine)}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {mine.status === 'CALLED' ? (
                  <>
                    <Button variant="module" disabled={busy} onClick={() => run('start', mine.ticket_id)}>Patient présent</Button>
                    <Button variant="outline" disabled={busy} onClick={() => run('requeue', mine.ticket_id)}>Absent, remettre en attente</Button>
                  </>
                ) : (
                  <Button variant="module" disabled={busy} onClick={() => run('complete', mine.ticket_id)}>{completeLabel}</Button>
                )}
              </div>
            </div>
          ) : (
            <Button variant="module" className="w-full" disabled={busy || waiting.length === 0} onClick={handleCallNext}>
              Appeler le suivant
            </Button>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        {active.length > 0 && (
          <ul aria-label={`Patients appelés ou en cours, ${queue.name}`} className="divide-y divide-slate-100 bg-slate-50">
            {active.map((t) => (
              <li key={t.ticket_id} className="px-3 py-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-(--mod)">N° {t.daily_number}</span>
                  <Link to={`/patients/${t.patient_id}`} className="font-medium text-slate-900 hover:underline">{ticketPatientName(t)}</Link>
                  {t.priority === 'URGENT' && <UrgentBadge />}
                </div>
                <p className="text-slate-600">
                  {t.status === 'CALLED' ? 'Appelé' : 'En cours'}
                  {t.called_by_name ? ` par ${t.called_by_name}` : ''} · {formatWait(t.status === 'CALLED' ? t.called_at : t.started_at, now)}
                </p>
              </li>
            ))}
          </ul>
        )}
        {waiting.length === 0 ? (
          <p className="p-3 text-sm text-slate-500">Personne n’attend.</p>
        ) : (
          <ol aria-label={`Patients en attente, ${queue.name}`} className="divide-y divide-slate-100">
            {waiting.map((t) => (
              <li key={t.ticket_id} className="flex items-start gap-2 px-3 py-2 text-sm">
                <span className="w-12 shrink-0 font-mono font-semibold text-(--mod)">N° {t.daily_number}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link to={`/patients/${t.patient_id}`} className="font-medium text-slate-900 hover:underline">{ticketPatientName(t)}</Link>
                    {t.priority === 'URGENT' && <UrgentBadge />}
                    {t.no_show_count > 0 && (
                      <span className="rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">
                        absent {t.no_show_count}×
                      </span>
                    )}
                  </div>
                  <p className="text-slate-600">
                    {ticketSexAge(t)}
                    {t.reason ? ` · ${t.reason}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-slate-700" title="Temps depuis l’arrivée dans cette file">{formatWait(t.enqueued_at, now)}</span>
                  {canServe && !mine && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run('call', t.ticket_id)}
                      aria-label={`Appeler ${ticketPatientName(t)}`}
                      className="rounded-sm px-1.5 text-xs font-medium text-(--mod) underline hover:bg-slate-100 disabled:opacity-50"
                    >
                      Appeler
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}

/** Tableau des files d'attente de l'établissement, mis à jour en temps réel. */
export function QueueBoardPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const queues = useQueueList(facilityId)
  const board = useQueueBoard(facilityId)
  const now = useNow()
  const [message, setMessage] = useState<string | null>(null)
  const permissions = new Set(user?.permissions ?? [])
  const canCall = permissions.has('queue.call')

  const error = queues.error ?? board.error
  const queueList = queues.data ?? []
  const tickets = board.data ?? []
  return (
    <ModulePage color="queue" title="File d'attente" icon="queue">
      {message && (
        <p role="alert" className="mb-3 rounded-sm border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">{message}</p>
      )}
      {!facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : queues.isPending || board.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : error ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : queueList.length === 0 ? (
        <p className="text-slate-700">Aucune file d’attente n’est paramétrée pour cet établissement.</p>
      ) : (
        <div className="grid h-full min-h-0 grid-cols-1 gap-4 lg:grid-cols-3">
          {queueList.map((queue, index) => (
            <QueueColumn
              key={queue.id}
              queue={queue}
              nextQueue={queueList[index + 1] ?? null}
              tickets={tickets.filter((t) => t.queue_id === queue.id)}
              canServe={canCall && permissions.has(queue.serve_permission)}
              userId={user?.userId ?? ''}
              now={now}
              onMessage={setMessage}
            />
          ))}
        </div>
      )}
    </ModulePage>
  )
}
