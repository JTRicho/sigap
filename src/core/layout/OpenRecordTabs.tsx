import { NavLink } from 'react-router'
import { Icon } from '@/core/ui/Icon'
import { useOpenRecords } from '@/core/workspace/useOpenRecords'

/** Onglets des dossiers ouverts, sous les tuiles du menu (comme des chemises posées sur le bureau). */
export function OpenRecordTabs() {
  const { records, close } = useOpenRecords()
  if (records.length === 0) return null

  return (
    <div role="group" aria-label="Dossiers ouverts" className="flex flex-col items-center gap-2">
      <div className="my-0.5 h-px w-12 shrink-0 bg-shell-tile" aria-hidden="true" />
      {records.map((r) => (
        <div key={r.key} className="relative w-20">
          <NavLink
            to={r.path}
            title={`${r.title} — ${r.subtitle}`}
            className={({ isActive }) =>
              `block w-full rounded-sm px-1.5 pt-1.5 pb-1 text-left text-[11.5px] leading-tight text-white transition focus-visible:outline-2 focus-visible:outline-white ${
                isActive ? 'bg-mod-patients shadow-md' : 'bg-shell-deep hover:bg-shell-tile'
              }`
            }
          >
            <span className="block truncate pr-3.5 font-semibold">{r.shortTitle}</span>
            <span className="block truncate text-[11px] opacity-85">{r.tabLine}</span>
          </NavLink>
          <button
            type="button"
            onClick={() => close(r.key)}
            aria-label={`Fermer le dossier de ${r.title}`}
            title="Fermer"
            className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-white/90 text-slate-700 hover:bg-white focus-visible:outline-2 focus-visible:outline-white"
          >
            <Icon name="close" className="size-3" />
          </button>
        </div>
      ))}
    </div>
  )
}
