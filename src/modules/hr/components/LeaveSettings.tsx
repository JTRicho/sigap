import { useState } from 'react'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { addDays } from '@/modules/appointments/components/appointmentDisplay'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { useHolidays, useLeaveTypes, usePrepareHolidays, useSaveHoliday, useSaveLeaveType } from '../hooks/useLeave'
import type { Holiday, LeaveType } from '../types'
import { durationInDays } from './leaveDisplay'
import { FORM, Reveal, Section } from './Parts'
import { useSubmit } from './useSubmit'

function LeaveTypeForm({ type, onDone }: { type: LeaveType | null; onDone: () => void }) {
  const [t] = useState(type)
  const [d, setD] = useState({ name: t?.name ?? '', max: t?.max_days ? String(t.max_days) : '', proof: t?.needs_proof ?? false, active: t?.is_active ?? true })
  const save = useSaveLeaveType()
  const { error, submit } = useSubmit()
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label={t ? `Modifier ${t.name}` : 'Nouvelle permission'} className={FORM} onSubmit={(e) => {
      e.preventDefault()
      const max = d.max === '' ? null : Number(d.max)
      void submit(!d.name.trim() ? 'Donnez un nom.' : (max === null && (!t || t.max_days !== null)) || max === 0 || (max ?? 1) > 366 ? 'La durée va de 1 à 366 jours.' : null, async () => {
        await save.mutateAsync({ id: t?.id ?? null, name: d.name, maxDays: max, needsProof: d.proof, isActive: d.active, updatedAt: t?.updated_at ?? null })
        onDone()
      })
    }}>
      {!t && <p className="text-sm">Une permission est un congé court et payé, pour un événement.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Nom de l’absence" maxLength={80} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
        <TextField label={t && !t.max_days ? 'Durée la plus longue, en jours (vide : pas de limite)' : 'Durée la plus longue, en jours'} inputMode="numeric" maxLength={3} value={d.max} onChange={(e) => setD({ ...d, max: e.target.value.replace(/\D/g, '') })} />
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.proof} onChange={(e) => setD({ ...d, proof: e.target.checked })} /> Demande un justificatif</label>
      {t && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.active} onChange={(e) => setD({ ...d, active: e.target.checked })} /> Proposée dans les demandes</label>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button>
        <Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

export function LeaveTypes({ canManage }: { canManage: boolean }) {
  const query = useLeaveTypes()
  const [open, setOpen] = useState<string | null>(null)
  return (
    <Section id="absences" title="Congés et absences" action={canManage && open === null && <Button variant="outline" onClick={() => setOpen('new')}>Ajouter une permission</Button>}>
      <Loaded query={query}>
        {(rows) => (
          <>
            {open !== null && <Reveal on={open}><LeaveTypeForm key={open} type={rows.find((t) => t.id === open) ?? null} onDone={() => setOpen(null)} /></Reveal>}
            <ul aria-label="Types d’absence" className="max-w-4xl text-sm">
              {rows.map((t) => (
                <li key={t.id} className="flex items-baseline gap-2 border-b border-slate-100 py-1.5">
                  <span className="font-medium">{t.name}</span><span>{[t.max_days && `${durationInDays(t.max_days, t.day_unit)} au plus`, t.needs_proof && 'justificatif demandé'].filter(Boolean).join(', ')}</span>
                  {!t.is_active && <Badge tone="slate">Retirée</Badge>}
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

function HolidayForm({ holiday, onDone }: { holiday: Holiday | null; onDone: () => void }) {
  const [h] = useState(holiday)
  const [d, setD] = useState({ date: h?.holiday_date ?? '', name: h?.name ?? '', active: h?.is_active ?? true })
  const save = useSaveHoliday()
  const { error, submit } = useSubmit()
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label={h ? `Modifier ${h.name}` : 'Nouveau jour férié'} className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(!d.name.trim() || !d.date ? 'Indiquez le nom et la date.' : null, async () => {
        await save.mutateAsync({ id: h?.id ?? null, date: d.date, name: d.name, isActive: d.active, updatedAt: h?.updated_at ?? null })
        onDone()
      })
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Nom de la fête" maxLength={80} placeholder="ex. Tabaski" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
        <TextField label="Date" type="date" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
      </div>
      {h && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.active} onChange={(e) => setD({ ...d, active: e.target.checked })} /> Jour chômé et payé</label>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button>
        <Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

export function Holidays({ canManage }: { canManage: boolean }) {
  const current = Number(todayIso().slice(0, 4))
  const [year, setYear] = useState(current)
  const query = useHolidays({ from: `${year}-01-01`, to: `${year}-12-31` })
  const prepare = usePrepareHolidays()
  const [open, setOpen] = useState<string | null>(null)
  function show(next: number) {
    setYear(next)
    setOpen(null)
    prepare.reset()
  }
  return (
    <Section id="feries" title={`Jours fériés de ${year}`} action={<>
      <Button variant="outline" onClick={() => show(year - 1)}>{String(year - 1)}</Button><Button variant="outline" onClick={() => show(year + 1)}>{String(year + 1)}</Button>
      {canManage && open === null && <Button variant="outline" onClick={() => setOpen('new')}>Ajouter un jour férié</Button>}
    </>}>
      <p className="max-w-4xl text-sm">Les fêtes du Ramadan, de la Tabaski et du Maouloud changent chaque année : ajoutez-les dès que leur date est annoncée.</p>
      {prepare.isError && <ErrorText>{prepare.error.message}</ErrorText>}
      <Loaded query={query}>
        {(rows) => (
          <>
            {open !== null && <Reveal on={open}><HolidayForm key={open} holiday={rows.find((h) => h.id === open) ?? null} onDone={() => setOpen(null)} /></Reveal>}
            {rows.length === 0 && <p className="text-slate-600">Aucun jour férié noté.</p>}
            {canManage && year >= current - 1 && year <= current + 2 && !rows.some((h) => h.holiday_date === `${year}-01-01`) && <Button variant="outline" disabled={prepare.isPending} onClick={() => prepare.mutate(year)}>Remplir les fêtes à date connue</Button>}
            <ul aria-label="Jours fériés" className="max-w-4xl text-sm">
              {rows.map((h) => (
                <li key={h.id} className="flex items-baseline gap-2 border-b border-slate-100 py-1.5">
                  <span className="w-24">{formatDate(h.holiday_date)}</span><span className="font-medium">{h.name}</span>{!h.is_active && <Badge tone="slate">Travaillé</Badge>}
                  {canManage && h.holiday_date >= addDays(todayIso(), -60) && <button type="button" className="ml-auto text-(--mod) underline" aria-label={`Modifier ${h.name}`} onClick={() => setOpen(h.id)}>Modifier</button>}
                </li>
              ))}
            </ul>
          </>
        )}
      </Loaded>
    </Section>
  )
}
