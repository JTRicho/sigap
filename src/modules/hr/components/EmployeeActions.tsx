import { useState } from 'react'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { useAccounts, useCancelDeparture, useChangeAssignment, useCorrectHireDate, useLinkAccount, useRecordDeparture, useRehire, useUpdateEmployee } from '../hooks/useHr'
import { useAssignmentLists } from '../hooks/useAssignmentLists'
import type { AssignmentDraft, Employee, StaffRow } from '../types'
import { AssignmentFields, IdentityFields } from './EmployeeFields'
import { checkAssignment, checkIdentity, identityOf, identityValues, values } from './hrChecks'
import { DEPARTURE_LABELS, options } from './hrDisplay'
import { FORM } from './Parts'
import { useSubmit } from './useSubmit'

interface FormProps { employee: Employee; onDone: () => void }

function Buttons({ label, busy, onDone }: { label: string; busy: boolean; onDone: () => void }) {
  return (
    <div className="flex gap-2">
      <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : label}</Button>
      <Button variant="outline" disabled={busy} onClick={onDone}>Revenir</Button>
    </div>
  )
}

export function IdentityForm({ employee, onDone }: FormProps) {
  // Le dossier tel que lu à l'ouverture : la base refuse si un collègue l'a changé entre-temps.
  const [first] = useState(employee)
  const [d, setD] = useState(identityOf(first))
  const update = useUpdateEmployee()
  const { error, submit } = useSubmit()
  const message = error ?? update.error?.message
  return (
    <form noValidate aria-label="Corriger le dossier" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(checkIdentity(d), async () => { await update.mutateAsync({ id: first.id, values: identityValues(d), updatedAt: first.updated_at }); onDone() })
    }}>
      <IdentityFields value={d} onChange={setD} />
      {message && <ErrorText>{message}</ErrorText>}
      <Buttons label="Enregistrer" busy={update.isPending} onDone={onDone} />
    </form>
  )
}

/** L'ancienneté part de cette date : elle se corrige avec un motif. */
export function HireDateForm({ employee, onDone }: FormProps) {
  const [first] = useState(employee)
  const [date, setDate] = useState(first.hire_date)
  const [reason, setReason] = useState('')
  const correct = useCorrectHireDate()
  const { error, submit } = useSubmit()
  const message = error ?? correct.error?.message
  return (
    <form noValidate aria-label="Corriger la date d’embauche" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(!date || date === first.hire_date ? 'Indiquez la bonne date.' : !reason.trim() ? 'Indiquez pourquoi la date change.' : null, async () => {
        await correct.mutateAsync({ id: first.id, date, reason, updatedAt: first.updated_at })
        onDone()
      })
    }}>
      <p className="text-sm">L’ancienneté part de cette date. Elle ne peut pas venir après le début du premier contrat.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Date d’embauche" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField label="Pourquoi" className="sm:col-span-2" maxLength={300} placeholder="ex. mal saisie" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <Buttons label="Enregistrer" busy={correct.isPending} onDone={onDone} />
    </form>
  )
}

/** Changement de poste, ou retour d'un ancien agent : les mêmes champs. */
export function AssignmentForm({ employee, row, mode, onDone }: FormProps & { row: StaffRow; mode: 'CHANGE' | 'REHIRE' }) {
  const [first] = useState(employee)
  const ids: AssignmentDraft = { position_id: first.position_id, service_id: first.service_id ?? '', manager_id: first.manager_id ?? '' }
  const [d, setD] = useState(ids)
  const [date, setDate] = useState(todayIso())
  const [note, setNote] = useState('')
  const lists = useAssignmentLists(first.facility_id)
  const change = useChangeAssignment()
  const rehire = useRehire()
  const { error, submit } = useSubmit()
  const back = mode === 'REHIRE'
  const action = back ? rehire : change
  const message = error ?? action.error?.message
  return (
    <form noValidate aria-label={back ? 'Retour dans le personnel' : 'Changer d’affectation'} className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(checkAssignment(d) ?? (date ? null : 'Indiquez la date.'), async () => {
        await (back ? rehire.mutateAsync({ id: first.id, values: values(d), date }) : change.mutateAsync({ id: first.id, values: values(d), date, note, updatedAt: first.updated_at }))
        onDone()
      })
    }}>
      <p className="text-sm">{back ? 'Le même dossier est rouvert. L’ancienneté repart de la date de retour, et il faudra proposer un nouveau contrat. Si la personne revient comme prestataire, ou comme salariée, changez d’abord son profil dans « Corriger le dossier ».' : 'L’ancien poste reste dans l’historique. Le salaire ne change pas ici : il se change dans le contrat.'}</p>
      <Loaded query={lists}>
        {(data) => <AssignmentFields value={d} lists={data} employeeId={first.id} current={{ service: row.service_name, manager: row.manager_name, ids }} onChange={setD} />}
      </Loaded>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label={back ? 'De retour le' : 'Depuis le'} type="date" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
        {!back && <TextField label="Remarque" className="sm:col-span-2" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <Buttons label={back ? 'Rouvrir le dossier' : 'Enregistrer'} busy={action.isPending} onDone={onDone} />
    </form>
  )
}

