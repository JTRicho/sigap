import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa, parseAmount } from '@/modules/cash/components/money'
import { useSessionPayments } from '@/modules/cash/hooks/useCash'
import type { SessionPayment } from '@/modules/cash/types'
import { DifferenceText } from '../components/DifferenceText'
import { FinanceTabs } from '../components/FinanceTabs'
import { useCancelInvoice, useForceCloseSession, useSession, useValidateSession } from '../hooks/useFinance'
import type { SessionSummary } from '../types'

const STATUS_LABELS: Record<string, string> = { OPEN: 'Ouverte', CLOSED: 'Clôturée, à valider', VALIDATED: 'Validée' }

/** Annulation d'une facture et de son paiement, motif obligatoire. */
function CancelRow({ payment, onDone, onBack }: { payment: SessionPayment; onDone: (text: string) => void; onBack: () => void }) {
  const cancel = useCancelInvoice()
  const [reason, setReason] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!reason.trim()) return setLocalError('Indiquez le motif de l’annulation.')
    if (!payment.invoice_id) return
    setLocalError(null)
    cancel
      .mutateAsync({ invoiceId: payment.invoice_id, reason })
      .then(() => onDone(`Facture ${payment.invoice_number} annulée. Rendez ${formatFcfa(payment.amount)} au patient.`))
      .catch(() => undefined) // le refus s'affiche via cancel.error
  }

  return (
    <tr>
      <td colSpan={6} className="bg-red-50 p-3">
        <form onSubmit={submit} className="max-w-lg space-y-2" noValidate>
          <p className="text-sm text-slate-800">
            Annuler la facture <span className="font-mono">{payment.invoice_number}</span> de {payment.patient_name} ({formatFcfa(payment.amount)}) ?
            Le paiement sera annulé aussi : la somme doit être rendue au patient. Rien n’est effacé, l’annulation reste visible.
          </p>
          <TextField label="Motif de l’annulation" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
          {(localError ?? cancel.error?.message) && (
            <p role="alert" className="text-sm text-red-800">{localError ?? cancel.error?.message}</p>
          )}
          <div className="flex gap-2">
            <Button type="submit" variant="module" disabled={cancel.isPending}>Confirmer l’annulation</Button>
            <Button variant="outline" onClick={onBack}>Retour</Button>
          </div>
        </form>
      </td>
    </tr>
  )
}

function PaymentsTable({ session, onNotice }: { session: SessionSummary; onNotice: (text: string) => void }) {
  const { user } = useAuth()
  const canCancelInvoice = useCan('billing.cancel')
  const canCancelPayment = useCan('payment.cancel')
  const canCancel = canCancelInvoice && canCancelPayment
  const payments = useSessionPayments(session.id)
  const [cancelling, setCancelling] = useState<string | null>(null)
  const list = payments.data ?? []

  if (payments.isPending) return <p className="text-slate-600">Chargement…</p>
  if (payments.isError) return <p role="alert" className="text-red-800">{payments.error.message}</p>
  if (list.length === 0) return <p className="text-slate-600">Aucun encaissement dans cette session.</p>
  return (
    <table className="w-full text-left text-sm">
      <thead className="border-b border-slate-200 text-slate-600">
        <tr>
          <th className="py-1.5 pr-3 font-medium">Heure</th>
          <th className="py-1.5 pr-3 font-medium">Patient</th>
          <th className="py-1.5 pr-3 font-medium">Mode</th>
          <th className="py-1.5 pr-3 text-right font-medium">Montant</th>
          <th className="py-1.5 pr-3 font-medium">Facture</th>
          <th className="py-1.5 font-medium"><span className="sr-only">Action</span></th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {list.map((p) => {
          const cancellable = canCancel && session.status === 'OPEN' && p.status === 'COMPLETED' && p.invoice_id !== null
          return [
            <tr key={p.id} className={p.status === 'CANCELLED' ? 'text-slate-500' : ''}>
              <td className="py-1.5 pr-3">{formatDayTime(p.paid_at)}</td>
              <td className="py-1.5 pr-3">{p.patient_name}</td>
              <td className="py-1.5 pr-3">{p.method_name}</td>
              <td className="py-1.5 pr-3 text-right font-mono">
                {p.status === 'CANCELLED' ? <><s>{formatFcfa(p.amount)}</s> annulé</> : formatFcfa(p.amount)}
              </td>
              <td className="py-1.5 pr-3">
                {p.invoice_id && (
                  <Link to={`/caisse/recu/${p.invoice_id}?retour=/finances/sessions/${session.id}`} className="font-mono text-(--mod) underline">
                    {p.invoice_number}
                  </Link>
                )}
              </td>
              <td className="py-1.5 text-right">
                {cancellable && cancelling !== p.id && (
                  p.received_by === user?.userId ? (
                    <span className="text-xs text-slate-600">encaissé par vous</span>
                  ) : (
                    <Button variant="outline" onClick={() => setCancelling(p.id)} aria-label={`Annuler la facture ${p.invoice_number}`}>
                      Annuler
                    </Button>
                  )
                )}
              </td>
            </tr>,
            cancelling === p.id && (
              <CancelRow
                key={`${p.id}-cancel`}
                payment={p}
                onBack={() => setCancelling(null)}
                onDone={(text) => { setCancelling(null); onNotice(text) }}
              />
            ),
          ]
        })}
      </tbody>
    </table>
  )
}

