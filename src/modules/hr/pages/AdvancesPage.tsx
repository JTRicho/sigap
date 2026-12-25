import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatTimestampDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { FORM, HrPage, Section } from '../components/Parts'
import { advanceState, advanceText, checkAdvance } from '../components/staffPayDisplay'
import { useSubmit } from '../components/useSubmit'
import { useOwnEmployee, useStaff } from '../hooks/useHr'
import { useAdvanceRoom, useAdvanceRules, useAdvances, useCancelAdvance, useDecideAdvance, useOwnAdvances, useRequestAdvance, useSaveAdvanceRules } from '../hooks/useStaffPay'
import type { AdvanceRules, SalaryAdvance } from '../types'

/** Demander pour soi (`employeeId` donné), ou pour un agent choisi dans la liste. */
function AdvanceForm({ facilityId, employeeId, onDone }: { facilityId: string; employeeId?: string; onDone: (done?: string) => void }) {
  const [d, setD] = useState({ employeeId: employeeId ?? '', amount: '', months: '1', reason: '' })
  // Un nouvel envoi du même contenu ne crée pas une seconde demande ; un autre contenu, si.
  const [submissionId, renew] = useState(() => crypto.randomUUID())
  const own = employeeId !== undefined
  const staff = useStaff(facilityId, !own)
  const room = useAdvanceRoom(d.employeeId)
  const request = useRequestAdvance()
  const { error, submit } = useSubmit()
  const set = (change: Partial<typeof d>) => { setD((x) => ({ ...x, ...change })); renew(crypto.randomUUID()); request.reset() }
  const message = error ?? request.error?.message ?? room.error?.message ?? staff.error?.message
  const people = (staff.data ?? []).filter((s) => s.pay_profile === 'EMPLOYEE' && s.departure_date === null).map((s) => ({ value: s.employee_id, label: `${s.last_name} ${s.first_name}` }))
  return (
    <form noValidate aria-label={own ? 'Demander une avance' : 'Saisir une demande d’avance'} className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(checkAdvance(d, room.data, request.isError), async () => {
        await request.mutateAsync({ employeeId: d.employeeId, amount: parseWhole(d.amount) as number, months: Number(d.months), reason: d.reason, submissionId })
        onDone('Demande envoyée à la direction.')
      })
    }}>
      {!own && <SelectField label="Personne" placeholder="Choisir" value={d.employeeId} options={people} onChange={(e) => set({ employeeId: e.target.value })} />}
      {room.data && (
        <p className="text-sm">
          {room.data.base_salary === 0 ? 'Aucune avance possible : pas de contrat de salarié en cours, ou aucune paie validée pour un vacataire.'
            : <>Limite : {room.data.max_percent} % du salaire de base, soit {formatFcfa(room.data.allowed)}. {room.data.in_progress > 0 && `Déjà en cours : ${formatFcfa(room.data.in_progress)}. `}Encore possible : <strong className="font-semibold">{formatFcfa(room.data.available)}</strong>.</>}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Montant (FCFA)" inputMode="numeric" autoComplete="off" value={d.amount} onChange={(e) => set({ amount: numberInput(e.target.value) })} />
        <SelectField label="Retenue sur" placeholder={null} value={d.months} options={Array.from({ length: room.data?.max_months ?? 1 }, (_, i) => ({ value: String(i + 1), label: i === 0 ? 'une seule paie' : `${i + 1} paies` }))} onChange={(e) => set({ months: e.target.value })} />
      </div>
      <TextField label="Motif, si vous voulez (la direction et les ressources humaines le lisent)" maxLength={300} value={d.reason} onChange={(e) => set({ reason: e.target.value })} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={request.isPending}>{request.isPending ? 'Envoi…' : 'Envoyer la demande'}</Button>
        <Button variant="outline" disabled={request.isPending} onClick={() => onDone()}>Revenir</Button>
      </div>
    </form>
  )
}

