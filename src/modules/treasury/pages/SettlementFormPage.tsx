import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { CellInput } from '@/modules/accounting/components/Fields'
import { Loaded } from '@/modules/accounting/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { TreasuryPage } from '../components/Parts'
import { accountOptions, checkSettlement, receivingAccounts, settledTotal, settlementLines, type SettledDraft } from '../components/treasuryChecks'
import { useInsurerInvoices, useInsurers, useRecordSettlement, useTreasuryAccounts } from '../hooks/useTreasury'
import { INVOICE_LIMIT } from '../services/treasuryService'
import type { InsurerInvoice, TreasuryAccount } from '../types'

function SettlementForm({ facilityId, insurerId, invoices, accounts }: { facilityId: string; insurerId: string; invoices: InsurerInvoice[]; accounts: TreasuryAccount[] }) {
  const navigate = useNavigate()
  const record = useRecordSettlement()
  const [amount, setAmount] = useState('')
  const [fees, setFees] = useState('')
  const [accountId, setAccountId] = useState('')
  const [receivedOn, setReceivedOn] = useState(todayIso())
  const [reference, setReference] = useState('')
  const [lines, setLines] = useState<Record<string, SettledDraft>>({})
  const [otherAmount, setOtherAmount] = useState('')
  const [otherNote, setOtherNote] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submissionId] = useState(() => crypto.randomUUID())
  const inFlight = useRef(false)

  const draft = { amount, fees, otherAmount, otherNote, accountId, reference, lines }
  const received = parseWhole(amount)
  // Ce que l'assureur a payé : la somme arrivée, plus ce qui a été retenu en route.
  const paid = received === null ? null : received + (parseWhole(fees) ?? 0)
  const total = settledTotal(draft)
  const message = error ?? record.error?.message
  const full = (i: InsurerInvoice): SettledDraft => ({ amount: String(i.remaining_amount), loss: '', reason: '' })
  const set = (id: string, change: Partial<SettledDraft>) => setLines((all) => ({ ...all, [id]: { ...all[id], ...change } }))

  function submit() {
    if (inFlight.current) return
    const problem = receivedOn ? checkSettlement(draft, invoices) : 'Indiquez la date de réception.'
    setError(problem)
    if (problem) return
    inFlight.current = true
    record.mutateAsync({ facilityId, insurerId, accountId, receivedOn, reference, amount: received as number, fees: parseWhole(fees) ?? 0, otherAmount: parseWhole(otherAmount) ?? 0, otherNote, notes, lines: settlementLines(draft), submissionId })
      .then(() => navigate('/tresorerie/assureurs'), () => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <div className="grid max-w-4xl gap-4 sm:grid-cols-4">
        <TextField label="Somme reçue (FCFA)" inputMode="numeric" autoComplete="off" value={amount} onChange={(e) => setAmount(numberInput(e.target.value))} />
        <SelectField label="Arrivée sur" value={accountId} placeholder="— choisir —" options={accountOptions(receivingAccounts(accounts))} onChange={(e) => setAccountId(e.target.value)} />
        <TextField label="Reçue le" type="date" max={todayIso()} value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
        <TextField label="N° du virement ou du chèque" value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />
        <TextField label="Frais retenus (FCFA, sinon vide)" inputMode="numeric" autoComplete="off" value={fees} onChange={(e) => setFees(numberInput(e.target.value))} />
      </div>
      {invoices.length >= INVOICE_LIMIT && <p className="text-sm text-amber-900">Seules ses {INVOICE_LIMIT} factures les plus anciennes sont lues.</p>}
      {invoices.length === 0 ? <p className="text-slate-600">Aucune facture à régler pour l’instant. Les factures d’une caisse encore ouverte, ou d’un règlement à confirmer, n’apparaissent pas ici.</p> : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-slate-700">Cochez les factures que l’assureur a payées. Si l’assureur refuse une somme et que la clinique y renonce, notez-la dans « Abandonné » avec le motif. Sinon, elle reste due.</p>
            <Button variant="outline" onClick={() => setLines(Object.keys(lines).length === invoices.length ? {} : Object.fromEntries(invoices.map((i) => [i.invoice_id, lines[i.invoice_id] ?? full(i)])))}>
              {Object.keys(lines).length === invoices.length ? 'Tout décocher' : 'Tout cocher'}
            </Button>
          </div>
          <table aria-label="Factures de cet assureur" className="w-full text-left text-sm">
            <thead><tr className="border-b border-slate-200 text-slate-600">
              <th className="py-2 pr-3 font-medium">Payée</th><th className="py-2 pr-3 font-medium">Facture</th><th className="py-2 pr-3 font-medium">Patient</th><th className="py-2 pr-3 text-right font-medium">Reste dû</th>
              <th className="w-32 py-2 pr-3 text-right font-medium">Payé</th><th className="w-32 py-2 pr-3 text-right font-medium">Abandonné</th><th className="w-56 py-2 font-medium">Motif de l’abandon</th>
            </tr></thead>
            <tbody>
              {invoices.map((i) => {
                const l = lines[i.invoice_id]
                return (
                  <tr key={i.invoice_id} className="border-b border-slate-100">
                    <td className="py-1.5 pr-3"><input type="checkbox" className="size-4 accent-(--mod)" aria-label={`Facture ${i.invoice_number}`} checked={l !== undefined} onChange={() => setLines((all) => {
                      const { [i.invoice_id]: _, ...rest } = all
                      return l ? rest : { ...all, [i.invoice_id]: full(i) }
                    })} /></td>
                    <td className="py-1.5 pr-3">{i.invoice_number} du {formatDate(i.invoice_date)}{i.prior_authorization_number && <div className="text-xs text-slate-600">Bon de prise en charge {i.prior_authorization_number}</div>}</td>
                    <td className="py-1.5 pr-3">{i.patient_name}</td>
                    <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatFcfa(i.remaining_amount)}{i.in_progress_amount > 0 && <div className="text-xs text-slate-600">{formatFcfa(i.in_progress_amount)} à confirmer</div>}</td>
                    <td className="py-1.5 pr-3">{l && <CellInput label={`Payé sur ${i.invoice_number}`} numeric value={l.amount} onChange={(v) => set(i.invoice_id, { amount: numberInput(v) })} />}</td>
                    <td className="py-1.5 pr-3">{l && <CellInput label={`Abandonné sur ${i.invoice_number}`} numeric value={l.loss} onChange={(v) => set(i.invoice_id, { loss: numberInput(v) })} />}</td>
                    <td className="py-1.5">{l && <CellInput label={`Motif de l’abandon sur ${i.invoice_number}`} value={l.reason} maxLength={200} onChange={(reason) => set(i.invoice_id, { reason })} />}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="grid max-w-4xl gap-4 sm:grid-cols-3">
        <TextField label="Somme sans facture dans SIGAP" inputMode="numeric" autoComplete="off" value={otherAmount} onChange={(e) => setOtherAmount(numberInput(e.target.value))} />
        <TextField label="Ce qu’elle paie" value={otherNote} maxLength={300} placeholder="ex. factures d’avant SIGAP" onChange={(e) => setOtherNote(e.target.value)} />
        <TextField label="Remarques (facultatif)" value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <p aria-live="polite" className={`text-sm font-semibold ${paid !== null && paid === total ? 'text-emerald-800' : 'text-amber-900'}`}>
        Réparti : {formatFcfa(total)}{paid !== null && (paid === total ? ', toute la somme payée.' : paid > total ? `. Il reste ${formatFcfa(paid - total)} à répartir${paid !== received ? ', frais compris' : ''}.` : `. C’est ${formatFcfa(total - paid)} de trop.`)}
      </p>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="module" disabled={record.isPending}>{record.isPending ? 'Envoi…' : 'Envoyer au directeur financier'}</Button>
        <Link className="text-sm underline" to="/tresorerie/assureurs">Revenir sans enregistrer</Link>
      </div>
    </form>
  )
}

function InsurerInvoices(props: { facilityId: string; insurerId: string; accounts: TreasuryAccount[] }) {
  const invoices = useInsurerInvoices(props.facilityId, props.insurerId)
  // Relue à l'ouverture, puis figée : après une coupure du réseau, le même envoi doit pouvoir repartir.
  const [frozen, setFrozen] = useState<InsurerInvoice[]>()
  if (!frozen && invoices.data && !invoices.isFetching) setFrozen(invoices.data)
  return <Loaded query={frozen ? { data: frozen, isError: false, error: null } : { data: undefined, isError: invoices.isError, error: invoices.error }}>{(list) => <SettlementForm {...props} invoices={list} />}</Loaded>
}

/** Saisir ce qu'un assureur a payé, facture par facture. */
export function SettlementFormPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const insurers = useInsurers()
  const accounts = useTreasuryAccounts(facilityId)
  const [insurerId, setInsurerId] = useState('')
  return (
    <TreasuryPage title="règlement d’un assureur">
      <div className="space-y-4">
        <Loaded query={insurers}>
          {(list) => <SelectField label="Assureur" className="max-w-md" value={insurerId} placeholder="— choisir —" options={list.map((i) => ({ value: i.id, label: i.name }))} onChange={(e) => setInsurerId(e.target.value)} />}
        </Loaded>
        {insurerId ? <Loaded query={accounts}>{(a) => <InsurerInvoices key={insurerId} facilityId={facilityId} insurerId={insurerId} accounts={a} />}</Loaded>
          : <p><Link className="text-sm underline" to="/tresorerie/assureurs">← Tous les règlements</Link></p>}
      </div>
    </TreasuryPage>
  )
}
