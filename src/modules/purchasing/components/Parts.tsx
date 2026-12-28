import type { ReactNode } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { RequestsNav } from '@/modules/requests/components/RequestsNav'
import { PurchasingNav } from './PurchasingNav'
import { REQUEST_STATUS_LABELS } from './purchasingDisplay'

type Tone = 'red' | 'amber' | 'slate' | 'green'

const TONES: Record<Tone, string> = {
  red: 'bg-red-100 text-red-900',
  amber: 'bg-amber-100 text-amber-900',
  slate: 'bg-slate-100 text-slate-800',
  green: 'bg-emerald-100 text-emerald-900',
}

/** Petite pastille de texte (jamais la couleur seule : le mot dit l'état). */
export function Badge({ tone, children }: { tone: Tone; children: string }) {
  return <span className={`inline-block rounded-sm px-1.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>
}

/** Les deux grandes catégories d'articles, toujours écrites. */
export function CategoryBadge({ medical }: { medical: boolean }) {
  return <Badge tone={medical ? 'green' : 'slate'}>{medical ? 'Médical' : 'Non médical'}</Badge>
}

const REQUEST_TONES: Record<string, Tone> = {
  TO_PRICE: 'amber', SUBMITTED: 'amber', CHANGES_REQUESTED: 'amber', APPROVED: 'green', REFUSED: 'red', CANCELLED: 'slate', CLOSED: 'slate',
}

export function RequestStatusBadge({ status, mine = false }: { status: string; mine?: boolean }) {
  const label = mine && status === 'CHANGES_REQUESTED' ? 'À revoir par vous' : REQUEST_STATUS_LABELS[status] ?? status
  return <Badge tone={REQUEST_TONES[status] ?? 'slate'}>{label}</Badge>
}

/** « Achats : demande DA-1 » → « Demande DA-1 ». */
function withoutPrefix(title: string): string {
  const rest = title.replace(/^Achats : /, '')
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

/** Cadre commun des écrans des achats : bandeau et onglets. Un simple demandeur reste dans « Demandes ». */
export function PurchasingPage({ title, children }: { title: string; children: ReactNode }) {
  const canView = useCan('purchasing.view')
  return (
    <ModulePage color="purchasing" icon={canView ? 'cart' : 'edit'} title={canView ? title : withoutPrefix(title)}>
      {canView ? <PurchasingNav /> : <RequestsNav />}
      {children}
    </ModulePage>
  )
}

/** Choix de la liste affichée. */
export function ViewSwitch<V extends string>({ label, value, options, onChange }: {
  label: string
  value: V
  options: { value: V; label: string }[]
  onChange: (value: V) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex overflow-hidden rounded-sm border border-slate-300">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          className={`px-3 py-2 text-sm ${value === o.value ? 'bg-(--mod) font-semibold text-white' : 'bg-white text-slate-800 hover:bg-slate-50'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function ErrorText({ children }: { children: ReactNode }) {
  return <p role="alert" className="text-sm text-red-800">{children}</p>
}
