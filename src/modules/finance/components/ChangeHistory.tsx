import { formatDayTime } from '@/core/format/dates'
import type { ChangeEntry } from '../types'
import { describeChange } from './historyText'

/** Historique des modifications (le plus récent d'abord) : date et heure, auteur, avant → après. */
export function ChangeHistory<E extends { occurred_at: string; user_name: string } = ChangeEntry>({
  title, entries, isPending, error, onClose, describe = describeChange as unknown as (e: E) => string,
}: {
  title: string
  entries: E[] | undefined
  /** Texte d'une ligne (par défaut : catalogue des prix et assureurs). */
  describe?: (e: E) => string
  isPending: boolean
  error: Error | null
  onClose: () => void
}) {
  return (
    <section aria-label={title} className="space-y-2 rounded-sm border border-slate-200 p-4">
      <div className="flex items-center gap-3">
        <h2 className="font-semibold text-(--mod)">{title}</h2>
        <button type="button" onClick={onClose} className="ml-auto text-sm font-medium text-slate-600 underline">Fermer</button>
      </div>
      {isPending ? (
        <p className="text-sm text-slate-600">Chargement…</p>
      ) : error ? (
        <p role="alert" className="text-sm text-red-800">{error.message}</p>
      ) : !entries || entries.length === 0 ? (
        <p className="text-sm text-slate-600">Aucune modification enregistrée.</p>
      ) : (
        <ol className="divide-y divide-slate-100 text-sm">
          {entries.map((e, i) => (
            <li key={i} className="grid gap-1 py-1.5 sm:grid-cols-[11rem_12rem_1fr]">
              <span className="text-slate-600">{formatDayTime(e.occurred_at)}</span>
              <span className="font-medium">{e.user_name}</span>
              <span>{describe(e)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
