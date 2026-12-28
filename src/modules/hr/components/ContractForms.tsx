import { useRef, useState } from 'react'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { EntryList } from '@/core/ui/EntryList'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { useAllowanceTypes, useProposeChange, useProposeContract } from '../hooks/useHr'
import type { Contract, ContractDraft, PayProfile, PositionCategory, Term, TermDraft } from '../types'
import { checkContract, checkTerm, contractValues, effectiveMonths, EMPTY_TERM, isBelowMinimum, isLongTrial, keepTerm, MINIMUM_WAGE, monthlyTotal, parseHours, termOf, termValues } from './hrChecks'
import { CONTRACT_LABELS, options } from './hrDisplay'
import { FORM } from './Parts'
import { useSubmit } from './useSubmit'

type AllowanceDraft = TermDraft['allowances'][number]

function allowanceIssue(a: AllowanceDraft, all: AllowanceDraft[]): string | null {
  if (!a.allowance_type_id) return 'choisissez la prime.'
  if (!parseWhole(a.amount)) return 'indiquez le montant par mois.'
  return all.some((x) => x.key !== a.key && x.allowance_type_id === a.allowance_type_id) ? 'cette prime est notée deux fois.' : null
}

function TermFields<D extends TermDraft>({ type, value: d, onChange }: { type: string; value: D; onChange: (value: D) => void }) {
  const types = useAllowanceTypes()
  const nameOf = (id: string) => types.data?.find((t) => t.id === id)?.name
  if (type === 'SESSIONAL') {
    return <TextField label="Montant d’une vacation (FCFA)" className="max-w-xs" inputMode="numeric" value={d.base_salary} onChange={(e) => onChange({ ...d, base_salary: numberInput(e.target.value) })} />
  }
  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label={type === 'INTERNSHIP' ? 'Gratification par mois (FCFA, 0 si aucune)' : 'Salaire de base brut par mois (FCFA)'} inputMode="numeric" value={d.base_salary} onChange={(e) => onChange({ ...d, base_salary: numberInput(e.target.value) })} />
        <TextField label="Heures par semaine" inputMode="decimal" value={d.weekly_hours} onChange={(e) => onChange({ ...d, weekly_hours: numberInput(e.target.value) })} />
      </div>
      {isBelowMinimum(type, d) && <p className="text-sm text-amber-900">C’est moins que le minimum légal : le SMIG est de {formatFcfa(MINIMUM_WAGE)} par mois pour 40 heures par semaine.</p>}
      {(parseHours(d.weekly_hours) ?? 0) > 40 && <p className="text-sm text-amber-900">La durée légale est de 40 heures par semaine : au-delà, ce sont des heures supplémentaires.</p>}
      <p className="text-sm font-semibold text-(--mod)">Primes fixes de chaque mois</p>
      <EntryList
        entries={d.allowances}
        onChange={(allowances) => onChange({ ...d, allowances })}
        create={() => ({ key: crypto.randomUUID(), allowance_type_id: '', amount: '' })}
        confirmOnEnter
        max={20}
        noun="prime"
        feminine
        confirmLabel="Ajouter au contrat"
        problemOf={allowanceIssue}
        summaryOf={(a) => ({
          title: nameOf(a.allowance_type_id) ?? (a.allowance_type_id ? 'Prime' : 'Prime à choisir'), details: parseWhole(a.amount) ? `${formatFcfa(parseWhole(a.amount) ?? 0)} par mois` : '',
          missing: allowanceIssue(a, d.allowances) ?? undefined,
        })}
        renderForm={(a, rank, change) => (
          <div role="group" aria-label={`Prime ${rank}`} className="flex flex-wrap items-end gap-2">
            <SelectField label="Prime" className="w-56" placeholder="Choisir" value={a.allowance_type_id} onChange={(e) => change({ ...a, allowance_type_id: e.target.value })}
              options={(types.data ?? []).filter((t) => t.is_active || t.id === a.allowance_type_id).map((t) => ({ value: t.id, label: t.name }))} />
            <TextField label="Montant par mois (FCFA)" className="w-52" inputMode="numeric" value={a.amount} onChange={(e) => change({ ...a, amount: numberInput(e.target.value) })} />
          </div>
        )}
      />
      {types.isError && <ErrorText>{types.error.message}</ErrorText>}
      {d.allowances.length > 0 && <p className="text-sm">Total brut par mois : <strong className="font-semibold">{formatFcfa(monthlyTotal(d))}</strong></p>}
    </div>
  )
}

