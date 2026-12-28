import { useId } from 'react'
import { formatDate, formatFullDayTime, formatTimestampDate, todayIso } from '@/core/format/dates'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { addDays } from '@/modules/appointments/components/appointmentDisplay'
import type { DocumentDraft, DocumentSources } from '../types'
import { LONG_REST_DAYS, canHaveDiagnosis, examOptions, mustSayPresent, needsExam, restUntil, signedConsultations } from './documentDraft'

const NOTE = 'text-sm text-slate-700'
const WARNING = 'rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900'
const LIMITS_NOTE = 'Ce que la personne doit éviter, sans nommer sa maladie : la feuille peut être lue par l’employeur ou le club.'
const REPORT_NOTE = 'Tout ce que vous avez signé s’imprime, avenants compris. Relisez bien avant de le remettre au patient.'

interface Props {
  draft: DocumentDraft
  sources: DocumentSources
  deceased: boolean
  set: (change: Partial<DocumentDraft>) => void
}

function TextArea({ label, note, value, max, onChange }: { label: string; note?: string; value: string; max: number; onChange: (value: string) => void }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-(--mod)">{label}</label>
      <textarea id={id} rows={max > 2000 ? 7 : 4} maxLength={max} value={value} onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-sm border border-slate-300 px-3 py-2 text-slate-900 outline-none focus:border-(--mod) focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)]" />
      {note && <p className={NOTE}>{note}</p>}
    </div>
  )
}

function YesNo({ name, value, onChange }: { name: string; value: string; onChange: (value: 'oui' | 'non') => void }) {
  return (
    <div className="mt-1 flex gap-4">
      {(['non', 'oui'] as const).map((v) => (
        <label key={v} className="inline-flex items-center gap-1.5 py-1">
          <input type="radio" name={name} className="size-4 accent-(--mod)" checked={value === v} onChange={() => onChange(v)} />
          {v === 'oui' ? 'Oui' : 'Non'}
        </label>
      ))}
    </div>
  )
}

