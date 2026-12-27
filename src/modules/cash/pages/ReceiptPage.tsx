import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { DEMO_FACILITY_NAME } from '@/core/config/app'
import { DEMO_TIMEZONE } from '@/core/config/app'
import { formatTimestampDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { patientFullName } from '@/modules/patients/components/patientDisplay'
import { safeReturn } from '../components/cashPaths'
import { formatFcfa } from '../components/money'
import { nightsText } from '../components/nights'
import { NormalizeAction, NormalizedMentions } from '../components/Normalization'
import { OrderRefundForm } from '../components/Refunds'
import { useReceipt } from '../hooks/useCash'
import { useNormalization } from '../hooks/useNormalization'
import { InsuranceShares } from '../components/InsuranceShares'
import { InsuranceCardDetails, InvoiceLines } from '../components/InvoiceLines'
import { PriorAuthorizationForm } from '../components/PriorAuthorizationForm'


const timeFormat = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: DEMO_TIMEZONE })
/** « 13/12/2026 à 10:12 » (date complète : pièce comptable). */
function fullDateTime(timestamp: string): string {
  return `${formatTimestampDate(timestamp)} à ${timeFormat.format(new Date(timestamp))}`
}

const STATUS_LABELS: Record<string, string> = { PAID: 'Payée', ISSUED: 'Émise', CANCELLED: 'Annulée' }

