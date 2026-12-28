import { useRef, useState } from 'react'
import type { ServiceError } from '@/core/data/serviceError'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import {
  useAddSurgeryAddendum, useSaveAnesthesiaRecord, useSaveOperativeReport, useSignAnesthesiaRecord, useSignOperativeReport,
} from '../hooks/useSurgery'
import { IssueDocumentLink } from '@/modules/documents/components/IssueDocumentLink'
import type { AnesthesiaInput, ReportInput } from '../services/surgeryService'
import type { AnesthesiaRecord, OperativeReport, SurgeryAddendum, SurgeryDetail } from '../types'
import { Field, Notice, Section, TextAreaField } from './Parts'
import { ANESTHESIA_TYPES } from './surgeryDisplay'

/**
 * Brouillon d'un document puis signature : on enregistre toujours avant de signer,
 * pour signer exactement ce qui est à l'écran.
 */
function useDraftDocument<T>(opts: {
  initialVersion: string | null
  save: (version: string | null, values: T) => Promise<{ updated_at: string }>
  sign: (version: string) => Promise<void>
}) {
  const [version, setVersion] = useState(opts.initialVersion)
  const [dirty, setDirty] = useState(false)
  const [savedNote, setSavedNote] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const inFlight = useRef(false)

  async function saveNow(values: T): Promise<string | null> {
    try {
      const saved = await opts.save(version, values)
      setVersion(saved.updated_at)
      setDirty(false)
      return saved.updated_at
    } catch {
      return null
    }
  }
  return {
    dirty, savedNote, confirm, setConfirm,
    touch: () => { setDirty(true); setSavedNote(false); setConfirm(false) },
    async save(values: T) {
      if (inFlight.current) return
      inFlight.current = true
      const v = await saveNow(values)
      inFlight.current = false
      if (v) setSavedNote(true)
    },
    async saveAndSign(values: T) {
      if (inFlight.current) return
      inFlight.current = true
      try {
        const v = await saveNow(values)
        if (v) await opts.sign(v).catch(() => undefined)
      } finally {
        inFlight.current = false
        setConfirm(false)
      }
    },
  }
}

function DocFooter({ error, savedNote, confirm, busy, canSign, signHint, onSave, onAskSign, onSign, onBack, onReload, dirty }: {
  error: ServiceError | null; savedNote: boolean; confirm: boolean; busy: boolean; canSign: boolean; signHint: string
  onSave: () => void; onAskSign: () => void; onSign: () => void; onBack: () => void; onReload: () => void; dirty: boolean
}) {
  return (
    <div className="space-y-2">
      {error && (
        <Notice tone="error">
          <p>{error.message}</p>
          {(error.code === '40001' || error.code === '42501') && (
            <Button className="mt-2" variant="outline" onClick={onReload}>
              Recharger{dirty ? ' (la saisie non enregistrée sera perdue)' : ''}
            </Button>
          )}
        </Notice>
      )}
      {savedNote && <Notice tone="info">Brouillon enregistré.</Notice>}
      {confirm && <Notice tone="info">Après la signature, le document ne pourra plus être modifié : seuls des avenants pourront être ajoutés.</Notice>}
      {!canSign && <p className="text-xs text-slate-600">{signHint}</p>}
      <div className="flex flex-wrap gap-2">
        {confirm ? (
          <>
            <Button key="confirm" variant="module" disabled={busy} onClick={onSign}>Confirmer la signature</Button>
            <Button key="back" variant="outline" onClick={onBack}>Retour</Button>
          </>
        ) : (
          <>
            <Button key="save" variant="outline" disabled={busy} onClick={onSave}>Enregistrer le brouillon</Button>
            {canSign && <Button key="sign" variant="module" disabled={busy} onClick={onAskSign}>Signer</Button>}
          </>
        )}
      </div>
    </div>
  )
}

function signedLine(signedAt: string | null, name: string | null) {
  return signedAt ? `Signé le ${formatDayTime(signedAt)}${name ? ` par ${name}` : ''}` : 'Brouillon'
}