function AdvanceRow({ advance: a, named }: { advance: SalaryAdvance; named: boolean }) {
  const [open, setOpen] = useState<'REFUSE' | 'CANCEL' | null>(null)
  const decide = useDecideAdvance()
  const cancel = useCancelAdvance()
  const [tone, label] = advanceState(a)
  const pending = decide.isPending || cancel.isPending
  const about = `l’avance de ${formatFcfa(a.amount)}${named ? ` de ${a.employee_name}` : ''}`
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        {named && <span className="font-medium">{a.employee_name}</span>}
        <span className="font-semibold whitespace-nowrap">{formatFcfa(a.amount)}</span>
        <Badge tone={tone}>{label}</Badge>
        <span className="text-sm text-slate-700">{advanceText(a)}</span>
      </div>
      <p className="text-xs text-slate-600">
        Demandée le {formatTimestampDate(a.requested_at)}{a.requested_by_name && ` par ${a.requested_by_name}`}{a.reason && ` : ${a.reason}`}.
        {a.decided_at && ` ${a.status === 'REFUSED' ? 'Refusée' : 'Accordée'} par ${a.decided_by_name ?? '—'} le ${formatTimestampDate(a.decided_at)}${a.decision_note ? ` : ${a.decision_note}` : ''}.`}
      </p>
      {open === 'REFUSE' ? (
        <ReasonForm title={`Refuser ${about}`} label="Pourquoi" placeholder="ex. une avance est déjà en cours" submitLabel="Refuser" missing="Indiquez pourquoi vous refusez." warning="La personne lira votre motif."
          action={{ mutateAsync: (note) => decide.mutateAsync({ id: a.id, accept: false, note }), isPending: decide.isPending, error: decide.error }} onDone={() => setOpen(null)} />
      ) : open === 'CANCEL' ? (
        <div role="group" aria-label={`Annuler ${about}`} className={FORM}>
          <p className="text-sm">Annuler cette demande ? Elle ne sera pas payée.</p>
          {cancel.isError && <ErrorText>{cancel.error.message}</ErrorText>}
          <div className="flex gap-2">
            <Button variant="dark" disabled={pending} onClick={() => cancel.mutate(a.id, { onSuccess: () => setOpen(null) })}>{pending ? 'Envoi…' : 'Annuler la demande'}</Button>
            <Button variant="outline" disabled={pending} onClick={() => setOpen(null)}>Revenir</Button>
          </div>
        </div>
      ) : (
        <>
          {decide.isError && <ErrorText>{decide.error.message}</ErrorText>}
          {(a.can_decide || a.can_cancel) && (
            <div className="flex flex-wrap gap-2">
              {a.can_decide && <Button variant="module" disabled={pending} aria-label={`Accorder ${about}`} onClick={() => decide.mutate({ id: a.id, accept: true })}>{decide.isPending ? 'Envoi…' : 'Accorder'}</Button>}
              {a.can_decide && <Button variant="outline" disabled={pending} aria-label={`Refuser ${about}`} onClick={() => { decide.reset(); setOpen('REFUSE') }}>Refuser…</Button>}
              {a.can_cancel && !a.can_decide && <Button variant="outline" disabled={pending} aria-label={`Annuler ${about}`} onClick={() => { cancel.reset(); setOpen('CANCEL') }}>Annuler…</Button>}
            </div>
          )}
        </>
      )}
    </li>
  )
}

function AdvanceList({ advances, named, empty, label }: { advances: SalaryAdvance[]; named: boolean; empty: string; label: string }) {
  if (advances.length === 0) return <p className="text-slate-600">{empty}</p>
  return <ul aria-label={label} className="max-w-4xl divide-y divide-slate-200">{advances.map((a) => <AdvanceRow key={a.id} advance={a} named={named} />)}</ul>
}

function RulesForm({ rules, onDone }: { rules: AdvanceRules; onDone: () => void }) {
  const [percent, setPercent] = useState(String(rules.max_percent))
  const [months, setMonths] = useState(String(rules.max_months))
  const save = useSaveAdvanceRules()
  const { error, submit } = useSubmit()
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label="Limite des avances" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      const p = /^\d{1,4}$/.test(percent.trim()) ? Number(percent) : null
      const m = /^\d{1,2}$/.test(months.trim()) ? Number(months) : null
      const problem = p === null || p > 1000 ? 'Indiquez un nombre entier, de 0 à 1000 %.' : m === null || m < 1 || m > 24 ? 'Indiquez un nombre de paies, de 1 à 24.' : null
      void submit(problem, async () => {
        await save.mutateAsync({ max_percent: p as number, max_months: m as number })
        onDone()
      })
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Total des avances en cours, en % du salaire de base" inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value)} />
        <TextField label="Retenue sur, au plus (nombre de paies)" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} />
      </div>
      <p className="text-sm text-slate-600">Avec 0 %, plus personne ne peut demander d’avance. Les avances déjà accordées ne changent pas.</p>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2"><Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button><Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button></div>
    </form>
  )
}

type View = 'ASKED' | 'RUNNING' | 'ALL'

