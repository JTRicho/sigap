import { Link, useParams, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { DEMO_FACILITY_NAME } from '@/core/config/app'
import { DEMO_TIMEZONE } from '@/core/config/app'
import { formatTimestampDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { patientFullName } from '@/modules/patients/components/patientDisplay'
import { safeReturn } from '../components/cashPaths'
import { formatFcfa } from '../components/money'
import { useReceipt } from '../hooks/useCash'
import { InsuranceShares } from '../components/InsuranceShares'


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
        <article className="sigap-print mx-auto max-w-md space-y-4 text-sm text-slate-900">
          <header className="text-center">
            <p className="text-base font-semibold">{DEMO_FACILITY_NAME}</p>
            {user?.facilityName && <p className="text-slate-600">{user.facilityName}</p>}
            <p className="mt-2 text-lg font-semibold">
              {data.invoice.status === 'CANCELLED'
                ? 'Facture annulée'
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
            <dt className="text-slate-600">Facture</dt><dd className="font-mono">{data.invoice.invoice_number}</dd>
            <dt className="text-slate-600">Date</dt><dd>{fullDateTime(data.invoice.issued_at)}</dd>
            {data.patient && (
              <>
                <dt className="text-slate-600">Patient</dt>
                <dd>{patientFullName(data.patient)} · <span className="font-mono">{data.patient.patient_number}</span></dd>
              </>
            )}
            <dt className="text-slate-600">Statut</dt><dd>{STATUS_LABELS[data.invoice.status] ?? data.invoice.status}</dd>
          </dl>
          <table className="w-full border-y border-slate-300 text-left">
            <thead className="text-slate-600">
              <tr>
                <th className="py-1 font-medium">Acte</th>
                <th className="py-1 text-center font-medium">Qté</th>
                <th className="py-1 text-right font-medium">Montant</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((i) => (
                <tr key={i.id}>
                  <td className="py-0.5">{i.description}</td>
                  <td className="py-0.5 text-center">{i.quantity}</td>
                  <td className="py-0.5 text-right font-mono">{formatFcfa(i.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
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
                <dt>Dispense de paiement accordée</dt>
                <dd className="text-right font-mono">− {formatFcfa(data.waivedAmount)}</dd>
              </>
            )}
            {data.invoice.status === 'ISSUED' && (
              <>
                <dt className="font-semibold">Reste à payer</dt>
                <dd className="text-right font-mono font-semibold">
                  {formatFcfa((data.invoice.patient_amount ?? data.invoice.total_amount) - data.waivedAmount - (data.payment?.status === 'COMPLETED' ? data.payment.amount : 0))}
                </dd>
              </>
            )}
            {data.payment?.status === 'CANCELLED' && (
              <>
                <dt>Paiement par {data.payment.method_name} annulé</dt>
                <dd className="text-right font-mono"><s>{formatFcfa(data.payment.amount)}</s></dd>
              </>
            )}
            {data.payment && data.payment.status !== 'CANCELLED' && (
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
          </dl>
          <footer className="text-center text-slate-600">
            {data.payment && <p>Paiement <span className="font-mono">{data.payment.payment_number}</span></p>}
            {data.issuedByName && <p>Caissier : {data.issuedByName}</p>}
            {data.invoice.status === 'PAID' && <p className="mt-2">Merci de conserver ce reçu.</p>}
          </footer>
        </article>
      )}
    </ModulePage>
  )
}
