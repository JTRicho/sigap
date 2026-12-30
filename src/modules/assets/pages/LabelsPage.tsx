import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { LabelSheets } from '@/core/ui/LabelSheets'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { barcodeBars } from '../components/barcode'
import { AssetsPage } from '../components/Parts'
import { useRegister } from '../hooks/useAssets'
import type { RegisterRow } from '../types'

function Barcode({ text }: { text: string }) {
  const code = barcodeBars(text)
  if (!code) return null
  return (
    <svg role="img" aria-label={`Code-barres ${text}`} viewBox={`0 0 ${code.width} 40`} preserveAspectRatio="none" shapeRendering="crispEdges" className="h-[11mm] w-[60mm]">
      {code.bars.map((b) => <rect key={b.x} x={b.x} y={0} width={b.width} height={40} />)}
    </svg>
  )
}

function Label({ asset: a, facility }: { asset: RegisterRow; facility: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-[1mm] px-[4mm] text-center text-[8pt] leading-tight">
      <p className="max-w-full truncate">{facility}</p>
      <p className="max-w-full truncate text-[9pt] font-semibold">{a.name}</p>
      <Barcode text={a.asset_number} />
      <p className="max-w-full truncate"><span className="text-[9pt] font-semibold">{a.asset_number}</span>{a.tag && `  ·  ${a.tag}`}</p>
    </div>
  )
}

function Labels({ rows, ids }: { rows: RegisterRow[]; ids: string[] | null }) {
  const { user } = useAuth()
  const [service, setService] = useState('')
  const [first, setFirst] = useState('1')
  const kept = rows.filter((a) => a.status === 'ACTIVE' && (ids ? ids.includes(a.asset_id) : !a.account_number.startsWith('21')))
  const shown = kept.filter((a) => !service || a.service_name === service)
  const services = [...new Set(kept.map((a) => a.service_name).filter((s): s is string => s !== null))].sort((a, b) => a.localeCompare(b, 'fr'))
  if (kept.length === 0) return <p className="text-slate-600">Aucun bien au registre à étiqueter.</p>
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <SelectField label="Service" className="w-56" placeholder="Tous" value={service} options={services.map((s) => ({ value: s, label: s }))} onChange={(e) => setService(e.target.value)} />
        <TextField label="Commencer à l’étiquette n°" className="w-52" inputMode="numeric" value={first} onChange={(e) => setFirst(numberInput(e.target.value))} />
        <Button variant="module" disabled={shown.length === 0} onClick={() => window.print()}>Imprimer {shown.length} {shown.length > 1 ? 'étiquettes' : 'étiquette'}</Button>
        <Link className="pb-2 text-sm text-(--mod) underline" to="/immobilisations/registre">Choisir d’autres biens dans le registre</Link>
      </div>
      <p className="max-w-4xl text-sm text-slate-700">Planches autocollantes A4 de 24 étiquettes (70 × 37 mm). Dans la fenêtre d’impression, choisissez l’échelle 100 % et aucune marge. Le code-barres contient le numéro du bien : pendant l’inventaire, un lecteur de codes-barres le tape pour vous. Essayez votre lecteur sur une première étiquette avant de tout coller ; s’il tape de drôles de signes, réglez-le sur le clavier français, comme l’explique sa notice.</p>
      <LabelSheets first={parseWhole(first) ?? 1} labels={shown.map((a) => <Label key={a.asset_id} asset={a} facility={user?.facilityName ?? ''} />)} />
    </div>
  )
}

/** Étiquettes à coller sur les biens : ceux cochés dans le registre, ou tous. */
export function LabelsPage() {
  const { user } = useAuth()
  const rows = useRegister(user?.facilityId ?? '')
  const state = useLocation().state as { ids?: string[] } | null
  return <AssetsPage title="étiquettes"><Loaded query={rows}>{(data) => <Labels rows={data} ids={state?.ids ?? null} />}</Loaded></AssetsPage>
}
