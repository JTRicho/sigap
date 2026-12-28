import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { patientFullName } from '@/modules/patients/components/patientDisplay'
import { useTicketAction } from '@/modules/queue/hooks/useQueues'
import { isTicketError, safeReturn } from '../components/cashPaths'
import { formatFcfa, parseAmount } from '../components/money'
import { DeceasedNotice } from '../components/DeceasedNotice'
import { InstallmentChoice } from '../components/InstallmentChoice'
import { installmentError } from '../components/paymentDraft'
import { WaiverFields } from '../components/WaiverFields'
import { WAIVER_REASON_LABELS, WAIVER_STATUS_LABELS, waiverDraftError, type WaiverDraft } from '../components/waiverDisplay'
import {
  useForfaitsToComplete,
  useInvoiceDue,
  useMyOpenSession,
  usePayInvoiceBalance,
  usePaymentMethods,
  useRequestWaiverForInvoice,
  useWithdrawWaiver,
} from '../hooks/useCash'
import type { InvoiceDue, PaymentMethod, Waiver } from '../types'
import { InsuranceShares } from '../components/InsuranceShares'
import { InsuranceCardDetails, InvoiceLines } from '../components/InvoiceLines'
import { PriorAuthorizationForm } from '../components/PriorAuthorizationForm'

interface Flow {
  ticketId?: string
  nextName: string | null
  backTo: string
}

