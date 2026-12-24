import type { ReactNode } from 'react'
import { NavLink } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { AccountingPage } from './Parts'

const REPORTS = [
  { to: '/comptabilite/etats/bilan', label: 'Bilan' },
  { to: '/comptabilite/etats/resultat', label: 'Compte de résultat' },
  { to: '/comptabilite/etats/creances-dettes', label: 'Créances et dettes' },
  { to: '/comptabilite/etats/journal', label: 'Livre-journal' },
]

/** Cadre commun des états : le choix de l'état sous les onglets du module. */
export function StatementsPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <AccountingPage title={title}>
      <nav aria-label="États" className="mb-4 flex flex-wrap gap-2">
        {REPORTS.map((r) => (
          <NavLink key={r.to} to={r.to} className={({ isActive }) => `rounded-sm border px-3 py-1.5 text-sm ${isActive
            ? 'border-(--mod) bg-(--mod) font-semibold text-white' : 'border-slate-300 text-slate-800 hover:bg-slate-50'}`}>{r.label}</NavLink>
        ))}
      </nav>
      {children}
    </AccountingPage>
  )
}

/** Imprimer, ou enregistrer pour Excel. */
export function ReportActions({ onCsv, children }: { onCsv: () => void; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" onClick={() => window.print()}>Imprimer</Button>
      <Button variant="outline" onClick={onCsv}>Télécharger pour Excel (CSV)</Button>
      {children}
    </div>
  )
}

/** Feuille imprimable, avec le nom de la clinique, le titre et la période. */
export function ReportSheet({ title, period, children }: { title: string; period: string; children: ReactNode }) {
  const { user } = useAuth()
  return (
    <article className="sigap-print space-y-3 text-sm text-slate-900 print:text-xs">
      <header className="flex flex-wrap items-end justify-between gap-2 border-b-2 border-slate-800 pb-2">
        <div><p>{user?.facilityName}</p><h2 className="text-base font-semibold">{title}</h2></div>
        <div className="text-right"><p className="font-medium">{period}</p><p className="text-xs text-slate-600">Montants en FCFA. Édité le {formatDate(todayIso())}.</p></div>
      </header>
      {children}
    </article>
  )
}
