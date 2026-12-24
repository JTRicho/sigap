import type { ReactNode } from 'react'
import { NavLink } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { useCountToValidate, useToPost } from '../hooks/useAccounting'
import type { EntryLine } from '../types'
import { amountText, ENTRY_STATUS_LABELS } from './accountingDisplay'

const LINKS = [
  { to: '/comptabilite/a-comptabiliser', label: 'À comptabiliser' },
  { to: '/comptabilite/ecritures', label: 'Écritures' },
  { to: '/comptabilite/grand-livre', label: 'Grand livre' },
  { to: '/comptabilite/balance', label: 'Balance' },
  { to: '/comptabilite/tiers', label: 'Tiers' },
  { to: '/comptabilite/etats', label: 'États' },
  { to: '/comptabilite/modeles', label: 'Modèles' },
  { to: '/comptabilite/comptes', label: 'Plan comptable' },
  { to: '/comptabilite/mois', label: 'Mois et réglages' },
]

function AccountingNav() {
  const { user } = useAuth()
  const canRecord = useCan('accounting.record')
  const canValidate = useCan('accounting.validate')
  const waiting = useCountToValidate()
  const toPost = useToPost(user?.facilityId ?? '', canRecord || canValidate)
  // Chacun ne voit compter que ce qui attend sa propre action.
  const mine = toPost.data?.filter((d) => (canRecord && (d.reason === 'CHOOSE_ACCOUNT' || d.reason === 'ERROR'))
    || (canValidate && (d.reason === 'DECIDE_SHORTAGE' || d.reason === 'OPENING_BALANCE'))).length ?? 0
  const notes: Record<string, string> = {
    '/comptabilite/a-comptabiliser': mine > 0 ? `${mine} à traiter` : '',
    '/comptabilite/ecritures': canValidate && waiting.data ? `${waiting.data} à valider` : '',
  }
  return (
    <nav aria-label="Comptabilité" className="-mt-1 mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {LINKS.map((l) => (
        <NavLink key={l.to} to={l.to}
          className={({ isActive }) => `-mb-px border-b-2 px-3 py-1.5 text-sm ${isActive
            ? 'border-(--mod) font-semibold text-(--mod)' : 'border-transparent text-slate-700 hover:text-slate-900'}`}>
          {l.label}
          {notes[l.to] && <span className="ml-1.5 rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">{notes[l.to]}</span>}
        </NavLink>
      ))}
    </nav>
  )
}

/** Cadre commun des écrans de la comptabilité : bandeau et onglets. */
export function AccountingPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ModulePage color="accounting" icon="book" title={`Comptabilité : ${title}`}>
      <AccountingNav />
      {children}
    </ModulePage>
  )
}

/** Attente ou panne d'une lecture ; `children` reçoit les données. */
export function Loaded<T>({ query, children }: { query: { data: T | undefined; isError: boolean; error: Error | null }; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>
  if (query.isError) return <ErrorText>{query.error?.message}</ErrorText>
  return <p className="text-slate-600">Chargement…</p>
}

const STATUS_TONES = { TO_VALIDATE: 'amber', POSTED: 'green', REFUSED: 'red', CANCELLED: 'slate' } as const

export function EntryStatusBadge({ status }: { status: string }) {
  return <Badge tone={STATUS_TONES[status as keyof typeof STATUS_TONES] ?? 'slate'}>{ENTRY_STATUS_LABELS[status] ?? status}</Badge>
}

/** Lignes d'une écriture : compte, tiers, débit, crédit. */
export function LinesTable({ lines, label }: { lines: EntryLine[]; label: string }) {
  const debit = lines.reduce((sum, l) => sum + l.debit, 0)
  const credit = lines.reduce((sum, l) => sum + l.credit, 0)
  return (
    <table aria-label={label} className="w-full max-w-4xl text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-slate-600">
          <th className="py-1.5 pr-3 font-medium">Compte</th>
          <th className="py-1.5 pr-3 font-medium">Tiers</th>
          <th className="py-1.5 pr-3 font-medium">Libellé</th>
          <th className="w-32 py-1.5 pr-3 text-right font-medium">Débit</th>
          <th className="w-32 py-1.5 text-right font-medium">Crédit</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.line_number} className="border-b border-slate-100 align-top">
            <td className="py-1 pr-3"><span className="font-medium">{l.account_number}</span> {l.account_name}</td>
            <td className="py-1 pr-3">{l.auxiliary_name ?? ''}</td>
            <td className="py-1 pr-3">{l.description ?? ''}</td>
            <td className="py-1 pr-3 text-right whitespace-nowrap">{amountText(l.debit)}</td>
            <td className="py-1 text-right whitespace-nowrap">{amountText(l.credit)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="font-semibold">
          <td className="py-1.5 pr-3" colSpan={3}>Total</td>
          <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatNumber(debit)}</td>
          <td className="py-1.5 text-right whitespace-nowrap">{formatNumber(credit)}</td>
        </tr>
      </tfoot>
    </table>
  )
}

/** Encadré d'explication pour quelqu'un qui découvre l'écran. */
export function Hint({ children }: { children: ReactNode }) {
  return <div className="max-w-4xl space-y-1 rounded-sm border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">{children}</div>
}

export function LinkButton({ to, children }: { to: string; children: string }) {
  return <NavLink to={to} className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white">{children}</NavLink>
}
