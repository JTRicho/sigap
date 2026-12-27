import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa, parseAmount } from '@/modules/cash/components/money'
import { OrderRefundForm } from '@/modules/cash/components/Refunds'
import { useReceipt, useSessionPayments } from '@/modules/cash/hooks/useCash'
import { SessionPayouts } from '@/modules/treasury/components/CashPayouts'
import { otherPayoutsTotal, payoutsTotal } from '@/modules/treasury/components/treasuryChecks'
import { useSessionPayouts } from '@/modules/treasury/hooks/useTreasury'
import type { SessionPayment } from '@/modules/cash/types'
import { DifferenceText } from '../components/DifferenceText'
import { Notice } from '../components/Notice'
import { FinanceTabs } from '../components/FinanceTabs'
import { financeKeys, useCancelInvoice, useForceCloseSession, useSession, useValidateSession } from '../hooks/useFinance'
import type { SessionSummary } from '../types'

type NoticeState = { text: string; tone: 'info' | 'error'; seq?: number } | null

const STATUS_LABELS: Record<string, string> = { OPEN: 'Ouverte', CLOSED: 'Clôturée, à valider', VALIDATED: 'Validée' }

/** Annulation d'une facture et de son paiement, motif obligatoire. */
function CancelRow({ payment, onDone, onBack }: { payment: SessionPayment & { sessionId: string }; onDone: (text: string) => void; onBack: () => void }) {
  const cancel = useCancelInvoice()
  // Un forfait peut avoir plusieurs versements : tous sont annulés, chacun se rend comme il a été payé.
  const receipt = useReceipt(payment.invoice_id ?? '')
  const parts = receipt.data?.payments ?? []
  const total = parts.reduce((s, p) => s + p.fullAmount, 0)
  const how = parts.map((p) => `${formatFcfa(p.fullAmount)} ${p.isCash ? `en espèces${p.sessionId === payment.sessionId ? ', pris dans le tiroir de cette caisse' : ', pris dans le tiroir de l’autre caisse qui les a encaissés'}` : `par ${p.methodName} (hors tiroir)`}`).join(' ; ')
  const [reason, setReason] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!reason.trim()) return setLocalError('Indiquez le motif de l’annulation.')
    if (!payment.invoice_id) return
    setLocalError(null)
    cancel
      .mutateAsync({ invoiceId: payment.invoice_id, reason })
      .then(() =>
        onDone(`Facture ${payment.invoice_number} annulée. À rendre au patient : ${how}.`),
      )
      .catch(() => undefined) // le refus s'affiche via cancel.error
  }

  return (
    <tr>
      <td colSpan={6} className="bg-red-50 p-3">
        <form onSubmit={submit} className="max-w-lg space-y-2" noValidate>
          <p className="text-sm text-slate-800">
            Annuler la facture <span className="font-mono">{payment.invoice_number}</span> de {payment.patient_name} ?
            {parts.length > 1 ? ` Ses ${parts.length} paiements seront annulés aussi` : ' Le paiement sera annulé aussi'}. Rien n’est effacé, l’annulation reste visible.
          </p>
          {receipt.isError ? <p role="alert" className="text-sm text-red-800">{receipt.error.message}</p>
            : <p className="text-sm font-semibold text-slate-900">{receipt.isPending ? 'Lecture des paiements…' : `À rendre au patient (${formatFcfa(total)}) : ${how}.`}</p>}
          <TextField label="Motif de l’annulation" autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
          {(localError ?? cancel.error?.message) && (
            <p role="alert" className="text-sm text-red-800">{localError ?? cancel.error?.message}</p>
          )}
          <div className="flex gap-2">
            <Button type="submit" variant="module" disabled={cancel.isPending || parts.length === 0}>Confirmer l’annulation</Button>
            <Button variant="outline" onClick={onBack} aria-label="Ne pas annuler cette facture">Retour</Button>
          </div>
        </form>
      </td>
    </tr>
  )
}

