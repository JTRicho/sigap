import { useState } from 'react'
import { Link } from 'react-router'
import { formatDate, todayIso } from '@/core/format/dates'
import { TextField } from '@/core/ui/TextField'
import { csvDateOf } from '@/modules/pharmacy/components/reportUtils'
import { ErrorText, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { amountText, AUXILIARY_LABELS, yearBounds } from '../components/accountingDisplay'
import { saveCsv } from '../components/csv'
import { Loaded } from '../components/Parts'
import { ReportActions, ReportSheet, StatementsPage } from '../components/Report'
import { useAging, usePeriods } from '../hooks/useAccounting'
import type { AgingRow, AuxiliaryType } from '../types'

const TYPES: AuxiliaryType[] = ['PATIENT', 'INSURER', 'SUPPLIER', 'STAFF', 'OTHER']
const BUCKETS = [
  { key: 'up_to_30', label: '30 jours ou moins' }, { key: 'up_to_60', label: '31 à 60 jours' }, { key: 'up_to_90', label: '61 à 90 jours' }, { key: 'over_90', label: 'Plus de 90 jours' },
] as const

function AgingTable({ title, rows, sign, link }: { title: string; rows: AgingRow[]; sign: 1 | -1; link: (r: AgingRow) => string }) {
  if (rows.length === 0) return null
  const total = (key: (typeof BUCKETS)[number]['key'] | 'balance') => rows.reduce((sum, r) => sum + sign * r[key], 0)
  const cell = 'py-1.5 pl-3 text-right whitespace-nowrap'
  return (
    <table aria-label={title} className="w-full max-w-6xl text-left">
      <thead>
        <tr className="border-b border-slate-300 text-slate-600">
          <th className="py-1.5 pr-3 font-semibold text-slate-900">{title}</th>
          <th className="py-1.5 pr-3 font-medium">Compte</th>
          <th className="py-1.5 pr-3 font-medium">Depuis le</th>
          {BUCKETS.map((b) => <th key={b.key} className="pl-3 text-right font-medium">{b.label}</th>)}
          <th className="pl-3 text-right font-medium">Total</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.auxiliary_id}-${r.account_number}`} className="border-b border-slate-100">
            <td className="py-1.5 pr-3">{r.auxiliary_name ?? 'Nom inconnu'}</td>
            <td className="py-1.5 pr-3"><Link className="text-(--mod) underline" to={link(r)}>{r.account_number}</Link></td>
            <td className="py-1.5 pr-3 whitespace-nowrap">{formatDate(r.oldest_date)}{r.from_opening && ' *'}</td>
            {BUCKETS.map((b) => <td key={b.key} className={cell}>{amountText(sign * r[b.key])}</td>)}
            <td className={`${cell} font-medium`}>{formatNumber(sign * r.balance)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="font-semibold">
          <td className="py-1.5 pr-3" colSpan={3}>Total</td>
          {BUCKETS.map((b) => <td key={b.key} className={cell}>{formatNumber(total(b.key))}</td>)}
          <td className={cell}>{formatNumber(total('balance'))}</td>
        </tr>
      </tfoot>
    </table>
  )
}

/** Créances et dettes : qui doit quoi, depuis combien de temps. */
export function AgingPage() {
  const [type, setType] = useState<AuxiliaryType>('PATIENT')
  const [date, setDate] = useState(todayIso())
  const aging = useAging({ type, date })
  const periods = usePeriods()
  const year = yearBounds(periods.data ?? [], date)
  const link = (r: AgingRow) => `/comptabilite/grand-livre?compte=${r.account_number}&tiers=${r.auxiliary_id}${year ? `&du=${year.from}&au=${date}` : ''}`
  return (
    <StatementsPage title="créances et dettes">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <ViewSwitch label="Sorte de tiers" value={type} onChange={setType} options={TYPES.map((t) => ({ value: t, label: AUXILIARY_LABELS[t] }))} />
          <TextField label="Situation au" type="date" className="w-44" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <p className="max-w-4xl text-sm text-slate-700">Qui doit de l’argent, à qui la clinique en doit, et depuis combien de temps. L’âge se compte depuis la date de la pièce ; un règlement solde d’abord les pièces les plus anciennes.</p>
        {!date ? <ErrorText>Indiquez une date.</ErrorText> : (
          <Loaded query={aging}>
            {(rows) => rows.length === 0 ? <p className="text-slate-600">Aucun solde au {formatDate(date)}.</p> : (
              <>
                <ReportActions onCsv={() => saveCsv(`creances-dettes-${type.toLowerCase()}-${date}`, [
                  ['Nom', (r) => r.auxiliary_name], ['Compte', (r) => r.account_number], ['Sens', (r) => (r.balance > 0 ? 'Doit à la clinique' : 'La clinique doit')],
                  ['Depuis le', (r) => csvDateOf(r.oldest_date)], ['Solde de départ compris', (r) => (r.from_opening ? 'Oui' : '')], ...BUCKETS.map((b): [string, (r: AgingRow) => number] => [b.label, (r) => Math.abs(r[b.key])]), ['Total', (r) => Math.abs(r.balance)],
                ], rows)} />
                <ReportSheet title={`Créances et dettes : ${AUXILIARY_LABELS[type].toLowerCase()}`} period={`Au ${formatDate(date)}`}>
                  <AgingTable title="Ils doivent à la clinique" sign={1} link={link} rows={rows.filter((r) => r.balance > 0)} />
                  <AgingTable title="La clinique leur doit" sign={-1} link={link} rows={rows.filter((r) => r.balance < 0)} />
                  {rows.some((r) => r.from_opening) && <p>* Une partie vient des soldes de départ, comptés depuis le premier jour de la comptabilité dans SIGAP : leur âge réel est plus grand.</p>}
                </ReportSheet>
              </>
            )}
          </Loaded>
        )}
      </div>
    </StatementsPage>
  )
}
