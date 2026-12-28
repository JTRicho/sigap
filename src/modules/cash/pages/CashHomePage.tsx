import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa, parseAmount } from '../components/money'
import { DeliveriesToBill } from '../components/DeliveriesToBill'
import { CareSuppliesToBill } from '../components/CareSuppliesToBill'
import { DeliveryAdvances, ForfaitsToComplete } from '../components/ForfaitsToComplete'
import { InvoicesToNormalize } from '../components/Normalization'
import { RefundsToPay } from '../components/Refunds'
import { ImagingOrdersToBill } from '../components/ImagingOrdersToBill'
import { LabOrdersToBill } from '../components/LabOrdersToBill'
import { StaysToBill } from '../components/StaysToBill'
import { EmergenciesToBill } from '../components/EmergenciesToBill'
import { EmergenciesToCheck, StaysToCheck } from '../components/StaysToCheck'
import { VisitComplementsToBill } from '../components/VisitComplementsToBill'
import { SurgeriesToBill } from '../components/SurgeriesToBill'
import { CashPaymentsToMake, SessionPayouts } from '@/modules/treasury/components/CashPayouts'
import { otherPayoutsTotal, payoutsTotal } from '@/modules/treasury/components/treasuryChecks'
import { useSessionPayouts } from '@/modules/treasury/hooks/useTreasury'
import { useCloseSession, useMyOpenSession, useOpenSession, useRegisters, useSessionPayments } from '../hooks/useCash'
import type { CashRegister, CashSession } from '../types'