function PaymentsTable({ session, payments, onNotice }: {
  session: SessionSummary
  payments: ReturnType<typeof useSessionPayments>
  onNotice: (text: string) => void
}) {
  const { user } = useAuth()
  const canCancelInvoice = useCan('billing.cancel')
  const canCancelPayment = useCan('payment.cancel')
  const canCancel = canCancelInvoice && canCancelPayment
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
          // Caisse clôturée : l'argent ne peut plus sortir de ce tiroir, un caissier à caisse ouverte rembourse.
          const refundable = canCancel && session.status !== 'OPEN' && p.status === 'COMPLETED' && !p.invoice_cancelled && !p.refund_ordered
          const cancellable = canCancel && session.status === 'OPEN' && p.status === 'COMPLETED' && p.invoice_id !== null
          return [
            <tr key={p.id} className={p.status === 'CANCELLED' ? 'text-slate-500' : ''}>
              <td className="py-1.5 pr-3">{formatDayTime(p.paid_at)}</td>
              <td className="py-1.5 pr-3">
                {p.patient_name}
                {p.status === 'CANCELLED' && (
                  <span className="block text-xs">
                    Annulé{p.cancelled_by_name ? ` par ${p.cancelled_by_name}` : ''}{p.cancel_reason ? ` : ${p.cancel_reason}` : ''}
                  </span>
                )}
              </td>
              <td className="py-1.5 pr-3">{p.method_name}</td>
              <td className="py-1.5 pr-3 text-right font-mono">
                {p.status === 'CANCELLED' ? <><s>{formatFcfa(p.amount)}</s> <span className="font-sans">annulé</span></> : formatFcfa(p.amount)}
              </td>
              <td className="py-1.5 pr-3">
                {p.invoice_cancelled && p.status === 'COMPLETED' && <span className="mr-1 text-xs">Remboursée</span>}
                {p.refund_ordered && <span className="mr-1 text-xs">Remboursement ordonné</span>}
                {!p.invoice_id && <>Avance <span className="font-mono">{p.payment_number}</span></>}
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
                {refundable && p.invoice_id && cancelling !== p.id && (p.received_by === user?.userId
                  ? <span className="text-xs text-slate-600">encaissé par vous</span>
                  : <Button variant="outline" onClick={() => setCancelling(p.id)} aria-label={`Faire rembourser la facture ${p.invoice_number}`}>Faire rembourser</Button>)}
              </td>
            </tr>,
            cancelling === p.id && refundable && p.invoice_id && (
              <tr key={`${p.id}-refund`}>
                <td colSpan={6} className="p-3">
                  <OrderRefundForm target={{ invoiceId: p.invoice_id }} label={`la facture ${p.invoice_number} de ${p.patient_name}`}
                    onBack={() => setCancelling(null)} onDone={(text) => { setCancelling(null); onNotice(text) }} />
                </td>
              </tr>
            ),
            cancelling === p.id && cancellable && (
              <CancelRow
                key={`${p.id}-cancel`}
                payment={{ ...p, sessionId: session.id }}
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
function ForceCloseForm({ session, expected, onNotice, onRefresh }: {
  session: SessionSummary
  expected: number | null
  onNotice: (notice: NoticeState) => void
  onRefresh: () => void
}) {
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
      .then((closed) => {
        setOpen(false)
        onNotice({
          tone: 'info',
          text: `Session clôturée (espèces attendues enregistrées : ${formatFcfa(closed.expected_cash)}). Le directeur financier va maintenant la contrôler et la valider.`,
        })
      })
      // La session a pu changer entre-temps (le caissier l'a clôturée) : l'écran se recharge,
      // le message reste affiché en haut de page.
      .catch((err: unknown) => onNotice({ tone: 'error', text: err instanceof Error ? err.message : 'L’opération a été refusée.' }))
  }

  if (!open) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-slate-700">Si le caissier est absent et n’a pas clôturé sa session, vous pouvez la clôturer à sa place après avoir compté le tiroir.</p>
        <Button variant="outline" onClick={() => { onRefresh(); setOpen(true) }}>Clôturer à la place du caissier</Button>
      </div>
    )
  }
  return (
    <form onSubmit={submit} className="max-w-md space-y-3" noValidate>
      <p className="text-sm text-slate-700">
        Espèces attendues à cet instant : <span className="font-semibold">{expected === null ? '…' : formatFcfa(expected)}</span>.
        La base recalcule le chiffre exact au moment de la clôture.
      </p>
      <TextField label="Espèces comptées dans le tiroir (FCFA)" autoFocus inputMode="numeric" autoComplete="off" value={countedText} onChange={(e) => setCountedText(e.target.value)} />
      <p aria-live="polite" className="min-h-5 text-sm">{difference !== null && <DifferenceText value={difference} />}</p>
      <TextField label="Motif (ex. caissier malade)" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
      {localError && <p role="alert" className="text-sm text-red-800">{localError}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={close.isPending}>Confirmer la clôture</Button>
        <Button variant="outline" onClick={() => { setOpen(false); close.reset() }} aria-label="Ne pas clôturer la session">Retour</Button>
      </div>
    </form>
  )
}

function ValidateForm({ session, onNotice }: { session: SessionSummary; onNotice: (notice: NoticeState) => void }) {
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
      .then(() => onNotice({ tone: 'info', text: 'Clôture validée.' }))
      .catch((err: unknown) => onNotice({ tone: 'error', text: err instanceof Error ? err.message : 'L’opération a été refusée.' }))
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
      {localError && <p role="alert" className="text-sm text-red-800">{localError}</p>}
      <Button type="submit" variant="module" disabled={validate.isPending}>Valider la clôture</Button>
    </form>
  )
}

