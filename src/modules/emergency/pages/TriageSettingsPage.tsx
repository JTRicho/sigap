import { useState } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Notice, Section, WriteError } from '@/modules/hospitalization/components/Parts'
import { CATEGORY_LABELS, formatMinutes, LEVEL_COLORS } from '../components/emergencyDisplay'
import { LevelBadge } from '../components/Parts'
import { useAllSigns, useLevels, useSetLevel, useSetSign } from '../hooks/useEmergency'
import type { SignCategory, SignSetting, TriageLevel } from '../types'

const CATEGORIES = Object.keys(CATEGORY_LABELS) as SignCategory[]

function LevelForm({ level, onDone, onClose }: { level: TriageLevel; onDone: (message: string) => void; onClose: () => void }) {
  const save = useSetLevel()
  const [version, setVersion] = useState(level.updated_at)
  const [name, setName] = useState<string>(level.name)
  const [minutes, setMinutes] = useState(String(level.max_wait_minutes))
  const [description, setDescription] = useState(level.description ?? '')
  const [formError, setFormError] = useState<string | null>(null)
  return (
    <form noValidate aria-label={`Niveau ${LEVEL_COLORS[level.level]}`} className="mt-2 space-y-3 rounded-sm border border-slate-300 bg-slate-50 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (save.isPending) return
      if (name.trim() === '') return setFormError('Indiquez le nom du niveau.')
      if (!/^\d{1,4}$/.test(minutes.trim()) || Number(minutes) > 1440) return setFormError('Délai : un nombre de minutes, de 0 à 1440.')
      setFormError(null)
      save.mutate({ level: level.level, name, minutes: Number(minutes), description, updatedAt: version }, { onSuccess: () => onDone(`Niveau ${LEVEL_COLORS[level.level].toLowerCase()} enregistré.`) })
    }}>
      <fieldset disabled={save.isPending} className="grid gap-3 md:grid-cols-[1fr_12rem]">
        <TextField label="Nom" autoFocus maxLength={50} value={name} onChange={(e) => setName(e.target.value)} />
        <TextField label="Attente maximale (minutes)" inputMode="numeric" maxLength={4} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        <TextField className="md:col-span-2" label="Description (facultatif)" maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />
      </fieldset>
      <WriteError message={formError} error={save.error} onResume={() => {
        setVersion(level.updated_at); setName(level.name); setMinutes(String(level.max_wait_minutes)); setDescription(level.description ?? ''); save.reset()
      }} />
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer</Button>
        <Button variant="outline" disabled={save.isPending} onClick={onClose}>Fermer</Button>
      </div>
    </form>
  )
}

function SignForm({ sign, levels, onDone, onClose }: {
  sign: SignSetting | null; levels: TriageLevel[]; onDone: (message: string) => void; onClose: () => void
}) {
  const save = useSetSign()
  const [version, setVersion] = useState(sign?.updated_at ?? null)
  const [name, setName] = useState<string>(sign?.name ?? '')
  const [level, setLevel] = useState(sign ? String(sign.level) : '')
  const [category, setCategory] = useState<SignCategory | ''>(sign?.category ?? '')
  const [active, setActive] = useState(sign?.is_active ?? true)
  const [formError, setFormError] = useState<string | null>(null)
  return (
    <form noValidate aria-label={sign ? `Modifier : ${sign.name}` : 'Nouveau signe'} className="mt-2 space-y-3 rounded-sm border border-slate-300 bg-slate-50 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (save.isPending) return
      if (name.trim() === '') return setFormError('Décrivez le signe de gravité.')
      if (level === '') return setFormError('Choisissez le niveau.')
      if (category === '') return setFormError('Choisissez le groupe.')
      setFormError(null)
      save.mutate({ id: sign?.id ?? null, name, level: Number(level), category, isActive: active, updatedAt: version }, { onSuccess: () => onDone(`Signe enregistré : ${name.trim()}.`) })
    }}>
      <fieldset disabled={save.isPending} className="grid gap-3 md:grid-cols-2">
        <TextField className="md:col-span-2" label="Signe de gravité" autoFocus maxLength={150} value={name} onChange={(e) => setName(e.target.value)} />
        <SelectField label="Niveau proposé" value={level} placeholder="— choisir —" onChange={(e) => setLevel(e.target.value)}
          options={levels.map((l) => ({ value: String(l.level), label: `${LEVEL_COLORS[l.level]} · ${l.name}` }))} />
        <SelectField label="Groupe" value={category} placeholder="— choisir —" onChange={(e) => setCategory(e.target.value as SignCategory | '')}
          options={CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] }))} />
        {(category === 'CHILD' || category === 'PREGNANCY') && (
          <p className="text-sm text-amber-900 md:col-span-2">
            {category === 'CHILD' ? 'Ce signe ne sera proposé que pour les moins de 15 ans.'
              : 'Ce signe ne sera proposé que pour les femmes de 10 à 59 ans. Le cocher signale une grossesse : la tension est alors jugée plus sévèrement.'}
          </p>
        )}
        {sign && (
          <label className="flex min-h-9 items-center gap-2 text-sm md:col-span-2">
            <input type="checkbox" className="size-4" checked={active} onChange={(e) => setActive(e.target.checked)} /> Proposé pendant le tri
          </label>
        )}
      </fieldset>
      <WriteError message={formError} error={save.error} onResume={() => {
        if (sign) { setVersion(sign.updated_at); setName(sign.name); setLevel(String(sign.level)); setCategory(sign.category); setActive(sign.is_active) }
        save.reset()
      }} />
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer le signe</Button>
        <Button variant="outline" disabled={save.isPending} onClick={onClose}>Fermer</Button>
      </div>
    </form>
  )
}