function AddendaList({ addenda }: { addenda: SurgeryAddendum[] }) {
  if (addenda.length === 0) return null
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold text-slate-800">Avenants</p>
      {addenda.map((a) => (
        <div key={a.id} className="rounded-sm border-l-4 border-(--mod) bg-slate-50 px-3 py-2 text-sm">
          <p className="text-xs text-slate-600">{formatDayTime(a.created_at)} · {a.author_name ?? '—'}</p>
          <p className="whitespace-pre-wrap text-slate-900">{a.content}</p>
        </div>
      ))}
    </div>
  )
}

function AddendumForm({ surgeryId, document }: { surgeryId: string; document: 'OPERATIVE_REPORT' | 'ANESTHESIA_RECORD' }) {
  const add = useAddSurgeryAddendum(surgeryId)
  const inFlight = useRef(false)
  const [content, setContent] = useState('')
  const [done, setDone] = useState(false)
  return (
    <form className="space-y-2" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      inFlight.current = true
      setDone(false)
      add.mutateAsync({ document, content }).then(() => { setContent(''); setDone(true) }, () => undefined)
        .finally(() => { inFlight.current = false })
    }}>
      <TextAreaField label="Ajouter un avenant" maxLength={4000} value={content}
        onChange={(e) => { setContent(e.target.value); setDone(false) }} />
      <p className="text-xs text-slate-600">Daté et signé à votre nom ; il ne pourra plus être modifié.</p>
      {add.error && <p role="alert" className="text-sm text-red-800">{add.error.message}</p>}
      {done && <p role="status" className="text-sm text-slate-700">Avenant ajouté.</p>}
      <Button type="submit" variant="module" disabled={add.isPending || content.trim() === ''}>Ajouter l’avenant</Button>
    </form>
  )
}

// ---------------------------------------------------------------------------
// Feuille d'anesthésie
// ---------------------------------------------------------------------------
function anesthesiaValues(r: AnesthesiaRecord): AnesthesiaInput & { bloodLoss: string } {
  return {
    anesthesiaType: r.anesthesia_type ?? '', drugs: r.drugs ?? '', fluids: r.fluids ?? '', monitoringNotes: r.monitoring_notes ?? '',
    incidents: r.incidents ?? '', bloodLossMl: r.blood_loss_ml, bloodLoss: r.blood_loss_ml === null ? '' : String(r.blood_loss_ml),
  }
}

function AnesthesiaEditor({ detail, record, onReload }: { detail: SurgeryDetail; record: AnesthesiaRecord; onReload: () => void }) {
  const id = detail.surgery.id
  const save = useSaveAnesthesiaRecord(id)
  const sign = useSignAnesthesiaRecord(id)
  const [v, setV] = useState(() => anesthesiaValues(record))
  const [formError, setFormError] = useState<string | null>(null)
  const doc = useDraftDocument<typeof v>({
    initialVersion: record.updated_at,
    save: (version, values) => save.mutateAsync({ expectedUpdatedAt: version ?? '', input: values }),
    sign: (version) => sign.mutateAsync(version),
  })
  const busy = save.isPending || sign.isPending
  const set = (patch: Partial<typeof v>) => { setV((x) => ({ ...x, ...patch })); doc.touch() }

  function parsed(): typeof v | null {
    if (v.bloodLoss.trim() === '') return { ...v, bloodLossMl: null }
    const n = Number(v.bloodLoss)
    if (!Number.isInteger(n) || n < 0 || n > 20000) { setFormError('Pertes sanguines : un nombre entier de 0 à 20 000 ml.'); return null }
    return { ...v, bloodLossMl: n }
  }
  const run = (fn: (values: typeof v) => Promise<void>) => {
    save.reset(); sign.reset()
    const values = parsed()
    if (values) { setFormError(null); void fn(values) }
  }

  return (
    <div className="space-y-3">
      <fieldset disabled={busy} className="grid gap-3 md:grid-cols-2">
        <SelectField label="Type d’anesthésie" value={v.anesthesiaType} options={ANESTHESIA_TYPES}
          onChange={(e) => set({ anesthesiaType: e.target.value })} />
        <TextField label="Pertes sanguines (ml)" type="number" min={0} max={20000} value={v.bloodLoss}
          onChange={(e) => set({ bloodLoss: e.target.value })} />
        <TextAreaField className="md:col-span-2" label="Médicaments et doses" maxLength={4000} value={v.drugs}
          onChange={(e) => set({ drugs: e.target.value })} />
        <TextAreaField label="Solutés et transfusions" maxLength={2000} value={v.fluids} onChange={(e) => set({ fluids: e.target.value })} />
        <TextAreaField label="Surveillance" maxLength={4000} value={v.monitoringNotes}
          onChange={(e) => set({ monitoringNotes: e.target.value })} />
        <TextAreaField className="md:col-span-2" label="Incidents" maxLength={2000} value={v.incidents}
          onChange={(e) => set({ incidents: e.target.value })} />
      </fieldset>
      {formError && <Notice tone="error">{formError}</Notice>}
      <DocFooter
        error={(sign.error ?? save.error) as ServiceError | null}
        savedNote={doc.savedNote}
        confirm={doc.confirm}
        busy={busy}
        dirty={doc.dirty}
        canSign={detail.surgery.status === 'COMPLETED'}
        signHint="La feuille se signe après la sortie de salle."
        onSave={() => run((x) => doc.save(x))}
        onAskSign={() => doc.setConfirm(true)}
        onSign={() => run((x) => doc.saveAndSign(x))}
        onBack={() => doc.setConfirm(false)}
        onReload={onReload}
      />
    </div>
  )
}

