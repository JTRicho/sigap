import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa, parseAmount } from '@/modules/cash/components/money'
import { WAIVER_REASON_LABELS } from '@/modules/cash/components/waiverDisplay'
import { WaiverTabs } from '../components/WaiverTabs'
import { useDecideWaiver, usePendingWaivers, useRecentDecisions } from '../hooks/useWaivers'
import type { WaiverCase } from '../types'

type Choice = 'ALL' | 'PART' | 'REFUSE' | ''

interface Notice {
  text: string
  tone: 'info' | 'error'
}

/** Une demande en attente et le formulaire de décision. */
function PendingCard({ item, userId, onNotice, onDecided }: { item: WaiverCase; userId: string; onNotice: (n: Notice) => void; onDecided: (id: string) => void }) {
  const decide = useDecideWaiver()
  const [choice, setChoice] = useState<Choice>('')
  const [amountText, setAmountText] = useState('')
  const [note, setNote] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  // Comme la base : ni le demandeur ni le caissier qui a établi la facture ne décident.
  const mine = item.requested_by === userId || item.invoice_issued_by === userId
  const canSplit = item.balance_due >= 2
  const amount = parseAmount(amountText)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!choice) return setLocalError('Choisissez : accorder tout, accorder une partie ou refuser.')
    if (choice === 'PART' && (amount === null || amount < 1 || amount >= item.balance_due)) {
      return setLocalError(`Indiquez le montant dispensé, entre 1 et ${formatFcfa(item.balance_due - 1)}.`)
    }
    if (!note.trim()) return setLocalError('Indiquez le motif de votre décision.')
    setLocalError(null)
    const grant = choice !== 'REFUSE'
    const granted = choice === 'ALL' ? item.balance_due : (amount ?? 0)
    decide
      .mutateAsync({ waiverId: item.id, grant, amount: grant ? granted : undefined, note })
      .then(() => {
        onDecided(item.id)
        onNotice({
          tone: 'info',
          text: grant
            ? `Dispense de ${formatFcfa(granted)} accordée pour ${item.patient_name} (${item.invoice_number}).`
            : `Dispense refusée pour ${item.patient_name} (${item.invoice_number}).`,
        })
      })
      // La demande a pu être retirée ou décidée ailleurs : la liste se recharge, le message reste en haut.
      .catch((err: Error) => onNotice({ tone: 'error', text: `${item.patient_name} (${item.invoice_number}) : ${err.message}` }))
  }

  const titleId = `waiver-${item.id}`
  return (
    <li className="rounded-sm border border-slate-200 p-4">
      <article aria-labelledby={titleId} className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-1 text-sm">
          <h3 id={titleId} className="text-base font-semibold text-slate-900">
            {item.patient_name || 'Patient'}
            {item.patient_number && <span className="ml-2 font-mono text-sm font-normal text-slate-600">{item.patient_number}</span>}
          </h3>
          <p>
            <span className="font-semibold">{WAIVER_REASON_LABELS[item.reason_type]}</span> · facture{' '}
            <span className="font-mono">{item.invoice_number}</span> de {formatFcfa(item.invoice_total)}
            {item.invoice_insurer_amount > 0 && <>, dont part assureur {formatFcfa(item.invoice_insurer_amount)}</>}
          </p>
          <p className="text-lg font-semibold">Reste à payer : {formatFcfa(item.balance_due)}</p>
          <p className="text-slate-700">« {item.request_comment} »</p>
          <p className="text-slate-600">
            Demandée le {formatDayTime(item.requested_at)}{item.requested_by_name ? ` par ${item.requested_by_name}` : ''}
          </p>
        </div>
        {mine ? (
          <p className="text-sm text-slate-700">Vous avez fait cette demande ou établi cette facture : un autre responsable doit décider.</p>
        ) : (
          <form onSubmit={submit} noValidate>
            <fieldset disabled={decide.isPending} className="space-y-3">
              <legend className="sr-only">Décision pour {item.patient_name}</legend>
              <div className="space-y-1 text-sm">
                {([
                  ['ALL', `Accorder tout (${formatFcfa(item.balance_due)})`],
                  ['PART', 'Accorder une partie'],
                  ['REFUSE', 'Refuser'],
                ] as const).filter(([value]) => value !== 'PART' || canSplit).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-2">
                    <input type="radio" name={`choice-${item.id}`} value={value} checked={choice === value}
                      onChange={() => setChoice(value)} className="accent-(--mod)" />
                    {label}
                  </label>
                ))}
              </div>
              {choice === 'PART' && (
                <TextField label="Montant dispensé (FCFA)" inputMode="numeric" autoComplete="off" value={amountText}
                  onChange={(e) => setAmountText(e.target.value)} />
              )}
              <TextField label="Motif de votre décision" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
              {localError && <p role="alert" className="text-sm text-red-800">{localError}</p>}
              <Button type="submit" variant="module" className="w-full">
                {decide.isPending ? 'Enregistrement…' : 'Enregistrer la décision'}
              </Button>
            </fieldset>
          </form>
        )}
      </article>
    </li>
  )
}

