import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { DEMO_TIMEZONE } from '@/core/config/app'
import { ageInYears } from '@/core/format/dates'
import { moduleColorVar, type ModuleColor } from '@/core/navigation/modules'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { formatTime } from '@/modules/appointments/components/appointmentDisplay'
import { useEncounterOpenInvoice, useEncounterPaidInvoice, useVisitBilling } from '@/modules/cash/hooks/useCash'
import { formatWait, ticketPatientName, ticketSexAge } from '../components/queueDisplay'
import { ReorientForm } from '../components/ReorientForm'
import { useCallNext, useNow, useQueueBoard, useQueueList, useTicketAction } from '../hooks/useQueues'
import type { BoardTicket, Queue } from '../types'

/**
 * Postes dont le travail se fait dans un écran dédié : le bouton principal y mène,
 * et l'écran termine le passage lui-même à l'enregistrement.
 */
interface QueueTask {
  label: string
  permission: string
  href: (t: BoardTicket, next: Queue | null) => string
  /** Le passage peut-il se terminer sans faire la tâche ? (non pour la caisse : il faut payer) */
  canSkip: boolean
}
const QUEUE_TASKS: Record<string, QueueTask> = {
  VITALS: {
    label: 'Saisir les constantes',
    permission: 'vitals.create',
    canSkip: true,
    href: (t, next) => {
      const params = new URLSearchParams({ patient: t.patient_id, venue: t.encounter_id, ticket: t.ticket_id })
      if (next) params.set('suite', next.name)
      return `/constantes/saisie?${params.toString()}`
    },
  },
  CASHIER: {
    label: 'Facturer',
    permission: 'billing.create',
    canSkip: false,
    href: (t, next) => {
      const params = new URLSearchParams({ patient: t.patient_id, venue: t.encounter_id, ticket: t.ticket_id })
      if (next) params.set('suite', next.name)
      return `/caisse/facturer?${params.toString()}`
    },
  },
  // Le passage chez le médecin se termine par la signature de la consultation.
  CONSULTATION: {
    label: 'Consulter',
    permission: 'consultation.create',
    canSkip: false,
    href: (t) => {
      const params = new URLSearchParams({ ticket: t.ticket_id, venue: t.encounter_id })
      return `/consultations/nouvelle?${params.toString()}`
    },
  },
}

/** Couleur de chaque poste, reprise des modules correspondants. */
const QUEUE_COLORS: Record<string, ModuleColor> = {
  VITALS: 'vitals',
  CASHIER: 'cash',
  CONSULTATION: 'consultation',
}

function UrgentBadge() {
  return <span className="rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-bold text-white">URGENT</span>
}

/** Rendez-vous du patient : l'heure prévue et le praticien attendu. */
function AppointmentLine({ ticket: t }: { ticket: BoardTicket }) {
  if (!t.appointment_at) return null
  return (
    <p className="text-xs font-semibold text-slate-800">
      Rendez-vous {formatTime(t.appointment_at)}{t.appointment_practitioner_name ? ` · ${t.appointment_practitioner_name}` : ''}
    </p>
  )
}

/** Type de venue : la consultation que le patient vient chercher. */
function VisitTypeLine({ ticket: t, forOther }: { ticket: BoardTicket; forOther: boolean }) {
  if (!t.visit_type_name) return null
  return (
    <p className="text-xs font-medium text-slate-800">
      {t.visit_type_name}{forOther && <span className="font-normal text-slate-600"> · pour un autre praticien</span>}
    </p>
  )
}

export interface BoardMessage {
  text: string
  tone: 'info' | 'error'
}

interface ColumnProps {
  queue: Queue
  nextQueue: Queue | null
  tickets: BoardTicket[]
  canServe: boolean
  userId: string
  permissions: Set<string>
  now: number
  onMessage: (message: BoardMessage | null) => void
}