export function AnesthesiaRecordSection({ detail, isAnesthetist, canAddendum, onReload, reloads }: {
  detail: SurgeryDetail; isAnesthetist: boolean; canAddendum: boolean; onReload: () => void; reloads: number
}) {
  const r = detail.anesthesiaRecord
  const status = detail.surgery.status
  const addenda = detail.addenda.filter((a) => a.document === 'ANESTHESIA_RECORD')
  if (!r) return null
  const editable = isAnesthetist && r.status === 'DRAFT' && (status === 'IN_PROGRESS' || status === 'COMPLETED')
  return (
    <Section title="Feuille d’anesthésie" aside={signedLine(r.signed_at, r.status === 'SIGNED' ? detail.anesthetistName : null)}>
      {editable ? (
        <AnesthesiaEditor key={reloads} detail={detail} record={r} onReload={onReload} />
      ) : (
        <dl className="grid gap-2 sm:grid-cols-2">
          <Field label="Type" value={ANESTHESIA_TYPES.find((t) => t.value === r.anesthesia_type)?.label} />
          <Field label="Pertes sanguines" value={r.blood_loss_ml === null ? null : `${r.blood_loss_ml} ml`} />
          <Field label="Médicaments et doses" value={r.drugs} />
          <Field label="Solutés et transfusions" value={r.fluids} />
          <Field label="Surveillance" value={r.monitoring_notes} />
          <Field label="Incidents" value={r.incidents} />
        </dl>
      )}
      <AddendaList addenda={addenda} />
      {r.status === 'SIGNED' && canAddendum && <AddendumForm surgeryId={detail.surgery.id} document="ANESTHESIA_RECORD" />}
    </Section>
  )
}

// ---------------------------------------------------------------------------
// Compte rendu opératoire
// ---------------------------------------------------------------------------
function reportValues(r: OperativeReport | null): ReportInput {
  return {
    procedurePerformed: r?.procedure_performed ?? '', technique: r?.technique ?? '', findings: r?.findings ?? '',
    complications: r?.complications ?? '', specimens: r?.specimens ?? '', postoperativeOrders: r?.postoperative_orders ?? '',
  }
}

