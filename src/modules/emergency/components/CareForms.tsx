import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { careProblem, isDrug, NO_CARE, type CareWhat } from '@/modules/hospitalization/components/careDisplay'
import { CareFields } from '@/modules/hospitalization/components/CareFields'
import { isNoAllergy, optionalTime } from '@/modules/hospitalization/components/hospitalizationDisplay'
import { Notice, Section, TextAreaField, WriteError } from '@/modules/hospitalization/components/Parts'
import { UsedProductsFields } from '@/modules/hospitalization/components/UsedProducts'
import { useRequestId } from '@/modules/hospitalization/hooks/useStayRecord'
import { useUsedProducts } from '@/modules/hospitalization/hooks/useUsedProducts'
import type { CareType } from '@/modules/hospitalization/types'
import { useCareServices } from '@/modules/pharmacy/hooks/usePharmacy'
import { useEmergencyDoctors, useNoteCare, useOrderCare, useVisitUnlinked } from '../hooks/useRecord'
import type { Care, Visit, VisitRecord } from '../types'
import { visitName } from './emergencyDisplay'
import { careText } from './recordDisplay'

/** Allergies, rappelées au moment de prescrire et de donner. */
function AllergyReminder({ visit }: { visit: Pick<Visit, 'allergies'> }) {
  if (visit.allergies === null) return <p className="text-sm font-semibold text-amber-900">Allergies pas encore demandées : posez la question si c’est possible.</p>
  return isNoAllergy(visit.allergies) ? null : <Notice tone="error"><strong>Allergie : {visit.allergies}</strong></Notice>
}

const toOrder = (w: CareWhat) => {
  const drug = w.type !== '' && isDrug(w.type)
  return {
    type: w.type || 'OTHER' as const, label: w.label,
    productId: drug && w.productId ? w.productId : undefined, dose: drug ? w.dose : undefined, route: drug ? w.route : undefined,
  }
}

interface Props {
  record: VisitRecord
  onDone: (message: string) => void
  onClose: () => void
}

/** Après un décès, la base n'accepte plus que ces soins. */
const AFTER_DEATH: CareType[] = ['HYGIENE', 'OTHER']

/** Le médecin prescrit un soin à faire une fois. */
export function OrderForm({ record, waiting, onDone, onClose }: Props & {
  /** Soins déjà prescrits et pas encore faits, rappelés pour éviter un doublon. */
  waiting: Care[]
}) {
  const { visit } = record
  const order = useOrderCare()
  const request = useRequestId(order)
  const [what, setWhat] = useState(NO_CARE)
  const [instructions, setInstructions] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const busy = order.isPending
  const duplicate = order.error instanceof ServiceError && order.error.hint === 'CONFIRM_DUPLICATE'

  function send(confirmDuplicate: boolean) {
    if (inFlight.current) return
    const issue = careProblem(what)
    setFormError(issue)
    if (issue) return
    inFlight.current = true
    order.mutateAsync({ ...toOrder(what), visitId: visit.id, instructions, requestId: request.id, confirmDuplicate })
      .then(() => onDone(`Prescrit : ${what.label.trim()}. L’infirmier le voit dans les soins à faire.`), () => undefined)
      .finally(() => { inFlight.current = false })
  }
  return (
    <Section title="Prescrire un soin" focusOnOpen>
      <AllergyReminder visit={visit} />
      {waiting.length > 0 && <p className="text-sm text-slate-700">Déjà prescrits : {waiting.map(careText).join(' ; ')}.</p>}
      <form noValidate aria-label="Prescription" className="space-y-4" onSubmit={(e) => { e.preventDefault(); send(false) }}>
        <fieldset disabled={busy} className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <CareFields what={what} facilityId={visit.facility_id} doseLabel="Dose" types={record.patient.status === 'DECEASED' ? AFTER_DEATH : undefined} onChange={(next) => { request.onEdit(); setWhat(next) }} />
          </div>
          <TextAreaField label="Consignes pour l’infirmier (facultatif)" rows={2} maxLength={1000} value={instructions}
            onChange={(e) => { request.onEdit(); setInstructions(e.target.value) }} />
        </fieldset>
        <p className="text-xs text-slate-600">Un soin se prescrit pour une seule fois. Pour le refaire, prescrivez-le de nouveau.</p>
        <WriteError message={formError} error={order.error} onResume={() => order.reset()} />
        <div className="flex flex-wrap gap-2">
          {duplicate && !formError
            ? <Button variant="dark" disabled={busy} onClick={() => send(true)}>J’ai vérifié : prescrire quand même</Button>
            : <Button type="submit" variant="module" disabled={busy}>Prescrire</Button>}
          <Button variant="outline" disabled={busy} onClick={onClose}>Fermer</Button>
        </div>
      </form>
    </Section>
  )
}

