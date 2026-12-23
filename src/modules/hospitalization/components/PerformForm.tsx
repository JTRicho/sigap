import { useRef, useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { parseWhole } from '@/modules/pharmacy/components/pharmacyChecks'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { useItemBatches, usePatientItems, useServiceItems } from '@/modules/pharmacy/hooks/usePharmacy'
import { usePerformCare, useUnlinked } from '../hooks/useCare'
import { useRequestId } from '../hooks/useStayRecord'
import type { UsedProduct } from '../services/careService'
import type { CarePlanRow, ProductSource } from '../types'
import { asNeededText, isDrug, needsTime, SOURCE_LABELS } from './careDisplay'
import { isNoAllergy, optionalTime } from './hospitalizationDisplay'
import { Notice, TextAreaField, WriteError } from './Parts'

/** Une ligne « produit utilisé » : `choice` = « item:… », « link:… » ou une provenance. */
interface Line {
  key: number
  choice: string
  quantity: string
  batchId: string
}

/** Lot de la boîte : demandé seulement si le produit a été remis en plusieurs lots. */
function BatchField({ itemId, value, disabled, onChange }: { itemId: string; value: string; disabled: boolean; onChange: (v: string) => void }) {
  const batches = useItemBatches(itemId)
  if (batches.isError) return <p role="alert" className="text-sm text-red-800">{batches.error.message}</p>
  if (!batches.data || batches.data.length < 2) return null
  return (
    <SelectField label="Lot utilisé" value={value} disabled={disabled} placeholder="— voir le numéro sur la boîte —"
      options={batches.data.map((b) => ({ value: b.batch_id, label: `${b.batch_number} (périme le ${formatDate(b.expiry_date)}, reste ${b.remaining})` }))}
      onChange={(e) => onChange(e.target.value)} />
  )
}

interface Props {
  row: CarePlanRow
  facilityId: string
  /** Service du patient : sa dotation peut être utilisée. */
  serviceId: string
  onDone: () => void
}

/** L'infirmier note un soin fait, ou non fait avec un motif. */
export function PerformForm({ row, facilityId, serviceId, onDone }: Props) {
  const drug = isDrug(row.care_type)
  const canDeduct = useCan('pharmacy.administer')
  const patientItems = usePatientItems(row.patient_id, facilityId, drug && canDeduct)
  const wardItems = useServiceItems(drug && canDeduct ? serviceId : '')
  const unlinked = useUnlinked(row.admission_id, drug)
  const perform = usePerformCare()
  const request = useRequestId(perform)
  const inFlight = useRef(false)
  const nextKey = useRef(1)
  const [done, setDone] = useState(true)
  const [at, setAt] = useState('')
  const [reason, setReason] = useState('')
  const [dose, setDose] = useState(row.dose ?? '')
  const [result, setResult] = useState('')
  const [lines, setLines] = useState<Line[]>([{ key: 0, choice: '', quantity: '1', batchId: '' }])
  const [note, setNote] = useState('')
  const [override, setOverride] = useState('')
  // Écarts signalés par la base : ils restent affichés pendant qu'on écrit l'explication.
  const [askOverride, setAskOverride] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const busy = perform.isPending
  const linked = lines.some((l) => l.choice.startsWith('link:'))
  const late = needsTime(row)
  const allergic = row.allergies !== null && !isNoAllergy(row.allergies)

  // Le produit prescrit d'abord ; son nom suffit à le reconnaître.
  const mine = <T extends { product_id: string }>(list: T[] | undefined) =>
    [...(list ?? [])].sort((a, b) => Number(b.product_id === row.product_id) - Number(a.product_id === row.product_id))
  const star = (id: string) => (id === row.product_id ? 'Produit prescrit — ' : '')
  const options = [
    ...mine(unlinked.data).map((u) => ({
      value: `link:${u.administration_id}`,
      label: `${star(u.product_id)}Déjà noté dans la pharmacie : ${u.product_name} × ${u.quantity}, le ${formatDayTime(u.administered_at)}`,
    })),
    ...mine(patientItems.data).map((i) => ({
      value: `item:${i.request_item_id}`, label: `${star(i.product_id)}Remis pour ce patient : ${i.product_name} (reste ${formatQty(Number(i.remaining), i.dispensing_unit)})`,
    })),
    ...mine(wardItems.data).map((i) => ({
      value: `item:${i.request_item_id}`, label: `${star(i.product_id)}Stock du service : ${i.product_name} (reste ${formatQty(Number(i.remaining), i.dispensing_unit)})`,
    })),
    ...(Object.keys(SOURCE_LABELS) as (keyof typeof SOURCE_LABELS)[]).map((s) => ({ value: s as string, label: SOURCE_LABELS[s] })),
  ]
  const listError = patientItems.error ?? wardItems.error ?? unlinked.error
  const loading = drug && canDeduct && (patientItems.isPending || wardItems.isPending || unlinked.isPending)

  const patch = (key: number, change: Partial<Line>) => {
    request.onEdit()
    setAskOverride(null)
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)))
  }

  function submit() {
    if (inFlight.current) return
    const products: UsedProduct[] = []
    let source: ProductSource | undefined
    if (done) {
      if (drug && dose.trim() === '') return setFormError('Indiquez la dose donnée.')
      if (row.care_type === 'MONITORING' && result.trim() === '') return setFormError('Indiquez le résultat relevé.')
      if (late && at === '' && !linked) return setFormError('Indiquez l’heure à laquelle le soin a été fait.')
      if (drug) {
        for (const l of lines) {
          if (l.choice === '') return setFormError('Indiquez d’où vient le médicament.')
          if (l.choice.startsWith('link:')) products.push({ administration_id: l.choice.slice(5) })
          else if (l.choice.startsWith('item:')) {
            const quantity = parseWhole(l.quantity)
            if (!quantity) return setFormError('Quantité utilisée : au moins 1.')
            products.push({ item_id: l.choice.slice(5), quantity, ...(l.batchId && { batch_id: l.batchId }) })
          } else source = l.choice as ProductSource
        }
        if (source && lines.length > 1) return setFormError('Une provenance sans déduction de stock se note seule. Écrivez le reste en remarque.')
      }
      if (askOverride && override.trim() === '') return setFormError('Expliquez l’écart avec la prescription.')
    } else if (reason.trim() === '') return setFormError('Indiquez pourquoi le soin n’est pas fait.')
    setFormError(null)
    inFlight.current = true
    perform.mutateAsync({
      orderId: row.care_order_id, outcome: done ? 'DONE' : 'NOT_DONE', plannedAt: row.planned_at ?? undefined,
      performedAt: linked && done ? undefined : optionalTime(at), note, requestId: request.id,
      ...(done
        ? { doseGiven: drug ? dose : undefined, result, source, products, overrideReason: askOverride ? override : undefined }
        : { notDoneReason: reason }),
    }).then(onDone, (e: unknown) => {
      if (e instanceof ServiceError && e.hint === 'OVERRIDE_REASON') { setAskOverride(e.message); perform.reset(); request.renew() }
    }).finally(() => { inFlight.current = false })
  }

  return (
    <form noValidate aria-label={`Noter : ${row.label}`} className="mt-2 space-y-3 rounded-sm border border-slate-300 bg-slate-50 p-3"
      onChange={(e) => {
        request.onEdit()
        // Une autre correction peut supprimer l'écart : la base le dira au prochain envoi.
        if ((e.target as HTMLElement).getAttribute('name') !== 'override') setAskOverride(null)
      }} onSubmit={(e) => { e.preventDefault(); submit() }}>
      <p className="text-sm text-slate-900">
        <strong>{row.patient_last_name} {row.patient_first_name}</strong> : {row.label}{row.dose && `, ${row.dose}`}{row.route && `, ${row.route}`}
        {row.schedule_type === 'AS_NEEDED' && <span className="block">{asNeededText(row)}</span>}
        {row.last_done_at && <span className="block font-semibold">Dernière fois : {formatDayTime(row.last_done_at)}</span>}
      </p>
      {drug && (allergic
        ? <Notice tone="error"><strong>Allergie : {row.allergies}</strong></Notice>
        : row.allergies === null && <p className="text-sm font-semibold text-amber-900">Allergies pas encore demandées : posez la question avant de donner.</p>)}
      {row.schedule_type !== 'AS_NEEDED' && !row.performance_id && (
        <fieldset className="flex gap-4 text-sm" disabled={busy}>
          <legend className="sr-only">Soin fait ou non</legend>
          <label className="flex min-h-9 items-center gap-2"><input type="radio" name="outcome" checked={done} onChange={() => setDone(true)} /> Fait</label>
          <label className="flex min-h-9 items-center gap-2"><input type="radio" name="outcome" checked={!done} onChange={() => setDone(false)} /> Pas fait</label>
        </fieldset>
      )}
      {!done ? (
        <TextField label="Pourquoi le soin n’est pas fait" maxLength={500} disabled={busy} value={reason}
          placeholder="ex. refus du patient, produit manquant, patient au bloc" onChange={(e) => setReason(e.target.value)} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {drug && <TextField label="Dose donnée" maxLength={100} disabled={busy} value={dose} onChange={(e) => setDose(e.target.value)} />}
            {!drug && (
              <TextField label={row.care_type === 'MONITORING' ? 'Résultat relevé' : 'Résultat (facultatif)'} maxLength={300} disabled={busy} value={result}
                placeholder={row.care_type === 'MONITORING' ? 'ex. 38,2 °C ; tension 12/7' : ''} onChange={(e) => setResult(e.target.value)} />
            )}
            {!linked && (
              <TextField label={late ? 'Heure réelle du soin' : 'Heure du soin (vide = maintenant)'} type="datetime-local" disabled={busy}
                value={at} onChange={(e) => setAt(e.target.value)} />
            )}
          </div>
          {drug && (
            <div className="space-y-2">
              {listError && <Notice tone="error">Produits remis illisibles : {listError.message}</Notice>}
              {lines.map((l, i) => (
                <div key={l.key} className="grid items-end gap-2 sm:grid-cols-[1fr_7rem]">
                  <SelectField label={i === 0 ? 'Produit utilisé' : `Autre produit utilisé (${i + 1})`} value={l.choice} disabled={busy || loading}
                    placeholder={loading ? 'Chargement…' : '— choisir —'} options={options} onChange={(e) => patch(l.key, { choice: e.target.value, batchId: '' })} />
                  {l.choice.startsWith('item:') && (
                    <TextField label="Quantité" inputMode="numeric" disabled={busy} value={l.quantity} onChange={(e) => patch(l.key, { quantity: e.target.value })} />
                  )}
                  {l.choice.startsWith('item:') && (
                    <BatchField itemId={l.choice.slice(5)} value={l.batchId} disabled={busy} onChange={(batchId) => patch(l.key, { batchId })} />
                  )}
                  {i > 0 && (
                    <button type="button" className="justify-self-start text-sm underline" disabled={busy}
                      onClick={() => { request.onEdit(); setLines((all) => all.filter((x) => x.key !== l.key)) }}>
                      Retirer ce produit
                    </button>
                  )}
                </div>
              ))}
              {lines.length < 10 && /^(item|link):/.test(lines[lines.length - 1].choice) && (
                <button type="button" className="text-sm underline" disabled={busy}
                  onClick={() => { request.onEdit(); setLines((all) => [...all, { key: nextKey.current++, choice: '', quantity: '1', batchId: '' }]) }}>
                  Ajouter un produit (solvant, 2e boîte…)
                </button>
              )}
            </div>
          )}
        </>
      )}
      <TextField label="Remarque (facultatif)" maxLength={1000} disabled={busy} value={note} onChange={(e) => setNote(e.target.value)} />
      {/* Un écart n'interdit rien : ce qui a été donné doit se noter, avec une explication. */}
      {askOverride && done && (
        <Notice tone="error"><p>{askOverride}</p></Notice>
      )}
      {askOverride && done && (
        <TextAreaField label="Explication de l’écart (le médecin la verra)" name="override" rows={2} maxLength={500} autoFocus disabled={busy}
          value={override} onChange={(e) => setOverride(e.target.value)} />
      )}
      <WriteError message={formError} error={perform.error} onResume={() => { perform.reset(); onDone() }} />
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy || loading}>{done ? 'Enregistrer : soin fait' : 'Enregistrer : pas fait'}</Button>
        <Button variant="outline" disabled={busy} onClick={onDone}>Fermer</Button>
      </div>
    </form>
  )
}
