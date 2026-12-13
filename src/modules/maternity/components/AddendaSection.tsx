import { useRef, useState } from 'react'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { useAddMaternityAddendum } from '../hooks/useMaternity'
import type { AddendumDocument, MaternityAddendum } from '../types'
import { Notice, Section, TextAreaField } from './Parts'

export interface AddendumTarget {
  document: AddendumDocument
  documentId: string
  label: string
}

interface Props {
  addenda: MaternityAddendum[]
  /** Documents auxquels l'utilisateur peut ajouter un avenant. */
  targets: AddendumTarget[]
  /** Libellé du document de chaque avenant affiché. */
  labelOf: (a: MaternityAddendum) => string
}

/** Avenants : corrections et compléments après coup (les documents eux-mêmes ne changent plus). */
export function AddendaSection({ addenda, targets, labelOf }: Props) {
  const add = useAddMaternityAddendum()
  const inFlight = useRef(false)
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState('')
  const [content, setContent] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  if (addenda.length === 0 && targets.length === 0) return null

  function submit() {
    if (inFlight.current) return
    const chosen = targets.length === 1 ? targets[0] : targets.find((t) => t.documentId === target)
    if (!chosen) return setFormError('Choisissez le document à compléter.')
    if (content.trim() === '') return setFormError('Écrivez le texte de l’avenant.')
    setFormError(null)
    inFlight.current = true
    add.mutateAsync({ document: chosen.document, documentId: chosen.documentId, content: content.trim() })
      .then(() => { setOpen(false); setContent(''); setTarget('') }, () => undefined)
      .finally(() => { inFlight.current = false })
  }

  return (
    <Section
      title={`Avenants (${addenda.length})`}
      aside={targets.length > 0 && !open && <Button variant="outline" onClick={() => setOpen(true)}>Ajouter un avenant</Button>}
    >
      {addenda.length === 0 ? (
        <p className="text-sm text-slate-600">Aucun avenant.</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {addenda.map((a) => (
            <li key={a.id} className="rounded-sm bg-slate-50 p-2">
              <p className="text-xs text-slate-600">{labelOf(a)} · {formatDayTime(a.created_at)} · {a.author_name ?? '—'}</p>
              <p className="whitespace-pre-wrap text-slate-900">{a.content}</p>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <fieldset disabled={add.isPending} className="space-y-3">
            {targets.length > 1 && (
              <SelectField label="Document concerné" placeholder="— choisir —" value={target}
                options={targets.map((t) => ({ value: t.documentId, label: t.label }))}
                onChange={(e) => setTarget(e.target.value)} />
            )}
            <TextAreaField label="Texte de l’avenant" maxLength={4000} value={content} onChange={(e) => setContent(e.target.value)} />
          </fieldset>
          {(formError || add.error) && <Notice tone="error">{formError ?? add.error?.message}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="module" disabled={add.isPending}>Ajouter l’avenant</Button>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Annuler</Button>
          </div>
        </form>
      )}
    </Section>
  )
}