function ReportEditor({ detail, onReload }: { detail: SurgeryDetail; onReload: () => void }) {
  const id = detail.surgery.id
  const report = detail.operativeReport
  const save = useSaveOperativeReport(id)
  const sign = useSignOperativeReport(id)
  const [v, setV] = useState(() => {
    const initial = reportValues(report)
    if (!report && detail.procedure) initial.procedurePerformed = detail.procedure.name
    return initial
  })
  const doc = useDraftDocument<ReportInput>({
    initialVersion: report?.updated_at ?? null,
    save: (version, values) => save.mutateAsync({ expectedUpdatedAt: version, input: values }),
    sign: (version) => sign.mutateAsync(version),
  })
  const busy = save.isPending || sign.isPending
  const set = (patch: Partial<ReportInput>) => { setV((x) => ({ ...x, ...patch })); doc.touch() }
  const reset = () => { save.reset(); sign.reset() }
  return (
    <div className="space-y-3">
      <fieldset disabled={busy} className="grid gap-3 md:grid-cols-2">
        <TextField className="md:col-span-2" label="Intervention réalisée" maxLength={500} value={v.procedurePerformed}
          onChange={(e) => set({ procedurePerformed: e.target.value })} />
        <TextAreaField className="md:col-span-2" label="Technique" rows={5} maxLength={8000} value={v.technique}
          onChange={(e) => set({ technique: e.target.value })} />
        <TextAreaField label="Constatations" maxLength={4000} value={v.findings} onChange={(e) => set({ findings: e.target.value })} />
        <TextAreaField label="Complications" maxLength={2000} value={v.complications}
          onChange={(e) => set({ complications: e.target.value })} />
        <TextAreaField label="Prélèvements" maxLength={1000} value={v.specimens} onChange={(e) => set({ specimens: e.target.value })} />
        <TextAreaField label="Consignes postopératoires" maxLength={4000} value={v.postoperativeOrders}
          onChange={(e) => set({ postoperativeOrders: e.target.value })} />
      </fieldset>
      <DocFooter
        error={(sign.error ?? save.error) as ServiceError | null}
        savedNote={doc.savedNote}
        confirm={doc.confirm}
        busy={busy}
        dirty={doc.dirty}
        canSign={detail.surgery.status === 'COMPLETED'}
        signHint="Le compte rendu se signe après la sortie de salle."
        onSave={() => { reset(); void doc.save(v) }}
        onAskSign={() => doc.setConfirm(true)}
        onSign={() => { reset(); void doc.saveAndSign(v) }}
        onBack={() => doc.setConfirm(false)}
        onReload={onReload}
      />
    </div>
  )
}

export function OperativeReportSection({ detail, isSurgeon, canAddendum, onReload, reloads }: {
  detail: SurgeryDetail; isSurgeon: boolean; canAddendum: boolean; onReload: () => void; reloads: number
}) {
  const r = detail.operativeReport
  const status = detail.surgery.status
  const addenda = detail.addenda.filter((a) => a.document === 'OPERATIVE_REPORT')
  const editable = isSurgeon && (r === null || r.status === 'DRAFT') && (status === 'IN_PROGRESS' || status === 'COMPLETED')
  if (!r && !editable) return null
  return (
    <Section title="Compte rendu opératoire" aside={r ? signedLine(r.signed_at, r.status === 'SIGNED' ? detail.surgeonName : null) : 'À rédiger'}>
      {editable ? (
        <ReportEditor key={reloads} detail={detail} onReload={onReload} />
      ) : r && (
        <dl className="grid gap-2 sm:grid-cols-2">
          <Field label="Intervention réalisée" value={r.procedure_performed} />
          <Field label="Complications" value={r.complications} />
          <div className="sm:col-span-2"><Field label="Technique" value={r.technique} /></div>
          <Field label="Constatations" value={r.findings} />
          <Field label="Prélèvements" value={r.specimens} />
          <div className="sm:col-span-2"><Field label="Consignes postopératoires" value={r.postoperative_orders} /></div>
        </dl>
      )}
      <AddendaList addenda={addenda} />
      {r?.status === 'SIGNED' && isSurgeon && detail.patient && <IssueDocumentLink patientId={detail.patient.id} intervention={detail.surgery.id} />}
      {r?.status === 'SIGNED' && canAddendum && <AddendumForm surgeryId={detail.surgery.id} document="OPERATIVE_REPORT" />}
    </Section>
  )
}
