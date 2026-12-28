import { formatDayTime, todayIso } from '@/core/format/dates'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { addDays } from '@/modules/purchasing/components/purchasingChecks'
import { useReceivedByMe } from '../hooks/useStore'

/** Ce que le magasin a noté comme remis à la personne connectée : elle peut signaler une erreur. */
export function ReceivedByMe({ facilityId, userId }: { facilityId: string; userId: string }) {
  const list = useReceivedByMe(facilityId, userId, addDays(todayIso(), -30))
  if (list.isError) return <p role="alert" className="text-sm text-red-800">Remises du magasin : {list.error.message}</p>
  if (!list.data?.length) return null
  return (
    <section aria-labelledby="recu" className="space-y-1 text-sm">
      <h2 id="recu" className="font-semibold text-(--mod)">Remis à votre nom par le magasin, ces 30 derniers jours</h2>
      <p className="text-xs text-slate-600">Vous n’avez pas reçu ces articles ? Dites-le tout de suite au magasinier : il peut annuler la remise pendant 7 jours.</p>
      <ul className="list-disc pl-5">
        {list.data.map((h) => (
          <li key={h.id}>
            {h.handover_number}, le {formatDayTime(h.handed_at)} par {h.handed_by_name ?? '—'} :{' '}
            {h.lines.map((l) => `${l.name} (${formatQty(l.quantity, l.unit_label)})`).join(', ')}
          </li>
        ))}
      </ul>
    </section>
  )
}
