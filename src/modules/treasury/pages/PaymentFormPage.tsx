import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { CellInput } from '@/modules/accounting/components/Fields'
import { Loaded } from '@/modules/accounting/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { TreasuryPage } from '../components/Parts'
import { accountOptions, accountsFor, amountsTotal, checkPayment, METHOD_LABELS, REFERENCE_LABELS, type Amounts } from '../components/treasuryChecks'
import { useInvoicesToPay, useRecordPayment, useTreasuryAccounts } from '../hooks/useTreasury'
import { INVOICE_LIMIT } from '../services/treasuryService'
import type { InvoiceToPay, PaymentMethod, TreasuryAccount } from '../types'

function PaymentForm({ facilityId, invoices, accounts, startWith }: { facilityId: string; invoices: InvoiceToPay[]; accounts: TreasuryAccount[]; startWith: string | null }) {
  const navigate = useNavigate()
  const record = useRecordPayment()
  const first = invoices.find((i) => i.invoice_id === startWith)
  const [supplierId, setSupplierId] = useState(first?.supplier_id ?? '')
  const [amounts, setAmounts] = useState<Amounts>(first ? { [first.invoice_id]: String(first.remaining_amount) } : {})
  const [method, setMethod] = useState<PaymentMethod | ''>('')
  const [accountId, setAccountId] = useState('')
  const [reference, setReference] = useState('')
  const [beneficiary, setBeneficiary] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submissionId] = useState(() => crypto.randomUUID())
  const inFlight = useRef(false)

  const suppliers = [...new Map(invoices.map((i) => [i.supplier_id, i.supplier_name])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'fr'))
  const mine = invoices.filter((i) => i.supplier_id === supplierId)
  const usable = accountsFor(method, accounts)
  // Un seul compte possible : inutile de le demander.
  const chosenAccount = usable.length === 1 ? usable[0].account_id : accountId
  const message = error ?? record.error?.message

  function submit() {
    if (inFlight.current) return
    const problem = supplierId ? checkPayment({ method, accountId: chosenAccount, reference, beneficiary, amounts }, mine) : 'Choisissez le fournisseur.'
    setError(problem)
    if (problem || !method) return
    inFlight.current = true
    record.mutateAsync({
      facilityId, supplierId, method, accountId: method === 'CASH' ? null : chosenAccount, reference: method === 'CASH' ? '' : reference,
      beneficiary: method === 'CASH' ? beneficiary : '', notes, submissionId,
      lines: mine.filter((i) => amounts[i.invoice_id] !== undefined).map((i) => ({ invoice_id: i.invoice_id, amount: parseWhole(amounts[i.invoice_id]) as number })),
    }).then((id) => navigate(`/tresorerie/paiements/${id}`), () => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <form noValidate className="max-w-4xl space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <SelectField label="Fournisseur" className="max-w-md" value={supplierId} placeholder="— choisir —" options={suppliers.map(([value, label]) => ({ value, label }))}
        onChange={(e) => { setSupplierId(e.target.value); setAmounts({}) }} />
      {invoices.length >= INVOICE_LIMIT && <p className="text-sm text-amber-900">Seules les {INVOICE_LIMIT} factures les plus pressées sont lues.</p>}
      {mine.length > 0 && (
        <table aria-label="Factures à payer" className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-600">
              <th className="py-2 pr-3 font-medium">Payer</th>
              <th className="py-2 pr-3 font-medium">Facture</th>
              <th className="py-2 pr-3 font-medium">À payer au plus tard le</th>
              <th className="py-2 pr-3 text-right font-medium">Reste à payer</th>
              <th className="w-40 py-2 text-right font-medium">Payé cette fois</th>
            </tr>
          </thead>
          <tbody>
            {mine.map((i) => {
              const chosen = amounts[i.invoice_id] !== undefined
              return (
                <tr key={i.invoice_id} className="border-b border-slate-100">
                  <td className="py-1.5 pr-3">
                    <input type="checkbox" className="size-4 accent-(--mod)" aria-label={`Payer la facture ${i.supplier_reference}`} checked={chosen} onChange={() => setAmounts((a) => {
                      const { [i.invoice_id]: _, ...rest } = a
                      return chosen ? rest : { ...a, [i.invoice_id]: String(i.remaining_amount) }
                    })} />
                  </td>
                  <td className="py-1.5 pr-3">{i.supplier_reference} du {formatDate(i.invoice_date)} <span className="text-xs text-slate-600">{i.invoice_number}</span></td>
                  <td className="py-1.5 pr-3">{formatDate(i.due_date)}</td>
                  <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatFcfa(i.remaining_amount)}</td>
                  <td className="py-1.5">{chosen && <CellInput label={`Montant payé sur ${i.supplier_reference}`} numeric value={amounts[i.invoice_id]} onChange={(v) => setAmounts((a) => ({ ...a, [i.invoice_id]: numberInput(v) }))} />}</td>
                </tr>
              )
            })}
          </tbody>
          <tfoot><tr className="font-semibold"><td colSpan={4} className="py-2 pr-3">Total de ce paiement</td><td className="py-2 text-right whitespace-nowrap">{formatFcfa(amountsTotal(amounts))}</td></tr></tfoot>
        </table>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Moyen de paiement" value={method} placeholder="— choisir —" options={Object.entries(METHOD_LABELS).map(([value, label]) => ({ value, label }))}
          onChange={(e) => { setMethod(e.target.value as PaymentMethod | ''); setAccountId('') }} />
        {method === 'CASH' && <TextField label="Personne qui viendra à la caisse" value={beneficiary} maxLength={150} placeholder="ex. M. Koffi, livreur" onChange={(e) => setBeneficiary(e.target.value)} />}
        {method !== '' && method !== 'CASH' && (
          <>
            <SelectField label="Compte qui paie" value={chosenAccount} disabled={usable.length <= 1} placeholder="— choisir —" options={accountOptions(usable)} onChange={(e) => setAccountId(e.target.value)} />
            <TextField label={method === 'CHEQUE' ? REFERENCE_LABELS.CHEQUE : `${REFERENCE_LABELS[method]} (si déjà connu)`} value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />
          </>
        )}
        <TextField label="Remarques (facultatif)" value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {method === 'CASH' && <p className="text-sm text-slate-700">Le caissier verra ce bon et remettra l’argent. La loi interdit les espèces pour une facture de 100 000 FCFA ou plus, même en partie, et pour 100 000 FCFA ou plus au même fournisseur le même jour.</p>}
      {method !== '' && method !== 'CASH' && usable.length === 0 && <ErrorText>Aucun compte de ce type n’est ouvert dans le plan comptable.</ErrorText>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="module" disabled={record.isPending}>{record.isPending ? 'Envoi…' : method === 'CASH' ? 'Envoyer à la caisse' : 'Envoyer à la signature'}</Button>
        <Link className="text-sm underline" to="/tresorerie/paiements">Revenir sans enregistrer</Link>
      </div>
    </form>
  )
}

/** Préparer le paiement d'une ou plusieurs factures d'un même fournisseur. */
export function PaymentFormPage() {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const facilityId = user?.facilityId ?? ''
  const invoices = useInvoicesToPay(facilityId)
  const accounts = useTreasuryAccounts(facilityId)
  // La liste en mémoire peut dater : le formulaire attend sa relecture à l'ouverture, puis garde la saisie.
  // Elle ne bouge plus ensuite : après une coupure du réseau, le même envoi doit pouvoir repartir.
  const [frozen, setFrozen] = useState<InvoiceToPay[]>()
  if (!frozen && invoices.data && !invoices.isFetching) setFrozen(invoices.data)
  return (
    <TreasuryPage title="préparer un paiement">
      <Loaded query={accounts}>
        {(a) => (
          <Loaded query={frozen ? { data: frozen, isError: false, error: null } : { data: undefined, isError: invoices.isError, error: invoices.error }}>
            {(i) => i.length === 0
              ? <p className="text-slate-600">Aucune facture à payer. Une facture arrive ici après son bon à payer.</p>
              : <PaymentForm facilityId={facilityId} invoices={i} accounts={a} startWith={params.get('facture')} />}
          </Loaded>
        )}
      </Loaded>
    </TreasuryPage>
  )
}
