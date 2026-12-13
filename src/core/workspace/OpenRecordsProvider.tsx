import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { MAX_OPEN_RECORDS, OpenRecordsContext, type OpenRecord } from './openRecordsContext'
import { load, save, type Stored } from './openRecordsStorage'

/**
 * Dossiers ouverts de la personne connectée. Gardés le temps de la session du navigateur
 * (sessionStorage), séparément pour chaque utilisateur ; l'élément `key` du parent
 * (identifiant utilisateur) remet tout à zéro quand quelqu'un d'autre se connecte.
 */
export function OpenRecordsProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [state, setState] = useState<Stored>(() => load(userId))

  const update = useCallback(
    (next: (prev: Stored) => Stored) => {
      setState((prev) => {
        const value = next(prev)
        save(userId, value)
        return value
      })
    },
    [userId],
  )

  const open = useCallback(
    (record: OpenRecord) =>
      update((prev) => {
        const others = prev.records.filter((r) => r.key !== record.key)
        const existing = prev.records.findIndex((r) => r.key === record.key)
        const records =
          existing >= 0
            ? prev.records.map((r) => (r.key === record.key ? record : r))
            : [...others, record].slice(-MAX_OPEN_RECORDS)
        return { records, activeKey: record.key }
      }),
    [update],
  )

  const close = useCallback(
    (key: string) =>
      update((prev) => {
        const records = prev.records.filter((r) => r.key !== key)
        return { records, activeKey: prev.activeKey === key ? null : prev.activeKey }
      }),
    [update],
  )

  const value = useMemo(
    () => ({
      records: state.records,
      active: state.records.find((r) => r.key === state.activeKey) ?? null,
      open,
      close,
    }),
    [state, open, close],
  )

  return <OpenRecordsContext.Provider value={value}>{children}</OpenRecordsContext.Provider>
}
