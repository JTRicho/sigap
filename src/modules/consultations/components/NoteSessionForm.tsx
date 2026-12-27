import { useEffect, useRef, useState } from 'react'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { isDrug } from '@/modules/hospitalization/components/careDisplay'
import { optionalTime } from '@/modules/hospitalization/components/hospitalizationDisplay'
import { Notice, TextAreaField, WriteError } from '@/modules/hospitalization/components/Parts'
import { UsedProductsFields } from '@/modules/hospitalization/components/UsedProducts'
import { useRequestId } from '@/modules/hospitalization/hooks/useStayRecord'
import { useUsedProducts } from '@/modules/hospitalization/hooks/useUsedProducts'
import { PatientAllergiesLine } from '@/modules/patients/components/PatientAllergiesLine'
import { useCareServices } from '@/modules/pharmacy/hooks/usePharmacy'
import { useRecordSession, useSheetUnlinked } from '../hooks/useCareSheet'
import type { ConsultationCare } from '../types'
import { careText } from './careSheetDisplay'

interface Props {
  care: Pick<ConsultationCare, 'id' | 'care_type' | 'label' | 'dose' | 'route' | 'product_id' | 'instructions'>
  patientId: string
  patientName: string
  facilityId: string
  /** Le médecin a arrêté ce soin : seul un soin déjà fait se note encore, avec son heure. */
  stopped?: boolean
  onDone: (message: string) => void
  onClose: () => void
}

/** L'infirmier note une séance : faite (heure, dose, produit) ou non faite (motif). */
export function NoteSessionForm({ care, patientId, patientName, facilityId, stopped = false, onDone, onClose }: Props) {
  const drug = isDrug(care.care_type)
  const record = useRecordSession()
  const request = useRequestId(record)
  const inFlight = useRef(false)
  const [done, setDone] = useState(true)
  const [reason, setReason] = useState('')
  const [dose, setDose] = useState(care.dose ?? '')
  const [result, setResult] = useState('')
  const [at, setAt] = useState('')
  const [remark, setRemark] = useState('')
  const [override, setOverride] = useState('')
  // Écarts signalés par la base : ils restent affichés pendant qu'on écrit l'explication.
  const [askOverride, setAskOverride] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const unlinked = useSheetUnlinked(patientId, facilityId)
  // Dotation du service des consultations, s'il existe dans la liste des services.
  const services = useCareServices(facilityId)
  const used = useUsedProducts({
    drug, productId: care.product_id, patientId, facilityId,
    serviceId: services.data?.find((s) => /consultation/i.test(s.name))?.id ?? '', unlinked,
    onEdit: () => { request.onEdit(); setAskOverride(null) },
  })
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => { form.current?.focus() }, [])
  const busy = record.isPending

  function problem(): string | null {
    if (!done) return reason.trim() === '' ? 'Indiquez pourquoi le soin n’est pas fait.' : null
    if (drug && dose.trim() === '') return 'Indiquez la dose donnée.'
    if (care.care_type === 'MONITORING' && result.trim() === '') return 'Indiquez le résultat relevé.'
    if (stopped && at === '' && !used.linked) return 'Le médecin a arrêté ce soin : indiquez l’heure à laquelle il a été fait.'
    if (askOverride && override.trim() === '') return 'Expliquez l’écart.'
    return null
  }

  function submit() {
    if (inFlight.current) return
    const products = done ? used.collect() : null
    const issue = problem() ?? products?.problem ?? null
    setFormError(issue)
    if (issue || (products && products.problem !== null)) return
    inFlight.current = true
    record.mutateAsync({
      careId: care.id, done, requestId: request.id, note: remark,
      ...(done
        ? {
            performedAt: used.linked ? undefined : optionalTime(at), doseGiven: drug ? dose : undefined, result: drug ? undefined : result,
            source: products?.source, products: products?.products, overrideReason: askOverride ? override : undefined,
          }
        : { notDoneReason: reason }),
    })
      .then(() => onDone(`${done ? 'Noté' : 'Noté, pas fait'} pour ${patientName} : ${care.label}.`),
        (e: unknown) => {
          if (e instanceof ServiceError && e.hint === 'OVERRIDE_REASON') { setAskOverride(e.message); record.reset(); request.renew() }
        })
      .finally(() => { inFlight.current = false })
  }

  return (
    <form ref={form} tabIndex={-1} noValidate aria-label={`Noter : ${care.label}`}
      className="mt-2 w-full space-y-3 rounded-sm border border-slate-300 bg-slate-50 p-3 outline-none"
      onChange={(e) => {
        request.onEdit()
        // Une autre correction peut supprimer l'écart : la base le dira au prochain envoi.
        if ((e.target as HTMLElement).getAttribute('name') !== 'override') setAskOverride(null)
      }}
      onSubmit={(e) => { e.preventDefault(); submit() }}>
      <p className="text-sm text-slate-900"><strong>{patientName}</strong> · {careText(care)}</p>
      {care.instructions && <p className="text-sm text-slate-700">Consignes : {care.instructions}</p>}
      {drug && <p className="text-sm font-semibold text-amber-900">Demandez au patient ses allergies avant de donner ce médicament.</p>}
      {done && <PatientAllergiesLine patientId={patientId} />}
      <fieldset disabled={busy} className="space-y-3">
        {!stopped && (
          <div role="radiogroup" aria-label="Soin fait ou non" className="flex gap-4 text-sm">
            <label className="flex min-h-9 items-center gap-2"><input type="radio" name="outcome" checked={done} onChange={() => setDone(true)} /> Fait</label>
            <label className="flex min-h-9 items-center gap-2"><input type="radio" name="outcome" checked={!done} onChange={() => setDone(false)} /> Pas fait</label>
          </div>
        )}
        {!done ? (
          <TextField label="Pourquoi le soin n’est pas fait" maxLength={500} value={reason}
            placeholder="ex. patient non venu, refus, produit manquant" onChange={(e) => setReason(e.target.value)} />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {drug
                ? <TextField label="Dose donnée" maxLength={100} value={dose} onChange={(e) => setDose(e.target.value)} />
                : (
                    <TextField label={care.care_type === 'MONITORING' ? 'Résultat relevé' : 'Résultat (facultatif)'} maxLength={300} value={result}
                      placeholder={care.care_type === 'DRESSING' ? 'ex. plaie propre, sans écoulement' : ''} onChange={(e) => setResult(e.target.value)} />
                  )}
              {!used.linked && (
                <TextField label={stopped ? 'Heure réelle du soin' : 'Heure du soin (vide = maintenant)'} type="datetime-local" value={at}
                  onChange={(e) => setAt(e.target.value)} />
              )}
            </div>
            <UsedProductsFields used={used} disabled={busy} />
          </>
        )}
        <TextField label="Remarque (facultatif)" maxLength={1000} value={remark} onChange={(e) => setRemark(e.target.value)} />
        {/* Un écart n'interdit rien : ce qui a été fait doit se noter, avec une explication. */}
        {askOverride && done && (
          <>
            <Notice tone="error"><p>{askOverride}</p></Notice>
            <TextAreaField label="Explication de l’écart (le médecin la verra)" name="override" rows={2} maxLength={500} autoFocus
              value={override} onChange={(e) => setOverride(e.target.value)} />
          </>
        )}
      </fieldset>
      <WriteError message={formError} error={record.error} onResume={() => { record.reset(); request.renew() }} />
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy || (done && used.loading)}>{done ? 'Enregistrer : soin fait' : 'Enregistrer : pas fait'}</Button>
        <Button variant="outline" disabled={busy} onClick={onClose}>Fermer</Button>
      </div>
    </form>
  )
}
