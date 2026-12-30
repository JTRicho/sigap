import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Badge, UrgentBadge } from '@/modules/pharmacy/components/Parts'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import type { PurchasePrefill } from '@/modules/purchasing/components/PurchaseRequestForm'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { Info, StorePage, StoreRequestBadge } from '../components/Parts'
import { LinkItemForm } from '../components/LinkItemForm'
import { ServeForm } from '../components/ServeForm'
import { forWhom, withinCancelDays } from '../components/storeDisplay'
import { TransferForm } from '../components/TransferForm'
import { countedText } from '../components/units'
import { useAvailability, useCancelHandover, useEndRequest, useRequest } from '../hooks/useStore'
import type { Destination, Handover, RequestDetail } from '../types'

const TH = 'py-2 pr-3 font-medium'
const TD = 'py-1.5 pr-3'

/** Une remise mal notée, ou un envoi pas encore contrôlé, revient entièrement en stock. */
function CancelHandover({ handover, pharmacy }: { handover: Handover; pharmacy: boolean }) {
  const cancel = useCancelHandover()
  const [open, setOpen] = useState(false)
  const label = pharmacy ? 'Annuler l’envoi' : 'Annuler la remise'
  if (!open) return <Button variant="outline" onClick={() => setOpen(true)}>{label}…</Button>
  return (
    <ReasonForm title={`${label} ${handover.handover_number}`} label="Motif" placeholder="ex. mauvaise quantité notée" submitLabel={label} missing="Indiquez le motif."
      warning="Tous les articles de ce bon reviennent en stock, et la demande est de nouveau à servir, sauf si le demandeur l’a arrêtée. Vérifiez qu’ils sont bien au magasin."
      onDone={() => setOpen(false)}
      action={{ mutateAsync: (reason) => cancel.mutateAsync({ id: handover.id, reason }), isPending: cancel.isPending, error: cancel.error }} />
  )
}