/** Nouveau contrat : il part à la validation du directeur ou du directeur financier. */
export function ContractForm({ employeeId, profile, category, hireDate, current, onDone }: { employeeId: string; profile: PayProfile; category: PositionCategory; hireDate: string; current: Contract | null; onDone: () => void }) {
  const last = current?.terms.filter((t) => t.status === 'ACTIVE').at(-1)
  const firstType = profile === 'PROVIDER' ? 'SESSIONAL' : ''
  const [d, setD] = useState<ContractDraft>({ ...(current && last ? keepTerm(current.contract_type, firstType, termOf(last)) : EMPTY_TERM), contract_type: firstType, start_date: current ? '' : hireDate, end_date: '', trial_end_date: '' })
  const propose = useProposeContract()
  const { error, submit } = useSubmit()
  // Même numéro d'envoi tant que la saisie ne change pas : un second clic ne crée pas de doublon.
  const submission = useRef<{ content: string; id: string } | null>(null)
  const message = error ?? propose.error?.message
  return (
    <form noValidate aria-label="Nouveau contrat" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(checkContract(d), async () => {
        const values = contractValues(d)
        const content = JSON.stringify(values)
        if (submission.current?.content !== content) submission.current = { content, id: crypto.randomUUID() }
        await propose.mutateAsync({ employeeId, values, submissionId: submission.current.id })
        onDone()
      })
    }}>
      {current && <p className="text-sm">{current.end_date && current.end_date < todayIso() ? `Une fois accepté, ce contrat fait suite au contrat ${current.contract_number}, fini le ${formatDate(current.end_date)}.` : `Une fois accepté, ce contrat remplace le contrat ${current.contract_number}, qui s’arrête la veille.`}</p>}
      {!current && <p className="text-sm">Pour une personne déjà en poste, son contrat actuel suffit. Si vous voulez aussi garder ses anciens contrats, commencez par le plus ancien.</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField label="Type de contrat" placeholder="Choisir" value={d.contract_type} options={options(CONTRACT_LABELS).filter((o) => profile === 'EMPLOYEE' || o.value === 'SESSIONAL')} onChange={(e) => setD({ ...d, ...keepTerm(d.contract_type, e.target.value, d), contract_type: e.target.value })} />
        <TextField label="Début" type="date" min={hireDate} value={d.start_date} onChange={(e) => setD({ ...d, start_date: e.target.value })} />
        {d.contract_type !== '' && d.contract_type !== 'PERMANENT' && <TextField label={d.contract_type === 'SESSIONAL' ? 'Fin (si elle est prévue)' : 'Fin'} type="date" min={d.start_date} value={d.end_date} onChange={(e) => setD({ ...d, end_date: e.target.value })} />}
        {d.contract_type !== 'INTERNSHIP' && <TextField label="Fin de l’essai (s’il y en a un)" type="date" min={d.start_date} value={d.trial_end_date} onChange={(e) => setD({ ...d, trial_end_date: e.target.value })} />}
      </div>
      {d.contract_type !== 'INTERNSHIP' && isLongTrial(category, d.start_date, d.trial_end_date) && <p className="text-sm text-amber-900">Cet essai est plus long que l’usage : un mois pour un agent d’exécution, trois mois pour un agent de maîtrise ou un cadre (convention collective générale).</p>}
      <TermFields type={d.contract_type} value={d} onChange={setD} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={propose.isPending}>{propose.isPending ? 'Envoi…' : 'Envoyer pour validation'}</Button>
        <Button variant="outline" disabled={propose.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

/** Nouveau salaire, autres heures ou autres primes, à partir du premier jour d'un mois. */
export function ChangeForm({ contract, last, onDone }: { contract: Contract; last: Term; onDone: () => void }) {
  const [d, setD] = useState<TermDraft>(termOf(last))
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  const propose = useProposeChange()
  const { error, submit } = useSubmit()
  const message = error ?? propose.error?.message
  const same = JSON.stringify(termValues(contract.contract_type, d)) === JSON.stringify(termValues(contract.contract_type, termOf(last)))
  const problem = checkTerm(contract.contract_type, d) ?? (same ? 'Changez le salaire, les heures ou une prime.' : !date ? 'Choisissez à partir de quel mois.' : !reason.trim() ? 'Indiquez le motif du changement.' : null)
  return (
    <form noValidate aria-label="Changer le salaire" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(problem, async () => {
        await propose.mutateAsync({ contractId: contract.id, values: termValues(contract.contract_type, d), date, reason })
        onDone()
      })
    }}>
      <TermFields type={contract.contract_type} value={d} onChange={setD} />
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField label="À partir du" placeholder="Choisir" value={date} options={effectiveMonths(todayIso(), last.effective_date, contract.end_date).map((m) => ({ value: m, label: formatDate(m) }))} onChange={(e) => setDate(e.target.value)} />
        <TextField label="Motif" className="sm:col-span-2" maxLength={300} placeholder="ex. augmentation annuelle" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={propose.isPending}>{propose.isPending ? 'Envoi…' : 'Envoyer pour validation'}</Button>
        <Button variant="outline" disabled={propose.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}
