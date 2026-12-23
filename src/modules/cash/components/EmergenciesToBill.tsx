import { Link } from 'react-router'
import { formatDayTime } from '@/core/format/dates'
import { StaleNotice } from '@/modules/hospitalization/components/Parts'
import { useEmergenciesToBill } from '../hooks/useCash'
import { emergencyItemProblem, emergencyItemText, emergencyPayable, emergencyTotal } from './emergencyBilling'
import { formatFcfa } from './money'

/**
 * Passages aux urgences à encaisser : la consultation et les soins pas encore facturés, départs d'abord.
 * Le caissier voit l'acte du catalogue et son prix, jamais le médicament ni le motif de la venue.
 */
export function EmergenciesToBill({ facilityId }: { facilityId: string }) {
  const toBill = useEmergenciesToBill(facilityId)
  const list = toBill.data ?? []
  return (
    <section aria-labelledby="urgences-a-encaisser">
      <h2 id="urgences-a-encaisser" className="font-semibold text-(--mod)">Urgences à encaisser</h2>
      <p className="mb-2 text-sm text-slate-600">
        Les soins passent avant le paiement : ne retenez jamais un patient des urgences. Patient assuré : il paie seulement sa part, affichée en cliquant sur « Encaisser ».
      </p>
      <StaleNotice query={toBill} />
      {toBill.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : toBill.isError && !toBill.data ? (
        <p role="alert" className="text-red-800">{toBill.error.message}</p>
      ) : list.length === 0 ? (
        <p className="text-slate-600">Aucun passage aux urgences à encaisser.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-slate-600">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Passage</th>
              <th className="py-1.5 pr-3 font-medium">Patient</th>
              <th className="py-1.5 pr-3 font-medium">À encaisser</th>
              <th className="py-1.5 pr-3 text-right font-medium">Prix non assuré</th>
              <th className="py-1.5"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((t) => {
              const problems = t.items.map(emergencyItemProblem).filter((p) => p !== null)
              return (
                <tr key={t.visit_id} className="align-top">
                  <td className="py-1.5 pr-3">
                    <span className="font-mono">{t.visit_number}</span>
                    <span className="block text-xs text-slate-600">Arrivé le {formatDayTime(t.arrived_at)}</span>
                    <span className={`block text-xs font-semibold ${t.status === 'IN_CARE' || t.status === 'WAITING' ? 'text-slate-700' : 'text-amber-900'}`}>
                      {t.departed_at ? `Sorti des urgences le ${formatDayTime(t.departed_at)} · reste à encaisser`
                        : t.status === 'ORIENTED' ? 'Suite décidée : va quitter les urgences' : 'Encore soigné : d’autres soins peuvent s’ajouter'}
                    </span>
                    {t.deceased && <span className="block text-xs font-semibold text-red-800">Patient décédé : voir avec la direction avant de solliciter la famille</span>}
                  </td>
                  <td className="py-1.5 pr-3">
                    {t.patient_name}
                    <span className="block font-mono text-xs text-slate-600">{t.patient_number}</span>
                  </td>
                  <td className="py-1.5 pr-3">
                    <ul>{t.items.map((i) => <li key={`${i.kind} ${i.service_id ?? i.care_type}`}>{emergencyItemText(i)}</li>)}</ul>
                    {t.remaining > 0 && <p className="text-xs text-slate-600">Et {t.remaining} de plus, sur une facture suivante.</p>}
                    {problems.map((p) => <p key={p} className="text-xs font-semibold text-red-800">{p} : prévenir le directeur financier</p>)}
                    {problems.length > 0 && (
                      <p className="text-xs text-slate-700">Le patient peut partir : le passage reste dans cette liste et s’encaissera quand le prix sera réglé.</p>
                    )}
                  </td>
                  <td className="py-1.5 pr-3 text-right font-mono whitespace-nowrap">
                    {formatFcfa(emergencyTotal(t))}{problems.length > 0 && <span className="block font-sans text-xs text-red-800">+ prix manquant</span>}
                  </td>
                  <td className="py-1.5 text-right">
                    {emergencyPayable(t) && (
                      <Link to={`/caisse/facturer?patient=${t.patient_id}&urgence=${t.visit_id}`}
                        className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 text-sm font-medium text-white hover:brightness-95">
                        Encaisser<span className="sr-only"> {t.visit_number}</span>
                      </Link>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}