export function AccountForm({ employee, onDone }: FormProps) {
  const [profileId, setProfileId] = useState('')
  const accounts = useAccounts(employee.facility_id)
  const link = useLinkAccount()
  const { error, submit } = useSubmit()
  const message = error ?? link.error?.message
  return (
    <form noValidate aria-label="Compte SIGAP" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(profileId ? null : 'Choisissez un compte.', async () => { await link.mutateAsync({ id: employee.id, profileId }); onDone() })
    }}>
      <p className="text-sm">Dossier de <strong className="font-semibold">{employee.first_name} {employee.last_name}</strong>. Relié à son compte, l’agent retrouve ici son dossier et ses contrats. Vérifiez bien le nom : ce compte pourra lire ce dossier.</p>
      {employee.account_name && (
        <p className="flex flex-wrap items-center gap-3 text-sm">
          Compte relié : {employee.account_name}
          <Button variant="outline" disabled={link.isPending} onClick={() => void submit(null, async () => { await link.mutateAsync({ id: employee.id, profileId: null }); onDone() })}>Détacher ce compte</Button>
        </p>
      )}
      {!employee.account_name && <Loaded query={accounts}>
        {(rows) => (rows.length === 0 ? <p className="text-sm text-slate-600">Tous les comptes ouverts sont déjà reliés à un dossier.</p>
          : <SelectField label="Compte sans dossier" className="max-w-md" placeholder="Choisir" value={profileId} options={rows.map((a) => ({ value: a.profile_id, label: `${a.display_name} (${a.username})` }))} onChange={(e) => setProfileId(e.target.value)} />)}
      </Loaded>}
      {message && <ErrorText>{message}</ErrorText>}
      {employee.account_name ? <Button variant="outline" disabled={link.isPending} onClick={onDone}>Revenir</Button> : <Buttons label="Relier ce compte" busy={link.isPending} onDone={onDone} />}
    </form>
  )
}

export function DepartureForm({ employee, onDone }: FormProps) {
  const [first] = useState(employee)
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const record = useRecordDeparture()
  const { error, submit } = useSubmit()
  const message = error ?? record.error?.message
  return (
    <form noValidate aria-label="Noter un départ" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(!date ? 'Indiquez le dernier jour de travail.' : !reason ? 'Choisissez la raison du départ.' : null, async () => {
        await record.mutateAsync({ id: first.id, date, reason, note, updatedAt: first.updated_at })
        onDone()
      })
    }}>
      <p className="text-sm">Le contrat s’arrête ce jour-là et une proposition en attente est annulée. Le dossier reste. L’agent voit cette date dans son propre dossier : prévenez-le d’abord. Le compte SIGAP, lui, se ferme à part : demandez-le à l’administrateur.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Dernier jour de travail" type="date" min={first.hire_date} disabled={reason === 'NO_SHOW'} value={date} onChange={(e) => setDate(e.target.value)} />
        <SelectField label="Raison" placeholder="Choisir" value={reason} options={options(DEPARTURE_LABELS)} onChange={(e) => { setReason(e.target.value); if (e.target.value === 'NO_SHOW') setDate(first.hire_date); else if (reason === 'NO_SHOW') setDate('') }} />
        <TextField label="Remarque" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <Buttons label="Noter le départ" busy={record.isPending} onDone={onDone} />
    </form>
  )
}

export function CancelDepartureForm({ employee, onDone }: FormProps) {
  const cancel = useCancelDeparture()
  return (
    <ReasonForm title="Annuler le départ" label="Pourquoi" placeholder="ex. erreur de date" submitLabel="Annuler le départ" missing="Indiquez pourquoi le départ est annulé."
      warning={`Le départ du ${formatDate(employee.departure_date)} est effacé et les contrats reprennent comme avant ce départ. Si la personne est vraiment partie puis revenue, choisissez plutôt « Retour ». Une proposition qui attendait est à refaire.`}
      onDone={onDone} action={{ mutateAsync: (reason) => cancel.mutateAsync({ id: employee.id, reason }), isPending: cancel.isPending, error: cancel.error }} />
  )
}
