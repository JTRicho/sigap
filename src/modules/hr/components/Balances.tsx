import { useState } from 'react'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { useBalances, useSetBalance } from '../hooks/useLeave'
import type { LeaveBalance } from '../types'
import { balanceText, parseDays } from './leaveDisplay'
import { FORM, Reveal, Section } from './Parts'
import { useSubmit } from './useSubmit'

function BalanceForm({ row, onDone }: { row: LeaveBalance; onDone: () => void }) {
  const [d, setD] = useState({ asOf: todayIso(), days: '', reason: '' })
  const save = useSetBalance()
  const { error, submit } = useSubmit()
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label="Relever le solde" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      const days = parseDays(d.days)
      void submit(days === null ? 'Tapez le nombre de jours, par exemple 12 ou 4,5.' : !d.asOf ? 'Indiquez la date du relevé.' : !d.reason.trim() ? 'Indiquez d’où vient ce solde.' : null, async () => {
        await save.mutateAsync({ employeeId: row.employee_id, asOf: d.asOf, days: days as number, reason: d.reason })
        onDone()
      })
    }}>
      <p className="text-sm">{row.employee_name} : combien de jours ouvrables lui restait-il au soir de cette date ? SIGAP ajoute ensuite deux jours par mois et retire les congés pris.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Date du relevé" type="date" max={todayIso()} value={d.asOf} onChange={(e) => setD({ ...d, asOf: e.target.value })} />
        <TextField label="Jours restants" inputMode="decimal" maxLength={6} value={d.days} onChange={(e) => setD({ ...d, days: e.target.value })} />
        <TextField label="D’où vient ce solde" maxLength={300} placeholder="ex. registre des congés" value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button>
        <Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

/** Soldes de congé annuel de l'équipe ou de l'établissement. */
export function Balances({ facilityId }: { facilityId: string }) {
  const query = useBalances(facilityId, false)
  const [open, setOpen] = useState<LeaveBalance | null>(null)
  return (
    <Section id="soldes" title="Soldes de congé annuel">
      <p className="text-sm text-slate-600">Chaque mois complet ajoute deux jours. Les jours « réservés » sont ceux des congés acceptés à venir. Une mère de famille peut avoir droit à des jours en plus : ajoutez-les en relevant son solde.</p>
      {open && <Reveal on={open}><BalanceForm key={open.employee_id} row={open} onDone={() => setOpen(null)} /></Reveal>}
      <Loaded query={query}>
        {(rows) => (rows.length === 0 ? <p className="text-slate-600">Aucun salarié en CDI ou en CDD.</p> : (
          <table aria-label="Soldes de congé" className="w-full max-w-4xl text-left text-sm">
            <thead><tr className="border-b border-slate-200 text-slate-600">{['Personne', 'Service', 'Solde', 'Dernier relevé'].map((h) => <th key={h} className="py-2 pr-3 font-medium">{h}</th>)}<th className="py-2"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.employee_id} className="border-b border-slate-100">
                  <td className="py-1.5 pr-3 font-medium">{r.employee_name}</td><td className="py-1.5 pr-3">{r.service_name ?? '—'}</td>
                  <td className="py-1.5 pr-3">{r.balance === null ? <span className="text-amber-900">À relever</span> : balanceText({ balance: r.balance, reserved: r.reserved })}</td>
                  <td className="py-1.5 pr-3">{r.as_of ? `${formatDate(r.as_of)}, ${r.set_by_name ?? 'compte retiré'} : ${r.reason}` : '—'}</td>
                  <td className="py-1.5 text-right">{r.can_set && <button type="button" className="text-(--mod) underline" aria-label={`Relever le solde de ${r.employee_name}`} onClick={() => setOpen({ ...r })}>Relever</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </Loaded>
    </Section>
  )
}
