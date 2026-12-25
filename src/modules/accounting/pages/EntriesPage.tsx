import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useDebounced } from '@/modules/patients/hooks/usePatients'
import { ErrorText, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { monthLabel, sourceLabel } from '../components/accountingDisplay'
import { AccountingPage, EntryStatusBadge, LinesTable, LinkButton, Loaded } from '../components/Parts'
import { useDecideEntry, useEntries, useJournals, usePeriods } from '../hooks/useAccounting'
import { ENTRIES_LIMIT } from '../services/accountingService'
import type { Entry, EntryView } from '../types'

const EMPTY: Record<EntryView, string> = {
  TO_VALIDATE: 'Aucune écriture n’attend d’être validée.',
  POSTED: 'Aucune écriture validée pour ce choix.',
  ENDED: 'Aucune écriture refusée ou retirée.',
}

function EntryCard({ entry: e, showLines, canDecide }: { entry: Entry; showLines: boolean; canDecide: boolean }) {
  const decide = useDecideEntry()
  const name = e.entry_number ?? `Pièce ${e.document_reference}`
  const amount = e.lines.reduce((sum, l) => sum + l.debit, 0)
  return (
    <li className="space-y-1.5 border-b border-slate-200 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
        <Link to={`/comptabilite/ecritures/${e.id}`} className="font-semibold text-(--mod) underline">{name}</Link>
        <EntryStatusBadge status={e.status} />
        <span>{formatDate(e.entry_date)}</span>
        <span>{e.journal_name}</span>
        {e.entry_number && <span>pièce {e.document_reference}</span>}
        <span className="font-medium">{e.description}</span>
        <span className="ml-auto font-semibold whitespace-nowrap">{formatFcfa(amount)}</span>
      </div>
      {showLines && <LinesTable label={`Lignes de ${name}`} lines={e.lines} />}
      <p className="text-xs text-slate-600">
        {e.origin === 'AUTO' ? `${sourceLabel(e)}, passée automatiquement` : `Saisie par ${e.recorded_by_name ?? 'un collègue'} le ${formatFullDayTime(e.created_at)}`}
        {e.status === 'POSTED' && e.posted_at && e.origin === 'MANUAL' && `, validée par ${e.posted_by_name ?? 'un collègue'} le ${formatFullDayTime(e.posted_at)}`}
        {e.decision_note && ` : « ${e.decision_note} »`}
      </p>
      {canDecide && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="module" disabled={decide.isPending} aria-label={`Valider ${name}`}
            onClick={() => decide.mutate({ id: e.id, decision: 'POSTED', reason: '' })}>{decide.isPending ? 'Validation…' : 'Valider'}</Button>
          <Link to={`/comptabilite/ecritures/${e.id}`} className="text-sm text-(--mod) underline">Ouvrir pour refuser</Link>
        </div>
      )}
      {decide.isError && <ErrorText>{decide.error.message}</ErrorText>}
    </li>
  )
}

/** Écritures : celles qui attendent le directeur financier, les journaux, les refus. */
export function EntriesPage() {
  const { user } = useAuth()
  const canRecord = useCan('accounting.record')
  const canValidate = useCan('accounting.validate')
  // Un compteur du tableau de bord ouvre sa liste (`?filtre=`).
  const [params] = useSearchParams()
  const [view, setView] = useState<EntryView>(params.get('filtre') === 'ENDED' ? 'ENDED' : canRecord || canValidate ? 'TO_VALIDATE' : 'POSTED')
  const [journalId, setJournalId] = useState('')
  const [periodId, setPeriodId] = useState('')
  const [search, setSearch] = useState('')
  const [showLines, setShowLines] = useState(true)
  const journals = useJournals()
  const periods = usePeriods()
  const entries = useEntries({ view, journalId, periodId, search: useDebounced(search.trim()) })
  return (
    <AccountingPage title="écritures">
      <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <ViewSwitch label="Écritures à afficher" value={view} onChange={setView} options={[
            { value: 'TO_VALIDATE', label: 'À valider' }, { value: 'POSTED', label: 'Journaux' }, { value: 'ENDED', label: 'Refusées ou retirées' },
          ]} />
          <SelectField label="Journal" className="w-52" value={journalId} placeholder="Tous les journaux" onChange={(e) => setJournalId(e.target.value)}
            options={(journals.data ?? []).map((j) => ({ value: j.id, label: `${j.code} : ${j.name}` }))} />
          <SelectField label="Mois" className="w-44" value={periodId} placeholder="Tous les mois" onChange={(e) => setPeriodId(e.target.value)}
            options={[...(periods.data ?? [])].reverse().map((p) => ({ value: p.id, label: monthLabel(p.start_date) }))} />
          <TextField label="Chercher" type="search" className="w-56" value={search} placeholder="numéro, pièce, libellé" onChange={(e) => setSearch(e.target.value)} />
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" checked={showLines} onChange={(e) => setShowLines(e.target.checked)} /> Montrer les lignes
          </label>
          {canRecord && <LinkButton to="/comptabilite/ecritures/nouvelle">Nouvelle écriture</LinkButton>}
        </div>
        <Loaded query={entries}>
          {(rows) => rows.length === 0 ? <p className="text-slate-600">{search.trim() || journalId || periodId ? 'Aucune écriture trouvée pour ce choix.' : EMPTY[view]}</p> : (
            <ul aria-label="Écritures">
              {rows.map((e) => (
                <EntryCard key={e.id} entry={e} showLines={showLines} canDecide={showLines && canValidate && e.status === 'TO_VALIDATE' && e.recorded_by !== user?.userId} />
              ))}
            </ul>
          )}
        </Loaded>
        {(entries.data?.length ?? 0) >= ENTRIES_LIMIT && (
          <p className="text-xs text-slate-600">Seules {ENTRIES_LIMIT} écritures ont été lues : choisissez un journal ou un mois.</p>
        )}
      </div>
    </AccountingPage>
  )
}
