import { useState } from 'react'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { useQualifications, useSaveQualification } from '../hooks/useHr'
import type { Qualification, QualificationDraft } from '../types'
import { checkQualification, EMPTY_QUALIFICATION, values } from './hrChecks'
import { options, QUALIFICATION_LABELS } from './hrDisplay'
import { FORM, Section } from './Parts'
import { useSubmit } from './useSubmit'

function QualificationForm({ employeeId, qualification, onDone }: { employeeId: string; qualification: Qualification | null; onDone: () => void }) {
  // La version lue à l'ouverture : la base refuse si un collègue l'a changée entre-temps.
  const [q] = useState(qualification)
  const [d, setD] = useState<QualificationDraft>(q ? {
    kind: q.kind, title: q.title, reference: q.reference ?? '', issuer: q.issuer ?? '', issued_on: q.issued_on ?? '', expires_on: q.expires_on ?? '', is_active: q.is_active,
  } : EMPTY_QUALIFICATION)
  const save = useSaveQualification()
  const { error, submit } = useSubmit()
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label={q ? `Modifier ${q.title}` : 'Nouveau diplôme'} className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(checkQualification(d), async () => {
        await save.mutateAsync({ employeeId, id: q?.id ?? null, values: values(d), updatedAt: q?.updated_at ?? null })
        onDone()
      })
    }}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SelectField label="Nature" placeholder="Choisir" value={d.kind} options={options(QUALIFICATION_LABELS)} onChange={(e) => setD({ ...d, kind: e.target.value })} />
        <TextField label="Intitulé" maxLength={150} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} />
        <TextField label="Numéro" maxLength={60} value={d.reference} onChange={(e) => setD({ ...d, reference: e.target.value })} />
        <TextField label="Délivré par" maxLength={150} value={d.issuer} onChange={(e) => setD({ ...d, issuer: e.target.value })} />
        <TextField label="Obtenu le" type="date" max={todayIso()} value={d.issued_on} onChange={(e) => setD({ ...d, issued_on: e.target.value })} />
        <TextField label="Valable jusqu’au (s’il expire)" type="date" value={d.expires_on} onChange={(e) => setD({ ...d, expires_on: e.target.value })} />
      </div>
      {q && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.is_active} onChange={(e) => setD({ ...d, is_active: e.target.checked })} /> Toujours au dossier (décochez pour une erreur ou un document remplacé)</label>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button>
        <Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

export function Qualifications({ employeeId, canManage }: { employeeId: string; canManage: boolean }) {
  const query = useQualifications(employeeId)
  const [open, setOpen] = useState<string | null>(null)
  return (
    <Section id="diplomes" title="Diplômes, ordre et certificats" action={canManage && open === null && <Button variant="outline" onClick={() => setOpen('new')}>Ajouter un diplôme</Button>}>
      <Loaded query={query}>
        {(rows) => (
          <>
            {open !== null && <QualificationForm key={open} employeeId={employeeId} qualification={rows.find((q) => q.id === open) ?? null} onDone={() => setOpen(null)} />}
            {rows.length === 0 && <p className="text-slate-600">Rien au dossier.</p>}
            <ul aria-label="Diplômes" className="max-w-4xl text-sm">
              {rows.map((q) => (
                <li key={q.id} className="flex flex-wrap items-baseline gap-x-2 border-b border-slate-100 py-1.5">
                  <span>{QUALIFICATION_LABELS[q.kind]} :</span><span className="font-medium">{q.title}</span>
                  <span>{[q.reference && `n° ${q.reference}`, q.issuer, q.issued_on && `obtenu le ${formatDate(q.issued_on)}`, q.expires_on && `valable jusqu’au ${formatDate(q.expires_on)}`].filter(Boolean).join(', ')}</span>
                  {!q.is_active ? <Badge tone="slate">Retiré</Badge> : q.expires_on && q.expires_on < todayIso() && <Badge tone="red">Expiré</Badge>}
                  {canManage && <button type="button" className="ml-auto text-(--mod) underline" aria-label={`Modifier ${q.title}`} onClick={() => setOpen(q.id)}>Modifier</button>}
                </li>
              ))}
            </ul>
          </>
        )}
      </Loaded>
    </Section>
  )
}
