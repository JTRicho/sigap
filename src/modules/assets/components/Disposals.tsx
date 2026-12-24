import { useRef, useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { useDecideDisposal, useDisposalPreview, useRequestDisposal } from '../hooks/useAssets'
import type { Asset, Disposal, DisposalType } from '../types'
import { DISPOSAL_LABELS, options, outcomeText } from './assetDisplay'

/** Demande de sortie, avec ce que le bien vaut encore à la date choisie. */
export function DisposalForm({ asset: a, type: initialType = '', reason: initialReason = '', date: initialDate, onDone }: { asset: Asset; type?: DisposalType | ''; reason?: string; date?: string; onDone: () => void }) {
  const today = todayIso()
  const min = a.in_service_date && a.in_service_date > a.acquisition_date ? a.in_service_date : a.acquisition_date
  const [type, setType] = useState<DisposalType | ''>(initialType)
  const [date, setDate] = useState(initialDate ?? today)
  const [price, setPrice] = useState('')
  const [buyer, setBuyer] = useState('')
  const [reason, setReason] = useState(initialReason)
  const [error, setError] = useState<string | null>(null)
  const request = useRequestDisposal()
  const inFlight = useRef(false)
  const valid = date >= min && date <= today
  const preview = useDisposalPreview(a.id, valid ? date : '')
  const amount = parseWhole(price)
  const sale = type === 'SALE'
  const message = error ?? request.error?.message
  return (
    <form noValidate aria-label="Sortie du bien" className="max-w-2xl space-y-2 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (!type) return setError('Dites comment le bien sort.')
      if (!valid) return setError(`La date de sortie est entre le ${formatDate(min)} et aujourd’hui.`)
      if (sale && !amount) return setError('Indiquez le prix de vente, en FCFA entiers.')
      if (sale && !buyer.trim()) return setError('Indiquez qui achète.')
      if (type === 'DONATION' && !buyer.trim()) return setError('Indiquez à qui le bien est donné.')
      if (!reason.trim()) return setError('Indiquez pourquoi ce bien sort.')
      setError(null)
      inFlight.current = true
      request.mutateAsync({ id: a.id, type, date, reason, price: sale ? amount! : 0, buyer: sale || type === 'DONATION' ? buyer : '' }).then(onDone, () => undefined).finally(() => { inFlight.current = false })
    }}>
      <p className="text-sm">Le bien est vendu, jeté, perdu, volé ou donné ? Le directeur financier valide sa sortie, puis SIGAP passe les écritures.</p>
      <div className="flex flex-wrap gap-2">
        <SelectField label="Comment sort-il ?" className="w-48" placeholder="Choisir" value={type} options={options(DISPOSAL_LABELS)} onChange={(e) => setType(e.target.value as DisposalType | '')} />
        <TextField label="Sorti le" type="date" className="w-44" min={min} max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        {sale && <TextField label="Prix de vente (FCFA)" className="w-48" inputMode="numeric" value={price} onChange={(e) => setPrice(numberInput(e.target.value))} />}
        {(sale || type === 'DONATION') && <TextField label={sale ? 'Acheteur' : 'Donné à'} className="w-56" maxLength={150} value={buyer} onChange={(e) => setBuyer(e.target.value)} />}
      </div>
      <TextField label="Pourquoi ?" maxLength={300} placeholder="ex. remplacé par un appareil neuf" value={reason} onChange={(e) => setReason(e.target.value)} />
      {preview.data && (
        <p className="text-sm">
          Ce jour-là, il vaut encore <strong className="font-semibold">{formatFcfa(preview.data.net_value)}</strong> ({formatFcfa(preview.data.cost)} d’achat, {formatFcfa(preview.data.accumulated)} amortis).
          {type && (!sale || !!amount) && ` La sortie donnerait : ${outcomeText(sale ? amount! : 0, preview.data.net_value)}.`}
        </p>
      )}
      {sale && <p className="text-sm text-slate-700">Écrivez le prix sans TVA. Si cette vente en porte une, passez-la à part avec votre expert-comptable. Demandez de préférence un virement, un chèque ou un versement en banque : l’argent d’un bien ne se mélange pas à celui des patients.</p>}
      {type === 'SCRAP' && <p className="text-sm text-slate-700">Gardez un procès-verbal de mise au rebut signé : la date, le bien, la raison et les témoins.</p>}
      {type === 'DONATION' && <p className="text-sm text-slate-700">Gardez une attestation signée par celui qui reçoit. Tous les dons ne se déduisent pas de l’impôt : voyez votre expert-comptable.</p>}
      {type === 'LOSS' && <p className="text-sm text-slate-700">Pour un vol, gardez la déclaration à la police : l’assurance et les impôts peuvent la demander.</p>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" disabled={request.isPending}>{request.isPending ? 'Envoi…' : 'Demander la sortie'}</Button>
        <Button variant="outline" disabled={request.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

/** Ce que dit une sortie : comment, quand, à qui, pour combien. */
export function DisposalText({ disposal: d }: { disposal: Disposal }) {
  return (
    <>
      <strong>{DISPOSAL_LABELS[d.disposal_type]}</strong> le {formatDate(d.disposal_date)}{d.price > 0 && ` pour ${formatFcfa(d.price)}`}{d.buyer && `, à ${d.buyer}`}. Motif : « {d.reason} »
    </>
  )
}

/** Sortie demandée : le directeur financier décide, le comptable peut la retirer. */
export function DisposalRequest({ disposal: d }: { disposal: Disposal }) {
  const { user } = useAuth()
  const canRecord = useCan('asset.record')
  const canValidate = useCan('asset.validate')
  const [form, setForm] = useState<'REFUSED' | 'CANCELLED' | null>(null)
  const decide = useDecideDisposal()
  const preview = useDisposalPreview(d.asset_id, d.disposal_date)
  const mine = d.recorded_by === user?.userId
  const title = `Sortie de ${d.asset_name}`
  if (form) {
    const refuse = form === 'REFUSED'
    return (
      <ReasonForm title={`${refuse ? 'Refuser' : 'Retirer'} : ${title}`} label={refuse ? 'Motif du refus' : 'Pourquoi la retirer ?'} placeholder={refuse ? 'ex. il est encore utilisé' : 'ex. demandée par erreur'}
        submitLabel={refuse ? 'Refuser' : 'Retirer'} missing="Indiquez le motif." warning="Le bien reste au registre. Une nouvelle demande reste possible." onDone={() => setForm(null)}
        action={{ mutateAsync: (reason) => decide.mutateAsync({ id: d.id, decision: form, reason }), isPending: decide.isPending, error: decide.error }} />
    )
  }
  return (
    <div role="group" aria-label={title} className="max-w-4xl space-y-1.5 rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
      <p><strong>Sortie demandée.</strong> <DisposalText disposal={d} /></p>
      {preview.data && (
        <p>Ce jour-là, il vaut encore {formatFcfa(preview.data.net_value)} ({formatFcfa(preview.data.cost)} d’achat, {formatFcfa(preview.data.accumulated)} amortis) : <strong>{outcomeText(d.price, preview.data.net_value)}</strong>. À la validation, SIGAP arrête l’amortissement ce jour-là et passe l’écriture de sortie.</p>
      )}
      <p className="text-xs text-slate-700">Demandée par {d.recorded_by_name ?? 'un collègue'} le {formatFullDayTime(d.created_at)}. {!canValidate ? 'Elle attend le directeur financier.' : mine && 'Un autre responsable doit la valider.'}</p>
      <div className="flex flex-wrap gap-2">
        {canValidate && !mine && (
          <>
            <Button variant="module" disabled={decide.isPending} aria-label={`Valider : ${title}`} onClick={() => decide.mutate({ id: d.id, decision: 'CONFIRMED', reason: '' })}>{decide.isPending ? 'Envoi…' : 'Valider'}</Button>
            <Button variant="outline" disabled={decide.isPending} aria-label={`Refuser : ${title}`} onClick={() => setForm('REFUSED')}>Refuser</Button>
          </>
        )}
        {canRecord && <Button variant="outline" disabled={decide.isPending} aria-label={`Retirer : ${title}`} onClick={() => setForm('CANCELLED')}>Retirer la demande</Button>}
      </div>
      {decide.isError && <ErrorText>{decide.error.message}</ErrorText>}
    </div>
  )
}

/** Sortie validée : ce qu'elle a donné, et son annulation si elle est fausse. */
export function DisposalDone({ disposal: d }: { disposal: Disposal }) {
  const { user } = useAuth()
  // Celui qui a demandé une sortie ne décide pas de son annulation.
  const canCancel = useCan('asset.validate') && d.recorded_by !== user?.userId
  const [open, setOpen] = useState(false)
  const decide = useDecideDisposal()
  const net = (d.cost ?? 0) - (d.accumulated ?? 0)
  if (open) {
    return (
      <ReasonForm title="Annuler la sortie" label="Pourquoi l’annuler ?" placeholder="ex. la vente ne s’est pas faite" submitLabel="Annuler la sortie" missing="Indiquez le motif." onDone={() => setOpen(false)}
        warning="Le bien revient au registre, l’écriture de sortie est annulée et l’amortissement reprend, avec les mois manqués."
        action={{ mutateAsync: (reason) => decide.mutateAsync({ id: d.id, decision: 'CANCELLED', reason }), isPending: decide.isPending, error: decide.error }} />
    )
  }
  return (
    <div className="max-w-4xl space-y-1.5 rounded-sm border border-slate-300 bg-slate-50 px-3 py-2 text-sm">
      <p>{d.disposal_number} : <DisposalText disposal={d} /></p>
      <p>Il valait encore {formatFcfa(net)} : <strong>{outcomeText(d.price, net)}</strong>. Demandée par {d.recorded_by_name}, validée par {d.confirmed_by_name}{d.confirmed_at && ` le ${formatFullDayTime(d.confirmed_at)}`}.</p>
      {canCancel && <Button variant="outline" onClick={() => setOpen(true)}>Annuler la sortie</Button>}
    </div>
  )
}
