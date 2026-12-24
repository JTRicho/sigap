import { useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { CATEGORY_LABELS, options } from '../components/hrDisplay'
import { Holidays, LeaveTypes } from '../components/LeaveSettings'
import { FORM, HrPage, Section } from '../components/Parts'
import { ShiftTypes } from '../components/ShiftTypes'
import { useSubmit } from '../components/useSubmit'
import { useAllowanceTypes, usePositions, useSaveAllowanceType, useSavePosition } from '../hooks/useHr'
import type { AllowanceType, Position, PositionCategory } from '../types'

function PositionForm({ position, onDone }: { position: Position | null; onDone: () => void }) {
  // La version lue à l'ouverture : la base refuse si un collègue l'a changée entre-temps.
  const [p] = useState(position)
  const [name, setName] = useState(p?.name ?? '')
  const [category, setCategory] = useState<string>(p?.category ?? '')
  const [license, setLicense] = useState(p?.requires_license ?? false)
  const [active, setActive] = useState(p?.is_active ?? true)
  const save = useSavePosition()
  const { error, submit } = useSubmit()
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label={p ? `Modifier ${p.name}` : 'Nouveau poste'} className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(!name.trim() ? 'Donnez un nom au poste.' : !category ? 'Choisissez la catégorie du poste.' : null, async () => {
        await save.mutateAsync({ id: p?.id ?? null, name, category: category as PositionCategory, requiresLicense: license, isActive: active, updatedAt: p?.updated_at ?? null })
        onDone()
      })
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Nom du poste" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
        <SelectField label="Catégorie" placeholder="Choisir" value={category} options={options(CATEGORY_LABELS)} onChange={(e) => setCategory(e.target.value)} />
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={license} onChange={(e) => setLicense(e.target.checked)} /> Demande une inscription à un ordre professionnel (médecin, pharmacien, sage-femme…)</label>
      {p && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Proposé dans les nouveaux dossiers</label>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button>
        <Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

function AllowanceForm({ type, onDone }: { type: AllowanceType | null; onDone: () => void }) {
  const [t] = useState(type)
  const [name, setName] = useState(t?.name ?? '')
  const [active, setActive] = useState(t?.is_active ?? true)
  const save = useSaveAllowanceType()
  const { error, submit } = useSubmit()
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label={t ? `Modifier ${t.name}` : 'Nouvelle prime'} className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(name.trim() ? null : 'Donnez un nom à la prime.', async () => { await save.mutateAsync({ id: t?.id ?? null, name, isActive: active, updatedAt: t?.updated_at ?? null }); onDone() })
    }}>
      <TextField label="Nom de la prime" className="max-w-md" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      {t && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Proposée dans les contrats</label>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button>
        <Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

/** Listes communes à toute l'organisation : postes, primes fixes, horaires, absences et jours fériés. */
export function SettingsPage() {
  const canManage = useCan('hr.manage')
  const positions = usePositions()
  const allowances = useAllowanceTypes()
  const [position, setPosition] = useState<string | null>(null)
  const [allowance, setAllowance] = useState<string | null>(null)
  return (
    <HrPage title="réglages">
      <div className="space-y-6">
        <Hint><p>La catégorie suit la convention collective : elle servira pour l’essai, le préavis et la paie. Un poste ou une prime qui ne sert plus se retire de la liste sans rien changer aux dossiers existants.</p></Hint>
        <Section id="postes" title="Postes" action={canManage && position === null && <Button variant="outline" onClick={() => setPosition('new')}>Ajouter un poste</Button>}>
          <Loaded query={positions}>
            {(rows) => (
              <>
                {position !== null && <PositionForm key={position} position={rows.find((p) => p.id === position) ?? null} onDone={() => setPosition(null)} />}
                <table aria-label="Postes" className="w-full max-w-4xl text-left text-sm">
                  <thead><tr className="border-b border-slate-200 text-slate-600"><th className="py-2 pr-3 font-medium">Poste</th><th className="py-2 pr-3 font-medium">Catégorie</th><th className="py-2 pr-3 font-medium">Ordre professionnel</th><th className="py-2"><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr key={p.id} className="border-b border-slate-100">
                        <td className="py-1.5 pr-3 font-medium">{p.name} {!p.is_active && <Badge tone="slate">Retiré</Badge>}</td><td className="py-1.5 pr-3">{CATEGORY_LABELS[p.category]}</td>
                        <td className="py-1.5 pr-3">{p.requires_license ? 'Inscription demandée' : '—'}</td>
                        <td className="py-1.5 text-right">{canManage && <button type="button" className="text-(--mod) underline" aria-label={`Modifier ${p.name}`} onClick={() => setPosition(p.id)}>Modifier</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </Loaded>
        </Section>
        <Section id="primes" title="Primes fixes" action={canManage && allowance === null && <Button variant="outline" onClick={() => setAllowance('new')}>Ajouter une prime</Button>}>
          <Loaded query={allowances}>
            {(rows) => (
              <>
                {allowance !== null && <AllowanceForm key={allowance} type={rows.find((t) => t.id === allowance) ?? null} onDone={() => setAllowance(null)} />}
                <ul aria-label="Primes" className="max-w-4xl text-sm">
                  {rows.map((t) => (
                    <li key={t.id} className="flex items-baseline gap-2 border-b border-slate-100 py-1.5">
                      <span className="font-medium">{t.name}</span>{!t.is_active && <Badge tone="slate">Retirée</Badge>}
                      {canManage && <button type="button" className="ml-auto text-(--mod) underline" aria-label={`Modifier ${t.name}`} onClick={() => setAllowance(t.id)}>Modifier</button>}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Loaded>
        </Section>
        <ShiftTypes canManage={canManage} />
        <LeaveTypes canManage={canManage} />
        <Holidays canManage={canManage} />
      </div>
    </HrPage>
  )
}