function Handovers({ handovers, pharmacy, canIssue }: { handovers: Handover[]; pharmacy: boolean; canIssue: boolean }) {
  const [now] = useState(() => Date.now())
  // L'emplacement ne sert qu'au magasin.
  const showPlaces = useCan('store.view')
  const canReturn = useCan('store.manage_stock')
  if (handovers.length === 0) return null
  return (
    <section aria-labelledby="remises" className="space-y-2">
      <h2 id="remises" className="font-semibold text-(--mod)">{pharmacy ? 'Envois à la pharmacie' : 'Remises'}</h2>
      <ul className="space-y-2">
        {handovers.map((h) => (
          <li key={h.id} className="rounded-sm border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
            <p>
              <strong>{h.handover_number}</strong>, le {formatDayTime(h.handed_at)} par {h.handed_by_name ?? '—'}
              {h.status === 'CANCELLED' ? <> <Badge tone="red">Annulé</Badge> le {h.cancelled_at && formatDayTime(h.cancelled_at)} : {h.cancel_reason}</> : h.received_at ? <>, reçu par {h.received_by_name ?? '—'}{pharmacy && ` le ${formatDayTime(h.received_at)}`}</> : <> <Badge tone="amber">En attente du contrôle de la pharmacie</Badge></>}
            </p>
            <ul className="list-disc pl-5 text-slate-700">
              {h.lines.map((l) => (
                <li key={l.movement_id}>
                  {l.name} : {formatQty(l.quantity, l.unit_label)}{l.batch_number && `, lot ${l.batch_number}, périme le ${formatDate(l.expiry_date)}`}
                  {showPlaces && l.location_code && <span className="text-slate-600"> · pris à {l.location_code}</span>}
                  {l.quantity_refused > 0 && <strong className="text-red-800"> · {formatQty(l.quantity_refused, l.unit_label)} : refusé, {l.refusal_reason}</strong>}
                  {l.quantity_returned > 0 && <strong className="font-medium"> · rendu au magasin : {formatQty(l.quantity_returned, l.unit_label)}</strong>}
                </li>
              ))}
            </ul>
            {canIssue && withinCancelDays(h.handed_at, now) && h.status === (pharmacy ? 'IN_TRANSIT' : 'RECEIVED') && !h.lines.some((l) => l.quantity_returned > 0) && <div className="mt-2"><CancelHandover handover={h} pharmacy={pharmacy} /></div>}
            {canReturn && !pharmacy && now - new Date(h.handed_at).getTime() < 365 * 86_400_000 && h.status === 'RECEIVED' && h.lines.some((l) => l.quantity_returned < l.quantity) && (
              <p className="mt-2"><Link className="text-(--mod) underline" to={`/magasin/mouvements/retour?remise=${encodeURIComponent(h.handover_number)}`}>Noter un retour…</Link></p>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Detail({ detail }: { detail: RequestDetail }) {
  const { user } = useAuth()
  const { request: r, items, handovers } = detail
  const canIssue = useCan('store.issue')
  const canReceive = useCan('pharmacy.receive')
  const canBuy = useCan('purchasing.request') && canIssue
  const managesPharmacy = useCan('pharmacy.manage_stock')
  const canView = useCan('store.view')
  const pharmacy = r.destination === 'PHARMACY'
  const open = r.status === 'SUBMITTED' || r.status === 'PARTIALLY_SERVED'
  const mine = r.requested_by === user?.userId || (pharmacy && managesPharmacy)
  const serves = open && canIssue && r.requested_by !== user?.userId
  const availability = useAvailability(r.facility_id, r.destination as Destination, serves)
  const end = useEndRequest()
  const [ending, setEnding] = useState(false)
  const [linking, setLinking] = useState<string | null>(null)
  const toLink = items.find((i) => i.id === linking && !i.item_id)
  // Articles écrits librement, pas tenus au magasin : le magasinier en demande l'achat.
  const toBuy = items.filter((i) => !i.item_id && i.quantity_served === 0)
  const prefill: PurchasePrefill = {
    reason: `Pour ${forWhom(r)}, demande ${r.request_number} au magasin : ${r.reason}`.slice(0, 500), serviceId: r.service_id,
    lines: toBuy.map((i) => ({ description: i.description, unitLabel: i.unit_label, quantity: String(i.quantity_requested), notes: i.note ?? '' })),
  }
  const partly = r.status === 'PARTIALLY_SERVED'
  const transit = handovers.filter((h) => h.status === 'IN_TRANSIT' && h.handed_by !== user?.userId)
  const verb = partly ? 'Terminer sans remettre le reste' : mine ? 'Annuler la demande' : 'Ne pas servir la demande'
  return (
    <div className="space-y-5">
      <dl className="grid max-w-5xl gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
        <Info label="Pour">{forWhom(r)}</Info>
        <Info label="Demandée par">{r.requested_by_name ?? '—'}, {formatDayTime(r.requested_at)}</Info>
        <Info label="État"><StoreRequestBadge status={r.status} inTransit={r.in_transit} /> {r.priority === 'URGENT' && <UrgentBadge />}</Info>
        <Info label="Motif">{r.reason}</Info>
      </dl>
      {r.ended_at && <p role="status" className="text-sm">Terminée le {formatDayTime(r.ended_at)} par {r.ended_by_name ?? '—'} : {r.end_reason}</p>}

      {canReceive && transit.map((h) => <TransferForm key={h.id} handover={h} items={items} />)}

      <table className="w-full max-w-5xl text-left text-sm">
        <thead><tr className="border-b border-slate-200 text-slate-600">
          <th className={TH}>Article</th><th className={`${TH} text-right`}>Demandé</th><th className={`${TH} text-right`}>{pharmacy ? 'Envoyé' : 'Remis'}</th>
        </tr></thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className="border-b border-slate-100 align-top">
              <td className={TD}>
                {i.description} {!i.item_id && <Badge tone="amber">Pas tenu au magasin</Badge>}{' '}
                {!i.item_id && serves && availability.data && <button type="button" className="text-(--mod) underline" onClick={() => setLinking(i.id)}>Rattacher à une fiche…</button>}
                {i.note && <div className="text-xs text-slate-600">{i.note}</div>}
              </td>
              <td className={`${TD} text-right`}>{countedText(i.quantity_requested, i.unit_label, i.asked_unit, i.asked_factor)}</td>
              <td className={`${TD} text-right`}>{countedText(i.quantity_served, i.unit_label, i.asked_unit, i.asked_factor)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {toLink && serves && availability.data && (
        <LinkItemForm key={toLink.id} item={toLink} onDone={() => setLinking(null)}
          choices={availability.data.filter((a) => !items.some((i) => i.item_id === a.item_id))} />
      )}

      {serves && canBuy && toBuy.length > 0 && (
        <p className="text-sm">
          Demander l’achat de ce qui n’est pas tenu au magasin :{' '}
          <Link className="text-(--mod) underline" to="/demandes/nouvelle?type=achat-non-medical" state={{ prefill }}>article non médical</Link> ou{' '}
          <Link className="text-(--mod) underline" to="/demandes/nouvelle?type=achat-equipement-medical" state={{ prefill }}>article médical</Link>.
          <span className="block text-xs text-slate-600">Si l’achat est peut-être déjà demandé, vérifiez d’abord dans <Link className="underline" to="/demandes">vos demandes</Link>.</span>
        </p>
      )}

      <Handovers handovers={handovers} pharmacy={pharmacy} canIssue={canIssue} />

      {serves && (availability.isPending ? <p className="text-slate-600">Chargement du stock…</p>
        : availability.isError ? <ErrorText>{availability.error.message}</ErrorText>
          // Après une remise, le formulaire repart à neuf ; après un refus, il garde la saisie et le motif.
          : <ServeForm key={handovers.length} detail={detail} availability={availability.data} />)}

      {open && (mine || canIssue) && (ending ? (
        <ReasonForm title={verb} label="Motif" placeholder={mine ? 'ex. plus besoin' : 'ex. article en rupture'} submitLabel={verb}
          missing="Indiquez le motif." onDone={() => setEnding(false)}
          warning={mine ? 'La demande se termine : ce qui n’est pas remis ne le sera pas.' : 'Le demandeur lira ce motif. Ce qui n’est pas remis ne le sera pas.'}
          action={{ mutateAsync: (reason) => end.mutateAsync({ id: r.id, reason }), isPending: end.isPending, error: end.error }} />
      ) : <Button variant="outline" onClick={() => setEnding(true)}>{verb}…</Button>)}
      <p><Link className="text-sm underline" to={canView ? '/magasin/demandes' : '/demandes'}>← Toutes les demandes</Link></p>
    </div>
  )
}

/** Une demande au magasin : le demandeur la suit, le magasinier la sert, la pharmacie contrôle ce qu'elle reçoit. */
export function StoreRequestPage() {
  const { requestId = '' } = useParams()
  const detail = useRequest(requestId)
  return (
    <StorePage title={detail.data ? `demande ${detail.data.request.request_number}` : 'demande'}>
      {detail.isPending ? <p className="text-slate-600">Chargement…</p>
        : detail.isError ? <p role="alert" className="text-red-800">{detail.error.message}</p> : <Detail detail={detail.data} />}
    </StorePage>
  )
}
