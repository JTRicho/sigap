import { NavLink } from 'react-router'

const TABS = [
  { to: '/dispenses', label: 'Demandes et décisions' },
  { to: '/dispenses/rapport', label: 'Rapport mensuel' },
]

export function WaiverTabs() {
  return (
    <nav aria-label="Dispenses" className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
      {TABS.map((t) => (
        <NavLink key={t.to} to={t.to} end className={({ isActive }) => `rounded-sm border px-3 py-1.5 text-sm ${isActive
          ? 'border-(--mod) bg-(--mod) font-semibold text-white' : 'border-slate-300 text-slate-800 hover:bg-slate-50'}`}>{t.label}</NavLink>
      ))}
    </nav>
  )
}