/** Ce qui est commun à un soin prescrit et à un ordre oral : heure, résultat, produits, remarque, écart. */
function NoteForm({ record, care, what, title, children, before, onDone, onClose }: Props & {
  /** Soin prescrit ; absent pour un ordre oral. */
  care?: Care
  what: CareWhat
  title: string
  children?: ReactNode
  /** Contrôle propre à l'ordre oral ; rend le médecin nommé, ou ce qui manque. */
  before?: () => { problem: string } | { problem: null; doctorId: string }
}) {
  const { visit, patient } = record
  const drug = what.type !== '' && isDrug(what.type)
  const note = useNoteCare()
  const request = useRequestId(note)
  const inFlight = useRef(false)
  const [done, setDone] = useState(true)
  const [reason, setReason] = useState('')
  const [dose, setDose] = useState(care?.dose ?? '')
  const [result, setResult] = useState('')
  const [at, setAt] = useState('')
  const [remark, setRemark] = useState('')
  const [override, setOverride] = useState('')
  // Écarts signalés par la base : ils restent affichés pendant qu'on écrit l'explication.
  const [askOverride, setAskOverride] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const unlinked = useVisitUnlinked(visit.id)
  // Dotation du service des urgences, s'il existe dans la liste des services.
  const services = useCareServices(visit.facility_id)
  const used = useUsedProducts({
    drug, productId: what.productId || null, patientId: patient.id, facilityId: visit.facility_id,
    serviceId: services.data?.find((s) => /urgence/i.test(s.name))?.id ?? '', unlinked,
    onEdit: () => { request.onEdit(); setAskOverride(null) },
  })
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => { form.current?.focus() }, [])
  const busy = note.isPending
  const gone = visit.status === 'CLOSED'

  function problem(): string | null {
    if (!done) return reason.trim() === '' ? 'Indiquez pourquoi le soin n’est pas fait.' : null
    if (care && drug && dose.trim() === '') return 'Indiquez la dose donnée.'
    if (what.type === 'MONITORING' && result.trim() === '') return 'Indiquez le résultat relevé.'
    if (gone && at === '' && !used.linked) return 'Le patient est parti : indiquez l’heure à laquelle le soin a été fait.'
    if (askOverride && override.trim() === '') return 'Expliquez l’écart.'
    return null
  }

  function submit() {
    if (inFlight.current) return
    const first = before?.()
    const products = done ? used.collect() : null
    const issue = first?.problem ?? problem() ?? products?.problem ?? null
    setFormError(issue)
    if (issue || (first && first.problem !== null) || (products && products.problem !== null)) return
    const common = {
      performedAt: done && !used.linked ? optionalTime(at) : undefined, result: done && !drug ? result : undefined,
      source: products?.source, products: products?.products, note: remark, requestId: request.id,
      overrideReason: done && askOverride ? override : undefined,
    }
    inFlight.current = true
    note.mutateAsync(care
      ? { kind: 'ordered', ...common, careId: care.id, done, doseGiven: done && drug ? dose : undefined, notDoneReason: done ? undefined : reason }
      : { kind: 'verbal', ...common, ...toOrder(what), visitId: visit.id, doctorId: first?.doctorId ?? '' })
      .then(() => onDone(!done ? `Noté, pas fait : ${what.label.trim()}.` : `Noté : ${what.label.trim()}.${care ? '' : ' Le médecin nommé doit confirmer son ordre.'}`),
        (e: unknown) => {
          if (e instanceof ServiceError && e.hint === 'OVERRIDE_REASON') { setAskOverride(e.message); note.reset(); request.renew() }
        })
      .finally(() => { inFlight.current = false })
  }

  return (
    <form ref={form} tabIndex={-1} noValidate aria-label={title} className="mt-2 space-y-3 rounded-sm border border-slate-300 bg-slate-50 p-3"
      onChange={(e) => {
        request.onEdit()
        // Une autre correction peut supprimer l'écart : la base le dira au prochain envoi.
        if ((e.target as HTMLElement).getAttribute('name') !== 'override') setAskOverride(null)
      }} onSubmit={(e) => { e.preventDefault(); submit() }}>
      <p className="text-sm text-slate-900"><strong>{visitName(patient)}</strong>{care && <> · {careText(care)}</>}</p>
      {care && care.status !== 'ORDERED' && !busy && (
        <Notice tone="error">
          {care.status === 'CANCELLED'
            ? 'Ce soin a changé pendant votre saisie : le médecin a annulé la prescription. Si vous l’avez déjà fait, notez-le avec « Noter un ordre oral » en haut des soins ; votre saisie reste ici pour la recopier.'
            : 'Ce soin a changé pendant votre saisie : un collègue l’a peut-être noté. Vérifiez avant de donner ou d’enregistrer.'}
        </Notice>
      )}
      <AllergyReminder visit={visit} />
      <fieldset disabled={busy} className="space-y-3">
        {children}
        {care && (
          <div role="radiogroup" aria-label="Soin fait ou non" className="flex gap-4 text-sm">
            <label className="flex min-h-9 items-center gap-2"><input type="radio" name="outcome" checked={done} onChange={() => setDone(true)} /> Fait</label>
            <label className="flex min-h-9 items-center gap-2"><input type="radio" name="outcome" checked={!done} onChange={() => setDone(false)} /> Pas fait</label>
          </div>
        )}
        {!done ? (
          <TextField label="Pourquoi le soin n’est pas fait" maxLength={500} value={reason}
            placeholder="ex. refus du patient, produit manquant" onChange={(e) => setReason(e.target.value)} />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {care && drug && <TextField label="Dose donnée" maxLength={100} value={dose} onChange={(e) => setDose(e.target.value)} />}
              {!drug && (
                <TextField label={what.type === 'MONITORING' ? 'Résultat relevé' : 'Résultat (facultatif)'} maxLength={300} value={result}
                  placeholder={what.type === 'MONITORING' ? 'ex. 38,2 °C ; tension 12/7' : ''} onChange={(e) => setResult(e.target.value)} />
              )}
              {!used.linked && (
                <TextField label={gone ? 'Heure réelle du soin' : 'Heure du soin (vide = maintenant)'} type="datetime-local" value={at}
                  onChange={(e) => setAt(e.target.value)} />
              )}
            </div>
            <UsedProductsFields used={used} disabled={busy} />
          </>
        )}
        <TextField label="Remarque (facultatif)" maxLength={1000} value={remark} onChange={(e) => setRemark(e.target.value)} />
        {/* Un écart n'interdit rien : ce qui a été donné doit se noter, avec une explication. */}
        {askOverride && done && (
          <>
            <Notice tone="error"><p>{askOverride}</p></Notice>
            <TextAreaField label="Explication de l’écart (le médecin la verra)" name="override" rows={2} maxLength={500} autoFocus
              value={override} onChange={(e) => setOverride(e.target.value)} />
          </>
        )}
      </fieldset>
      <WriteError message={formError} error={note.error} onResume={() => { note.reset(); request.renew() }} />
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy || used.loading}>{done ? 'Enregistrer : soin fait' : 'Enregistrer : pas fait'}</Button>
        <Button variant="outline" disabled={busy} onClick={onClose}>Fermer</Button>
      </div>
    </form>
  )
}

