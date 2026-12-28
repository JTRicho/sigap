import { useState } from 'react'
import { Link } from 'react-router'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { useBillables } from '../hooks/useBillables'
import { usePaymentDeferral } from '../hooks/useCash'
import { fitOneInvoice, itemKey, togetherPath, type Billable, type PatientToBill } from './billables'
import { formatFcfa } from './money'

const LINK = 'inline-flex min-h-9 items-center justify-center rounded-sm bg-(--mod) px-3 text-sm font-medium text-white hover:brightness-95'
const plural = (n: number) => `${n} prestation${n > 1 ? 's' : ''}`
/** Au-delà, la recherche évite de parcourir la liste. */
const SEARCH_FROM = 6

function ItemRow({ item, checked, onCheck }: { item: Billable; checked: boolean; onCheck: (checked: boolean) => void }) {
  const deferral = usePaymentDeferral()
  const name = `${item.title} ${item.number}`
  return (
    <li className="grid grid-cols-[1.5rem_1fr] gap-x-2 py-3 sm:grid-cols-[1.5rem_1fr_auto_11rem]">
      <div className="pt-0.5">
        {item.canGroup && (
          <input type="checkbox" className="size-5 accent-(--mod)" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Cocher : ${name}`} />
        )}
      </div>
      <div className="min-w-0 text-sm">
        <p className="font-medium text-slate-900">
          {item.title} <span className="font-mono text-xs font-normal text-slate-600">{item.number}</span>
          {item.urgent && <span className="ml-1.5 rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Urgent</span>}
        </p>
        <p className="text-xs text-slate-600">{item.about}</p>
        {item.lines.length > 0 && <ul className="mt-1">{item.lines.map((l) => <li key={l}>{l}</li>)}</ul>}
        {item.warnings.map((w) => <p key={w} className="text-xs font-semibold text-amber-900">{w}</p>)}
        {item.problems.map((p) => <p key={p} className="text-xs font-semibold text-red-800">{p}</p>)}
        {item.deferred ? (
          <p className="text-xs text-slate-700">
            À encaisser plus tard{item.deferred.own ? '' : ' (toute la venue)'} : accord de {item.deferred.deferred_by_name}, le {formatDayTime(item.deferred.deferred_at)}.{' '}
            {item.deferred.own && (
              <button type="button" disabled={deferral.isPending} onClick={() => deferral.mutate({ deferralId: item.deferred!.deferral_id })} className="font-medium text-(--mod) underline">
                Retirer l’accord<span className="sr-only"> : {name}</span>
              </button>
            )}
          </p>
        ) : item.canDefer && item.kind !== 'COMPLEMENT' && (
          <button type="button" disabled={deferral.isPending}
            onClick={() => item.kind !== 'COMPLEMENT' && deferral.mutate({ source: { kind: item.kind, id: item.id } })}
            className="mt-1 text-xs font-medium text-(--mod) underline">
            Laisser passer et encaisser plus tard<span className="sr-only"> : {name}</span>
          </button>
        )}
        {deferral.error && <p role="alert" className="text-xs text-red-800">{deferral.error.message}</p>}
      </div>
      <p className="col-start-2 font-mono text-sm whitespace-nowrap sm:col-start-3 sm:text-right">{item.amount === null ? '—' : formatFcfa(item.amount)}{item.priceMissing && <span className="block font-sans text-xs font-semibold text-red-800">+ prix manquant</span>}</p>
      <div className="col-start-2 space-y-1 sm:col-start-4 sm:text-right">
        {item.links.map((l, i) => (
          <Link key={l.to} to={l.to} className={i === 0 ? LINK : 'block text-xs font-medium text-(--mod) underline'}>
            {l.label}<span className="sr-only"> : {name}</span>
          </Link>
        ))}
      </div>
    </li>
  )
}

function PatientPanel({ patient, open, onToggle }: { patient: PatientToBill; open: boolean; onToggle: () => void }) {
  const [checked, setChecked] = useState<string[]>([])
  const groupable = patient.items.filter((i) => i.canGroup)
  // Une prestation facturée ailleurs disparaît aussi de la sélection.
  const chosen = groupable.filter((i) => checked.includes(itemKey(i)))
  const panelId = `a-facturer-${patient.id}`
  const tooMany = fitOneInvoice(chosen).length < chosen.length
  const all = fitOneInvoice(groupable)
  const allChosen = chosen.length === all.length && !tooMany
  const deceased = patient.items.some((i) => i.deceased)
  const priceMissing = patient.items.some((i) => i.priceMissing || i.amount === null)
  const leaving = patient.items.some((i) => i.leaving)
  const urgent = patient.items.some((i) => i.urgent)
  return (
    <li className="rounded-sm border border-slate-200">
      <h3>
        <button type="button" aria-expanded={open} aria-controls={panelId} onClick={onToggle}
          className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-(--mod)">
          <span aria-hidden="true" className={`text-(--mod) transition-transform ${open ? 'rotate-90' : ''}`}>▶</span>
          <span className="font-semibold text-slate-900">{patient.name}</span>
          <span className="font-mono text-xs text-slate-600">{patient.number}</span>
          {urgent && <span className="rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Urgent</span>}
          {leaving && <span className="rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-950">Va partir ou est parti</span>}
          {deceased && <span className="rounded-sm bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-900">Décédé : voir avec la direction</span>}
          <span className="ml-auto text-sm text-slate-700">{plural(patient.items.length)}</span>
          <span className="font-mono text-sm font-semibold">{formatFcfa(patient.total)}{priceMissing && <span className="font-sans text-xs text-red-800"> + prix manquant</span>}</span>
        </button>
      </h3>
      {open && (
        <div id={panelId} className="border-t border-slate-200 px-3 pb-3">
          <ul className="divide-y divide-slate-100">
            {patient.items.map((item) => (
              <ItemRow key={itemKey(item)} item={item} checked={checked.includes(itemKey(item))}
                onCheck={(on) => setChecked((c) => (on ? [...c, itemKey(item)] : c.filter((k) => k !== itemKey(item))))} />
            ))}
          </ul>
          {groupable.length > 1 && (
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3">
              <Button variant="outline" onClick={() => setChecked(allChosen ? [] : all.map(itemKey))}>
                {allChosen ? 'Tout décocher' : 'Tout cocher'}
              </Button>
              {tooMany ? (
                <p role="status" className="ml-auto max-w-md text-sm font-semibold text-red-800">Une facture couvre un seul séjour, passage aux urgences, intervention ou accouchement : décochez le deuxième et facturez-le à part.</p>
              ) : chosen.length > 0 ? (
                <Link to={togetherPath(patient.id, chosen)} className={`${LINK} ml-auto`}>
                  {chosen.length === 1 ? 'Facturer la prestation cochée' : `Facturer les ${chosen.length} prestations sur une seule facture`} · {formatFcfa(chosen.reduce((s, i) => s + (i.amount ?? 0), 0))}
                </Link>
              ) : <p className="ml-auto text-sm text-slate-600">Cochez des prestations pour les mettre sur une seule facture.</p>}
            </div>
          )}
        </div>
      )}
    </li>
  )
}

/** Tout ce que les patients ont à régler, par patient : un clic déplie ses prestations. */
export function PatientsToBill({ facilityId }: { facilityId: string }) {
  const { patients, isPending, errors } = useBillables(facilityId)
  const [open, setOpen] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const shown = patients.filter((p) => plain(`${p.name} ${p.number}`).includes(plain(search.trim())))
  return (
    <section aria-labelledby="a-facturer">
      <h2 id="a-facturer" className="font-semibold text-(--mod)">À facturer, par patient</h2>
      <p className="mb-2 text-sm text-slate-600">
        Cliquez sur un patient pour voir ses prestations. Prix au tarif non assuré : la part d’un patient assuré s’affiche au moment de facturer.
        Les soins passent avant le paiement : ne retenez jamais un patient des urgences.
      </p>
      {errors.map((e) => <p key={e} role="alert" className="mb-2 text-red-800">Liste incomplète : {e}</p>)}
      {(patients.length >= SEARCH_FROM || search !== '') && (
        <TextField label="Chercher un patient (nom ou numéro)" type="search" className="mb-3 max-w-sm" value={search} onChange={(e) => setSearch(e.target.value)} />
      )}
      {patients.length === 0 ? (
        <p className="text-slate-600">{isPending ? 'Chargement…' : errors.length === 0 ? 'Rien à facturer pour l’instant.' : ''}</p>
      ) : shown.length === 0 ? (
        <p className="text-slate-600">Aucun patient à facturer ne correspond à « {search.trim()} ».</p>
      ) : (
        <ul className="space-y-2">
          {shown.map((p) => (
            <PatientPanel key={p.id} patient={p} open={open.includes(p.id)}
              onToggle={() => setOpen((o) => (o.includes(p.id) ? o.filter((id) => id !== p.id) : [...o, p.id]))} />
          ))}
        </ul>
      )}
    </section>
  )
}