/** Totaux par mode de paiement (pour rapprocher avec les relevés MTN, Moov, carte). */
function MethodTotals({ list }: { list: SessionPayment[] }) {
  const rows = new Map<string, { count: number; amount: number }>()
  let cancelled = 0
  let cancelledCount = 0
  for (const p of list) {
    if (p.status === 'CANCELLED') {
      cancelled += p.amount
      cancelledCount += 1
      continue
    }
    const row = rows.get(p.method_name) ?? { count: 0, amount: 0 }
    row.count += 1
    row.amount += p.amount
    rows.set(p.method_name, row)
  }
  const total = [...rows.values()].reduce((sum, r) => sum + r.amount, 0)
  if (list.length === 0) return null
  return (
    <table className="w-full max-w-md text-left text-sm">
      <caption className="mb-1 text-left font-semibold text-(--mod)">Totaux par mode de paiement</caption>
      <tbody className="divide-y divide-slate-100">
        {[...rows.entries()].map(([name, r]) => (
          <tr key={name}>
            <th scope="row" className="py-1 pr-3 font-normal">{name}</th>
            <td className="py-1 pr-3 text-right">{r.count} paiement{r.count > 1 ? 's' : ''}</td>
            <td className="py-1 text-right font-mono">{formatFcfa(r.amount)}</td>
          </tr>
        ))}
        <tr className="font-semibold">
          <th scope="row" className="py-1 pr-3">Total encaissé</th>
          <td />
          <td className="py-1 text-right font-mono">{formatFcfa(total)}</td>
        </tr>
        {cancelledCount > 0 && (
          <tr className="text-slate-600">
            <th scope="row" className="py-1 pr-3 font-normal">Annulés (non comptés)</th>
            <td className="py-1 pr-3 text-right">{cancelledCount}</td>
            <td className="py-1 text-right font-mono">{formatFcfa(cancelled)}</td>
          </tr>
        )}
      </tbody>
    </table>
  )
}