/** L'infirmier note un soin prescrit. */
export function NoteOrderedForm({ care, ...props }: Props & { care: Care }) {
  const what: CareWhat = { type: care.care_type, productId: care.product_id ?? '', label: care.label, dose: care.dose ?? '', route: care.route ?? '' }
  return <NoteForm {...props} care={care} what={what} title={`Noter : ${care.label}`} />
}

/** Soin déjà fait sur l'ordre oral d'un médecin, qui le confirme ensuite. */
export function VerbalForm(props: Props) {
  const { user } = useAuth()
  const doctors = useEmergencyDoctors(props.record.visit.facility_id)
  const [doctorId, setDoctorId] = useState('')
  const [what, setWhat] = useState(NO_CARE)
  const others = (doctors.data ?? []).filter((d) => d.id !== user?.userId)
  return (
    <Section title="Noter un soin fait sur ordre oral" focusOnOpen>
      <p className="text-sm text-slate-700">Pour une urgence : le soin est déjà fait, le médecin l’a demandé de vive voix. Il confirmera ensuite dans le logiciel.</p>
      {doctors.isError && <Notice tone="error">{doctors.error.message}</Notice>}
      <NoteForm {...props} what={what} title="Ordre oral" before={() => {
        const problem = doctorId === '' ? 'Choisissez le médecin qui a donné l’ordre.' : careProblem(what)
        return problem !== null ? { problem } : { problem: null, doctorId }
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField className="sm:col-span-2" label="Médecin qui a donné l’ordre" value={doctorId} placeholder={doctors.isPending ? 'Chargement…' : '— choisir —'}
            options={others.map((d) => ({ value: d.id, label: d.name }))} onChange={(e) => setDoctorId(e.target.value)} />
          <CareFields what={what} facilityId={props.record.visit.facility_id} doseLabel="Dose donnée" careLabel="Soin fait" onChange={setWhat} />
        </div>
      </NoteForm>
    </Section>
  )
}
