import type { ReactNode } from 'react'
import { useLocation } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { PharmacyNav } from '@/modules/pharmacy/components/PharmacyNav'
import { RequestsNav } from '@/modules/requests/components/RequestsNav'
import { REQUEST_STATUS_LABELS } from './storeDisplay'
import { StoreNav } from './StoreNav'

/** Cadre commun : les onglets du magasin pour qui le suit ; la pharmacie et les services gardent les leurs. */
export function StorePage({ title, children }: { title: string; children: ReactNode }) {
  const canView = useCan('store.view')
  const pharmacist = useCan('pharmacy.view')
  return (
    <ModulePage color="store" icon="box" title={`Magasin : ${title}`}>
      {canView ? <StoreNav /> : pharmacist ? <PharmacyNav /> : <RequestsNav />}
      {children}
    </ModulePage>
  )
}

const TONES = { SUBMITTED: 'amber', PARTIALLY_SERVED: 'amber', SERVED: 'green', REFUSED: 'red' } as const

export function StoreRequestBadge({ status, inTransit = false }: { status: string; inTransit?: boolean }) {
  if (status === 'SERVED' && inTransit) return <Badge tone="amber">Envoyée, à contrôler</Badge>
  return <Badge tone={TONES[status as keyof typeof TONES] ?? 'slate'}>{REQUEST_STATUS_LABELS[status] ?? status}</Badge>
}

/** Après une livraison : ce qui vient d'être enregistré, refus et matériel compris. */
export function DeliveryNoted() {
  const noted = (useLocation().state as { noted?: string } | null)?.noted
  return noted ? <p role="status" className="rounded-sm border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-950">{noted}</p> : null
}

/** Paire libellé et valeur d'un en-tête de fiche. */
export function Info({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="text-xs text-slate-600">{label}</dt><dd>{children}</dd></div>
}