function SessionView({ session }: { session: SessionSummary }) {
  const { user } = useAuth()
  const canValidate = useCan('cash.validate_session')
  // Clôturer à la place d'un caissier absent : le comptable (pas le directeur financier, qui valide).
  const canForceClose = useCan('cash.force_close')
  const queryClient = useQueryClient()
  // Session ouverte : le caissier encaisse peut-être encore, on suit ses encaissements.
  const payments = useSessionPayments(session.id, session.status === 'OPEN' ? 30_000 : false)
  const payouts = useSessionPayouts(session.id, session.status === 'OPEN' ? 30_000 : false)
  const [notice, setNoticeState] = useState<NoticeState>(null)
  // Chaque message reçoit un numéro : un même refus deux fois de suite est réannoncé.
  const setNotice = (next: NoticeState) =>
    setNoticeState((prev) => (next ? { ...next, seq: (prev?.seq ?? 0) + 1 } : null))

  const completed = (payments.data ?? []).filter((p) => p.status === 'COMPLETED')
  const cashIn = completed.filter((p) => p.method_type === 'CASH').reduce((s, p) => s + p.amount, 0)
  const otherIn = completed.filter((p) => p.method_type !== 'CASH').reduce((s, p) => s + p.amount, 0) - otherPayoutsTotal(payouts.data)
  const cashOut = payoutsTotal(payouts.data)
  // Session ouverte : espèces attendues calculées à l'écran ; clôturée : chiffre figé par la base.
  const isOpen = session.status === 'OPEN'
  const expected = isOpen ? (payments.data && payouts.data ? session.opening_float + cashIn - cashOut : null) : session.expected_cash
  const isOwn = session.cashier_id === user?.userId

  const tiles = [
    { label: 'Fond de caisse', value: formatFcfa(session.opening_float) },
    { label: isOpen ? 'Espèces attendues (provisoire)' : 'Espèces attendues', value: expected === null ? '…' : formatFcfa(expected) },
    ...(cashOut > 0 ? [{ label: 'Espèces sorties (fournisseurs, personnel, remboursements)', value: formatFcfa(cashOut) }] : []),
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

      <dl className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-sm border border-slate-200 p-3">
            <dt className="text-sm text-slate-600">{t.label}</dt>
            <dd className="text-lg font-semibold text-slate-900">{t.value}</dd>
          </div>
        ))}
        <div className="rounded-sm border border-slate-200 p-3">
          <dt className="text-sm text-slate-600">Écart</dt>
          <dd className="text-lg"><DifferenceText value={isOpen ? null : session.cash_difference} /></dd>
        </div>
      </dl>

      <Notice text={notice?.text ?? null} tone={notice?.tone} seq={notice?.seq} />

      <section aria-labelledby="encaissements" className="space-y-4">
        <h2 id="encaissements" className="font-semibold text-(--mod)">Encaissements</h2>
        <PaymentsTable session={session} payments={payments} onNotice={(text) => setNotice({ tone: 'info', text })} />
        <MethodTotals list={payments.data ?? []} />
      </section>

      <SessionPayouts sessionId={session.id} payouts={payouts} />

      {isOpen && canForceClose && (
        <section aria-labelledby="controle" className="border-t border-slate-200 pt-4">
          <h2 id="controle" className="mb-2 font-semibold text-(--mod)">Clôturer à la place du caissier</h2>
          {isOwn ? (
            <p className="text-sm text-slate-700">C’est votre propre session : clôturez-la depuis l’écran de caisse.</p>
          ) : (
            <ForceCloseForm session={session} expected={expected} onNotice={setNotice} onRefresh={() => { void payments.refetch(); void queryClient.invalidateQueries({ queryKey: financeKeys.session(session.id) }) }} />
          )}
        </section>
      )}
      {isOpen && canValidate && !canForceClose && (
        <p className="border-t border-slate-200 pt-4 text-sm text-slate-700">
          Si le caissier est absent, c’est le comptable qui clôture sa session ; vous la validerez ensuite.
        </p>
      )}
      {session.status === 'CLOSED' && canValidate && (
        <section aria-labelledby="controle" className="border-t border-slate-200 pt-4">
          <h2 id="controle" className="mb-2 font-semibold text-(--mod)">Contrôle de la clôture</h2>
          {isOwn ? (
            <p className="text-sm text-slate-700">C’est votre propre session : un autre responsable doit la contrôler.</p>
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

/** Détail d'une session de caisse : contrôle (directeur financier) ou clôture d'un absent (comptable). */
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