function WaiverHistory({ waivers }: { waivers: Waiver[] }) {
  if (waivers.length === 0) return null
  return (
    <section aria-labelledby="dispenses">
      <h3 id="dispenses" className="mb-2 font-semibold text-(--mod)">Demandes de dispense</h3>
      <ul className="space-y-2">
        {waivers.map((w) => (
          <li key={w.id} className="rounded-sm border border-slate-200 p-3 text-sm">
            <p>
              <span className="font-semibold">{WAIVER_STATUS_LABELS[w.status]}</span>
              {w.status === 'GRANTED' && w.amount !== null && <> : {formatFcfa(w.amount)}</>}
              {' · '}{WAIVER_REASON_LABELS[w.reason_type]}
            </p>
            <p className="text-slate-700">
              Demandée le {formatDayTime(w.requested_at)}{w.requested_by_name ? ` par ${w.requested_by_name}` : ''} : « {w.request_comment} »
            </p>
            {w.decided_at && (
              <p className="text-slate-700">
                Décision le {formatDayTime(w.decided_at)}{w.decided_by_name ? ` par ${w.decided_by_name}` : ''}
                {w.decision_note ? ` : « ${w.decision_note} »` : ''}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Encaisser le reste à payer (après une dispense partielle, un refus ou un retrait). */
function PayBalanceForm({ due, methods, flow }: { due: InvoiceDue; methods: PaymentMethod[]; flow: Flow }) {
  const navigate = useNavigate()
  const pay = usePayInvoiceBalance()
  const [methodId, setMethodId] = useState(methods.find((m) => m.method_type === 'CASH')?.id ?? methods[0]?.id ?? '')
  const [receivedText, setReceivedText] = useState('')
  const [reference, setReference] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  // Le passage n'a pas pu être terminé (patient remis en attente…) : on encaisse sans toucher à la file.
  const [withoutTicket, setWithoutTicket] = useState(false)
  const ticketId = withoutTicket ? undefined : flow.ticketId
  const method = methods.find((m) => m.id === methodId)
  const isCash = method?.method_type === 'CASH'
  // Forfait du bloc ou d'accouchement : le reste peut se payer en plusieurs fois.
  const canSplit = Boolean(due.invoice.surgery_id ?? due.invoice.delivery_id) && due.balanceDue > 1
  const [split, setSplit] = useState(false)
  const [splitText, setSplitText] = useState('')
  const balance = canSplit && split ? (parseAmount(splitText) ?? 0) : due.balanceDue
  const received = parseAmount(receivedText)
  const [requestId] = useState(() => crypto.randomUUID())

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!method) return setLocalError('Choisissez le mode de paiement.')
    // Même versement renvoyé après une coupure : la base rend le paiement déjà enregistré, même si le reste relu a baissé.
    const again = pay.isError && pay.variables.installment === balance
    const splitError = canSplit && split && !again ? installmentError(splitText, due.balanceDue) : null
    if (splitError) return setLocalError(splitError)
    if (isCash && (received === null || received < balance)) {
      return setLocalError(`Saisissez le montant remis par le patient (au moins ${formatFcfa(balance)}).`)
    }
    if (method.requires_reference && !reference.trim()) {
      return setLocalError(`Saisissez la référence de la transaction ${method.name}.`)
    }
    setLocalError(null)
    pay
      .mutateAsync({
        invoiceId: due.invoice.id,
        paymentMethodId: method.id,
        amountReceived: isCash ? (received ?? undefined) : undefined,
        reference: method.requires_reference ? reference : undefined,
        ticketId,
        expectedBalance: due.balanceDue,
        installment: canSplit && split ? balance : undefined,
        requestId,
      })
      .then((r) => navigate(`/caisse/recu/${r.invoice_id}?retour=${encodeURIComponent(flow.backTo)}`, { replace: true }))
      .catch(() => undefined) // le refus s'affiche via pay.error
  }

  const label = ticketId
    ? flow.nextName
      ? `Encaisser ${formatFcfa(balance)} et envoyer à : ${flow.nextName}`
      : `Encaisser ${formatFcfa(balance)} et terminer le passage`
    : balance > 0 ? `Encaisser ${formatFcfa(balance)}` : 'Encaisser'
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {canSplit && <InstallmentChoice due={due.balanceDue} split={split} amountText={splitText} onSplit={(s) => { setSplit(s); setLocalError(null) }} onAmount={setSplitText} />}
      <fieldset disabled={pay.isPending}>
        <legend className="mb-1 text-sm font-semibold text-(--mod)">Mode de paiement</legend>
        <div className="space-y-1">
          {methods.map((m) => (
            <label key={m.id} className="flex items-center gap-2 text-sm">
              <input type="radio" name="method" value={m.id} checked={m.id === methodId}
                onChange={() => setMethodId(m.id)} className="accent-(--mod)" />
              {m.name}
            </label>
          ))}
        </div>
      </fieldset>
      {isCash ? (
        <div className="space-y-1">
          <TextField label="Montant remis (FCFA)" inputMode="numeric" autoComplete="off" value={receivedText}
            onChange={(e) => setReceivedText(e.target.value)} />
          <p aria-live="polite" className={`min-h-5 text-sm font-semibold ${received === null || received >= balance ? 'text-slate-900' : 'text-amber-900'}`}>
            {received === null || balance === 0 ? '' : received >= balance ? `Monnaie à rendre : ${formatFcfa(received - balance)}` : `Il manque ${formatFcfa(balance - received)}.`}
          </p>
        </div>
      ) : method?.requires_reference ? (
        <TextField label="Référence de la transaction" autoComplete="off" maxLength={100} value={reference}
          onChange={(e) => setReference(e.target.value)} />
      ) : null}
      {(localError ?? pay.error?.message) && <p role="alert" className="text-sm text-red-800">{localError ?? pay.error?.message}</p>}
      <Button type="submit" variant="module" className="w-full" disabled={pay.isPending}>
        {pay.isPending ? 'Encaissement en cours…' : label}
      </Button>
      {ticketId && isTicketError(pay.error?.message) && (
        <Button variant="outline" className="w-full" onClick={() => { pay.reset(); setWithoutTicket(true) }}>
          Encaisser sans terminer le passage
        </Button>
      )}
    </form>
  )
}

/** Nouvelle demande de dispense sur le reste à payer. */
function RequestAgainForm({ due, onDone }: { due: InvoiceDue; onDone: () => void }) {
  const ask = useRequestWaiverForInvoice()
  const [draft, setDraft] = useState<WaiverDraft>({ reason: '', comment: '' })
  const [localError, setLocalError] = useState<string | null>(null)

  function submit(e: FormEvent) {
    e.preventDefault()
    const error = waiverDraftError(draft)
    if (error || !draft.reason) return setLocalError(error)
    setLocalError(null)
    ask
      .mutateAsync({ invoiceId: due.invoice.id, reason: draft.reason, comment: draft.comment })
      .then(onDone)
      .catch(() => undefined) // le refus s'affiche via ask.error
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <WaiverFields draft={draft} onChange={setDraft} disabled={ask.isPending} forSurgery={Boolean(due.invoice.surgery_id)} />
      {(localError ?? ask.error?.message) && <p role="alert" className="text-sm text-red-800">{localError ?? ask.error?.message}</p>}
      <Button type="submit" variant="module" className="w-full" disabled={ask.isPending}>
        {ask.isPending ? 'Envoi en cours…' : `Demander une dispense sur ${formatFcfa(due.balanceDue)}`}
      </Button>
    </form>
  )
}

/** Facture réglée (dispense totale) : il reste à terminer le passage à la caisse. */
function FinishPassage({ flow }: { flow: Flow }) {
  const navigate = useNavigate()
  const action = useTicketAction()
  if (!flow.ticketId) return null
  const ticketId = flow.ticketId
  return (
    <div className="space-y-2">
      {action.error && <p role="alert" className="text-sm text-red-800">{action.error.message}</p>}
      <Button
        variant="module"
        className="w-full"
        disabled={action.isPending}
        onClick={() => action.mutate({ action: 'complete', ticketId }, { onSuccess: () => navigate(flow.backTo, { replace: true }) })}
      >
        {flow.nextName ? `Envoyer à : ${flow.nextName}` : 'Terminer le passage'}
      </Button>
    </div>
  )
}

function DueActions({ due, flow }: { due: InvoiceDue; flow: Flow }) {
  const { user } = useAuth()
  const session = useMyOpenSession(user?.userId ?? '')
  const methods = usePaymentMethods()
  const withdraw = useWithdrawWaiver()
  const canCash = useCan('payment.create')
  const [asking, setAsking] = useState(false)
  // Forfait payé en partie dont l'intervention est annulée : le caissier ne lit pas les interventions, la liste le lui dit.
  const partly = useForfaitsToComplete(due.invoice.surgery_id && canCash ? due.invoice.facility_id : '')
  const surgeryCancelled = partly.data?.some((f) => f.invoice_id === due.invoice.id && f.surgery_cancelled) ?? false
  const pending = due.waivers.find((w) => w.status === 'REQUESTED')

  if (due.invoice.status === 'CANCELLED') {
    const params = new URLSearchParams({ patient: due.invoice.patient_id })
    if (due.invoice.surgery_id) {
      // Forfait du bloc : on refacture le forfait de l'intervention (jamais une consultation).
      params.set('intervention', due.invoice.surgery_id)
    } else if (due.invoice.delivery_id) {
      // Forfait d'accouchement : de même, depuis l'accouchement.
      params.set('accouchement', due.invoice.delivery_id)
    } else {
      if (due.invoice.encounter_id) params.set('venue', due.invoice.encounter_id)
      if (flow.ticketId) params.set('ticket', flow.ticketId)
      if (flow.nextName) params.set('suite', flow.nextName)
    }
    return (
      <div className="space-y-2">
        <p className="text-slate-700">Cette facture a été annulée par le directeur financier.</p>
        {canCash && (
          <Link to={`/caisse/facturer?${params.toString()}`} className="block text-center text-sm font-medium text-(--mod) underline">
            Facturer à nouveau
          </Link>
        )}
      </div>
    )
  }
  if (due.invoice.status === 'PAID') {
    return (
      <div className="space-y-3">
        <p role="status" className="rounded-sm border border-emerald-200 bg-emerald-50 p-2 text-sm text-emerald-900">
          Facture réglée{due.amountWaived > 0 ? ` (dispense de ${formatFcfa(due.amountWaived)})` : ''}.
        </p>
        {canCash && <FinishPassage flow={flow} />}
        <Link to={`/caisse/recu/${due.invoice.id}?retour=${encodeURIComponent(flow.backTo)}`} className="block text-center text-sm font-medium text-(--mod) underline">
          Voir et imprimer la facture
        </Link>
      </div>
    )
  }
  if (pending) {
    return (
      <div className="space-y-3">
        <p role="status" className="rounded-sm border border-sky-200 bg-sky-50 p-2 text-sm text-sky-900">
          Demande envoyée. Elle attend la décision d’un responsable (directeur ou directeur financier).
          Cette page se met à jour toute seule.
        </p>
        {withdraw.error && <p role="alert" className="text-sm text-red-800">{withdraw.error.message}</p>}
        {canCash && (
          <Button variant="outline" className="w-full" disabled={withdraw.isPending}
            onClick={() => { setAsking(false); withdraw.mutate(pending.id) }}>
            Retirer la demande (le patient va payer)
          </Button>
        )}
      </div>
    )
  }
  if (!canCash) return <p className="text-slate-700">Le reste sera encaissé par la caisse.</p>
  if (surgeryCancelled) {
    return (
      <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-2 text-sm text-amber-950">
        <strong>Intervention annulée : n’encaissez rien.</strong> Le directeur financier doit faire rembourser ce qui a été versé.
      </p>
    )
  }
  if (session.isPending || methods.isPending) return <p className="text-slate-600">Chargement…</p>
  if (session.error ?? methods.error) return <p role="alert" className="text-red-800">{(session.error ?? methods.error)?.message}</p>
  if (!session.data) {
    return (
      <p className="text-slate-700">
        Votre session de caisse n’est pas ouverte. <Link to="/caisse" className="font-medium text-(--mod) underline">Ouvrir ma session</Link>, puis revenez.
      </p>
    )
  }
  return asking ? (
    <div className="space-y-2">
      <RequestAgainForm due={due} onDone={() => setAsking(false)} />
      <Button variant="outline" className="w-full" onClick={() => setAsking(false)}>Revenir au paiement</Button>
    </div>
  ) : (
    <div className="space-y-3">
      <PayBalanceForm due={due} methods={methods.data ?? []} flow={flow} />
      <Button variant="outline" className="w-full" onClick={() => setAsking(true)}>Le patient ne peut pas payer : redemander une dispense</Button>
    </div>
  )
}

/**
 * Facture à payer : suivi de la demande de dispense, retrait, encaissement du reste.
 * Depuis la file : ?ticket=…&suite=…&retour=… pour terminer le passage à la caisse.
 */
export function InvoiceDuePage() {
  const { invoiceId = '' } = useParams()
  const [params] = useSearchParams()
  const flow: Flow = {
    ticketId: params.get('ticket') ?? undefined,
    nextName: params.get('suite'),
    backTo: safeReturn(params.get('retour')),
  }
  const { data, isPending, isError, error } = useInvoiceDue(invoiceId)

  return (
    <ModulePage
      color="cash"
      title="Facture à payer"
      icon="cash"
      footer={<Link to={flow.backTo} className="text-sm font-medium text-(--mod) underline">Retour</Link>}
    >
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !data ? (
        <p className="text-slate-700">Cette facture est introuvable.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
          <div className="space-y-5">
            <div>
              {data.patient && <h2 className="text-2xl font-light text-(--mod)">{patientFullName(data.patient)}</h2>}
              <p className="text-sm text-slate-700">
                Facture <span className="font-mono">{data.invoice.invoice_number}</span> · {formatDayTime(data.invoice.issued_at)}
              </p>
            </div>
            {data.patient?.status === 'DECEASED' && data.invoice.status === 'ISSUED' && <DeceasedNotice patientId={data.invoice.patient_id} />}
            {data.insurer && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
                <InsuranceCardDetails insurer={data.insurer} priorAuthorization={data.invoice.prior_authorization_number} />
              </dl>
            )}
            {data.insurer && data.invoice.status !== 'CANCELLED' && (
              <PriorAuthorizationForm invoiceId={data.invoice.id} current={data.invoice.prior_authorization_number} />
            )}
            <InvoiceLines items={data.items} insured={data.insurer !== null} cellClass="py-1.5 pr-3" className="w-full text-left text-sm" />
            <WaiverHistory waivers={data.waivers} />
          </div>
          <section aria-labelledby="reste" className="space-y-4 rounded-sm border border-slate-200 p-4">
            <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
              <dt>Total</dt><dd className="text-right font-mono">{formatFcfa(data.invoice.total_amount)}</dd>
              <InsuranceShares insurer={data.insurer} insurerAmount={data.invoice.insurer_amount} patientAmount={data.invoice.patient_amount} />
              {data.amountWaived > 0 && (<><dt>Dispensé</dt><dd className="text-right font-mono">− {formatFcfa(data.amountWaived)}</dd></>)}
              {data.amountPaid > 0 && (<><dt>Déjà payé</dt><dd className="text-right font-mono">− {formatFcfa(data.amountPaid)}</dd></>)}
            </dl>
            <div>
              <p id="reste" className="text-sm text-slate-600">Reste à payer</p>
              <p className="text-3xl font-semibold text-slate-900" aria-live="polite">{formatFcfa(data.invoice.status === 'CANCELLED' ? 0 : data.balanceDue)}</p>
            </div>
            <DueActions due={data} flow={flow} />
          </section>
        </div>
      )}
    </ModulePage>
  )
}
