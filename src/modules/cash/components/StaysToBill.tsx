import { Link } from 'react-router'
import { formatDayTime } from '@/core/format/dates'
import { useStaysToBill } from '../hooks/useCash'
import { formatFcfa } from './money'
import { isMinimumNight, payableParts, stayItemProblem, stayItemText, stayTotal, type StayPart } from './stayBilling'

const PART_LABELS: Record<StayPart, string> = { all: 'Encaisser', nights: 'Seulement les nuits', cares: 'Seulement les soins' }

/**
 * Séjours d'hospitalisation à encaisser : nuits et soins pas encore facturés, sorties décidées d'abord.
 * Le caissier voit l'acte du catalogue et son prix, jamais le médicament ni le motif du séjour.
 */
export function StaysToBill({ facilityId }: { facilityId: string }) {
  const toBill = useStaysToBill(facilityId)
  const list = toBill.data ?? []
  return (
    <section aria-labelledby="sejours-a-encaisser">
      <h2 id="sejours-a-encaisser" className="font-semibold text-(--mod)">Hospitalisations à encaisser</h2>
      <p className="mb-2 text-sm text-slate-600">
        Patient assuré : il paie seulement sa part, affichée en cliquant sur « Encaisser ». Les patients qui vont partir sont en premier.
        Une famille peut payer une partie des nuits maintenant et le reste plus tard.
      </p>
      {toBill.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : toBill.isError ? (
        <p role="alert" className="text-red-800">{toBill.error.message}</p>
      ) : list.length === 0 ? (
        <p className="text-slate-600">Aucune hospitalisation à encaisser.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-slate-600">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Séjour</th>
              <th className="py-1.5 pr-3 font-medium">Patient</th>
              <th className="py-1.5 pr-3 font-medium">À encaisser</th>
              <th className="py-1.5 pr-3 text-right font-medium">Prix non assuré</th>
              <th className="py-1.5"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((t) => {
              const problems = t.items.map(stayItemProblem).filter((p) => p !== null)
              const parts = payableParts(t)
              return (
                <tr key={t.admission_id} className="align-top">
                  <td className="py-1.5 pr-3">
                    <span className="font-mono">{t.admission_number}</span>
                    <span className="block text-xs text-slate-600">{t.service_name} · depuis le {formatDayTime(t.admitted_at)}</span>
                    {t.status === 'DISCHARGE_ORDERED' && <span className="block text-xs font-semibold text-amber-900">Sortie décidée</span>}
                    {t.discharged_at && <span className="block text-xs font-semibold text-amber-900">Séjour terminé le {formatDayTime(t.discharged_at)} · reste à encaisser</span>}
                  </td>
                  <td className="py-1.5 pr-3">
                    {t.patient_name}
                    <span className="block font-mono text-xs text-slate-600">{t.patient_number}</span>
                  </td>
                  <td className="py-1.5 pr-3">
                    <ul>{t.items.map((i) => <li key={`${i.kind} ${i.room_type ?? i.service_id ?? i.care_type}`}>{stayItemText(i)}{i.kind === 'NIGHT' && isMinimumNight(t) && ' (une nuit au minimum)'}</li>)}</ul>
                    {t.remaining > 0 && <p className="text-xs text-slate-600">Et {t.remaining} de plus, sur une facture suivante.</p>}
                    {problems.map((p) => <p key={p} className="text-xs font-semibold text-red-800">{p} : prévenir le directeur financier</p>)}
                    {parts.length === 0 && problems.length > 0 && (
                      <p className="text-xs text-slate-700">Le patient peut partir : le séjour reste dans cette liste et s’encaissera quand le prix sera réglé.</p>
                    )}
                  </td>
                  <td className="py-1.5 pr-3 text-right font-mono whitespace-nowrap">{formatFcfa(stayTotal(t))}{problems.length > 0 && <span className="block font-sans text-xs text-red-800">+ prix manquant</span>}</td>
                  <td className="space-y-1 py-1.5 text-right">
                    {parts.map((part, index) => (
                      <Link
                        key={part}
                        to={`/caisse/facturer?patient=${t.patient_id}&sejour=${t.admission_id}${part === 'all' ? '' : `&partie=${part === 'nights' ? 'nuits' : 'soins'}`}`}
                        className={index === 0
                          ? 'inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 text-sm font-medium text-white hover:brightness-95'
                          : 'block text-xs font-medium text-(--mod) underline'}
                      >
                        {PART_LABELS[part]}<span className="sr-only"> {t.admission_number}</span>
                      </Link>
                    ))}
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
