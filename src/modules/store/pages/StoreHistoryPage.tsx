import { useState, type FormEvent } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatFullDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { addDays } from '@/modules/purchasing/components/purchasingChecks'
import { LEVELS } from '../components/locations'
import { SettingsPage } from '../components/SettingsParts'
import { ALERTS, historyValue, HISTORY_FIELDS, HISTORY_SECTIONS } from '../components/storeDisplay'
import { useHistory } from '../hooks/useStoreSettings'
import type { AlertKey, HistoryRow } from '../types'

const ACTIONS: Record<string, string> = { INSERT: 'Création', UPDATE: 'Modification', DELETE: 'Retrait' }

function actionOf(r: HistoryRow): string {
  if (r.section === 'LOTS') {
    const now = (field: string) => String(r.changes.find((c) => c.field === field)?.after ?? '')
    if (r.action === 'INSERT') return now('hold_type') === 'QUARANTINE' ? 'Mise en quarantaine' : 'Blocage'
    // De la quarantaine au blocage, ou l'inverse : le lot n'a pas été remis en stock.
    return now('end_reason').startsWith('Passé en ') ? 'Changement d’état' : 'Remise en stock'
  }
  const state = r.action === 'UPDATE' ? r.changes.find((c) => c.field === 'is_active' || c.field === 'store_destination') : undefined
  return state ? (state.after ? 'Remise en service' : 'Désactivation') : ACTIONS[r.action] ?? r.action
}

/** Qui a changé un réglage du magasin, quand, quoi, avant, après et pourquoi. */
export function StoreHistoryPage() {
  const { user } = useAuth()
  const reader = useCan('store.view')
  // Le pharmacien lit les rubriques qu'il règle.
  const sections = Object.entries(HISTORY_SECTIONS).filter(([key]) => reader || key === 'UNITS' || key === 'CATEGORIES')
  const [today] = useState(() => todayIso())
  const [filter, setFilter] = useState({ section: '', search: '', from: addDays(today, -90), to: today })
  const [applied, setApplied] = useState(filter)
  const history = useHistory({ facilityId: user?.facilityId ?? '', ...applied })
  const rows = history.data?.pages.flat() ?? []
  const set = (patch: Partial<typeof filter>) => setFilter((old) => ({ ...old, ...patch }))
  function submit(e: FormEvent) {
    e.preventDefault()
    setApplied(filter)
  }
  return (
    <SettingsPage title="historique des réglages">
      <form className="mb-4 flex flex-wrap items-end gap-3" onSubmit={submit}>
        <SelectField label="Rubrique" className="w-52" value={filter.section} placeholder="Toutes" options={sections.map(([value, label]) => ({ value, label }))} onChange={(e) => set({ section: e.target.value })} />
        <TextField label="Du" type="date" required value={filter.from} max={filter.to} onChange={(e) => set({ from: e.target.value })} />
        <TextField label="Au" type="date" required value={filter.to} min={filter.from} max={today} onChange={(e) => set({ to: e.target.value })} />
        <TextField label="Rechercher" className="min-w-60 flex-1" value={filter.search} maxLength={100} placeholder="code, nom, ou personne" onChange={(e) => set({ search: e.target.value })} />
        <Button type="submit" variant="module">Afficher</Button>
      </form>
      {history.isPending ? <p className="text-slate-600">Chargement…</p>
        : rows.length === 0 ? !history.error && <p className="text-slate-700">Aucun réglage changé sur cette période.</p> : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-300 text-slate-600"><tr>
              {['Date', 'Par', 'Réglage', 'Opération', 'Changement'].map((h) => <th key={h} className="py-2 pr-3 font-medium">{h}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="py-2 pr-3 whitespace-nowrap">{formatFullDayTime(r.occurred_at)}</td>
                  <td className="py-2 pr-3">{r.author}</td>
                  <td className="py-2 pr-3"><span className="font-medium">{r.section === 'CODE_RULES' ? LEVELS[Number(r.label)] : r.section === 'ALERTS' ? ALERTS[r.label as AlertKey]?.label : r.label ?? '—'}</span><div className="text-xs text-slate-600">{HISTORY_SECTIONS[r.section]}</div></td>
                  <td className="py-2 pr-3">{actionOf(r)}</td>
                  <td className="py-2">
                    <ul>
                      {r.changes.map((c) => (
                        <li key={c.field}>
                          {HISTORY_FIELDS[c.field] ?? c.field} : {r.action !== 'INSERT' && <><span className="text-slate-600 line-through">{historyValue(c.field, c.before)}</span>{r.action === 'UPDATE' && ' → '}</>}
                          {r.action !== 'DELETE' && <strong className="font-medium">{historyValue(c.field, c.after)}</strong>}
                        </li>
                      ))}
                    </ul>
                    {r.reason && <p className="text-slate-700">Motif : {r.reason}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {history.error && <ErrorText>{history.error.message}</ErrorText>}
      {history.hasNextPage && <Button className="mt-4" variant="outline" disabled={history.isFetchingNextPage} onClick={() => { void history.fetchNextPage() }}>{history.isFetchingNextPage ? 'Chargement…' : 'Voir la suite'}</Button>}
    </SettingsPage>
  )
}