/** Reçu de paiement, prévu pour l'impression depuis le navigateur. */
export function ReceiptPage() {
  const { invoiceId = '' } = useParams()
  const [params] = useSearchParams()
  const backTo = safeReturn(params.get('retour'))
  const { user } = useAuth()
  const { data, isPending, isError, error } = useReceipt(invoiceId)
  const canCancelInvoice = useCan('billing.cancel')
  const canCancelPayment = useCan('payment.cancel')
  const canOrderRefund = canCancelInvoice && canCancelPayment
  const canCash = useCan('payment.create')
  // Une facture encore à payer ne se normalise pas.
  const settled = data !== undefined && data !== null && data.invoice.status !== 'ISSUED'
  const normalization = useNormalization(invoiceId, settled)
  const fiscal = settled ? normalization.data : undefined
  const sale = fiscal?.sale?.status === 'NORMALIZED' ? fiscal.sale : null
  const creditNote = fiscal?.credit_note?.status === 'NORMALIZED' ? fiscal.credit_note : null
  const [ordering, setOrdering] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const paid = (data?.payments ?? []).reduce((s, p) => s + p.amount, 0)
  // Une avance ou plusieurs versements : chacun a sa ligne.
  // Facture réglée à 100 % par dispense : aucun montant à déclarer.
  const nothingToDeclare = data !== undefined && data !== null && data.waivedAmount >= data.invoice.total_amount
  // Caisse encore ouverte : la facture s'annule depuis la session, sans ordre de remboursement.
  const openSession = data?.payments.length && data.payments.every((p) => p.sessionOpen) ? data.payments[0].sessionId : null
  const several = data !== undefined && data !== null && (data.payments.length > 1 || data.payments.some((p) => p.isAdvance))

  return (
    <ModulePage
      color="cash"
      title="Reçu"
      icon="cash"
      actions={data ? <Button variant="ghost" onClick={() => window.print()}>Imprimer</Button> : undefined}
      footer={
        <Link to={backTo} className="text-sm font-medium text-(--mod) underline">
          {backTo === '/file-attente' ? 'Retour à la file d’attente' : 'Retour'}
        </Link>
      }
    >
      {isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : !data ? (
        <p className="text-slate-700">Cette facture est introuvable.</p>
      ) : (
        <>
        <article className="sigap-print mx-auto max-w-md space-y-4 text-sm text-slate-900">
          <header className="text-center">
            <p className="text-base font-semibold">{DEMO_FACILITY_NAME}</p>
            {user?.facilityName && <p className="text-slate-600">{user.facilityName}</p>}
            <p className="mt-2 text-lg font-semibold">
              {data.invoice.status === 'CANCELLED'
                ? 'Facture annulée'
                : data.insurer && data.invoice.patient_amount === 0
                  ? `Prise en charge 100 % — à la charge de ${data.insurer.name}`
                  : data.payment
                  ? 'Reçu de paiement'
                  : data.invoice.status === 'PAID' && data.waivedAmount > 0
                    ? 'Facture réglée par dispense'
                    : 'Facture'}
            </p>
            {data.invoice.status === 'CANCELLED' && (
              <p className="mt-1 font-semibold text-red-800">FACTURE ANNULÉE{data.invoice.cancel_reason ? ` : ${data.invoice.cancel_reason}` : ''}</p>
            )}
          </header>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            {sale && fiscal?.tax_id && <><dt className="text-slate-600">IFU</dt><dd className="font-mono">{fiscal.tax_id}</dd></>}
            <dt className="text-slate-600">Facture</dt><dd className="font-mono">{data.invoice.invoice_number}</dd>
            <dt className="text-slate-600">Date</dt><dd>{fullDateTime(data.invoice.issued_at)}</dd>
            {data.patient && (
              <>
                <dt className="text-slate-600">Patient</dt>
                <dd>{patientFullName(data.patient)} · <span className="font-mono">{data.patient.patient_number}</span></dd>
              </>
            )}
            <dt className="text-slate-600">Statut</dt><dd>{STATUS_LABELS[data.invoice.status] ?? data.invoice.status}</dd>
            <InsuranceCardDetails insurer={data.insurer} priorAuthorization={data.invoice.prior_authorization_number} />
          </dl>
          <InvoiceLines items={data.items} insured={data.insurer !== null} cellClass="py-0.5" className="w-full border-y border-slate-300 text-left" />
          {(data.nights ?? []).length > 0 && <p>Nuits d’hospitalisation (du soir au matin) : {nightsText(data.nights)}</p>}
          <dl className="grid grid-cols-[1fr_auto] gap-y-0.5">
            {data.invoice.tax_amount > 0 && (
              <>
                <dt>Taxes</dt><dd className="text-right font-mono">{formatFcfa(data.invoice.tax_amount)}</dd>
              </>
            )}
            <dt className="font-semibold">Total</dt>
            <dd className="text-right font-mono text-base font-semibold">{formatFcfa(data.invoice.total_amount)}</dd>
            <InsuranceShares insurer={data.insurer} insurerAmount={data.invoice.insurer_amount} patientAmount={data.invoice.patient_amount} />
            {data.waivedAmount > 0 && (
              <>
                <dt>Réduction accordée (dispense)</dt>
                <dd className="text-right font-mono">− {formatFcfa(data.waivedAmount)}</dd>
              </>
            )}
            {data.invoice.status === 'ISSUED' && (
              <>
                <dt className="font-semibold">Reste à payer</dt>
                <dd className="text-right font-mono font-semibold">
                  {formatFcfa((data.invoice.patient_amount ?? data.invoice.total_amount) - data.waivedAmount - paid)}
                </dd>
                {paid > 0 && fiscal === undefined && <dd className="col-span-2 text-xs text-slate-600">La facture normalisée sera remise une fois tout payé.</dd>}
              </>
            )}
            {data.payment?.status === 'CANCELLED' && (
              <>
                <dt>Paiement par {data.payment.method_name} annulé</dt>
                <dd className="text-right font-mono"><s>{formatFcfa(data.payment.amount)}</s></dd>
              </>
            )}
            {several && data.payments.map((p) => (
              <div key={p.id} className="contents">
                <dt>{p.isAdvance ? 'Avance versée' : 'Versement'} le {formatTimestampDate(p.paidAt)} par {p.methodName}{p.reference ? ` (réf. ${p.reference})` : ''}<span className="block font-mono text-xs text-slate-600">{p.number}</span></dt>
                <dd className="text-right font-mono">{formatFcfa(p.amount)}</dd>
              </div>
            ))}
            {!several && data.payment && data.payment.status !== 'CANCELLED' && (
              <>
                <dt>Payé par {data.payment.method_name}{data.payment.reference ? ` (réf. ${data.payment.reference})` : ''}</dt>
                <dd className="text-right font-mono">{formatFcfa(data.payment.amount)}</dd>
                {data.payment.amount_received !== null && (
                  <>
                    <dt>Montant remis</dt><dd className="text-right font-mono">{formatFcfa(data.payment.amount_received)}</dd>
                    <dt>Monnaie rendue</dt><dd className="text-right font-mono">{formatFcfa(data.payment.change_given)}</dd>
                  </>
                )}
              </>
            )}
            {data.refund?.status === 'PAID' && (
              <>
                <dt className="font-semibold">Remboursé{data.refund.paidAt ? ` le ${formatTimestampDate(data.refund.paidAt)}` : ''} à {data.refund.receivedBy} par {data.refund.methodName}<span className="block font-mono text-xs text-slate-600">{data.refund.number}</span></dt>
                <dd className="text-right font-mono font-semibold">− {formatFcfa(data.refund.amount)}</dd>
              </>
            )}
          </dl>
          {fiscal && sale && <NormalizedMentions state={fiscal} row={sale} title="Facture normalisée" />}
          {fiscal && creditNote && <NormalizedMentions state={fiscal} row={creditNote} title={`Avoir de la facture ${sale?.dgi_code ?? ''}`} />}
          {fiscal?.enabled && !sale && !nothingToDeclare && data.invoice.status === 'PAID' && <p className="text-center font-semibold">FACTURE NON NORMALISÉE</p>}
          <footer className="text-center text-slate-600">
            {!several && data.payment && <p>Paiement <span className="font-mono">{data.payment.payment_number}</span></p>}
            {data.issuedByName && <p>Caissier : {data.issuedByName}</p>}
            {data.invoice.status === 'PAID' && <p className="mt-2">Merci de conserver ce reçu.</p>}
            {data.insurer && data.invoice.status !== 'CANCELLED' && (
              <div className="mt-6 grid grid-cols-2 gap-6 text-left">
                <p className="border-t border-slate-400 pt-1">Signature de l’assuré</p>
                <p className="border-t border-slate-400 pt-1">Cachet de la clinique</p>
              </div>
            )}
          </footer>
        </article>
        {(canCash || canOrderRefund) && normalization.error && <p role="alert" className="mx-auto mt-4 max-w-md text-sm text-red-800">Normalisation : {normalization.error.message}</p>}
        {(canCash || canOrderRefund) && fiscal && !nothingToDeclare && data.refund?.status !== 'ORDERED' && (
          <div className="mx-auto mt-4 max-w-md"><NormalizeAction invoiceId={data.invoice.id} cancelled={data.invoice.status === 'CANCELLED'} state={fiscal} /></div>
        )}
        {notice && <p role="status" className="mx-auto mt-4 max-w-md rounded-sm border border-sky-200 bg-sky-50 p-2 text-sm text-sky-900">{notice}</p>}
        {data.refund?.status === 'ORDERED' && !notice && (
          <p role="status" className="mx-auto mt-4 max-w-md rounded-sm border border-sky-200 bg-sky-50 p-2 text-sm text-sky-900">
            Remboursement {data.refund.number} de {formatFcfa(data.refund.amount)} ordonné : un caissier dont la caisse est ouverte doit rendre l’argent.
          </p>
        )}
        {canOrderRefund && !notice && data.invoice.status !== 'CANCELLED' && paid > 0 && !data.refund && (
          <div className="mx-auto mt-4 max-w-md space-y-2">
            {openSession && (
              <p className="text-sm text-slate-700">
                La caisse de ce paiement est encore ouverte : <Link to={`/finances/sessions/${openSession}`} className="font-medium text-(--mod) underline">annulez la facture depuis la session</Link>.
              </p>
            )}
            {/* Une avance déjà rendue en partie ne s'annule plus : elle se rembourse, même caisse ouverte. */}
            {openSession && !data.payments.some((p) => p.isAdvance) ? null : ordering
              ? <OrderRefundForm target={{ invoiceId: data.invoice.id }} label={`la facture ${data.invoice.invoice_number}`} amount={paid} forSurgery={data.invoice.surgery_id !== null} onBack={() => setOrdering(false)} onDone={(text) => { setOrdering(false); setNotice(text) }} />
              : <Button variant="outline" onClick={() => setOrdering(true)}>Faire rembourser cette facture</Button>}
          </div>
        )}
        {data.insurer && data.invoice.status !== 'CANCELLED' && (
          <div className="mx-auto mt-4 max-w-md">
            <PriorAuthorizationForm invoiceId={data.invoice.id} current={data.invoice.prior_authorization_number} />
          </div>
        )}
        </>
      )}
    </ModulePage>
  )
}