function OpenSessionForm({ registers, notice }: { registers: CashRegister[]; notice: string | null }) {
  const open = useOpenSession()
  const [registerId, setRegisterId] = useState(registers.length === 1 ? registers[0].id : '')
  const [floatText, setFloatText] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  function submit(e: FormEvent) {
    e.preventDefault()
    const openingFloat = parseAmount(floatText)
    if (!registerId) return setLocalError('Choisissez la caisse.')
    if (openingFloat === null) return setLocalError('Indiquez le fond de caisse en FCFA (0 s’il n’y en a pas).')
    setLocalError(null)
    open.mutate({ registerId, openingFloat })
  }

  const error = localError ?? open.error?.message ?? null
  return (
    <form onSubmit={submit} className="max-w-md space-y-4" noValidate>
      {notice && <p role="status" className="rounded-sm border border-sky-200 bg-sky-50 p-2 text-sm text-sky-900">{notice}</p>}
      <p className="text-slate-700">Aucune session de caisse ouverte. Comptez le fond de caisse puis ouvrez votre session.</p>
      {registers.length === 0 ? (
        <p className="text-slate-700">Aucune caisse n’est paramétrée pour cet établissement : demandez à l’administrateur.</p>
      ) : (
        <>
          <SelectField
            label="Caisse"
            value={registerId}
            onChange={(e) => setRegisterId(e.target.value)}
            options={registers.map((r) => ({ value: r.id, label: r.name }))}
            placeholder="— choisir —"
          />
          <TextField
            label="Fond de caisse (FCFA)"
            inputMode="numeric"
            autoComplete="off"
            value={floatText}
            onChange={(e) => setFloatText(e.target.value)}
            placeholder="ex. 10 000"
          />
          {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
          <Button type="submit" variant="module" disabled={open.isPending}>Ouvrir ma session</Button>
        </>
      )}
    </form>
  )
}

function SessionView({ session, registerName, onClosed }: { session: CashSession; registerName: string; onClosed: (text: string) => void }) {
  const payments = useSessionPayments(session.id)
  const payouts = useSessionPayouts(session.id, 30_000)
  const close = useCloseSession()
  const [closing, setClosing] = useState(false)
  const [countedText, setCountedText] = useState('')
  const [notes, setNotes] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const list = payments.data ?? []
  const completed = list.filter((p) => p.status === 'COMPLETED')
  const cashIn = completed.filter((p) => p.method_type === 'CASH').reduce((s, p) => s + p.amount, 0)
  const otherIn = completed.filter((p) => p.method_type !== 'CASH').reduce((s, p) => s + p.amount, 0) - otherPayoutsTotal(payouts.data)
  const cashOut = payoutsTotal(payouts.data)
  const expected = session.opening_float + cashIn - cashOut
  const counted = parseAmount(countedText)
  const difference = counted === null ? null : counted - expected

  function submitClose(e: FormEvent) {
    e.preventDefault()
    if (counted === null) return setLocalError('Indiquez le montant des espèces comptées, en FCFA.')
    setLocalError(null)
    // mutateAsync : la session clôturée disparaît de l'écran avant la fin de la mutation,
    // le message doit quand même remonter à la page.
    close
      .mutateAsync({ sessionId: session.id, countedCash: counted, notes })
      .then((s) =>
        onClosed(
          s.cash_difference === 0
            ? 'Session clôturée, sans écart. Le directeur financier va la contrôler.'
            : (s.cash_difference ?? 0) < 0
              ? `Session clôturée : il manquait ${formatFcfa(-(s.cash_difference ?? 0))} dans le tiroir. Le directeur financier va la contrôler.`
              : `Session clôturée : il y avait ${formatFcfa(s.cash_difference)} de trop dans le tiroir. Le directeur financier va la contrôler.`,
        ),
      )
      .catch(() => undefined) // le refus s'affiche via close.error
  }

  const tiles = [
    { label: 'Fond de caisse', value: session.opening_float },
    { label: 'Espèces encaissées', value: cashIn },
    ...(cashOut > 0 ? [{ label: 'Espèces sorties (fournisseurs, personnel, remboursements)', value: cashOut }] : []),
    { label: 'Mobile money et carte', value: otherIn },
    { label: 'Espèces attendues dans le tiroir', value: expected },
  ]
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-slate-700">
          <span className="font-semibold text-slate-900">{registerName}</span> · session ouverte le {formatDayTime(session.opened_at)}
        </p>
        <Link to="/file-attente" className="ml-auto inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white hover:brightness-95">
          Aller à la file d’attente
        </Link>
      </div>

      <dl className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-sm border border-slate-200 p-3">
            <dt className="text-sm text-slate-600">{t.label}</dt>
            <dd className="text-xl font-semibold text-slate-900">{formatFcfa(t.value)}</dd>
          </div>
        ))}
      </dl>

      <StaysToCheck facilityId={session.facility_id} />
      <EmergenciesToCheck facilityId={session.facility_id} />
      <VisitComplementsToBill facilityId={session.facility_id} />
      <EmergenciesToBill facilityId={session.facility_id} />
      <LabOrdersToBill facilityId={session.facility_id} />
      <ImagingOrdersToBill facilityId={session.facility_id} />
      <CareSuppliesToBill facilityId={session.facility_id} />
      <StaysToBill facilityId={session.facility_id} />
      <SurgeriesToBill facilityId={session.facility_id} />
      <DeliveriesToBill facilityId={session.facility_id} />
      <ForfaitsToComplete facilityId={session.facility_id} />
      <DeliveryAdvances facilityId={session.facility_id} />

      <RefundsToPay facilityId={session.facility_id} sessionId={session.id} />

      <CashPaymentsToMake facilityId={session.facility_id} sessionId={session.id} />

      <InvoicesToNormalize facilityId={session.facility_id} backTo="/caisse" />

      <section aria-labelledby="encaissements">
        <h2 id="encaissements" className="mb-2 font-semibold text-(--mod)">Encaissements de la session</h2>
        {payments.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : payments.isError ? (
          <p role="alert" className="text-red-800">{payments.error.message}</p>
        ) : list.length === 0 ? (
          <p className="text-slate-600">Aucun encaissement pour l’instant.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Heure</th>
                <th className="py-1.5 pr-3 font-medium">Patient</th>
                <th className="py-1.5 pr-3 font-medium">Mode</th>
                <th className="py-1.5 pr-3 text-right font-medium">Montant</th>
                <th className="py-1.5 font-medium">Reçu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((p) => (
                <tr key={p.id} className={p.status === 'CANCELLED' ? 'text-slate-500' : ''}>
                  <td className="py-1.5 pr-3">{formatDayTime(p.paid_at)}</td>
                  <td className="py-1.5 pr-3">{p.patient_name}</td>
                  <td className="py-1.5 pr-3">{p.method_name}</td>
                  <td className="py-1.5 pr-3 text-right font-mono">
                    {p.status === 'CANCELLED' ? <><s>{formatFcfa(p.amount)}</s> annulé</> : formatFcfa(p.amount)}
                  </td>
                  <td className="py-1.5">
                    {p.invoice_id ? (
                      <Link to={`/caisse/recu/${p.invoice_id}`} className="font-mono text-(--mod) underline">{p.invoice_number}</Link>
                    ) : <Link to={`/caisse/avances/${p.id}`} className="text-(--mod) underline">Avance <span className="font-mono">{p.payment_number}</span></Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <SessionPayouts sessionId={session.id} payouts={payouts} printable />

      <section aria-labelledby="cloture" className="border-t border-slate-200 pt-4">
        <h2 id="cloture" className="mb-2 font-semibold text-(--mod)">Fin de journée</h2>
        {!closing ? (
          <Button variant="outline" onClick={() => setClosing(true)}>Clôturer ma session</Button>
        ) : (
          <form onSubmit={submitClose} className="max-w-md space-y-3" noValidate>
            <p className="text-sm text-slate-700">Comptez les espèces du tiroir (fond de caisse compris) et saisissez le total.</p>
            <TextField
              label="Espèces comptées (FCFA)"
              inputMode="numeric"
              autoComplete="off"
              value={countedText}
              onChange={(e) => setCountedText(e.target.value)}
            />
            <p aria-live="polite" className={`min-h-5 text-sm font-semibold ${difference === 0 ? 'text-emerald-800' : 'text-amber-900'}`}>
              {difference === null
                ? ''
                : difference === 0
                  ? 'Aucun écart.'
                  : difference < 0
                    ? `Il manque ${formatFcfa(-difference)}.`
                    : `Il y a ${formatFcfa(difference)} de trop.`}
            </p>
            <TextField label="Remarque (facultatif)" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
            {(localError ?? close.error?.message) && (
              <p role="alert" className="text-sm text-red-800">{localError ?? close.error?.message}</p>
            )}
            <p className="text-xs text-slate-600">Après la clôture, vous ne pourrez plus encaisser avec cette session.</p>
            <div className="flex gap-2">
              <Button type="submit" variant="module" disabled={close.isPending || !payments.isSuccess || !payouts.isSuccess}>Confirmer la clôture</Button>
              <Button variant="outline" onClick={() => { setClosing(false); close.reset() }}>Retour</Button>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}

/** Accueil de la caisse : ouvrir sa session, suivre ses encaissements, clôturer. */
export function CashHomePage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const session = useMyOpenSession(user?.userId ?? '')
  const registers = useRegisters(facilityId)
  const [notice, setNotice] = useState<string | null>(null)
  const registerName = registers.data?.find((r) => r.id === session.data?.cash_register_id)?.name ?? 'Caisse'

  return (
    <ModulePage color="cash" title="Caisse" icon="cash">
      {!facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : session.isPending || registers.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : session.isError || registers.isError ? (
        <p role="alert" className="text-red-800">{(session.error ?? registers.error)?.message}</p>
      ) : session.data ? (
        <SessionView key={session.data.id} session={session.data} registerName={registerName} onClosed={setNotice} />
      ) : (
        <OpenSessionForm registers={registers.data} notice={notice} />
      )}
    </ModulePage>
  )
}