/** Champs du document choisi. Les dates du dossier se lisent, elles ne se tapent pas. */
export function DocumentForm({ draft, sources, deceased, set }: Props) {
  const today = todayIso()
  const until = restUntil(draft)
  const admissions = sources.admissions ?? []
  const rest = draft.returnOn ? sources.rests?.find((r) => r.rest_from <= draft.returnOn && r.rest_until >= draft.returnOn) : undefined
  const care = (sources.care_days ?? []).filter((c) => c.day >= draft.careFrom && c.day <= draft.careTo)
  return (
    <div className="space-y-4">
      {needsExam(draft.kind) && (
        <SelectField label="Examen sur lequel s’appuie le certificat" value={draft.exam} options={examOptions(sources)}
          placeholder={draft.exam ? null : 'Choisissez'} onChange={(e) => set({ exam: e.target.value })} />
      )}

      {draft.kind === 'GENERAL' && (
        <TextArea label="Ce que vous avez constaté" max={4000} value={draft.body} onChange={(body) => set({ body })}
          note="Écrivez seulement ce que vous avez vu. Ce que le patient raconte se note « Le patient déclare que… »." />
      )}

      {draft.kind === 'PREGNANCY' && sources.pregnancy?.due_on && (
        <p className={NOTE}>Dossier {sources.pregnancy.number}, terme prévu le <strong>{formatDate(sources.pregnancy.due_on)}</strong>. L’âge de la grossesse est calculé au jour de l’examen.</p>
      )}

      {draft.kind === 'DELIVERY' && (
        <>
          <SelectField label="Accouchement" value={draft.deliveryId} placeholder={null} onChange={(e) => set({ deliveryId: e.target.value })}
            options={(sources.deliveries ?? []).map((d) => ({ value: d.id, label: `${d.number}, le ${formatFullDayTime(d.delivered_at)}${d.issued_number ? ` (déjà délivré : ${d.issued_number})` : ''}` }))} />
          {sources.deliveries?.find((d) => d.id === draft.deliveryId)?.has_addenda && (
            <p role="status" className={WARNING}>Un avenant complète ce dossier d’accouchement. Le certificat ne le reprend pas : relisez l’avenant, et ne délivrez pas le certificat s’il corrige la date, l’heure ou le sexe de l’enfant.</p>
          )}
          <p className={NOTE}>Ce certificat ne remplace pas la déclaration à l’état civil.</p>
        </>
      )}

      {draft.kind === 'FITNESS' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label="Aptitude" value={draft.purpose} placeholder="Choisissez" options={[{ value: 'SPORT', label: 'Sportive' }, { value: 'WORK', label: 'Professionnelle' }]}
              onChange={(e) => set({ purpose: e.target.value as DocumentDraft['purpose'] })} />
            <TextField label={draft.purpose === 'WORK' ? 'Poste de travail' : draft.purpose === 'SPORT' ? 'Sport pratiqué' : 'Sport ou poste de travail'} maxLength={200} value={draft.activity} onChange={(e) => set({ activity: e.target.value })} />
          </div>
          <SelectField label="Conclusion" value={draft.conclusion} placeholder="Choisissez"
            options={[{ value: 'FIT', label: 'Apte' }, { value: 'LIMITED', label: 'Apte avec réserves' }, { value: 'UNFIT', label: 'Inapte' }]}
            onChange={(e) => set({ conclusion: e.target.value as DocumentDraft['conclusion'] })} />
          {draft.conclusion === 'LIMITED' && <TextArea label="Réserves" max={500} value={draft.limits} onChange={(limits) => set({ limits })} note={LIMITS_NOTE} />}
        </>
      )}

      {draft.kind === 'WORK_RETURN' && (
        <>
          <TextField label="Date de reprise du travail" type="date" value={draft.returnOn} onChange={(e) => set({ returnOn: e.target.value })} />
          {rest && <p role="status" className={WARNING}>Le certificat de repos {rest.number} va jusqu’au {formatDate(rest.rest_until)} : la reprise tombe pendant ce repos. Vérifiez la date.</p>}
          <TextArea label="Réserves (facultatif)" max={500} value={draft.limits} onChange={(limits) => set({ limits })} note={LIMITS_NOTE} />
        </>
      )}

      {(draft.kind === 'INJURY' || draft.kind === 'WORK_ACCIDENT') && (
        <>
          {draft.kind === 'WORK_ACCIDENT' && <TextField label="Date de l’accident" type="date" max={today} value={draft.occurredOn} onChange={(e) => set({ occurredOn: e.target.value })} />}
          <TextArea label="Ce que le patient déclare" max={2000} value={draft.declared} onChange={(declared) => set({ declared })}
            note="Les faits tels qu’ils vous sont racontés. Ne désignez pas de responsable vous-même." />
          <TextArea label="Ce que vous avez constaté" max={4000} value={draft.body} onChange={(body) => set({ body })}
            note="Chaque lésion : son type, sa taille, sa place sur le corps, son côté." />
          <TextField label="Incapacité totale de travail, en jours (facultatif)" type="number" inputMode="numeric" min={0} max={365} value={draft.incapacityDays} onChange={(e) => set({ incapacityDays: e.target.value })} />
          <p className={NOTE}>Sans nombre de jours, la feuille dit « non évaluée à ce jour ». Pour aucune incapacité, écrivez 0.</p>
          {draft.kind === 'INJURY' && <TextField label="Réquisition de la police ou de la justice (facultatif)" maxLength={300} value={draft.requisition} onChange={(e) => set({ requisition: e.target.value })} placeholder="Autorité et référence" />}
          <p className={NOTE}>L’incapacité ne vaut pas arrêt de travail : pour un arrêt, délivrez aussi un certificat de repos.</p>
        </>
      )}

      {draft.kind === 'MEDICAL_REPORT' && (
        <>
          <SelectField label="Consultation" value={draft.reportId} placeholder={null} onChange={(e) => set({ reportId: e.target.value })}
            options={signedConsultations(sources).map((c) => ({ value: c.id, label: `Consultation du ${formatFullDayTime(c.examined_at)}${c.report_number ? ` (déjà délivré : ${c.report_number})` : ''}` }))} />
          <label className="flex items-start gap-2 text-sm text-slate-800">
            <input type="checkbox" className="mt-0.5 size-4 accent-(--mod)" checked={draft.diagnosisRequested} onChange={(e) => set({ diagnosisRequested: e.target.checked })} />
            Le patient demande que son diagnostic soit écrit (sinon, la rubrique n’apparaît pas)
          </label>
          <p className={NOTE}>{REPORT_NOTE} Le diagnostic peut aussi se lire dans vos notes ou dans un avenant.</p>
        </>
      )}

      {draft.kind === 'OPERATIVE_REPORT' && (
        <>
          <SelectField label="Intervention" value={draft.surgeryId} placeholder={null} onChange={(e) => set({ surgeryId: e.target.value })}
            options={(sources.surgeries ?? []).map((x) => ({ value: x.id, label: `${x.number}, le ${formatFullDayTime(x.operated_at)}${x.issued_number ? ` (déjà délivré : ${x.issued_number})` : ''}` }))} />
          <p className={NOTE}>{REPORT_NOTE}</p>
        </>
      )}

      {draft.kind === 'REST' && (
        <>
          {(sources.rests ?? []).length > 0 && (
            <SelectField label="Prolongation d’un repos" value={draft.extendsId} placeholder="Non, premier certificat"
              options={(sources.rests ?? []).map((r) => ({ value: r.id, label: `${r.number}, du ${formatDate(r.rest_from)} au ${formatDate(r.rest_until)}` }))}
              onChange={(e) => {
                const rest = sources.rests?.find((r) => r.id === e.target.value)
                set({ extendsId: e.target.value, restFrom: rest ? addDays(rest.rest_until, 1) : today })
              }} />
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Premier jour de repos" type="date" value={draft.restFrom} disabled={draft.extendsId !== ''} onChange={(e) => set({ restFrom: e.target.value })} />
            <TextField label="Nombre de jours" type="number" inputMode="numeric" min={1} max={365} value={draft.restDays} onChange={(e) => set({ restDays: e.target.value, confirmLong: false })} />
          </div>
          {until && <p role="status" className={NOTE}>Dernier jour de repos : <strong>{formatDate(until)}</strong>.</p>}
          {until && Number(draft.restDays) > LONG_REST_DAYS && (
            <label className="flex items-start gap-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <input type="checkbox" className="mt-0.5 size-4 accent-(--mod)" checked={draft.confirmLong} onChange={(e) => set({ confirmLong: e.target.checked })} />
              Je confirme un repos de plus de {LONG_REST_DAYS} jours.
            </label>
          )}
        </>
      )}

      {draft.kind === 'HOSPITALIZATION' && (
        <SelectField label="Séjour" value={draft.admissionId} placeholder={null} onChange={(e) => set({ admissionId: e.target.value })}
          options={admissions.map((a) => ({
            value: a.id,
            label: `${a.service ?? 'Séjour'}, du ${formatTimestampDate(a.admitted_at)}${a.discharged_at ? ` au ${formatTimestampDate(a.discharged_at)}` : ', toujours hospitalisé à ce jour'}`,
          }))} />
      )}

      {draft.kind === 'CARE' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Du" type="date" max={today} value={draft.careFrom} onChange={(e) => set({ careFrom: e.target.value })} />
            <TextField label="Au" type="date" max={today} value={draft.careTo} onChange={(e) => set({ careTo: e.target.value })} />
          </div>
          <div role="status" className={NOTE}>
            {care.length === 0 ? <p>Aucun soin noté dans le dossier pendant cette période.</p> : (
              <><p>Dans le dossier :</p><ul className="list-disc pl-5">{care.map((c) => <li key={`${c.day}-${c.label}`}>{formatDate(c.day)} : {c.label.toLowerCase()}</li>)}</ul></>
            )}
          </div>
        </>
      )}

      {draft.kind === 'PRESENCE' && (
        <>
          <SelectField label="Venue" value={draft.encounterId} placeholder={null} onChange={(e) => set({ encounterId: e.target.value, stillPresent: '' })}
            options={sources.encounters.map((v) => ({
              value: v.id, label: `Arrivée ${formatFullDayTime(v.arrived_at)}${v.closed_at ? `, départ ${formatFullDayTime(v.closed_at)}` : ', venue pas encore terminée'}`,
            }))} />
          {mustSayPresent(draft, sources, deceased, today) && (
            <fieldset>
              <legend className="mb-1 text-sm font-semibold text-(--mod)">Le patient est-il encore là ?</legend>
              <YesNo name="stillPresent" value={draft.stillPresent} onChange={(v) => set({ stillPresent: v })} />
              {draft.stillPresent === 'non' && <p className={NOTE}>L’heure de départ n’est pas notée : le document dira seulement l’heure d’arrivée. Si la venue est finie, terminez-la d’abord pour que l’heure s’écrive.</p>}
            </fieldset>
          )}
          <p className={NOTE}>Le motif de la venue et le service n’apparaissent jamais sur ce document.</p>
        </>
      )}

      {draft.kind === 'DEATH' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Date et heure du décès" type="datetime-local" value={draft.diedAt} disabled={!!sources.death?.died_at} onChange={(e) => set({ diedAt: e.target.value })} />
            <TextField label="Date et heure de votre constat" type="datetime-local" value={draft.examinedAt} onChange={(e) => set({ examinedAt: e.target.value })} />
          </div>
          <fieldset>
            <legend className="mb-1 text-sm font-semibold text-(--mod)">Existe-t-il un obstacle judiciaire à l’inhumation ?</legend>
            <p className={NOTE}>Par exemple une mort violente ou suspecte : la famille attend alors l’accord de la justice.</p>
            <YesNo name="legalObstacle" value={draft.legalObstacle} onChange={(v) => set({ legalObstacle: v })} />
          </fieldset>
          {!sources.death?.national_id && (
            <p className={NOTE}>Le numéro personnel d’identification (NPI) du défunt n’est pas dans sa fiche : s’il est connu, faites-le ajouter avant de signer.</p>
          )}
          <p className={NOTE}>La cause du décès ne s’écrit pas sur ce certificat, remis à la famille.</p>
        </>
      )}

      {canHaveDiagnosis(draft.kind) && !deceased && (
        <div className="space-y-2">
          <label className="flex items-start gap-2 text-sm text-slate-800">
            <input type="checkbox" className="mt-0.5 size-4 accent-(--mod)" checked={draft.diagnosisRequested} onChange={(e) => set({ diagnosisRequested: e.target.checked })} />
            Le patient demande que son diagnostic soit écrit (sinon, il n’apparaît pas)
          </label>
          {draft.diagnosisRequested && <TextField label="Diagnostic à écrire" maxLength={500} value={draft.diagnosis} onChange={(e) => set({ diagnosis: e.target.value })} />}
        </div>
      )}
    </div>
  )
}