function RecentDecisions() {
  const recent = useRecentDecisions()
  return (
    <section aria-labelledby="decisions" className="border-t border-slate-200 pt-4">
      <h2 id="decisions" className="mb-2 font-semibold text-(--mod)">Décisions des 30 derniers jours</h2>
      {recent.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : recent.isError ? (
        <p role="alert" className="text-red-800">{recent.error.message}</p>
      ) : recent.data.length === 0 ? (
        <p className="text-slate-600">Aucune décision pour l’instant.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-slate-600">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Date</th>
              <th className="py-1.5 pr-3 font-medium">Patient</th>
              <th className="py-1.5 pr-3 font-medium">Facture</th>
              <th className="py-1.5 pr-3 font-medium">Décision</th>
              <th className="py-1.5 pr-3 font-medium">Par</th>
              <th className="py-1.5 font-medium">Motif</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {recent.data.map((w) => (
              <tr key={w.id}>
                <td className="py-1.5 pr-3">{w.decided_at ? formatDayTime(w.decided_at) : ''}</td>
                <td className="py-1.5 pr-3">{w.patient_name}</td>
                <td className="py-1.5 pr-3 font-mono">{w.invoice_number}</td>
                <td className="py-1.5 pr-3">{w.status === 'GRANTED' ? `Accordée : ${formatFcfa(w.amount ?? 0)}` : 'Refusée'}</td>
                <td className="py-1.5 pr-3">{w.decided_by_name}</td>
                <td className="py-1.5">{w.decision_note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

/** Dispenses de paiement : décisions des responsables (directeur, directeur financier). */
export function WaiversPage() {
  const { user } = useAuth()
  const pending = usePendingWaivers()
  const [notice, setNotice] = useState<Notice | null>(null)
  // Une demande retirée ou décidée ailleurs disparaît au rafraîchissement : on le dit.
  const decidedHere = useRef(new Set<string>())
  const previous = useRef<WaiverCase[] | null>(null)
  useEffect(() => {
    if (!pending.data) return
    const before = previous.current
    previous.current = pending.data
    if (!before) return
    const gone = before.filter((w) => !pending.data.some((n) => n.id === w.id) && !decidedHere.current.has(w.id))
    if (gone.length > 0) {
      setNotice({
        tone: 'info',
        text: `Demande retirée par la caisse ou déjà décidée par un autre responsable : ${gone.map((w) => `${w.patient_name} (${w.invoice_number})`).join(', ')}.`,
      })
    }
  }, [pending.data])

  return (
    <ModulePage color="finance" title="Dispenses de paiement" icon="shield-check">
      <div className="space-y-5">
        <WaiverTabs />
        {notice && (
          <p role={notice.tone === 'error' ? 'alert' : 'status'}
            className={`rounded-sm border p-2 text-sm ${notice.tone === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
            {notice.text}
          </p>
        )}
        <section aria-labelledby="attente">
          <h2 id="attente" className="mb-2 font-semibold text-(--mod)">
            Demandes à décider{pending.data ? ` (${pending.data.length})` : ''}
          </h2>
          <p className="mb-3 text-sm text-slate-600">Le patient attend à la caisse. Cette liste se met à jour toute seule.</p>
          {pending.isPending ? (
            <p className="text-slate-600">Chargement…</p>
          ) : pending.isError ? (
            <p role="alert" className="text-red-800">{pending.error.message}</p>
          ) : pending.data.length === 0 ? (
            <p className="text-slate-600">Aucune demande en attente.</p>
          ) : (
            <ul className="space-y-3">
              {pending.data.map((w) => (
                <PendingCard key={w.id} item={w} userId={user?.userId ?? ''} onNotice={setNotice}
                  onDecided={(id) => decidedHere.current.add(id)} />
              ))}
            </ul>
          )}
        </section>
        <RecentDecisions />
      </div>
    </ModulePage>
  )
}