/** Clôture d'office de la session d'un caissier absent : comptage du tiroir et motif. */
function ForceCloseForm({ session, expected, onNotice }: { session: SessionSummary; expected: number | null; onNotice: (text: string) => void }) {
  const close = useForceCloseSession()
  const [open, setOpen] = useState(false)
  const [countedText, setCountedText] = useState('')
  const [reason, setReason] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const counted = parseAmount(countedText)
  const difference = counted === null || expected === null ? null : counted - expected

  function submit(e: FormEvent) {
    e.preventDefault()
    if (counted === null) return setLocalError('Indiquez le montant des espèces comptées, en FCFA.')
    if (!reason.trim()) return setLocalError('Indiquez le motif de la clôture.')
    setLocalError(null)
    close
      .mutateAsync({ sessionId: session.id, countedCash: counted, reason })
      .then(() => { setOpen(false); onNotice('Session clôturée. Un autre responsable devra la valider, puisque vous l’avez clôturée vous-même.') })
      .catch(() => undefined)
  }

  if (!open) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-slate-700">Si le caissier est absent et n’a pas clôturé sa session, vous pouvez la clôturer à sa place après avoir compté le tiroir.</p>
        <Button variant="outline" onClick={() => setOpen(true)}>Clôturer à la place du caissier</Button>
      </div>
    )
  }
  return (
    <form onSubmit={submit} className="max-w-md space-y-3" noValidate>
      <TextField label="Espèces comptées dans le tiroir (FCFA)" inputMode="numeric" autoComplete="off" value={countedText} onChange={(e) => setCountedText(e.target.value)} />
      <p aria-live="polite" className="min-h-5 text-sm">{difference !== null && <DifferenceText value={difference} />}</p>
      <TextField label="Motif (ex. caissier malade)" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
      {(localError ?? close.error?.message) && (
        <p role="alert" className="text-sm text-red-800">{localError ?? close.error?.message}</p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={close.isPending}>Confirmer la clôture</Button>
        <Button variant="outline" onClick={() => { setOpen(false); close.reset() }}>Retour</Button>
      </div>
    </form>
  )
}

function ValidateForm({ session, onNotice }: { session: SessionSummary; onNotice: (text: string) => void }) {
  const validate = useValidateSession()
  const [notes, setNotes] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const hasDifference = (session.cash_difference ?? 0) !== 0

  function submit(e: FormEvent) {
    e.preventDefault()
    if (hasDifference && !notes.trim()) return setLocalError('Il y a un écart de caisse : indiquez un commentaire.')
    setLocalError(null)
    validate
      .mutateAsync({ sessionId: session.id, notes })
      .then(() => onNotice('Clôture validée.'))
      .catch(() => undefined)
  }

  return (
    <form onSubmit={submit} className="max-w-md space-y-3" noValidate>
      <p className="text-sm text-slate-700">
        Vérifiez les encaissements et l’écart. {hasDifference ? 'Il y a un écart : expliquez-le (erreur de rendu, oubli…).' : 'Pas d’écart : le commentaire est facultatif.'}
      </p>
      <TextField
        label={hasDifference ? 'Commentaire (obligatoire)' : 'Commentaire (facultatif)'}
        value={notes}
        maxLength={500}
        onChange={(e) => setNotes(e.target.value)}
      />
      {(localError ?? validate.error?.message) && (
        <p role="alert" className="text-sm text-red-800">{localError ?? validate.error?.message}</p>
      )}
      <Button type="submit" variant="module" disabled={validate.isPending}>Valider la clôture</Button>
    </form>
  )
}

function SessionView({ session }: { session: SessionSummary }) {
  const { user } = useAuth()
  const canControl = useCan('cash.validate_session')
  const payments = useSessionPayments(session.id)
  const [notice, setNotice] = useState<string | null>(null)

  const completed = (payments.data ?? []).filter((p) => p.status === 'COMPLETED')
  const cashIn = completed.filter((p) => p.method_type === 'CASH').reduce((s, p) => s + p.amount, 0)
  const otherIn = completed.filter((p) => p.method_type !== 'CASH').reduce((s, p) => s + p.amount, 0)
  // Session ouverte : espèces attendues calculées à l'écran ; clôturée : chiffre figé par la base.
  const expected = session.status === 'OPEN' ? (payments.data ? session.opening_float + cashIn : null) : session.expected_cash
  const isOwn = session.cashier_id === user?.userId

  const tiles = [
    { label: 'Fond de caisse', value: formatFcfa(session.opening_float) },
    { label: 'Espèces attendues', value: expected === null ? '…' : formatFcfa(expected) },
    { label: 'Mobile money et carte', value: payments.data ? formatFcfa(otherIn) : '…' },
    { label: 'Espèces comptées', value: session.counted_cash === null ? '—' : formatFcfa(session.counted_cash) },
  ]

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-sm">
        <dt className="text-slate-600">Caissier</dt><dd className="font-semibold">{session.cashier_name} · {session.register_name}</dd>
        <dt className="text-slate-600">Statut</dt><dd>{STATUS_LABELS[session.status] ?? session.status}</dd>
        <dt className="text-slate-600">Ouverte le</dt><dd>{formatDayTime(session.opened_at)}</dd>
        {session.closed_at && (
          <>
            <dt className="text-slate-600">Clôturée le</dt>
            <dd>{formatDayTime(session.closed_at)}{session.closed_by_name ? ` par ${session.closed_by_name}` : ''}</dd>
          </>
        )}
        {session.closing_notes && (<><dt className="text-slate-600">Remarque</dt><dd>{session.closing_notes}</dd></>)}
        {session.validated_at && (
          <>
            <dt className="text-slate-600">Validée le</dt>
            <dd>{formatDayTime(session.validated_at)}{session.validated_by_name ? ` par ${session.validated_by_name}` : ''}</dd>
          </>
        )}
        {session.validation_notes && (<><dt className="text-slate-600">Commentaire</dt><dd>{session.validation_notes}</dd></>)}
      </dl>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-sm border border-slate-200 p-3">
            <dt className="text-sm text-slate-600">{t.label}</dt>
            <dd className="text-xl font-semibold text-slate-900">{t.value}</dd>
          </div>
        ))}
        <div className="rounded-sm border border-slate-200 p-3">
          <dt className="text-sm text-slate-600">Écart</dt>
          <dd className="text-xl"><DifferenceText value={session.status === 'OPEN' ? null : session.cash_difference} /></dd>
        </div>
      </dl>

      {notice && <p role="status" className="rounded-sm border border-sky-200 bg-sky-50 p-2 text-sm text-sky-900">{notice}</p>}

      <section aria-labelledby="encaissements">
        <h2 id="encaissements" className="mb-2 font-semibold text-(--mod)">Encaissements</h2>
        <PaymentsTable session={session} onNotice={setNotice} />
      </section>

      {canControl && session.status !== 'VALIDATED' && (
        <section aria-labelledby="controle" className="border-t border-slate-200 pt-4">
          <h2 id="controle" className="mb-2 font-semibold text-(--mod)">
            {session.status === 'OPEN' ? 'Caissier absent' : 'Contrôle de la clôture'}
          </h2>
          {isOwn ? (
            <p className="text-sm text-slate-700">C’est votre propre session : un autre responsable doit la contrôler.</p>
          ) : session.status === 'OPEN' ? (
            <ForceCloseForm session={session} expected={expected} onNotice={setNotice} />
          ) : session.closed_by === user?.userId ? (
            <p className="text-sm text-slate-700">Vous avez clôturé cette session vous-même : un autre responsable doit la valider.</p>
          ) : (
            <ValidateForm session={session} onNotice={setNotice} />
          )}
        </section>
      )}
    </div>
  )
}

/** Détail d'une session de caisse pour le directeur financier. */
export function SessionDetailPage() {
  const { sessionId = '' } = useParams()
  const { data, isPending, isError, error } = useSession(sessionId)
  return (
    <ModulePage
      color="finance"
      title="Session de caisse"
      icon="shield-check"
      actions={<FinanceTabs />}
      footer={<Link to="/finances" className="text-sm font-medium text-(--mod) underline">Retour aux sessions</Link>}
    >
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !data ? (
        <p className="text-slate-700">Cette session est introuvable.</p>
      ) : (
        <SessionView key={data.id} session={data} />
      )}
    </ModulePage>
  )
}
