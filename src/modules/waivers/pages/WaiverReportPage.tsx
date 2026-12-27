import { useState } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { monthLabel } from '@/modules/accounting/components/accountingDisplay'
import { formatFcfa } from '@/modules/cash/components/money'
import { WAIVER_REASON_LABELS } from '@/modules/cash/components/waiverDisplay'
import { WaiverTabs } from '../components/WaiverTabs'
import { useWaiverReport } from '../hooks/useWaivers'
import type { WaiverReport } from '../types'

function Totals({ title, rows }: { title: string; rows: { label: string; count: number; amount: number }[] }) {
  return (
    <table className="w-full text-left text-sm">
      <caption className="pb-1 text-left font-semibold">{title}</caption>
      <tbody className="divide-y divide-slate-100 border-y border-slate-200">
        {rows.map((r) => (
          <tr key={r.label}>
            <th scope="row" className="py-1 pr-3 font-normal">{r.label}</th>
            <td className="py-1 pr-3 text-right">{r.count}</td>
            <td className="py-1 text-right">{formatFcfa(r.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Report({ report, facilityName }: { report: WaiverReport; facilityName: string }) {
  return (
    <article className="sigap-print space-y-4 text-sm text-slate-900 print:text-xs">
      <header className="flex flex-wrap items-end justify-between gap-2 border-b-2 border-slate-800 pb-2">
        <div>
          <p>{facilityName}</p>
          <h2 className="text-base font-semibold">Dispenses de paiement accordées, {monthLabel(report.month)}</h2>
        </div>
        <p className="text-xs text-slate-600">Édité le {formatDate(todayIso())}.</p>
      </header>
      <div>
        <p className="text-lg font-semibold">
          {formatFcfa(report.granted_amount)} dispensés sur {report.granted_count} facture{report.granted_count > 1 ? 's' : ''}
        </p>
        <p className="text-slate-700">Mois précédent : {formatFcfa(report.previous_amount)}. Demandes refusées ce mois : {report.refused_count}.</p>
        {report.cancelled_count > 0 && (
          <p className="text-slate-700">
            Non comptées : {report.cancelled_count} dispense{report.cancelled_count > 1 ? 's' : ''} ({formatFcfa(report.cancelled_amount)}) dont la facture a été annulée depuis.
          </p>
        )}
      </div>
      {report.lines.length === 0 ? (
        <p className="text-slate-600">Aucune dispense accordée pendant ce mois.</p>
      ) : (
        <>
          <div className="grid gap-6 sm:grid-cols-2">
            <Totals title="Par motif" rows={report.by_reason.map((r) => ({ label: WAIVER_REASON_LABELS[r.reason_type], count: r.count, amount: r.amount }))} />
            <Totals title="Par responsable" rows={report.by_decider.map((r) => ({ label: r.name, count: r.count, amount: r.amount }))} />
          </div>
          <table className="w-full text-left">
            <caption className="pb-1 text-left font-semibold">Détail</caption>
            <thead className="border-b border-slate-300 text-slate-600">
              <tr>
                {['Accordée le', 'Patient', 'Facture', 'Motif'].map((h) => <th key={h} scope="col" className="py-1.5 pr-3 font-medium">{h}</th>)}
                <th scope="col" className="py-1.5 pr-3 text-right font-medium">Part patient</th>
                <th scope="col" className="py-1.5 pr-3 text-right font-medium">Dispensé</th>
                <th scope="col" className="py-1.5 font-medium">Demandée par, accordée par</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.lines.map((l) => (
                <tr key={l.id} className="align-top">
                  <td className="py-1.5 pr-3">{formatDayTime(l.decided_at)}</td>
                  <td className="py-1.5 pr-3">{l.patient_name}<br /><span className="font-mono text-xs text-slate-600">{l.patient_number}</span></td>
                  <td className="py-1.5 pr-3 font-mono">{l.invoice_number}</td>
                  <td className="py-1.5 pr-3">{WAIVER_REASON_LABELS[l.reason_type]}{l.decision_note && <><br /><span className="text-slate-600">{l.decision_note}</span></>}</td>
                  <td className="py-1.5 pr-3 text-right">{formatFcfa(l.patient_amount)}</td>
                  <td className="py-1.5 pr-3 text-right font-semibold">{formatFcfa(l.amount)}</td>
                  <td className="py-1.5">{l.requested_by_name}<br />{l.decided_by_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </article>
  )
}

/** Rapport mensuel des dispenses accordées (directeur, directeur financier). */
export function WaiverReportPage() {
  const { user } = useAuth()
  const [month, setMonth] = useState(todayIso().slice(0, 7))
  const report = useWaiverReport(user?.facilityId ?? '', month)
  return (
    <ModulePage color="finance" title="Dispenses de paiement" icon="shield-check">
      <div className="space-y-5">
        <WaiverTabs />
        <div className="flex flex-wrap items-end gap-3">
          <TextField label="Mois" type="month" max={todayIso().slice(0, 7)} value={month} onChange={(e) => setMonth(e.target.value)} />
          <Button variant="outline" disabled={!report.data} onClick={() => window.print()}>Imprimer</Button>
        </div>
        {!month ? <p className="text-slate-600">Choisissez un mois.</p>
          : report.isPending ? <p className="text-slate-600">Chargement…</p>
            : report.isError ? <p role="alert" className="text-red-800">{report.error.message}</p>
              : <Report report={report.data} facilityName={user?.facilityName ?? ''} />}
      </div>
    </ModulePage>
  )
}
