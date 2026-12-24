import { useRef, useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { DocumentActions, DocumentHistory } from '../components/DocumentActions'
import { DocumentBadge, TreasuryPage } from '../components/Parts'
import { accountOptions } from '../components/treasuryChecks'
import { useDecideTransfer, useRecordTransfer, useTransfers, useTreasuryAccounts } from '../hooks/useTreasury'
import { LIST_LIMIT } from '../services/treasuryService'
import type { FundsTransfer, TreasuryAccount } from '../types'

function TransferForm({ facilityId, accounts, onDone }: { facilityId: string; accounts: TreasuryAccount[]; onDone: () => void }) {
  const record = useRecordTransfer()
  const [fromId, setFromId] = useState('')
  const [toId, setToId] = useState('')
  const [date, setDate] = useState(todayIso())
  const [amountText, setAmountText] = useState('')
  const [feesText, setFeesText] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submissionId] = useState(() => crypto.randomUUID())
  const inFlight = useRef(false)
  const amount = parseWhole(amountText)
  const fees = feesText.trim() === '' ? 0 : parseWhole(feesText)
  const message = error ?? record.error?.message

  function submit() {
    if (inFlight.current) return
    const problem = !fromId || !toId ? 'Choisissez d’où sort l’argent et où il arrive.'
      : fromId === toId ? 'L’argent doit changer de compte.'
        : !date ? 'Indiquez la date.'
          : !amount ? 'Indiquez le montant en FCFA, sans virgule.'
            : fees === null || fees >= amount ? 'Indiquez des frais en FCFA, plus petits que le montant.'
              : !reference.trim() ? 'Indiquez le numéro du bordereau ou de l’opération.' : null
    setError(problem)
    if (problem || !amount || fees === null) return
    inFlight.current = true
    record.mutateAsync({ facilityId, fromId, toId, date, amount, fees, reference, notes, submissionId }).then(onDone, () => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <form noValidate aria-label="Nouveau mouvement" className="max-w-4xl space-y-3 rounded-sm border border-slate-300 p-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField label="L’argent sort de" value={fromId} placeholder="— choisir —" options={accountOptions(accounts)} onChange={(e) => setFromId(e.target.value)} />
        <SelectField label="Il arrive sur" value={toId} placeholder="— choisir —" options={accountOptions(accounts.filter((a) => a.account_id !== fromId))} onChange={(e) => setToId(e.target.value)} />
        <TextField label="Date" type="date" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField label="Montant sorti (FCFA)" inputMode="numeric" autoComplete="off" value={amountText} onChange={(e) => setAmountText(numberInput(e.target.value))} />
        <TextField label="Frais retenus (FCFA, sinon vide)" inputMode="numeric" autoComplete="off" value={feesText} onChange={(e) => setFeesText(numberInput(e.target.value))} />
        <TextField label="N° du bordereau ou de l’opération" value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />
        <TextField label="Remarques (facultatif)" className="sm:col-span-3" value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {accounts.some((a) => a.account_number.startsWith('57') && (a.account_id === fromId || a.account_id === toId)) && (
        <p className="text-sm text-amber-900">Versez seulement l’argent d’une caisse déjà clôturée, et ne remettez pas d’argent dans un tiroir ouvert : sa clôture montrerait un écart.</p>
      )}
      {amount !== null && fees !== null && fees > 0 && fees < amount && <p className="text-sm">Il arrivera {formatFcfa(amount - fees)}.</p>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={record.isPending}>{record.isPending ? 'Envoi…' : 'Envoyer au directeur financier'}</Button>
        {!record.isPending && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

function Transfer({ transfer: t }: { transfer: FundsTransfer }) {
  const decide = useDecideTransfer()
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
        <span className="font-semibold">{t.transfer_number}</span>
        <DocumentBadge status={t.status} />
        <span>de {t.from_name} vers {t.to_name}</span>
        <span>{t.reference}, le {formatDate(t.operation_date)}</span>
        <span className="ml-auto text-base font-semibold whitespace-nowrap">{formatFcfa(t.amount)}</span>
      </div>
      {t.fees > 0 && <p className="text-sm">Dont {formatFcfa(t.fees)} de frais : {formatFcfa(t.amount - t.fees)} arrivés.</p>}
      {t.notes && <p className="text-sm text-slate-700">« {t.notes} »</p>}
      <DocumentHistory d={t} />
      <DocumentActions d={t} number={t.transfer_number} decide={decide} />
    </li>
  )
}

function Balances({ accounts }: { accounts: TreasuryAccount[] }) {
  // Un compte jamais utilisé n'apprend rien ici.
  const used = accounts.filter((a) => a.balance !== 0)
  if (used.length === 0) return <p className="text-sm text-slate-600">Aucun solde pour l’instant : rien n’est encore passé en comptabilité.</p>
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {used.map((a) => (
          <div key={a.account_id} className="rounded-sm border border-slate-200 p-3">
            <dt className="text-sm text-slate-600">{a.account_name}</dt>
            <dd className={`text-lg font-semibold ${a.balance < 0 ? 'text-red-800' : ''}`}>{formatFcfa(a.balance)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-slate-600">D’après les écritures validées. Les recettes d’une caisse y entrent quand le directeur financier valide sa clôture.</p>
    </>
  )
}

/** Soldes de la banque, de la caisse et du mobile money, et argent passé de l'un à l'autre. */
export function TransfersPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const records = useCan('treasury.record')
  const accounts = useTreasuryAccounts(facilityId)
  const transfers = useTransfers(facilityId)
  const [adding, setAdding] = useState(false)
  return (
    <TreasuryPage title="banque et caisse">
      <div className="space-y-5">
        <section aria-labelledby="soldes" className="space-y-2">
          <h2 id="soldes" className="font-semibold text-(--mod)">Soldes en comptabilité</h2>
          <Loaded query={accounts}>{(a) => <Balances accounts={a} />}</Loaded>
        </section>
        <section aria-labelledby="mouvements" className="space-y-3">
          <h2 id="mouvements" className="font-semibold text-(--mod)">Argent passé d’un compte à l’autre</h2>
          <Hint><p>Versement des espèces à la banque, argent du mobile money envoyé à la banque, chèques encaissés, retrait pour la caisse. Le directeur financier compare avec le bordereau, puis confirme.</p></Hint>
          {records && accounts.data && (adding ? <TransferForm facilityId={facilityId} accounts={accounts.data} onDone={() => setAdding(false)} />
            : <Button variant="module" onClick={() => setAdding(true)}>Saisir un mouvement</Button>)}
          <Loaded query={transfers}>
            {(list) => list.length === 0 ? <p className="text-slate-600">Aucun mouvement saisi pour l’instant.</p> : (
              <>
                <ul className="divide-y divide-slate-200">{list.map((t) => <Transfer key={t.id} transfer={t} />)}</ul>
                {list.length >= LIST_LIMIT && <p className="text-xs text-slate-600">Seuls les {LIST_LIMIT} derniers mouvements sont lus.</p>}
              </>
            )}
          </Loaded>
        </section>
      </div>
    </TreasuryPage>
  )
}
