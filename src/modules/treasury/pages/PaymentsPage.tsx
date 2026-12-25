import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { TextField } from '@/core/ui/TextField'
import { Hint, LinkButton, Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { fold } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { PaymentsTable, TreasuryPage } from '../components/Parts'
import { useInvoicesToPay, usePayments } from '../hooks/useTreasury'
import { INVOICE_LIMIT, LIST_LIMIT } from '../services/treasuryService'
import type { PaymentView } from '../types'

type View = PaymentView | 'INVOICES'

const EMPTY: Record<PaymentView, string> = {
  TO_SIGN: 'Aucun paiement n’attend de signature.',
  TO_PAY: 'Aucun paiement prêt à partir.',
  DONE: 'Aucun paiement effectué pour l’instant.',
  ENDED: 'Aucun paiement refusé ou annulé.',
}

/** Factures avec bon à payer dont le paiement n'est pas encore préparé. */
function Invoices({ facilityId, search }: { facilityId: string; search: string }) {
  const records = useCan('treasury.record')
  const invoices = useInvoicesToPay(facilityId)
  const today = todayIso()
  return (
    <Loaded query={invoices}>
      {(data) => {
        const rows = data.filter((i) => fold(`${i.supplier_name} ${i.supplier_reference} ${i.invoice_number}`).includes(search))
        if (rows.length === 0) return <p className="text-slate-600">{search ? 'Aucune facture trouvée.' : 'Aucune facture à payer : toutes celles qui ont leur bon à payer sont payées ou en cours de paiement.'}</p>
        return (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="py-2 pr-3 font-medium">Fournisseur</th>
                <th className="py-2 pr-3 font-medium">Facture</th>
                <th className="py-2 pr-3 font-medium">À payer au plus tard le</th>
                <th className="py-2 pr-3 text-right font-medium">Reste à payer</th>
                {records && <th className="py-2"><span className="sr-only">Action</span></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.invoice_id} className="border-b border-slate-100 align-top">
                  <td className="py-1.5 pr-3">{i.supplier_name}</td>
                  <td className="py-1.5 pr-3">{i.supplier_reference} du {formatDate(i.invoice_date)}<div className="text-xs text-slate-600">{i.invoice_number}</div></td>
                  <td className="py-1.5 pr-3">{formatDate(i.due_date)}{i.due_date < today && <> <Badge tone="red">Échéance passée</Badge></>}</td>
                  <td className="py-1.5 pr-3 text-right whitespace-nowrap">
                    {formatFcfa(i.remaining_amount)}
                    {i.remaining_amount < i.total_amount && <div className="text-xs text-slate-600">sur {formatFcfa(i.total_amount)}</div>}
                  </td>
                  {records && <td className="py-1.5 text-right"><Link className="text-(--mod) underline" aria-label={`Payer la facture ${i.supplier_reference}`} to={`/tresorerie/paiements/nouveau?facture=${i.invoice_id}`}>Payer</Link></td>}
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="font-semibold"><td colSpan={3} className="py-2 pr-3">Total{data.length >= INVOICE_LIMIT && ` des ${INVOICE_LIMIT} factures les plus pressées, les seules lues ici`}</td><td className="py-2 pr-3 text-right whitespace-nowrap">{formatFcfa(rows.reduce((s, i) => s + i.remaining_amount, 0))}</td>{records && <td />}</tr></tfoot>
          </table>
        )
      }}
    </Loaded>
  )
}

function Payments({ facilityId, view, search }: { facilityId: string; view: PaymentView; search: string }) {
  const payments = usePayments(facilityId, view)
  return (
    <Loaded query={payments}>
      {(data) => {
        const rows = data.filter((p) => fold(`${p.payment_number} ${p.supplier_name} ${p.reference ?? ''} ${p.lines.map((l) => l.supplier_reference).join(' ')}`).includes(search))
        return (
          <>
            {rows.length === 0 ? <p className="text-slate-600">{search ? 'Aucun paiement trouvé dans cette liste.' : EMPTY[view]}</p> : <PaymentsTable payments={rows} />}
            {data.length >= LIST_LIMIT && <p className="text-xs text-slate-600">Seuls les {LIST_LIMIT} derniers paiements sont lus.</p>}
          </>
        )
      }}
    </Loaded>
  )
}

/** Paiements aux fournisseurs : factures à payer, à signer, prêts à partir, payés, refusés ou annulés. */
export function PaymentsPage() {
  const { user } = useAuth()
  const finance = useCan('treasury.sign')
  const direction = useCan('treasury.sign_direction')
  const records = useCan('treasury.record')
  const facilityId = user?.facilityId ?? ''
  // Un compteur du tableau de bord ouvre sa liste (`?filtre=`).
  const [params] = useSearchParams()
  const [view, setView] = useState<View>(params.get('filtre') === 'TO_PAY' ? 'TO_PAY' : finance || direction ? 'TO_SIGN' : 'INVOICES')
  const [text, setText] = useState('')
  const search = fold(text.trim())
  return (
    <TreasuryPage title="paiements aux fournisseurs">
      <div className="space-y-4">
        <Hint>
          <p>Une facture se paie seulement avec son bon à payer. Le comptable prépare le paiement. En espèces, le caissier remet l’argent (factures de moins de 100 000 FCFA). Par chèque, virement ou mobile money, le directeur financier ou le directeur signe, et les deux pour une grosse facture.</p>
        </Hint>
        <div className="flex flex-wrap items-end gap-3">
          <ViewSwitch label="Paiements à afficher" value={view} onChange={setView} options={[
            { value: 'INVOICES', label: 'Factures à payer' }, { value: 'TO_SIGN', label: 'À signer' }, { value: 'TO_PAY', label: 'Prêts à partir' },
            { value: 'DONE', label: 'Payés' }, { value: 'ENDED', label: 'Refusés, annulés' },
          ]} />
          <TextField label="Chercher" type="search" className="w-60" value={text} placeholder="n°, fournisseur, facture" onChange={(e) => setText(e.target.value)} />
          {records && <LinkButton to="/tresorerie/paiements/nouveau">Préparer un paiement</LinkButton>}
        </div>
        {view === 'INVOICES' ? <Invoices facilityId={facilityId} search={search} /> : <Payments facilityId={facilityId} view={view} search={search} />}
      </div>
    </TreasuryPage>
  )
}
