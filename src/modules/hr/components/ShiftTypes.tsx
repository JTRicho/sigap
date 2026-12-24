import { useState } from 'react'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput } from '@/modules/purchasing/components/purchasingChecks'
import { useSaveShiftType, useShiftTypes } from '../hooks/useSchedule'
import type { ShiftType } from '../types'
import { FORM, Section } from './Parts'
import { useSubmit } from './useSubmit'

const TEXT = 'Horaires du planning'

function ShiftTypeForm({ type, onDone }: { type: ShiftType | null; onDone: () => void }) {
  // La version lue à l'ouverture : la base refuse si un collègue l'a changée entre-temps.
  const [t] = useState(type)
  const [d, setD] = useState({ code: t?.code ?? '', name: t?.name ?? '', start: t?.start_time.slice(0, 5) ?? '', end: t?.end_time.slice(0, 5) ?? '', pause: String(t?.break_minutes ?? 0), active: t?.is_active ?? true })
  const save = useSaveShiftType()
  const { error, submit } = useSubmit()
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label={t ? `Modifier ${t.name}` : 'Nouvel horaire'} className={FORM} onSubmit={(e) => {
      e.preventDefault()
      const pause = Number(d.pause || '0')
      void submit(!d.name.trim() || !d.code.trim() ? 'Donnez un nom et une abréviation à l’horaire.' : !d.start || !d.end ? 'Indiquez le début et la fin.' : !Number.isInteger(pause) || pause > 180 ? 'La pause dure 180 minutes au plus.' : null, async () => {
        await save.mutateAsync({ id: t?.id ?? null, code: d.code, name: d.name, start: d.start, end: d.end, breakMinutes: pause, isActive: d.active, updatedAt: t?.updated_at ?? null })
        onDone()
      })
    }}>
      <div className="grid gap-3 sm:grid-cols-5">
        <TextField label="Nom de l’horaire" className="sm:col-span-2" maxLength={60} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
        <TextField label="Abréviation" maxLength={4} value={d.code} onChange={(e) => setD({ ...d, code: e.target.value.toUpperCase() })} />
        <TextField label="Début" type="time" value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} />
        <TextField label="Fin" type="time" value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} />
        <TextField label="Pause (minutes)" inputMode="numeric" maxLength={3} value={d.pause} onChange={(e) => setD({ ...d, pause: numberInput(e.target.value) })} />
      </div>
      {d.start && d.end && d.end <= d.start && <p className="text-sm">Cet horaire finit le lendemain à {d.end}.</p>}
      {t && <p className="text-sm">Le planning déjà rempli garde ses anciennes heures.</p>}
      {t && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.active} onChange={(e) => setD({ ...d, active: e.target.checked })} /> Proposé dans le planning</label>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button>
        <Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

/** Matin, soir, nuit, garde : communs à toute l'organisation. */
export function ShiftTypes({ canManage }: { canManage: boolean }) {
  const query = useShiftTypes()
  const [open, setOpen] = useState<string | null>(null)
  return (
    <Section id="horaires" title={TEXT} action={canManage && open === null && <Button variant="outline" onClick={() => setOpen('new')}>Ajouter un horaire</Button>}>
      <Loaded query={query}>
        {(rows) => (
          <>
            {open !== null && <ShiftTypeForm key={open} type={rows.find((t) => t.id === open) ?? null} onDone={() => setOpen(null)} />}
            <ul aria-label={TEXT} className="max-w-4xl text-sm">
              {rows.map((t) => (
                <li key={t.id} className="flex items-baseline gap-2 border-b border-slate-100 py-1.5">
                  <span className="w-10 font-semibold text-(--mod)">{t.code}</span><span className="font-medium">{t.name}</span>
                  <span>{t.start_time.slice(0, 5)} à {t.end_time.slice(0, 5)}{t.end_time <= t.start_time && ' le lendemain'}{t.break_minutes > 0 && `, pause de ${t.break_minutes} minutes`}</span>
                  {!t.is_active && <Badge tone="slate">Retiré</Badge>}
                  {canManage && <button type="button" className="ml-auto text-(--mod) underline" aria-label={`Modifier ${t.name}`} onClick={() => setOpen(t.id)}>Modifier</button>}
                </li>
              ))}
            </ul>
          </>
        )}
      </Loaded>
    </Section>
  )
}
