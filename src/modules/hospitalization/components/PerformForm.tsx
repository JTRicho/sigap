import { useEffect, useRef, useState } from 'react'
import { ServiceError } from '@/core/data/serviceError'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { PatientAllergiesLine } from '@/modules/patients/components/PatientAllergiesLine'
import { usePerformCare, useUnlinked } from '../hooks/useCare'
import { useRequestId } from '../hooks/useStayRecord'
import { useUsedProducts } from '../hooks/useUsedProducts'
import type { CarePlanRow } from '../types'
import { asNeededState, asNeededText, isDrug, isStopped, needsTime } from './careDisplay'
import { isNoAllergy, optionalTime, rowName, rowSexAge } from './hospitalizationDisplay'
import { Notice, TextAreaField, WriteError } from './Parts'
import { UsedProductsFields } from './UsedProducts'

interface Props {
  row: CarePlanRow
  facilityId: string
  /** Service du patient : sa dotation peut être utilisée. */
  serviceId: string
  gone: boolean
  onClose: (saved: boolean) => void
}

/** L'infirmier note un soin fait, ou non fait avec un motif. */
export function PerformForm({ row, facilityId, serviceId, gone, onClose }: Props) {
  const drug = isDrug(row.care_type)
  const perform = usePerformCare()
  const request = useRequestId(perform)
  const inFlight = useRef(false)
  const [chosenDone, setDone] = useState(true)
  const [at, setAt] = useState('')
  const [reason, setReason] = useState('')
  const [dose, setDose] = useState(row.dose ?? '')
  const [result, setResult] = useState('')
  const unlinked = useUnlinked(row.admission_id)
  const used = useUsedProducts({
    drug, productId: row.product_id, patientId: row.patient_id, facilityId, serviceId, unlinked,
    onEdit: () => { request.onEdit(); setAskOverride(null) },
  })
  const { linked, loading } = used
  const [note, setNote] = useState('')
  const [override, setOverride] = useState('')
  // Écarts signalés par la base : ils restent affichés pendant qu'on écrit l'explication.
  const [askOverride, setAskOverride] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => { form.current?.focus() }, [])
  const busy = perform.isPending
  const stopped = isStopped(row)
  // La base refuse « pas fait » pour une heure qui n'est plus prévue.
  const askOutcome = row.schedule_type !== 'AS_NEEDED' && !row.performance_id && !row.is_closed
  const done = chosenDone || !askOutcome
  const need = row.schedule_type === 'AS_NEEDED' && !stopped ? asNeededState(row) : null
  const late = needsTime(row)
  const allergic = row.allergies !== null && !isNoAllergy(row.allergies)

  function submit() {
    if (inFlight.current) return
    const chosen = done ? used.collect() : null
    if (done) {
      if (drug && dose.trim() === '') return setFormError('Indiquez la dose donnée.')
      if (row.care_type === 'MONITORING' && result.trim() === '') return setFormError('Indiquez le résultat relevé.')
      if (late && at === '' && !linked) return setFormError('Indiquez l’heure à laquelle le soin a été fait.')
      if (chosen?.problem) return setFormError(chosen.problem)
      if (askOverride && override.trim() === '') return setFormError('Expliquez l’écart avec la prescription.')
    } else if (reason.trim() === '') return setFormError('Indiquez pourquoi le soin n’est pas fait.')
    setFormError(null)
    inFlight.current = true
    perform.mutateAsync({
      orderId: row.care_order_id, outcome: done ? 'DONE' : 'NOT_DONE', plannedAt: row.planned_at ?? undefined,
      performedAt: linked && done ? undefined : optionalTime(at), note, requestId: request.id,
      ...(done
        ? { doseGiven: drug ? dose : undefined, result, ...(chosen && chosen.problem === null && { source: chosen.source, products: chosen.products }), overrideReason: askOverride ? override : undefined }
        : { notDoneReason: reason }),
    }).then(() => onClose(true), (e: unknown) => {
      if (e instanceof ServiceError && e.hint === 'OVERRIDE_REASON') { setAskOverride(e.message); perform.reset(); request.renew() }
    }).finally(() => { inFlight.current = false })
  }

  return (
    <form ref={form} tabIndex={-1} noValidate aria-label={`Noter : ${row.label}`} className="mt-2 space-y-3 rounded-sm border border-slate-300 bg-slate-50 p-3"
      onChange={(e) => {
        request.onEdit()
        // Une autre correction peut supprimer l'écart : la base le dira au prochain envoi.
        if ((e.target as HTMLElement).getAttribute('name') !== 'override') setAskOverride(null)
      }} onSubmit={(e) => { e.preventDefault(); submit() }}>
      {stopped && <Notice tone="error"><strong>ARRÊTÉ : ne pas donner.</strong> Notez seulement un soin déjà donné.</Notice>}
      {gone && !busy && (
        <Notice tone="error">Cette ligne a changé pendant votre saisie (un collègue l’a peut-être notée). Vérifiez le plan avant de donner ou d’enregistrer.</Notice>
      )}
      <p className="text-sm text-slate-900">
        <span className="block">
          <strong>{rowName(row)}</strong> · {rowSexAge(row)} · {row.patient_number}{row.bed_code && ` · lit ${row.bed_code}`}
        </span>
        {row.label}{row.dose && `, ${row.dose}`}{row.route && `, ${row.route}`}
        {row.schedule_type === 'AS_NEEDED' && <span className="block">{asNeededText(row)}</span>}
        {need && <span className={`block font-semibold ${need.ok ? 'text-emerald-900' : 'text-red-800'}`}>{need.text}</span>}
        {row.last_done_at && <span className="block font-semibold">Dernière fois : {formatDayTime(row.last_done_at)}</span>}
      </p>
      <PatientAllergiesLine patientId={row.patient_id} document={row.admission_number} />
      {allergic
        ? <Notice tone="error"><strong>Allergie : {row.allergies}</strong></Notice>
        : row.allergies === null && <p className="text-sm font-semibold text-amber-900">Allergies pas encore demandées : posez la question avant le soin.</p>}
      {askOutcome && (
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
          <UsedProductsFields used={used} disabled={busy} />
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
      <WriteError message={formError} error={perform.error} onResume={() => { perform.reset(); onClose(false) }} />
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy || loading}>{done ? 'Enregistrer : soin fait' : 'Enregistrer : pas fait'}</Button>
        <Button variant="outline" disabled={busy} onClick={() => onClose(false)}>Fermer</Button>
      </div>
    </form>
  )
}
