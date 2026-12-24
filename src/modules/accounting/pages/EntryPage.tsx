import { useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { sourceLabel, sourceLink } from '../components/accountingDisplay'
import { AccountingPage, EntryStatusBadge, Hint, LinesTable, Loaded } from '../components/Parts'
import { useCancelEntry, useDecideEntry, useEntry, useReverseEntry } from '../hooks/useAccounting'
import type { Entry } from '../types'

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="text-xs text-slate-600">{label}</dt><dd className="font-medium">{children}</dd></div>
}

/** Contre-passer : l'écriture inverse, datée, qui attend à son tour la validation. */
function ReversalForm({ entry, onDone }: { entry: Entry; onDone: () => void }) {
  const opening = entry.journal_code === 'AN'
  const [date, setDate] = useState(opening ? entry.entry_date : todayIso())
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const reverse = useReverseEntry()
  const navigate = useNavigate()
  const inFlight = useRef(false)
  const message = error ?? reverse.error?.message
  return (
    <form noValidate aria-label="Contre-passer l’écriture" className="max-w-xl space-y-2 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (!date) return setError('Indiquez la date de la contre-passation.')
      if (!reason.trim()) return setError('Indiquez pourquoi vous contre-passez cette écriture.')
      setError(null)
      inFlight.current = true
      reverse.mutateAsync({ id: entry.id, date, reason }).then((made) => navigate(`/comptabilite/ecritures/${made.id}`), () => undefined).finally(() => { inFlight.current = false })
    }}>
      <p className="text-sm">Contre-passer, c’est ici annuler une écriture validée en passant la même en négatif. Les deux restent dans le journal. Le directeur financier devra la valider.</p>
      <TextField label="Date de la contre-passation" type="date" className="w-52" value={date} min={entry.entry_date} max={todayIso()} disabled={opening || reverse.isPending}
        onChange={(e) => setDate(e.target.value)} />
      <TextField label="Pourquoi ?" value={reason} maxLength={150} disabled={reverse.isPending} placeholder="ex. mauvais compte" onChange={(e) => setReason(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" disabled={reverse.isPending}>{reverse.isPending ? 'Envoi…' : 'Contre-passer'}</Button>
        {!reverse.isPending && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

function Actions({ entry: e }: { entry: Entry }) {
  const { user } = useAuth()
  const canRecord = useCan('accounting.record')
  const canValidate = useCan('accounting.validate')
  const [form, setForm] = useState<'refuse' | 'cancel' | 'reverse' | null>(null)
  const decide = useDecideEntry()
  const cancel = useCancelEntry()
  const mine = e.recorded_by === user?.userId
  const waiting = e.status === 'TO_VALIDATE'
  const ended = e.status === 'REFUSED' || e.status === 'CANCELLED'
  const canReverse = canRecord && e.status === 'POSTED' && e.origin === 'MANUAL' && !e.reversed_by_entry_id && !e.reversal_of_entry_id
  const close = () => setForm(null)
  if (form === 'refuse') {
    return (
      <ReasonForm title="Refuser l’écriture" label="Motif du refus" placeholder="ex. la facture va au compte 624" submitLabel="Refuser" missing="Indiquez le motif du refus."
        warning="L’écriture n’entrera pas en comptabilité. Celui qui l’a saisie verra ce motif et pourra la reprendre." onDone={close}
        action={{ mutateAsync: (reason) => decide.mutateAsync({ id: e.id, decision: 'REFUSED', reason }), isPending: decide.isPending, error: decide.error }} />
    )
  }
  if (form === 'cancel') {
    return (
      <ReasonForm title="Retirer l’écriture" label="Pourquoi la retirer ?" placeholder="ex. montant erroné" submitLabel="Retirer" missing="Indiquez pourquoi vous retirez cette écriture."
        warning="Elle n’entrera pas en comptabilité. Vous pourrez ensuite la reprendre et la corriger." onDone={close}
        action={{ mutateAsync: (reason) => cancel.mutateAsync({ id: e.id, reason }), isPending: cancel.isPending, error: cancel.error }} />
    )
  }
  if (form === 'reverse') return <ReversalForm entry={e} onDone={close} />
  return (
    <div className="space-y-2">
      {waiting && canValidate && !mine && <p className="text-sm">Demandez à voir la pièce {e.document_reference} avant de valider : SIGAP n’en garde pas encore de copie.</p>}
      <div className="flex flex-wrap items-center gap-3">
        {waiting && canValidate && !mine && (
          <>
            <Button variant="module" disabled={decide.isPending} onClick={() => decide.mutate({ id: e.id, decision: 'POSTED', reason: '' })}>{decide.isPending ? 'Validation…' : 'Valider l’écriture'}</Button>
            <Button variant="outline" disabled={decide.isPending} onClick={() => setForm('refuse')}>Refuser</Button>
          </>
        )}
        {waiting && canRecord && mine && <Button variant="outline" onClick={() => setForm('cancel')}>Retirer cette écriture</Button>}
        {canReverse && <Button variant="outline" onClick={() => setForm('reverse')}>Contre-passer (annuler)</Button>}
        {canRecord && e.origin === 'MANUAL' && !e.reversal_of_entry_id && (e.journal_code !== 'AN' || ended) && (
          <Link to={`/comptabilite/ecritures/nouvelle?copie=${e.id}`} className="text-sm text-(--mod) underline">
            {ended ? 'Reprendre et corriger' : 'Copier dans une nouvelle écriture'}
          </Link>
        )}
      </div>
      {decide.isError && <ErrorText>{decide.error.message}</ErrorText>}
    </div>
  )
}

/** Achat validé sur un compte d'immobilisation (21 à 24, sauf « en cours »). */
function buysAsset(e: Entry): boolean {
  return e.status === 'POSTED' && !e.reversed_by_entry_id && !e.reversal_of_entry_id && e.lines.some((l) => l.debit > 0 && /^2[1-4](?!9)/.test(l.account_number))
}

/** Une écriture : ses dates, ses lignes, et ce que chacun peut en faire. */
export function EntryPage() {
  const { entryId = '' } = useParams()
  const entry = useEntry(entryId)
  const seesAssets = useCan('asset.record')
  const sees = { invoices: useCan('purchasing.view'), treasury: useCan('treasury.view') }
  return (
    <AccountingPage title="une écriture">
      <Loaded query={entry}>
        {(e) => (
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 className="text-lg font-semibold">{e.entry_number ?? 'Écriture sans numéro'}</h2>
              <EntryStatusBadge status={e.status} />
              <span>{e.description}</span>
            </div>
            {!e.entry_number && e.status === 'TO_VALIDATE' && <p className="text-sm text-slate-700">Le numéro de l’écriture sera donné à la validation.</p>}
            <dl className="grid max-w-4xl grid-cols-2 gap-3 text-sm md:grid-cols-4">
              <Fact label="Journal">{e.journal_code} : {e.journal_name}</Fact>
              <Fact label="Date en comptabilité">{formatDate(e.entry_date)}</Fact>
              <Fact label="Date de la pièce">{formatDate(e.document_date)}</Fact>
              <Fact label="Numéro de pièce">
                {sourceLink(e, sees)
                  ? <Link className="text-(--mod) underline" to={sourceLink(e, sees) as string}>{e.document_reference}</Link> : e.document_reference}
              </Fact>
              <Fact label="Origine">{sourceLabel(e)}</Fact>
              <Fact label="Enregistrée le">{formatFullDayTime(e.created_at)}{e.recorded_by_name && ` par ${e.recorded_by_name}`}</Fact>
              {e.status === 'POSTED' && e.posted_at && <Fact label="Validée le">{formatFullDayTime(e.posted_at)}{e.posted_by_name ? ` par ${e.posted_by_name}` : ' (automatique)'}</Fact>}
              {(e.status === 'REFUSED' || e.status === 'CANCELLED') && e.decided_at && (
                <Fact label={e.status === 'REFUSED' ? 'Refusée le' : 'Retirée le'}>{formatFullDayTime(e.decided_at)}{e.decided_by_name && ` par ${e.decided_by_name}`}</Fact>
              )}
            </dl>
            {e.decision_note && <Hint><p>« {e.decision_note} »</p></Hint>}
            {e.entry_date !== e.document_date && !e.reversal_of_entry_id && e.source_event !== 'CANCEL' && (
              <p className="text-sm text-slate-700">Le mois de la pièce était clos, ou d’avant le départ de la comptabilité : l’écriture est datée du premier jour ouvert ensuite.</p>
            )}
            {e.reversal_of_entry_id && <p className="text-sm">Contre-passe <Link className="text-(--mod) underline" to={`/comptabilite/ecritures/${e.reversal_of_entry_id}`}>{e.reversal_of_number ?? 'l’écriture d’origine'}</Link>.</p>}
            {e.reversed_by_entry_id && <p className="text-sm">Contre-passée par <Link className="text-(--mod) underline" to={`/comptabilite/ecritures/${e.reversed_by_entry_id}`}>{e.reversed_by_number ?? 'une autre écriture'}</Link>.</p>}
            <LinesTable label="Lignes de l’écriture" lines={e.lines} />
            {seesAssets && buysAsset(e) && <p className="text-sm"><Link className="text-(--mod) underline" to={`/immobilisations/a-inscrire?ecriture=${e.id}`}>Inscrire ce bien au registre des immobilisations</Link></p>}
            <Actions key={`${e.id}-${e.status}`} entry={e} />
          </div>
        )}
      </Loaded>
    </AccountingPage>
  )
}
