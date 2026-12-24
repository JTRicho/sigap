import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { barcodeBars } from '../components/barcode'
import { AssetsPage } from '../components/Parts'
import { useRegister } from '../hooks/useAssets'
import type { RegisterRow } from '../types'

/** Planche A4 courante : 3 colonnes de 8 étiquettes de 70 × 37 mm. */
const PER_SHEET = 24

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
    <div className="flex h-[37mm] w-[70mm] flex-col items-center justify-center gap-[1mm] overflow-hidden px-[4mm] text-center text-[8pt] leading-tight text-black">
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
  const start = Math.min(Math.max(parseWhole(first) ?? 1, 1), PER_SHEET)
  // Les premières places d'une planche entamée restent vides.
  const cells: (RegisterRow | null)[] = [...Array.from({ length: start - 1 }, () => null), ...shown]
  const sheets = Array.from({ length: Math.ceil(cells.length / PER_SHEET) }, (_, n) => cells.slice(n * PER_SHEET, (n + 1) * PER_SHEET))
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
      <div className="sigap-print sigap-labels w-[210mm]">
        {sheets.map((sheet, n) => (
          <div key={n} className="sigap-label-sheet mb-4 grid grid-cols-[repeat(3,70mm)] content-start outline outline-slate-300 print:mb-0 print:outline-none">
            {sheet.map((a, k) => (a ? <Label key={a.asset_id} asset={a} facility={user?.facilityName ?? ''} /> : <div key={k} className="h-[37mm]" />))}
          </div>
        ))}
      </div>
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
