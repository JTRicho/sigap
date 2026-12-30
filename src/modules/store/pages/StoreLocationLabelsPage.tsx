import { Fragment, useState } from 'react'
import { useLocation } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { LabelSheets } from '@/core/ui/LabelSheets'
import { QrCode } from '@/core/ui/QrCode'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { branch, flattenTree, LEVELS, locationLabel } from '../components/locations'
import { SettingsPage } from '../components/SettingsParts'
import { useLocations } from '../hooks/useStoreSettings'
import type { LocationRow } from '../types'

function Label({ location: l }: { location: LocationRow }) {
  return (
    <div className="flex h-full items-center gap-[2mm] px-[4mm]">
      <QrCode text={l.full_code} label={`QR code ${l.full_code}`} className="size-[28mm]" />
      <div className="min-w-0 flex-1 leading-tight">
        <p className="text-[7pt]">{LEVELS[l.level]}</p>
        <p className={`font-mono font-bold wrap-anywhere ${l.full_code.length > 26 ? 'text-[8pt]' : 'text-[11pt]'}`}>{l.full_code.split(/(?<=[^A-Z0-9])/).map((part, n) => <Fragment key={n}>{n > 0 && <wbr />}{part}</Fragment>)}</p>
        <p className="line-clamp-2 text-[8pt]">{l.name}</p>
      </div>
    </div>
  )
}

function Labels({ locations, ids }: { locations: LocationRow[]; ids: string[] | null }) {
  const [chosen, setChosen] = useState(ids)
  const [within, setWithin] = useState('')
  const [level, setLevel] = useState('')
  const [first, setFirst] = useState('1')
  const active = flattenTree(locations.filter((l) => l.is_active), new Set()).map((n) => n.location)
  const inside = within ? new Set(branch(active, within).map((l) => l.id)) : null
  const shown = active.filter((l) => (chosen ? chosen.includes(l.id) : (!inside || inside.has(l.id)) && (!level || l.level === Number(level))))
  if (active.length === 0) return <p className="text-slate-600">Aucun emplacement à étiqueter.</p>
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        {chosen ? <Button variant="outline" onClick={() => setChosen(null)}>Choisir d’autres emplacements</Button> : (
          <>
            <SelectField label="Dans" className="w-80" placeholder="Tout le magasin" value={within} options={active.map((l) => ({ value: l.id, label: locationLabel(l) }))} onChange={(e) => setWithin(e.target.value)} />
            <SelectField label="Type" className="w-44" placeholder="Tous" value={level} options={Object.entries(LEVELS).map(([value, label]) => ({ value, label }))} onChange={(e) => setLevel(e.target.value)} />
          </>
        )}
        <TextField label="Commencer à l’étiquette n°" className="w-52" inputMode="numeric" value={first} onChange={(e) => setFirst(numberInput(e.target.value))} />
        <Button variant="module" disabled={shown.length === 0} onClick={() => window.print()}>Imprimer {shown.length} {shown.length > 1 ? 'étiquettes' : 'étiquette'}</Button>
      </div>
      <p className="max-w-4xl text-sm text-slate-700 print:hidden">Planches autocollantes A4 de 24 étiquettes (70 × 37 mm). Dans la fenêtre d’impression, choisissez l’échelle 100 % et aucune marge. Le QR code contient le code de l’emplacement : un lecteur le tape pour vous dans « Chercher un emplacement ». Imprimez d’abord une feuille ordinaire pour vérifier la position.</p>
      {shown.length === 0 ? <p className="text-slate-600">Aucun emplacement ne correspond.</p>
        : <LabelSheets first={parseWhole(first) ?? 1} labels={shown.map((l) => <Label key={l.id} location={l} />)} />}
    </div>
  )
}

/** Étiquettes à coller sur les emplacements : ceux qu'on vient de choisir, ou une partie du magasin. */
export function StoreLocationLabelsPage() {
  const { user } = useAuth()
  const locations = useLocations(user?.facilityId ?? '')
  const state = useLocation().state as { ids?: string[] } | null
  return <SettingsPage title="étiquettes des emplacements"><Loaded query={locations}>{(data) => <Labels locations={data} ids={state?.ids ?? null} />}</Loaded></SettingsPage>
}
