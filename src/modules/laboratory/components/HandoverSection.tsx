import { useState, type FormEvent } from 'react'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { useRecordHandover } from '../hooks/useLab'
import type { LabHandover } from '../types'

/** Remise du compte rendu : quand, par qui, à qui, pièce vérifiée (n°95). */
export function HandoverSection({ orderId, handovers, validatedCount, canRecord, external }: {
  orderId: string
  handovers: LabHandover[]
  validatedCount: number
  canRecord: boolean
  /** Ordonnance extérieure : le compte rendu est remis au patient (la trace est attendue). */
  external: boolean
}) {
  const record = useRecordHandover()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<LabHandover['recipient_kind']>('PATIENT')
  const [name, setName] = useState('')
  const [checked, setChecked] = useState(false)
  const [doc, setDoc] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (handovers.length === 0 && (!canRecord || validatedCount === 0)) return null

  function submit(e: FormEvent) {
    e.preventDefault()
    if (kind === 'COMPANION' && !name.trim()) return setError('Indiquez le nom de l’accompagnant.')
    if (!checked && !note.trim()) return setError('Pièce non vérifiée : expliquez pourquoi dans la remarque.')
    setError(null)
    record.mutateAsync({ orderId, recipientKind: kind, recipientName: kind === 'COMPANION' ? name : '', idChecked: checked,
      idDocument: checked ? doc : '', note })
      .then(() => { setOpen(false); setName(''); setChecked(false); setDoc(''); setNote('') }, () => undefined)
  }

  return (
    <section aria-labelledby="lab-handover" className="space-y-2">
      <h3 id="lab-handover" className="font-semibold text-(--mod)">Remise du compte rendu</h3>
      {handovers.length === 0 ? (
        <p className={`text-sm ${external ? 'font-semibold text-amber-900' : 'text-slate-700'}`}>Compte rendu pas encore remis.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {handovers.map((h) => (
            <li key={h.id}>
              Remis le {formatDayTime(h.handed_at)}{h.handed_by_name ? ` par ${h.handed_by_name}` : ''}{' '}
              {h.recipient_kind === 'PATIENT' ? 'au patient' : `à ${h.recipient_name ?? 'un accompagnant'} (accompagnant)`}
              {h.id_checked ? ` — pièce vérifiée${h.id_document ? ` : ${h.id_document}` : ''}` : ' — pièce NON vérifiée'}
              {h.note ? ` — ${h.note}` : ''}
              {' '}({h.items.length} examen{h.items.length > 1 ? 's' : ''})
            </li>
          ))}
        </ul>
      )}
      {canRecord && validatedCount > 0 && !open && (
        <Button variant={handovers.length === 0 && external ? 'module' : 'outline'} onClick={() => { record.reset(); setOpen(true) }}>
          Noter la remise du compte rendu
        </Button>
      )}
      {canRecord && open && (
        <form noValidate onSubmit={submit} className="space-y-2 rounded-sm bg-slate-50 p-3 text-sm">
          <fieldset disabled={record.isPending} className="space-y-2">
            <legend className="mb-1 font-semibold">Remis à</legend>
            <div className="flex gap-4">
              <label className="flex items-center gap-2">
                <input type="radio" name="recipient" className="size-4 accent-(--mod)" checked={kind === 'PATIENT'} onChange={() => setKind('PATIENT')} />
                Patient
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="recipient" className="size-4 accent-(--mod)" checked={kind === 'COMPANION'} onChange={() => setKind('COMPANION')} />
                Accompagnant
              </label>
            </div>
            {kind === 'COMPANION' && (
              <TextField label="Nom de l’accompagnant (et lien avec le patient)" value={name} maxLength={150}
                placeholder="ex. Mme Dossou (épouse)" onChange={(e) => setName(e.target.value)} />
            )}
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-(--mod)" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              Pièce d’identité vérifiée
            </label>
            {checked && (
              <TextField label="Pièce (type et numéro, facultatif)" value={doc} maxLength={80} placeholder="ex. CNI 123456"
                onChange={(e) => setDoc(e.target.value)} />
            )}
            <TextField label={checked ? 'Remarque (facultatif)' : 'Pourquoi la pièce n’a pas été vérifiée ?'} value={note} maxLength={300}
              onChange={(e) => setNote(e.target.value)} />
            <p className="text-xs text-slate-600">Résultat sensible (VIH…) ou patient mineur : remettez-le seulement à la personne autorisée.</p>
          </fieldset>
          {(error ?? record.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? record.error?.message}</p>}
          <div className="flex gap-2">
            <Button type="submit" variant="module" disabled={record.isPending}>{record.isPending ? 'Enregistrement…' : 'Enregistrer la remise'}</Button>
            {!record.isPending && <Button variant="outline" onClick={() => setOpen(false)}>Annuler</Button>}
          </div>
        </form>
      )}
    </section>
  )
}