function TeamAdvances({ facilityId }: { facilityId: string }) {
  const grants = useCan('hr.grant_advances')
  const prepares = useCan('hr.prepare_payroll')
  const [view, setView] = useState<View>('ASKED')
  const [form, setForm] = useState<'ASK' | 'RULES' | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const query = useAdvances(facilityId)
  const rules = useAdvanceRules()
  const { user } = useAuth()
  const own = useOwnEmployee(user?.userId ?? '')
  const current = rules.data ?? { max_percent: 50, max_months: 3 }
  return (
    <div className="space-y-3">
      {rules.isSuccess && <p className="text-sm">Limite : <strong className="font-semibold">{current.max_percent} %</strong> du salaire de base, avances en cours comprises, retenue sur {current.max_months} paie{current.max_months > 1 ? 's' : ''} au plus.</p>}
      {grants && own.data === null && <p className="text-sm text-red-800">Vous ne pouvez rien décider : votre compte n’est relié à aucun dossier du personnel. Demandez-le aux ressources humaines.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <ViewSwitch label="Avances affichées" value={view} onChange={setView} options={[{ value: 'ASKED', label: 'À décider' }, { value: 'RUNNING', label: 'En cours' }, { value: 'ALL', label: 'Toutes' }]} />
        {form === null && prepares && <Button variant="outline" onClick={() => { setForm('ASK'); setDone(null) }}>Saisir pour un agent</Button>}
        {form === null && grants && rules.isSuccess && <Button variant="outline" onClick={() => { setForm('RULES'); setDone(null) }}>Changer la limite</Button>}
      </div>
      {form === 'ASK' && <AdvanceForm facilityId={facilityId} onDone={(text) => { setForm(null); setDone(text ?? null) }} />}
      {form === 'RULES' && <RulesForm rules={current} onDone={() => setForm(null)} />}
      {done && <p role="status" className="text-sm text-green-800">{done}</p>}
      <Loaded query={query}>
        {(all) => <AdvanceList label="Avances du personnel" named empty={view === 'ASKED' ? 'Aucune demande à décider.' : view === 'RUNNING' ? 'Aucune avance en cours.' : 'Aucune avance pour le moment.'}
          advances={all.filter((a) => view === 'ALL' || (view === 'ASKED' ? a.status === 'REQUESTED' : a.status === 'APPROVED' && a.repaid < a.amount))} />}
      </Loaded>
    </div>
  )
}

function OwnAdvances({ employeeId, facilityId }: { employeeId: string; facilityId: string }) {
  const [asking, setAsking] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const query = useOwnAdvances()
  return (
    <div className="space-y-3">
      {done && <p role="status" className="text-sm text-green-800">{done}</p>}
      {asking ? <AdvanceForm facilityId={facilityId} employeeId={employeeId} onDone={(text) => { setAsking(false); setDone(text ?? null) }} /> : <Button variant="module" onClick={() => { setAsking(true); setDone(null) }}>Demander une avance</Button>}
      <Loaded query={query}>{(rows) => <AdvanceList label="Mes avances" named={false} advances={rows} empty="Vous n’avez demandé aucune avance." />}</Loaded>
    </div>
  )
}

/** Avances sur salaire : les siennes, et celles du personnel pour les RH, la direction et le comptable. */
export function AdvancesPage() {
  const { user } = useAuth()
  const seesAll = [useCan('hr.view_salary'), useCan('hr.pay_salaries')].some(Boolean)
  const own = useOwnEmployee(user?.userId ?? '')
  return (
    <HrPage title="avances sur salaire">
      <div className="space-y-6">
        <Hint><p>Une avance est une partie du salaire versée plus tôt. La direction l’accorde ou la refuse, le comptable la paie, puis la paie la retient toute seule. Les collègues n’en voient rien.</p></Hint>
        {seesAll && <Section id="personnel" title="Avances du personnel"><TeamAdvances facilityId={user?.facilityId ?? ''} /></Section>}
        <Section id="moi" title="Mes avances">
          <Loaded query={own}>{(me) => (!me ? <p className="text-slate-600">Votre compte n’est pas encore relié à un dossier du personnel : demandez-le aux ressources humaines.</p>
            : me.pay_profile === 'PROVIDER' ? <p className="text-slate-600">Vous êtes prestataire : une avance se retient sur un salaire, vous n’en avez pas.</p> : <OwnAdvances employeeId={me.id} facilityId={me.facility_id} />)}</Loaded>
        </Section>
      </div>
    </HrPage>
  )
}
