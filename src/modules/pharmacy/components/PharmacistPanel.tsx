import { useMemo, useRef, useState } from 'react'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { useAvailability, useCloseRequest, useItemBatches, useReceivers, useRecordReturn, useReviewRequest, useServeRequest } from '../hooks/usePharmacy'
import type { RequestDetail } from '../types'
import { checkReviewLines, checkServeLines, parseWhole, type ReviewLineDraft } from './pharmacyChecks'
import { formatQty } from './pharmacyDisplay'
import { formatDate, todayIso } from '@/core/format/dates'

const CONFLICT = ' La demande a été rechargée : vérifiez-la avant de réessayer.'

function errorText(error: Error | null, own: string | null) {
  if (own) return own
  if (!error) return null
  return error.message + (error instanceof ServiceError && error.code === '40001' ? CONFLICT : '')
}

/** Examen d'une demande à examiner : quantités autorisées ligne par ligne, refus, ou modification demandée. */
function ReviewForm({ detail }: { detail: RequestDetail }) {
  const r = detail.request
  const availability = useAvailability(r.facility_id)
  const review = useReviewRequest()
  const inFlight = useRef(false)
  const [mode, setMode] = useState<'APPROVE' | 'REFUSE' | 'REQUEST_CHANGES'>('APPROVE')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const products = useMemo(() => new Map((availability.data ?? []).map((a) => [a.product_id, a])), [availability.data])
  // Disponible du produit ; null s'il n'est plus proposé (suspendu ou retiré).
  const free = (productId: string) => products.get(productId)?.quantity_available ?? null
  // La saisie vaut pour les lignes telles qu'elles étaient : si le demandeur modifie sa demande,
  // ses lignes changent d'identifiant et la proposition repart de zéro.
  const itemsKey = detail.items.map((i) => i.id).join(',')
  const [draft, setDraft] = useState<{ key: string; lines: ReviewLineDraft[] } | null>(null)
  const lines = draft?.key === itemsKey ? draft.lines : null
  const changed = draft !== null && draft.key !== itemsKey
  // Proposition de départ : tout ce qui est demandé, dans la limite du disponible.
  const shown: ReviewLineDraft[] = lines ?? detail.items.map((i) => {
    const f = free(i.product_id) ?? 0
    return {
      itemId: i.id,
      quantity: String(availability.data ? Math.min(i.quantity_requested, Math.max(f, 0)) : i.quantity_requested),
      zeroAs: availability.data && f <= 0 ? 'UNAVAILABLE' : 'REFUSED',
      note: '',
    }
  })
  const busy = review.isPending

  function patch(itemId: string, change: Partial<ReviewLineDraft>) {
    review.reset()
    setDraft({ key: itemsKey, lines: shown.map((l) => (l.itemId === itemId ? { ...l, ...change } : l)) })
  }

  function send() {
    if (inFlight.current) return
    if (mode === 'APPROVE') {
      const problem = checkReviewLines(shown, detail.items, free)
      if (problem) return setError(problem)
    } else if (!note.trim()) {
      return setError(mode === 'REFUSE' ? 'Indiquez pourquoi vous refusez (le demandeur le verra).'
        : 'Indiquez ce qu’il faut modifier (le demandeur le verra).')
    }
    setError(null)
    inFlight.current = true
    review.mutateAsync({
      id: r.id,
      decision: mode,
      expectedUpdatedAt: r.updated_at,
      note,
      items: mode === 'APPROVE'
        ? shown.map((l) => {
          const qty = parseWhole(l.quantity) ?? 0
          return { itemId: l.itemId, quantity: qty, decision: qty === 0 ? l.zeroAs : null, note: l.note }
        })
        : null,
    }).then(() => undefined, () => undefined).finally(() => { inFlight.current = false })
  }

  const message = errorText(review.error, error)
  const allShortage = shown.every((l) => parseWhole(l.quantity) === 0 && l.zeroAs === 'UNAVAILABLE')
  return (
    <section aria-labelledby="examen" className="space-y-3 rounded-sm border border-(--mod)/40 p-3">
      <h2 id="examen" className="font-semibold text-(--mod)">Examiner la demande</h2>
      <div role="radiogroup" aria-label="Décision" className="flex flex-wrap gap-4 text-sm">
        {([['APPROVE', 'Valider (en tout ou en partie)'], ['REQUEST_CHANGES', 'Demander une modification'], ['REFUSE', 'Refuser']] as const).map(([value, label]) => (
          <label key={value} className="flex items-center gap-2">
            <input type="radio" name="decision" value={value} checked={mode === value} disabled={busy}
              onChange={() => { setMode(value); setError(null); review.reset() }} /> {label}
          </label>
        ))}
      </div>
      <form noValidate aria-label="Examiner la demande" className="space-y-3" onSubmit={(e) => { e.preventDefault(); send() }}>
        {mode === 'APPROVE' && (
          availability.isPending ? <p className="text-sm text-slate-600">Chargement du disponible…</p>
            : availability.isError ? <p role="alert" className="text-sm text-red-800">{availability.error.message}</p> : (
              <div className="space-y-2">
                {detail.items.map((i) => {
                  const line = shown.find((l) => l.itemId === i.id) ?? { itemId: i.id, quantity: '', zeroAs: 'REFUSED' as const, note: '' }
                  const product = products.get(i.product_id)
                  const f = free(i.product_id)
                  const qty = parseWhole(line.quantity)
                  const partial = qty != null && qty < i.quantity_requested
                  return (
                    <fieldset key={i.id} aria-label={`Ligne ${i.line_no}`} className="grid gap-2 rounded-sm border border-slate-200 p-2 sm:grid-cols-[2fr_1fr_2fr]">
                      <div className="text-sm">
                        <strong>{i.product_name}</strong>
                        <span className="block text-xs text-slate-600">
                          Demandé : {formatQty(i.quantity_requested, i.dispensing_unit)} · {f == null
                            ? <strong className="text-red-800">produit suspendu ou retiré</strong>
                            : <>disponible : {formatQty(Math.max(f, 0), i.dispensing_unit)}</>}
                          {product?.requires_prescription && ' · sur prescription'}
                        </span>
                        {i.note && <span className="block text-xs text-slate-600">Remarque : {i.note}</span>}
                      </div>
                      <div className="space-y-1">
                        <TextField label={`Autorisé (${i.dispensing_unit})`} inputMode="numeric" value={line.quantity} disabled={busy}
                          onChange={(e) => patch(i.id, { quantity: e.target.value })} />
                        {qty === 0 && (
                          <SelectField label="Pourquoi 0 ?" value={line.zeroAs} disabled={busy}
                            options={[{ value: 'REFUSED', label: 'Refusé' }, { value: 'UNAVAILABLE', label: 'En rupture de stock' }]}
                            onChange={(e) => patch(i.id, { zeroAs: e.target.value as ReviewLineDraft['zeroAs'] })} />
                        )}
                      </div>
                      <TextField label={partial ? 'Motif (obligatoire)' : 'Motif (facultatif)'} maxLength={300} value={line.note} disabled={busy}
                        placeholder={partial ? 'ex. traitement de 7 jours, stock bas' : ''} onChange={(e) => patch(i.id, { note: e.target.value })} />
                    </fieldset>
                  )
                })}
              </div>
            )
        )}
        <TextAreaField label={mode === 'APPROVE' ? 'Note au demandeur (facultatif)' : 'Motif (transmis au demandeur)'} rows={2} maxLength={500}
          value={note} disabled={busy} onChange={(e) => { setNote(e.target.value); review.reset() }} />
        {changed && (
          <p role="status" className="text-sm text-amber-900">Le demandeur a modifié sa demande pendant l’examen : les quantités sont reproposées, vérifiez-les.</p>
        )}
        {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
        <Button type="submit" variant={mode === 'REFUSE' ? 'dark' : 'module'} disabled={busy || (mode === 'APPROVE' && !availability.data)}>
          {busy ? 'Envoi…' : mode === 'APPROVE' ? (allShortage ? 'Enregistrer la rupture' : 'Valider la demande')
            : mode === 'REFUSE' ? 'Refuser la demande' : 'Renvoyer au demandeur'}
        </Button>
        {mode === 'APPROVE' && <p className="text-xs text-slate-600">Valider réserve les quantités autorisées ; le stock ne sort qu’à la remise.</p>}
      </form>
    </section>
  )
}

/** Remise au service de tout ou partie du reste autorisé, à une personne du service. */
function ServeForm({ detail, onServed }: { detail: RequestDetail; onServed: (text: string) => void }) {
  const r = detail.request
  const receivers = useReceivers(r.facility_id, true)
  const serve = useServeRequest()
  const inFlight = useRef(false)
  const [clientId, setClientId] = useState(() => crypto.randomUUID())
  const [picked, setPicked] = useState<string | null>(null)
  // Par défaut, le demandeur s'il peut recevoir (c'est souvent lui qui vient chercher).
  const receiverId = picked ?? (receivers.data?.some((p) => p.user_id === r.requested_by) ? r.requested_by : '')
  const setReceiverId = (id: string) => setPicked(id)
  const toServe = detail.items.filter((i) => (i.quantity_authorized ?? 0) > i.quantity_served)
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(toServe.map((i) => [i.id, String((i.quantity_authorized ?? 0) - i.quantity_served)])))
  const [error, setError] = useState<string | null>(null)
  const busy = serve.isPending
  const replayed = serve.error instanceof ServiceError && /déjà été enregistrée/.test(serve.error.message)

  function edited() {
    // Après un refus de la base, une saisie modifiée repart avec un nouvel identifiant ; sauf si la
    // remise a en fait déjà été enregistrée (réponse perdue) : on garde l'identifiant, rien n'est refait.
    if (serve.error instanceof ServiceError && serve.error.code !== null && !replayed) {
      serve.reset()
      setClientId(crypto.randomUUID())
    }
  }

  function send() {
    if (inFlight.current) return
    if (replayed) return
    const lines = toServe.map((i) => ({ itemId: i.id, quantity: quantities[i.id] ?? '' }))
    const problem = checkServeLines(lines, detail.items, receiverId)
    if (problem) return setError(problem)
    setError(null)
    inFlight.current = true
    serve.mutateAsync({
      id: r.id,
      receivedBy: receiverId,
      requestId: clientId,
      items: lines.filter((l) => (parseWhole(l.quantity) ?? 0) > 0).map((l) => ({ itemId: l.itemId, quantity: parseWhole(l.quantity)! })),
    }).then((h) => {
      const who = receivers.data?.find((p) => p.user_id === receiverId)?.display_name ?? 'la personne choisie'
      onServed(`Bon de sortie ${h.handover_number} enregistré : produits remis à ${who}.`)
    }, () => undefined)
      .finally(() => { inFlight.current = false })
  }

  const message = replayed
    ? 'Cette remise a déjà été enregistrée (la réponse s’était perdue) : rechargez la page pour voir le bon de sortie, rien n’a été sorti deux fois.'
    : errorText(serve.error, error)
  return (
    <section aria-labelledby="remise" className="space-y-3 rounded-sm border border-(--mod)/40 p-3">
      <h2 id="remise" className="font-semibold text-(--mod)">Remettre au service</h2>
      <form noValidate aria-label="Remettre au service" className="space-y-3" onSubmit={(e) => { e.preventDefault(); send() }}
        onChange={edited}>
        <div className="space-y-2">
          {toServe.map((i) => {
            const left = (i.quantity_authorized ?? 0) - i.quantity_served
            return (
              <div key={i.id} className="grid items-end gap-2 sm:grid-cols-[2fr_1fr]">
                <p className="text-sm">
                  <strong>{i.product_name}</strong>
                  <span className="block text-xs text-slate-600">
                    Reste autorisé : {formatQty(left, i.dispensing_unit)}{i.quantity_served > 0 && ` (déjà remis : ${formatQty(i.quantity_served, i.dispensing_unit)})`}
                  </span>
                </p>
                <TextField label={`Remis maintenant (${i.dispensing_unit})`} aria-label={`Remis maintenant : ${i.product_name}`} inputMode="numeric" value={quantities[i.id] ?? ''}
                  disabled={busy} onChange={(e) => setQuantities((q) => ({ ...q, [i.id]: e.target.value }))} />
              </div>
            )
          })}
        </div>
        {receivers.isError ? <p role="alert" className="text-sm text-red-800">{receivers.error.message}</p>
          : receivers.data?.length === 0 ? (
            <p role="alert" className="text-sm text-red-800">Aucun soignant de cet établissement ne peut recevoir de produits : l’administrateur doit d’abord leur donner un rôle.</p>
          ) : (
          <SelectField label="Reçu par" value={receiverId} disabled={busy || receivers.isPending}
            placeholder={receivers.isPending ? 'Chargement…' : '— la personne du service présente —'}
            options={(receivers.data ?? []).map((p) => ({ value: p.user_id, label: p.roles ? `${p.display_name} (${p.roles})` : p.display_name }))}
            onChange={(e) => setReceiverId(e.target.value)} />
        )}
        <p className="text-xs text-slate-600">
          Laissez vide ou 0 un produit à ne pas remettre maintenant. Les lots sont pris du plus proche de la péremption au plus lointain. Un bon de sortie numéroté est créé.
        </p>
        {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Remettre et sortir du stock'}</Button>
      </form>
    </section>
  )
}

/** Clôture du reste d'une demande validée, avec un motif (rupture prolongée, besoin passé). */
function CloseForm({ detail, onDone }: { detail: RequestDetail; onDone: () => void }) {
  const close = useCloseRequest()
  const inFlight = useRef(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const message = errorText(close.error, error)
  return (
    <form noValidate aria-label="Clore la demande" className="max-w-xl space-y-2 rounded-sm border border-red-200 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (!reason.trim()) return setError('Indiquez pourquoi le reste ne sera pas servi.')
      setError(null)
      inFlight.current = true
      close.mutateAsync({ id: detail.request.id, reason }).then(onDone, () => undefined).finally(() => { inFlight.current = false })
    }}>
      <p className="text-sm">Le reste autorisé ne sera pas servi et sa réservation est libérée. Ce qui a déjà été remis ne change pas.</p>
      <TextField label="Motif de la clôture" value={reason} maxLength={300} disabled={close.isPending}
        placeholder="ex. rupture prolongée, patient sorti" onChange={(e) => setReason(e.target.value)} />
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={close.isPending}>{close.isPending ? 'Envoi…' : 'Clore la demande'}</Button>
        {!close.isPending && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}


/**
 * Retour de produits remis et non utilisés, rapportés par un soignant du service : le pharmacien
 * contrôle ; remis en stock dans leur lot (conservation attestée), ou refusés et mis à part pour
 * destruction (motif).
 */
function ReturnForm({ detail, onDone, onCancel }: { detail: RequestDetail; onDone: (text: string) => void; onCancel: () => void }) {
  const r = detail.request
  const served = detail.items.filter((i) => i.quantity_served > 0)
  const [itemId, setItemId] = useState(served.length === 1 ? served[0].id : '')
  const batches = useItemBatches(itemId)
  const receivers = useReceivers(r.facility_id, true)
  const record = useRecordReturn()
  const inFlight = useRef(false)
  const [clientId, setClientId] = useState(() => crypto.randomUUID())
  const [pickedBatch, setPickedBatch] = useState('')
  const [quantity, setQuantity] = useState('')
  const [returnedBy, setReturnedBy] = useState('')
  const [accept, setAccept] = useState<boolean | null>(null)
  const [storage, setStorage] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const lots = batches.data ?? []
  const batchId = lots.length === 1 ? lots[0].batch_id : pickedBatch
  const lot = lots.find((b) => b.batch_id === batchId)
  const item = served.find((i) => i.id === itemId)
  const unit = item?.dispensing_unit ?? ''
  const busy = record.isPending
  const replayed = record.error instanceof ServiceError && /déjà été enregistrée/.test(record.error.message)
  // Lot périmé : la base refuse la remise en stock ; on le dit avant l'envoi.
  const expired = lot != null && lot.expiry_date < todayIso()

  function edited() {
    if (record.error instanceof ServiceError && record.error.code !== null && !replayed) {
      record.reset()
      setClientId(crypto.randomUUID())
    }
  }

  function send() {
    if (inFlight.current || replayed) return
    const qty = parseWhole(quantity)
    if (!item) return setError('Choisissez le produit rapporté.')
    if (batches.isError) return setError(`Les lots n’ont pas pu être chargés : ${batches.error.message}`)
    if (!lot) return setError(lots.length === 0 ? 'Plus rien de ce produit au service : rien à rapporter.' : 'Choisissez le lot rapporté (voir la boîte).')
    if (qty == null || qty < 1 || qty > Number(lot.remaining)) {
      return setError(`Quantité rapportée entre 1 et ${formatQty(Number(lot.remaining), unit)} (remis, moins administré et déjà rapporté).`)
    }
    if (!returnedBy) return setError('Choisissez la personne du service qui rapporte les produits.')
    if (accept && expired) return setError('Lot périmé : il ne peut pas rentrer en stock, refusez le retour.')
    if (accept === null) return setError('Indiquez si les produits rentrent en stock ou sont refusés.')
    if (accept && !storage) return setError('Pour remettre en stock, attestez que les conditions de conservation ont été respectées.')
    if (!accept && !reason.trim()) return setError('Indiquez pourquoi le retour est refusé.')
    setError(null)
    inFlight.current = true
    record.mutateAsync({
      requestItemId: item.id, batchId: lot.batch_id, quantity: qty, returnedBy, accept, storageConfirmed: accept && storage,
      // Un motif saisi puis abandonné (passage à « Remettre en stock ») n'est pas envoyé.
      reason: accept ? '' : reason, requestId: clientId,
    }).then((rt) => onDone(`Retour ${rt.return_number} enregistré : ${formatQty(qty, unit)}, ${item.product_name}. ${accept ? 'Remis en stock.' : 'Refusé, à détruire.'}`),
      () => undefined).finally(() => { inFlight.current = false })
  }

  const message = replayed
    ? 'Ce retour a déjà été enregistré (la réponse s’était perdue) : il apparaît dans la liste des retours, rien n’a été compté deux fois.'
    : errorText(record.error, error)
  return (
    <form noValidate aria-label="Enregistrer un retour" className="space-y-3 rounded-sm border border-(--mod)/40 p-3"
      onSubmit={(e) => { e.preventDefault(); send() }} onChange={edited}>
      <h2 className="font-semibold text-(--mod)">Retour de produits non utilisés</h2>
      <div className="grid gap-2 sm:grid-cols-3">
        <SelectField label="Produit rapporté" value={itemId} disabled={busy} placeholder="— choisir —"
          options={served.map((i) => ({ value: i.id, label: i.product_name ?? '' }))}
          onChange={(e) => { setItemId(e.target.value); setPickedBatch(''); setQuantity('') }} />
        {itemId !== '' && (batches.isPending ? <p className="text-sm text-slate-600">Chargement des lots…</p>
          : batches.isError ? <p role="alert" className="text-sm text-red-800">{batches.error.message}</p>
            : lots.length > 1 ? (
              <SelectField label="Lot" value={pickedBatch} disabled={busy} placeholder="— voir la boîte —"
                options={lots.map((b) => ({ value: b.batch_id, label: `${b.batch_number} (périme le ${formatDate(b.expiry_date)}, encore au service : ${formatQty(Number(b.remaining), unit)})` }))}
                onChange={(e) => setPickedBatch(e.target.value)} />
            ) : lot ? (
              <p className="text-sm">Lot {lot.batch_number}, {expired ? 'périmé' : 'périme'} le {formatDate(lot.expiry_date)} · encore au service : {formatQty(Number(lot.remaining), unit)}</p>
            ) : <p className="text-sm text-slate-600">Plus rien de ce produit au service.</p>)}
      </div>
      {expired && lots.length > 1 && <p className="text-sm text-red-800">Ce lot est périmé depuis le {formatDate(lot.expiry_date)}.</p>}
      <div className="grid gap-2 sm:grid-cols-3">
        <TextField label={`Quantité rapportée${unit ? ` (${unit})` : ''}`} inputMode="numeric" value={quantity} disabled={busy}
          onChange={(e) => setQuantity(e.target.value)} />
      </div>
      {receivers.isError ? <p role="alert" className="text-sm text-red-800">{receivers.error.message}</p> : (
        <SelectField label="Rapporté par" value={returnedBy} disabled={busy || receivers.isPending}
          placeholder={receivers.isPending ? 'Chargement…' : '— la personne du service présente —'}
          options={(receivers.data ?? []).map((p) => ({ value: p.user_id, label: p.roles ? `${p.display_name} (${p.roles})` : p.display_name }))}
          onChange={(e) => setReturnedBy(e.target.value)} />
      )}
      <div role="radiogroup" aria-label="Décision sur le retour" className="space-y-1 text-sm">
        <p className="text-slate-600">Si le lot est bloqué ou rappelé, ou le produit suspendu, refusez le retour.</p>
        <label className="flex items-center gap-2">
          <input type="radio" name="return-decision" checked={accept === true} disabled={busy || expired} onChange={() => setAccept(true)} />
          Remettre en stock (produit intact, dans son emballage){expired && <span className="text-red-800"> : impossible, lot périmé, refusez le retour</span>}
        </label>
        {accept === true && (
          <label className="ml-6 flex items-center gap-2">
            <input type="checkbox" checked={storage} disabled={busy} onChange={(e) => setStorage(e.target.checked)} />
            J’atteste que les conditions de conservation ont été respectées
          </label>
        )}
        <label className="flex items-center gap-2">
          <input type="radio" name="return-decision" checked={accept === false} disabled={busy} onChange={() => setAccept(false)} />
          Refuser : produit à détruire, il ne rentre pas en stock
        </label>
      </div>
      {accept === false && (
        <TextField label="Motif du refus" maxLength={300} value={reason} disabled={busy}
          placeholder="ex. emballage ouvert, chaîne du froid rompue" onChange={(e) => setReason(e.target.value)} />
      )}
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy || replayed}>{busy ? 'Envoi…' : 'Enregistrer le retour'}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{replayed ? 'Fermer' : 'Annuler'}</Button>
      </div>
    </form>
  )
}

/** Actions du pharmacien sur une demande d'un autre : examiner, remettre, clore le reste, retours. */
export function PharmacistPanel({ detail }: { detail: RequestDetail }) {
  const [closing, setClosing] = useState(false)
  const [served, setServed] = useState<string | null>(null)
  const status = detail.request.status
  const done = served && <p role="status" className="rounded-sm border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-950">{served}</p>
  const [returning, setReturning] = useState(false)
  const [returnKey, setReturnKey] = useState(0)
  if (status === 'SUBMITTED') return <ReviewForm key={detail.request.id} detail={detail} />
  const serving = status === 'APPROVED' || status === 'PARTIALLY_SERVED'
  const anyServed = detail.items.some((i) => i.quantity_served > 0)
  if (!serving && !anyServed) return done || null
  return (
    <div className="space-y-3">
      {done}
      {serving && (
        <>
          {/* Clé = quantités servies : après une remise, le formulaire repart du nouveau reste. */}
          <ServeForm key={detail.items.map((i) => i.quantity_served).join('-')} detail={detail} onServed={setServed} />
          {closing ? <CloseForm detail={detail} onDone={() => setClosing(false)} />
            : <Button variant="outline" onClick={() => setClosing(true)}>Clore le reste de la demande…</Button>}
        </>
      )}
      {anyServed && (returning
        ? <ReturnForm key={returnKey} detail={detail} onCancel={() => { setReturning(false); setReturnKey((k) => k + 1) }} onDone={(text) => { setServed(text); setReturning(false); setReturnKey((k) => k + 1) }} />
        : <Button variant="outline" onClick={() => setReturning(true)}>Enregistrer un retour de produits non utilisés…</Button>)}
    </div>
  )
}