/** Réglages du tri : délais des cinq niveaux et signes de gravité (admin.manage_settings). */
export function TriageSettingsPage() {
  const canSeeBoard = useCan('emergency.view')
  const levels = useLevels()
  const signs = useAllSigns()
  // « level:3 », « sign:<id> » ou « new » : un seul formulaire à la fois.
  const [editing, setEditing] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const open = (what: string) => { setMessage(null); setEditing(what) }
  const done = (m: string) => { setEditing(null); setMessage(m) }
  const close = () => setEditing(null)
  const error = levels.error ?? signs.error
  const levelName = (n: number) => levels.data?.find((l) => l.level === n)?.name
  return (
    <ModulePage color="emergency" title="Réglages du tri" icon="alert">
      <div className="max-w-4xl space-y-4">
        {canSeeBoard && <Link to="/urgences" className="text-sm underline">Retour au tableau</Link>}
        <Notice tone="info">
          Ces réglages changent le niveau proposé aux soignants pendant le tri : ne les modifiez qu’avec l’accord du médecin-chef. Ils valent pour tous les
          établissements. Un nouveau délai compte tout de suite, même pour les patients déjà en attente ; un signe changé compte pour les prochains tris. Le soignant garde toujours la décision.
        </Notice>
        <div role="status">{message && <Notice tone="info">{message}</Notice>}</div>
        {!levels.data || !signs.data ? (error ? <Notice tone="error">{error.message}</Notice> : <p className="text-slate-600">Chargement…</p>) : (
          <>
            <Section title="Les cinq niveaux">
              <ul className="divide-y divide-slate-100 text-sm">
                {levels.data.map((l) => (
                  <li key={l.level} className="py-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <LevelBadge level={l.level} name={l.name} />
                      <span className="text-slate-900">{l.max_wait_minutes === 0 ? 'à voir tout de suite' : `à voir en ${formatMinutes(l.max_wait_minutes)} au plus`}</span>
                      <span className="flex-1 text-slate-600">{l.description}</span>
                      {editing !== `level:${l.level}` && (
                        <Button variant="outline" aria-label={`Modifier le niveau ${LEVEL_COLORS[l.level]}`} onClick={() => open(`level:${l.level}`)}>Modifier</Button>
                      )}
                    </div>
                    {editing === `level:${l.level}` && <LevelForm level={l} onDone={done} onClose={close} />}
                  </li>
                ))}
              </ul>
            </Section>
            <Section title="Signes de gravité" aside={editing !== 'new' && <Button variant="module" onClick={() => open('new')}>Ajouter un signe</Button>}>
              {editing === 'new' && <SignForm sign={null} levels={levels.data} onDone={done} onClose={close} />}
              {CATEGORIES.map((c) => {
                const list = signs.data.filter((s) => s.category === c)
                return list.length > 0 && (
                  <div key={c}>
                    <h4 className="text-sm font-semibold text-slate-800">{CATEGORY_LABELS[c]}</h4>
                    <ul className="divide-y divide-slate-100 text-sm">
                      {list.map((s) => (
                        <li key={s.id} className="py-1.5">
                          <div className="flex flex-wrap items-center gap-3">
                            <LevelBadge level={s.level} name={levelName(s.level)} />
                            <span className={`flex-1 ${s.is_active ? 'text-slate-900' : 'text-slate-500'}`}>{s.name}{!s.is_active && ' (retiré du tri)'}</span>
                            {editing !== `sign:${s.id}` && (
                              <button type="button" className="min-h-9 px-2 underline" aria-label={`Modifier : ${s.name}`} onClick={() => open(`sign:${s.id}`)}>Modifier</button>
                            )}
                          </div>
                          {editing === `sign:${s.id}` && <SignForm sign={s} levels={levels.data} onDone={done} onClose={close} />}
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
            </Section>
          </>
        )}
      </div>
    </ModulePage>
  )
}
