import type { ReactNode } from 'react'
import { NavLink } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { Badge } from '@/modules/purchasing/components/Parts'
import { useAssetsToValidate, usePlansToValidate, usePurchases, useRefusedAssets } from '../hooks/useAssets'
import type { AssetStatus } from '../types'
import { canDecideAsset } from './assetChecks'
import { STATUS_LABELS } from './assetDisplay'

const LINKS = [
  { to: '/immobilisations/registre', label: 'Registre' },
  { to: '/immobilisations/a-inscrire', label: 'À inscrire' },
  { to: '/immobilisations/a-valider', label: 'À valider' },
  { to: '/immobilisations/familles', label: 'Familles et durées' },
  { to: '/immobilisations/controle', label: 'Contrôle avec la comptabilité' },
]

function AssetsNav() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const canRecord = useCan('asset.record')
  const canValidate = useCan('asset.validate')
  // Chacun ne voit compter que ce qui attend sa propre action.
  const purchases = usePurchases(facilityId, false, canRecord)
  const refused = useRefusedAssets(facilityId, canRecord)
  const assets = useAssetsToValidate(facilityId, canValidate)
  const plans = usePlansToValidate(facilityId, canValidate)
  // L'achat d'une fiche refusée revient aussi dans la liste : on ne le compte qu'une fois.
  const again = new Set(refused.data?.flatMap((a) => a.sources.map((s) => s.entry_line_id)))
  const toRegister = (purchases.data?.filter((l) => !again.has(l.entry_line_id)).length ?? 0) + (refused.data?.length ?? 0)
  const toValidate = (assets.data?.filter((a) => canDecideAsset(a, user?.userId)).length ?? 0) + (plans.data?.filter((p) => p.recorded_by !== user?.userId).length ?? 0)
  const notes: Record<string, number> = { '/immobilisations/a-inscrire': toRegister, '/immobilisations/a-valider': toValidate }
  return (
    <nav aria-label="Immobilisations" className="-mt-1 mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {LINKS.map((l) => (
        <NavLink key={l.to} to={l.to}
          className={({ isActive }) => `-mb-px border-b-2 px-3 py-1.5 text-sm ${isActive
            ? 'border-(--mod) font-semibold text-(--mod)' : 'border-transparent text-slate-700 hover:text-slate-900'}`}>
          {l.label}
          {notes[l.to] > 0 && <span className="ml-1.5 rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">{notes[l.to]}</span>}
        </NavLink>
      ))}
    </nav>
  )
}

/** Cadre commun des écrans des immobilisations : bandeau et onglets. */
export function AssetsPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ModulePage color="assets" icon="building" title={`Immobilisations : ${title}`}>
      <AssetsNav />
      {children}
    </ModulePage>
  )
}

const STATUS_TONES = { TO_VALIDATE: 'amber', ACTIVE: 'green', REFUSED: 'red', CANCELLED: 'slate', DISPOSED: 'slate' } as const

export function AssetStatusBadge({ status }: { status: AssetStatus }) {
  return <Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="text-xs text-slate-600">{label}</dt><dd className="font-medium">{children || '—'}</dd></div>
}

export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section aria-labelledby={id} className="space-y-2"><h2 id={id} className="font-semibold text-(--mod)">{title}</h2>{children}</section>
}