function QueueColumn({ queue, nextQueue, tickets, canServe, userId, permissions, now, onMessage }: ColumnProps) {
  const callNext = useCallNext()
  const action = useTicketAction()
  const busy = callNext.isPending || action.isPending
  const active = tickets.filter((t) => t.status !== 'WAITING')
  const waiting = tickets.filter((t) => t.status === 'WAITING')
  const mine = active.find((t) => t.called_by === userId)
  // Le tableau est dans l'ordre d'appel : une urgence en tête passe avant tous ; une urgence
  // absente, remise en attente, laisse passer un patient et n'est donc plus en tête.
  const urgentFirst = waiting[0]?.priority === 'URGENT'
  // Dernier patient remis en attente ici : s'il revient aussitôt, c'est qu'il n'y a personne d'autre.
  const [lastRequeued, setLastRequeued] = useState<string | null>(null)
  // Fin de venue (dernier poste) : irréversible, on demande une confirmation.
  // La confirmation vaut pour un ticket précis (si ce ticket disparaît, elle tombe).
  const [confirmEndFor, setConfirmEndFor] = useState<string | null>(null)
  const confirmEnd = mine !== undefined && confirmEndFor === mine.ticket_id
  const [reorientFor, setReorientFor] = useState<string | null>(null)
  const reorienting = mine !== undefined && reorientFor === mine.ticket_id
  const style = { '--mod': moduleColorVar(QUEUE_COLORS[queue.code] ?? 'queue') } as CSSProperties
  const completeLabel = nextQueue ? `Terminer, envoyer à : ${nextQueue.name}` : 'Terminer la venue'
  const task = QUEUE_TASKS[queue.code]
  // À la caisse : la venue a-t-elle déjà été payée (depuis la fiche, ou sans terminer le passage) ?
  const isCashier = queue.serve_permission === 'payment.create'
  const paid = useEncounterPaidInvoice(
    mine?.encounter_id ?? '',
    isCashier && mine?.status === 'IN_SERVICE' && permissions.has('billing.view'),
  )
  // Payé, puis réorienté vers une consultation plus chère : il reste un complément (ou sa facture) à régler.
  const paying = isCashier && mine?.status === 'IN_SERVICE' ? mine.encounter_id : ''
  const billing = useVisitBilling(permissions.has('billing.create') ? paying : '')
  const openInvoice = useEncounterOpenInvoice(permissions.has('billing.view') ? paying : '')
  const complement = isCashier ? (billing.data?.complement ?? null) : null
  const paidInvoice = isCashier && !complement && !openInvoice.data ? (paid.data ?? null) : null
  const taskAvailable = task !== undefined && permissions.has(task.permission) && paidInvoice === null

  function run(kind: 'call' | 'start' | 'requeue' | 'complete', ticket: BoardTicket) {
    onMessage(null)
    setConfirmEndFor(null)
    action.mutate(
      { action: kind, ticketId: ticket.ticket_id },
      {
        onSuccess: () => {
          setLastRequeued(kind === 'requeue' ? ticket.ticket_id : null)
          if (kind !== 'complete') return
          onMessage({
            tone: 'info',
            text: nextQueue
              ? `N° ${ticket.daily_number} envoyé à : ${nextQueue.name}.`
              : `Venue du N° ${ticket.daily_number} terminée.`,
          })
        },
        onError: (e) => onMessage({ tone: 'error', text: e.message }),
      },
    )
  }

  function handleCallNext() {
    onMessage(null)
    callNext.mutate(queue.id, {
      onSuccess: (ticket) => {
        setLastRequeued(null)
        // La base laisse à chaque praticien les patients qui ont rendez-vous avec lui.
        // La base laisse aussi à chacun les patients de son type de venue, tant qu'un praticien présent les reçoit.
        const consulting = queue.serve_permission === 'consultation.create'
        const otherType = consulting && waiting.some((t) => t.ticket_id !== ticket?.id && !t.for_me)
        const reserved = queue.serve_permission === 'consultation.create' && waiting.some((t) => t.ticket_id !== ticket?.id
          && t.appointment_practitioner_id && t.appointment_practitioner_id !== userId)
        if (!ticket) {
          onMessage({
            tone: 'info',
            text: otherType
              ? 'Les patients qui attendent viennent pour un autre praticien. Pour en recevoir un quand même, cliquez sur « Appeler » à côté de son nom.'
              : reserved
              ? 'Les patients qui attendent ont rendez-vous avec un autre praticien. Pour en recevoir un quand même, cliquez sur « Appeler » à côté de son nom.'
              : `Personne n’attend à : ${queue.name}.`,
          })
        } else if (ticket.id === lastRequeued) {
          onMessage({
            tone: 'info',
            text: otherType
              ? 'Le même patient est rappelé : les autres viennent pour un autre praticien. Pour en recevoir un quand même, remettez ce patient en attente, puis cliquez sur « Appeler » à côté du nom voulu.'
              : reserved
              ? 'Le même patient est rappelé : les autres ont rendez-vous avec un autre praticien. Pour en recevoir un quand même, remettez ce patient en attente, puis cliquez sur « Appeler » à côté du nom voulu.'
              : 'Le même patient est rappelé : personne d’autre n’attend.',
          })
        }
      },
      onError: (e) => onMessage({ tone: 'error', text: e.message }),
    })
  }

  return (
    <section style={style} aria-labelledby={`queue-${queue.id}`} className="flex min-h-0 flex-col rounded-sm border border-slate-200">
      <header className="flex items-center gap-2 bg-(--mod) px-3 py-2 text-white">
        <h2 id={`queue-${queue.id}`} className="font-semibold">{queue.name}</h2>
        <span className="ml-auto text-sm" aria-live="polite">{waiting.length} en attente</span>
      </header>

      {canServe && (
        <div className="border-b border-slate-200 p-3">
          {mine ? (
            <div className="space-y-2">
              <p className="text-sm text-slate-700">
                Votre patient : <span className="font-semibold text-slate-900">N° {mine.daily_number} · {ticketPatientName(mine)}</span>
              </p>
              <VisitTypeLine ticket={mine} forOther={queue.code === 'CONSULTATION' && mine.priority !== 'URGENT' && !mine.for_me} />
              {reorienting ? (
                <ReorientForm
                  facilityId={queue.facility_id}
                  encounterId={mine.encounter_id}
                  currentTypeId={mine.visit_type_id}
                  patientName={`N° ${mine.daily_number}`}
                  onDone={(text) => { setReorientFor(null); onMessage({ tone: 'info', text }) }}
                  onCancel={() => setReorientFor(null)}
                />
              ) : (
              <div className="flex flex-wrap gap-2">
                {mine.status === 'CALLED' ? (
                  <>
                    <Button variant="module" disabled={busy} onClick={() => run('start', mine)}>Patient présent</Button>
                    <Button variant="outline" disabled={busy} onClick={() => run('requeue', mine)}>Absent, remettre en attente</Button>
                  </>
                ) : nextQueue || confirmEnd || (taskAvailable && !task.canSkip) ? (
                  <>
                    {taskAvailable && !confirmEnd && (
                      <Link
                        to={complement ? `${task.href(mine, nextQueue)}&complement=${mine.encounter_id}` : task.href(mine, nextQueue)}
                        className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--mod)"
                      >
                        {complement ? 'Encaisser le complément' : task.label}
                      </Link>
                    )}
                    {/* Patiente enceinte : la sage-femme ou le gynécologue fait la CPN au lieu d'une consultation. */}
                    {queue.code === 'CONSULTATION' && mine.gender === 'F' && ageInYears(mine.birth_date) >= 10
                      && permissions.has('maternity.follow_pregnancy') && !confirmEnd && (
                      <Link
                        to={`/maternite/grossesses/nouvelle?${new URLSearchParams({ patient: mine.patient_id, ticket: mine.ticket_id, venue: mine.encounter_id }).toString()}`}
                        className="inline-flex min-h-9 items-center rounded-sm border border-(--mod) px-3 py-2 text-sm font-medium text-(--mod) hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--mod)"
                      >
                        Faire la CPN
                      </Link>
                    )}
                    {(confirmEnd || !taskAvailable || task.canSkip) && (
                      <Button variant={taskAvailable && !confirmEnd ? 'outline' : 'module'} disabled={busy} onClick={() => run('complete', mine)}>
                        {confirmEnd
                          ? 'Confirmer : terminer la venue'
                          : paidInvoice && nextQueue
                            ? `Déjà payé (${paidInvoice}), envoyer à : ${nextQueue.name}`
                            : taskAvailable && nextQueue
                              ? `Terminer sans saisie, envoyer à : ${nextQueue.name}`
                              : completeLabel}
                      </Button>
                    )}
                    {/* Le patient s'éloigne un moment (chercher de l'argent…) : il laisse passer le suivant. */}
                    {!confirmEnd && (
                      <Button variant="outline" disabled={busy} onClick={() => run('requeue', mine)}>Remettre en attente</Button>
                    )}
                    {confirmEnd && (
                      <Button variant="outline" onClick={() => setConfirmEndFor(null)}>Retour</Button>
                    )}
                  </>
                ) : (
                  <Button variant="module" disabled={busy} onClick={() => setConfirmEndFor(mine.ticket_id)}>{completeLabel}</Button>
                )}
                {/* Mauvaise consultation constatée ici : le patient repart vers le bon praticien. Pas à la caisse. */}
                {!isCashier && !confirmEnd && (
                  <Button variant="outline" disabled={busy} onClick={() => { onMessage(null); setReorientFor(mine.ticket_id) }}>Réorienter</Button>
                )}
              </div>
              )}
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
                <VisitTypeLine ticket={t} forOther={false} />
                <AppointmentLine ticket={t} />
                {/* Un collègue a appelé ce patient puis s'est absenté : on peut le remettre en attente. */}
                {canServe && t.status === 'CALLED' && t.called_by !== userId && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run('requeue', t)}
                    aria-label={`Remettre en attente ${ticketPatientName(t)}`}
                    className="mt-1 rounded-sm text-xs font-medium text-(--mod) underline hover:bg-slate-100 disabled:opacity-50"
                  >
                    Remettre en attente
                  </button>
                )}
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
                    {/* « Rendez-vous » est déjà dit par la ligne suivante. */}
                    {t.reason && !(t.appointment_at && t.reason === 'Rendez-vous') ? ` · ${t.reason}` : ''}
                  </p>
                  <VisitTypeLine ticket={t} forOther={canServe && queue.code === 'CONSULTATION' && t.priority !== 'URGENT' && !t.for_me} />
                  <AppointmentLine ticket={t} />
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-slate-700" title="Temps depuis l’arrivée dans cette file">{formatWait(t.enqueued_at, now)}</span>
                  {/* Appel d'un patient précis ; jamais devant une urgence qui attend. */}
                  {canServe && !mine && (t.priority === 'URGENT' || !urgentFirst) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run('call', t)}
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
  const [message, setMessage] = useState<BoardMessage | null>(null)
  const permissions = new Set(user?.permissions ?? [])
  const canCall = permissions.has('queue.call')

  // Erreur bloquante seulement s'il n'y a rien à montrer.
  const error = (!queues.data && queues.error) || (!board.data && board.error) || null
  const queueList = queues.data ?? []
  const tickets = board.data ?? []
  return (
    <ModulePage color="queue" title="File d'attente" icon="queue">
      {message && (
        <p
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={`mb-3 rounded-sm border p-2 text-sm ${
            message.tone === 'error' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-sky-200 bg-sky-50 text-sky-900'
          }`}
        >
          {message.text}
        </p>
      )}
      {/* Lecture en échec mais données déjà affichées : on garde le tableau et on prévient. */}
      {board.isError && board.data && (
        <p role="alert" className="mb-3 rounded-sm border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          Connexion perdue : tableau du {new Date(board.dataUpdatedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: DEMO_TIMEZONE })}. Nouvel essai automatique.
        </p>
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
              permissions={permissions}
              now={now}
              onMessage={setMessage}
            />
          ))}
        </div>
      )}
    </ModulePage>
  )
}
