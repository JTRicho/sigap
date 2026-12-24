import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate } from '@/core/format/dates'
import { Hint, LinkButton, Loaded } from '@/modules/accounting/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { DocumentActions, DocumentHistory } from '../components/DocumentActions'
import { DocumentBadge, TreasuryPage } from '../components/Parts'
import { useDecideSettlement, useSettlements } from '../hooks/useTreasury'
import { LIST_LIMIT } from '../services/treasuryService'
import type { InsurerSettlement } from '../types'

function Settlement({ settlement: s }: { settlement: InsurerSettlement }) {
  const decide = useDecideSettlement()
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
        <span className="font-semibold">{s.settlement_number}</span>
        <DocumentBadge status={s.status} />
        <span>{s.insurer_name}</span>
        <span>{s.reference}, reçu le {formatDate(s.received_on)} sur {s.account_name}</span>
        <span className="ml-auto text-base font-semibold whitespace-nowrap">{formatFcfa(s.amount)}</span>
      </div>
      {s.fees > 0 && <p className="text-sm">En plus, {formatFcfa(s.fees)} de frais retenus en route : l’assureur a payé {formatFcfa(s.amount + s.fees)}.</p>}
      {s.loss_amount > 0 && <p className="text-sm text-amber-900">En plus, la clinique abandonne {formatFcfa(s.loss_amount)} que l’assureur refuse de payer.</p>}
      {s.other_amount > 0 && <p className="text-sm">Dont {formatFcfa(s.other_amount)} sans facture dans SIGAP : {s.other_note}</p>}
      {s.notes && <p className="text-sm text-slate-700">« {s.notes} »</p>}
      {s.lines.length > 0 && (
        <details open={s.status === 'TO_CONFIRM' && s.lines.length <= 10}>
          <summary className="cursor-pointer text-sm text-(--mod) underline">{s.lines.length} facture{s.lines.length > 1 ? 's' : ''}</summary>
          <table aria-label={`Factures de ${s.settlement_number}`} className="mt-1 w-full max-w-4xl text-left text-sm">
            <thead><tr className="border-b border-slate-200 text-slate-600">
              <th className="py-1 pr-3 font-medium">Facture</th><th className="py-1 pr-3 font-medium">Patient</th><th className="py-1 pr-3 text-right font-medium">Part de l’assureur</th>
              <th className="py-1 pr-3 text-right font-medium">Payé</th><th className="py-1 pr-3 text-right font-medium">Abandonné</th><th className="py-1 font-medium">Motif</th>
            </tr></thead>
            <tbody>
              {s.lines.map((l) => (
                <tr key={l.invoice_number} className="border-b border-slate-100">
                  <td className="py-1 pr-3">{l.invoice_number} du {formatDate(l.invoice_date)}</td><td className="py-1 pr-3">{l.patient_name}</td>
                  <td className="py-1 pr-3 text-right whitespace-nowrap">{formatFcfa(l.insurer_amount)}</td><td className="py-1 pr-3 text-right whitespace-nowrap">{formatFcfa(l.amount)}</td>
                  <td className="py-1 pr-3 text-right whitespace-nowrap">{l.loss_amount > 0 ? formatFcfa(l.loss_amount) : ''}</td><td className="py-1">{l.loss_reason ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      <DocumentHistory d={s} />
      <DocumentActions d={s} number={s.settlement_number} decide={decide} cancelWarning="Si c’est un chèque déjà remis à la banque, annulez aussi sa remise dans « Banque et caisse ». Si elle contenait d’autres chèques, saisissez-la de nouveau sans celui-ci, avec le même numéro." />
    </li>
  )
}

/** Règlements reçus des assureurs, ceux à confirmer d'abord. */
export function InsurerSettlementsPage() {
  const { user } = useAuth()
  const records = useCan('treasury.record')
  const settlements = useSettlements(user?.facilityId ?? '')
  return (
    <TreasuryPage title="règlements des assureurs">
      <div className="space-y-4">
        <Hint><p>Quand un assureur paie, le comptable répartit la somme entre les factures. Le directeur financier compare avec le relevé de la banque, puis confirme.</p></Hint>
        {records && <LinkButton to="/tresorerie/assureurs/nouveau">Saisir un règlement reçu</LinkButton>}
        <Loaded query={settlements}>
          {(list) => list.length === 0 ? <p className="text-slate-600">Aucun règlement d’assureur saisi pour l’instant.</p> : (
            <>
              <ul className="divide-y divide-slate-200">{list.map((s) => <Settlement key={s.id} settlement={s} />)}</ul>
              {list.length >= LIST_LIMIT && <p className="text-xs text-slate-600">Seuls les {LIST_LIMIT} derniers règlements sont lus.</p>}
            </>
          )}
        </Loaded>
      </div>
    </TreasuryPage>
  )
}
