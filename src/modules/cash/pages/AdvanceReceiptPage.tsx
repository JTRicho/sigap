import { Link, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { DEMO_FACILITY_NAME } from '@/core/config/app'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { patientFullName } from '@/modules/patients/components/patientDisplay'
import { formatFcfa } from '../components/money'
import { useAdvance } from '../hooks/useCash'

/** Reçu d'une avance de maternité, à remettre à la famille : elle n'a pas encore de facture. */
export function AdvanceReceiptPage() {
  const { paymentId = '' } = useParams()
  const { user } = useAuth()
  const { data: a, isPending, isError, error } = useAdvance(paymentId)
  return (
    <ModulePage color="cash" icon="cash" title="Reçu d’avance"
      actions={a ? <Button variant="ghost" onClick={() => window.print()}>Imprimer</Button> : undefined}
      footer={<Link to="/caisse" className="text-sm font-medium text-(--mod) underline">Retour à la caisse</Link>}>
      {isPending ? <p className="text-slate-600">Chargement…</p> : isError ? <p role="alert" className="text-red-800">{error.message}</p>
        : !a ? <p className="text-slate-700">Cette avance est introuvable.</p> : (
          <article className="sigap-print mx-auto max-w-md space-y-4 text-sm text-slate-900">
            <header className="text-center">
              <p className="text-base font-semibold">{DEMO_FACILITY_NAME}</p>
              {user?.facilityName && <p className="text-slate-600">{user.facilityName}</p>}
              <p className="mt-2 text-lg font-semibold">Reçu d’avance</p>
              {a.status === 'CANCELLED' && <p className="font-semibold text-red-800">AVANCE ANNULÉE</p>}
            </header>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
              <dt className="text-slate-600">Avance</dt><dd className="font-mono">{a.number}</dd>
              <dt className="text-slate-600">Date</dt><dd>{formatDayTime(a.paidAt)}</dd>
              <dt className="text-slate-600">Patiente</dt><dd>{patientFullName(a.patient)} · <span className="font-mono">{a.patient.patient_number}</span></dd>
              <dt className="text-slate-600">Admission</dt><dd className="font-mono">{a.deliveryNumber}</dd>
              <dt className="text-slate-600">Payé par</dt><dd>{a.methodName}{a.reference ? ` (réf. ${a.reference})` : ''}</dd>
              <dt className="font-semibold">Montant versé</dt><dd className="font-mono text-base font-semibold">{formatFcfa(a.amount)}</dd>
              {a.amountReceived !== null && (
                <>
                  <dt className="text-slate-600">Montant remis</dt><dd className="font-mono">{formatFcfa(a.amountReceived)}</dd>
                  <dt className="text-slate-600">Monnaie rendue</dt><dd className="font-mono">{formatFcfa(a.changeGiven)}</dd>
                </>
              )}
            </dl>
            <p className="border-y border-slate-300 py-2 text-center font-semibold">À déduire du forfait d’accouchement</p>
            <footer className="text-center text-slate-600">
              <p>Caissier : {a.receivedByName}</p>
              <p className="mt-2">Ce reçu n’est pas une facture. Conservez-le jusqu’à la sortie.</p>
            </footer>
          </article>
        )}
    </ModulePage>
  )
}
