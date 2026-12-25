import { formatDate, formatTimestampDate } from '@/core/format/dates'
import { addDays } from '@/modules/appointments/components/appointmentDisplay'
import { formatFcfa, formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import type { LineKind, PayLine, PayslipData, PayslipDocument } from '../types'
import { CATEGORY_LABELS, CONTRACT_LABELS } from './hrDisplay'
import { addMonths, monthText, quantityText, rateText } from './payrollDisplay'

function Rows({ title, lines, sign }: { title: string; lines: PayLine[]; sign: 1 | -1 }) {
  if (lines.length === 0) return null
  return (
    <tbody>
      <tr className="border-b border-slate-300 text-slate-600"><th colSpan={5} scope="rowgroup" className="pt-3 pb-1 font-medium">{title}</th></tr>
      {lines.map((l, i) => (
        <tr key={`${l.code}-${i}`} className="border-b border-slate-100">
          <td className="py-1 pr-3">{l.label}</td><td className="py-1 pr-3 text-right whitespace-nowrap">{quantityText(l)}</td>
          <td className="py-1 pr-3 text-right whitespace-nowrap">{l.base === undefined ? '' : formatNumber(l.base)}</td><td className="py-1 pr-3 text-right whitespace-nowrap">{rateText(l)}</td>
          <td className="py-1 text-right whitespace-nowrap">{formatNumber(sign * l.amount)}</td>
        </tr>
      ))}
    </tbody>
  )
}

function Total({ label, amount, strong = false }: { label: string; amount: number; strong?: boolean }) {
  return <tbody><tr className={`border-b border-slate-400 font-semibold ${strong ? 'text-base' : ''}`}><th scope="row" colSpan={4} className="py-1.5 pr-3">{label}</th><td className="py-1.5 text-right whitespace-nowrap">{formatFcfa(amount)}</td></tr></tbody>
}

/** Le calcul d'un bulletin, du brut au net, puis ce que la clinique verse en plus. */
export function PayLines({ data, label }: { data: PayslipData; label: string }) {
  const of = (kind: LineKind) => data.lines.filter((l) => l.kind === kind)
  return (
    <table aria-label={label} className="w-full text-left text-sm">
      <thead><tr className="border-b border-slate-300 text-slate-600"><th className="py-1.5 pr-3 font-medium">Élément</th><th className="py-1.5 pr-3 text-right font-medium">Nombre</th><th className="py-1.5 pr-3 text-right font-medium">Base</th><th className="py-1.5 pr-3 text-right font-medium">Taux</th><th className="py-1.5 text-right font-medium">Montant</th></tr></thead>
        <Rows title="Gains" lines={of('EARNING')} sign={1} />
        <Total label="Salaire brut" amount={data.gross} />
        <Rows title="Retenues" lines={of('DEDUCTION')} sign={-1} />
        <Rows title="Remboursements" lines={of('ADDITION')} sign={1} />
        <Total label="Net à payer" amount={data.net} strong />
        <Rows title="Versé en plus par la clinique, sans effet sur le net" lines={of('EMPLOYER')} sign={1} />
        <Total label="Coût total pour la clinique" amount={data.gross + data.employer_total} />
    </table>
  )
}

/** Bulletin de paie à remettre à l'agent. */
export function PayslipSheet({ slip: s }: { slip: PayslipDocument }) {
  const { identity: p } = s.data
  const end = addDays(addMonths(s.month, 1), -1)
  const first = p.hire_date > s.month && p.hire_date <= end ? p.hire_date : s.month
  const last = p.departure_date && p.departure_date >= s.month && p.departure_date < end ? p.departure_date : end
  const facts: [string, string][] = [
    ['Matricule', p.number], ['Poste', p.position], ['Catégorie', CATEGORY_LABELS[p.category]], ...(p.service ? [['Service', p.service] as [string, string]] : []),
    ...(p.contract_type ? [['Contrat', `${CONTRACT_LABELS[p.contract_type]}${p.weekly_hours !== null ? `, ${String(p.weekly_hours).replace('.', ',')} h par semaine` : ''}`] as [string, string]] : []),
    ['Embauche', formatDate(p.hire_date)], ...(p.departure_date ? [['Départ', formatDate(p.departure_date)] as [string, string]] : []), ['Numéro CNSS', p.cnss_number ?? '—'], ...(p.tax_id ? [['Numéro IFU', p.tax_id] as [string, string]] : []),
  ]
  return (
    <article className="sigap-print mx-auto max-w-3xl space-y-4 text-sm text-slate-900">
      <header className="flex flex-wrap justify-between gap-2 border-b-2 border-slate-800 pb-2">
        <div>
          <p className="text-base font-semibold">{s.organization?.legal_name ?? s.organization?.name ?? s.facility?.name}</p>
          {s.facility && <p>{[s.facility.name, s.facility.address, s.facility.phone].filter(Boolean).join(', ')}</p>}
          {s.organization?.tax_id && <p>IFU : {s.organization.tax_id}</p>}
        </div>
        <div className="text-right"><p className="text-lg font-semibold">Bulletin de paie</p><p>{monthText(s.month)}</p>{!(p.departure_date && p.departure_date < s.month) && <p>du {formatDate(first)} au {formatDate(last)}</p>}<p className="font-mono">{s.payslip_number ?? 'Pas encore validé'}</p></div>
      </header>
      <section>
        <p className="text-base font-semibold">{p.name}</p>
        <dl className="grid grid-cols-2 gap-x-6 sm:grid-cols-3 print:grid-cols-3">{facts.map(([label, value]) => <div key={label}><dt className="inline text-slate-600">{label} : </dt><dd className="inline">{value}</dd></div>)}</dl>
      </section>
      <PayLines data={s.data} label="Détail du bulletin" />
      <div className="grid grid-cols-2 gap-6 pt-2 pb-10"><p>Pour la clinique :</p><p>Signature de l’agent, à la remise du salaire :</p></div>
      <p className="text-xs text-slate-600">À garder sans limite de durée.{s.validated_at && ` Paie validée le ${formatTimestampDate(s.validated_at)}.`}</p>
    </article>
  )
}
