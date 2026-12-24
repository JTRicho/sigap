import { useState, type ReactNode } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { addDays, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { monthLabel } from '../components/accountingDisplay'
import { AccountingPage, Hint, Loaded } from '../components/Parts'
import { CheckLists, DecemberChecks, YearEnd } from '../components/YearEnd'
import {
  useClosePeriod, useOpenFiscalYear, usePeriodChecks, usePeriods, useReopenings, useReopenPeriod, useSetEntryRules, useSettings, useSetTaxRegime, useStartAccounting, useStartFixed,
} from '../hooks/useAccounting'
import type { PeriodRow, SettingsRow } from '../types'

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section aria-labelledby={id} className="space-y-2"><h2 id={id} className="font-semibold text-(--mod)">{title}</h2>{children}</section>
}

/** Premier du mois possible comme départ : cette année ou l'année dernière. */
function StartForm({ current, onDone }: { current: string | null; onDone?: () => void }) {
  const today = todayIso()
  const start = useStartAccounting()
  const [month, setMonth] = useState((current ?? `${today.slice(0, 4)}-01-01`).slice(0, 7))
  const [error, setError] = useState<string | null>(null)
  const message = error ?? start.error?.message
  // De ce mois-ci à janvier de l'année dernière.
  const year = Number(today.slice(0, 4))
  const months = Array.from({ length: 12 + Number(today.slice(5, 7)) }, (_, i) => `${year - 1 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`).reverse()
  return (
    <form noValidate aria-label="Départ de la comptabilité" className="max-w-xl space-y-2 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (start.isPending) return
      if (!/^\d{4}-\d{2}$/.test(month)) return setError('Choisissez le mois de départ.')
      setError(null)
      start.mutate(`${month}-01`, { onSuccess: onDone })
    }}>
      <p className="text-sm">Choisissez le mois à partir duquel SIGAP tient la comptabilité. Tout ce qui est plus ancien va dans les soldes de départ. Le plus simple est le 1er janvier. Cette date se corrige tant qu’aucune écriture n’existe.</p>
      <SelectField label="Premier mois" className="w-52" value={month} options={months.map((m) => ({ value: m, label: monthLabel(`${m}-01`) }))} onChange={(e) => setMonth(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <Button type="submit" variant="module" disabled={start.isPending}>{start.isPending ? 'Envoi…' : current ? 'Changer la date de départ' : 'Démarrer la comptabilité'}</Button>
    </form>
  )
}

/** Avant de clôturer : ce qui bloque, ce qui mérite un regard. */
function ClosePanel({ period, onDone }: { period: PeriodRow; onDone: () => void }) {
  const checks = usePeriodChecks(period.id)
  const close = useClosePeriod()
  const name = monthLabel(period.start_date)
  return (
    <div role="group" aria-label={`Clôturer ${name}`} className="max-w-2xl space-y-2 rounded-sm border border-slate-300 p-3 text-sm">
      <p>Une fois {name} clos, plus aucune écriture n’y entre. Vous pourrez rouvrir seulement le dernier mois clos, tant que son trimestre n’est pas arrêté.</p>
      <Loaded query={checks}>
        {(rows) => {
          const blocking = rows.some((c) => c.is_blocking)
          return (
            <>
              <CheckLists rows={rows} clean="Tout est en ordre pour ce mois." />
              {period.period_number === 12 && <DecemberChecks yearId={period.fiscal_year_id} />}
              {close.isError && <ErrorText>{close.error.message}</ErrorText>}
              <div className="flex gap-2">
                {!blocking && <Button variant="module" disabled={close.isPending || checks.isFetching} onClick={() => close.mutate(period.id, { onSuccess: onDone })}>{close.isPending ? 'Clôture…' : `Clôturer ${name}`}</Button>}
                <Button variant="outline" onClick={onDone}>Revenir</Button>
              </div>
            </>
          )
        }}
      </Loaded>
    </div>
  )
}

function Months({ periods }: { periods: PeriodRow[] }) {
  const canClose = useCan('accounting.close')
  const [open, setOpen] = useState<{ id: string; action: 'close' | 'reopen' } | null>(null)
  const reopen = useReopenPeriod()
  const openYear = useOpenFiscalYear()
  const reopenings = useReopenings()
  const today = todayIso()
  const toClose = periods.find((p) => p.status === 'OPEN')
  const lastClosed = periods.filter((p) => p.status === 'CLOSED').at(-1)
  const lastDay = periods.at(-1)?.end_date ?? today
  // Le prochain exercice s'ouvre au plus tôt deux mois avant son début.
  const canOpenYear = lastDay < addDays(today, 60)
  const nextYear = Number(lastDay.slice(0, 4)) + 1
  const shown = periods.filter((p) => p.start_date <= today || p.status === 'CLOSED').reverse()
  return (
    <Section id="mois" title="Mois">
      {canOpenYear && (
        <div className="max-w-2xl space-y-2 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm">
          <p>L’exercice {nextYear} n’est pas encore ouvert. Sans lui, les opérations à partir du 1er janvier {nextYear} attendront.</p>
          {canClose ? <Button disabled={openYear.isPending} onClick={() => openYear.mutate()}>{openYear.isPending ? 'Ouverture…' : `Ouvrir l’exercice ${nextYear}`}</Button> : <p>Le directeur financier l’ouvre ici.</p>}
          {openYear.isError && <ErrorText>{openYear.error.message}</ErrorText>}
        </div>
      )}
      <table aria-label="Mois" className="w-full max-w-4xl text-left text-sm">
        <thead><tr className="border-b border-slate-200 text-slate-600"><th className="py-2 pr-3 font-medium">Mois</th><th className="py-2 pr-3 font-medium">État</th><th className="py-2 pr-3 font-medium">Clôtures et réouvertures</th><th className="py-2"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {shown.map((p) => {
            const name = monthLabel(p.start_date)
            return (
              <tr key={p.id} className="border-b border-slate-100 align-top">
                <td className="py-1.5 pr-3 font-medium">{name}</td>
                <td className="py-1.5 pr-3">{p.locked_at ? <Badge tone="slate">Arrêté</Badge> : p.status === 'CLOSED' ? <Badge tone="slate">Clos</Badge> : <Badge tone="green">Ouvert</Badge>}</td>
                <td className="py-1.5 pr-3">
                  {p.closed_at && <p>Clos le {formatFullDayTime(p.closed_at)}</p>}
                  {reopenings.data?.filter((r) => r.accounting_period_id === p.id).map((r) => (
                    <p key={r.id} className="text-slate-600">Rouvert le {formatFullDayTime(r.reopened_at)}{r.reopened_by_name && ` par ${r.reopened_by_name}`} : « {r.reason} »</p>
                  ))}
                </td>
                <td className="py-1.5 text-right">
                  {canClose && !(open?.action === 'close' && open.id === p.id) && p.id === toClose?.id && p.end_date < today && <Button variant="outline" onClick={() => setOpen({ id: p.id, action: 'close' })}>Clôturer…</Button>}
                  {canClose && !(open?.action === 'reopen' && open.id === p.id) && p.id === lastClosed?.id && !p.locked_at && <Button variant="outline" onClick={() => setOpen({ id: p.id, action: 'reopen' })}>Rouvrir…</Button>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {open?.action === 'close' && open.id === toClose?.id && <ClosePanel key={open.id} period={toClose} onDone={() => setOpen(null)} />}
      {open?.action === 'reopen' && open.id === lastClosed?.id && (
        <ReasonForm key={open.id} title={`Rouvrir ${monthLabel(lastClosed.start_date)}`} label="Pourquoi le rouvrir ?" placeholder="ex. facture oubliée" submitLabel="Rouvrir" missing="Indiquez pourquoi vous rouvrez ce mois."
          warning={`Des écritures pourront de nouveau entrer en ${monthLabel(lastClosed.start_date)}. La réouverture et son motif restent notés.`} onDone={() => setOpen(null)}
          action={{ mutateAsync: (reason) => reopen.mutateAsync({ id: open.id, reason }), isPending: reopen.isPending, error: reopen.error }} />
      )}
    </Section>
  )
}

function TaxForm({ settings }: { settings: SettingsRow }) {
  const canClose = useCan('accounting.close')
  const [regime, setRegime] = useState(settings.tax_regime ?? '')
  const [recover, setRecover] = useState(settings.recover_vat)
  const [error, setError] = useState<string | null>(null)
  const save = useSetTaxRegime()
  const message = error ?? save.error?.message
  if (!canClose) {
    return <p className="text-sm">{settings.tax_regime === 'TPS' ? 'Taxe professionnelle synthétique (TPS).' : settings.tax_regime === 'REAL' ? `Régime du réel, ${settings.recover_vat ? 'avec' : 'sans'} récupération de la TVA des fournisseurs.` : 'Le directeur financier ne l’a pas encore choisi.'}</p>
  }
  return (
    <form noValidate aria-label="Régime fiscal" className="max-w-xl space-y-2 text-sm" onChange={() => save.reset()} onSubmit={(e) => {
      e.preventDefault()
      if (save.isPending) return
      if (!regime) return setError('Choisissez le régime fiscal.')
      setError(null)
      save.mutate({ regime, recoverVat: regime === 'REAL' && recover })
    }}>
      <label className="flex gap-2"><input type="radio" name="regime" checked={regime === 'TPS'} onChange={() => setRegime('TPS')} /> Taxe professionnelle synthétique (TPS)</label>
      <label className="flex gap-2"><input type="radio" name="regime" checked={regime === 'REAL'} onChange={() => setRegime('REAL')} /> Régime du réel</label>
      {regime === 'REAL' && <label className="ml-6 flex gap-2"><input type="checkbox" checked={recover} onChange={(e) => setRecover(e.target.checked)} /> La clinique récupère la TVA de ses fournisseurs (seulement pour des activités soumises à la TVA)</label>}
      <p className="text-slate-600">À vérifier avec votre expert-comptable. Un changement vaut pour les prochaines factures.</p>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex items-center gap-3"><Button type="submit" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer le régime fiscal'}</Button>{save.isSuccess && <span role="status" className="text-emerald-900">Enregistré.</span>}</div>
    </form>
  )
}

function RulesForm({ settings }: { settings: SettingsRow }) {
  const canManage = useCan('accounting.manage_accounts')
  const [length, setLength] = useState(settings.account_number_length ? String(settings.account_number_length) : '')
  const [reference, setReference] = useState(String(settings.reference_min_length))
  const [description, setDescription] = useState(String(settings.description_min_length))
  const [error, setError] = useState<string | null>(null)
  const save = useSetEntryRules()
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label="Règles de saisie" className="max-w-3xl space-y-2" onChange={() => save.reset()} onSubmit={(e) => {
      e.preventDefault()
      if (save.isPending) return
      const r = parseWhole(reference)
      const d = parseWhole(description)
      if (!r || r > 20) return setError('Le numéro de pièce demande de 1 à 20 caractères au moins.')
      if (!d || d > 50) return setError('Le libellé demande de 1 à 50 caractères au moins.')
      setError(null)
      save.mutate({ accountLength: length ? Number(length) : null, referenceMin: r, descriptionMin: d })
    }}>
      <div className="grid gap-3 md:grid-cols-3">
        <SelectField label="Chiffres d’un nouveau compte" value={length} disabled={!canManage} placeholder="Libre" onChange={(e) => setLength(e.target.value)}
          options={[4, 5, 6, 7, 8, 9, 10].map((n) => ({ value: String(n), label: `${n} chiffres` }))} />
        <TextField label="Longueur minimale du n° de pièce" inputMode="numeric" value={reference} disabled={!canManage} onChange={(e) => setReference(e.target.value)} />
        <TextField label="Longueur minimale du libellé" inputMode="numeric" value={description} disabled={!canManage} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <p className="text-sm text-slate-600">Ces règles valent pour les prochaines saisies. Les comptes déjà créés gardent leur numéro.</p>
      {message && <ErrorText>{message}</ErrorText>}
      {canManage && <div className="flex items-center gap-3 text-sm"><Button type="submit" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer les règles'}</Button>{save.isSuccess && <span role="status" className="text-emerald-900">Enregistré.</span>}</div>}
    </form>
  )
}

/** Mois à clôturer, exercice suivant, régime fiscal et règles de saisie. */
export function PeriodsPage() {
  const canClose = useCan('accounting.close')
  const settings = useSettings()
  const periods = usePeriods()
  const fixed = useStartFixed()
  const [changing, setChanging] = useState(false)
  return (
    <AccountingPage title="mois et réglages">
      <Loaded query={settings}>
        {(s) => s === null ? (
          <div className="space-y-3">
            <Hint><p>La comptabilité n’est pas encore démarrée. Le démarrage installe le plan comptable SYSCOHADA, les journaux et les mois.</p></Hint>
            {canClose ? <StartForm current={null} /> : <p>Le directeur financier la démarre ici.</p>}
          </div>
        ) : (
          <div className="space-y-6">
            <div className="space-y-2">
              <p className="text-sm">La comptabilité est tenue dans SIGAP depuis le <strong>{formatDate(s.start_date)}</strong>.
                {canClose && fixed.data === false && !changing && <button type="button" className="ml-2 text-(--mod) underline" onClick={() => setChanging(true)}>Corriger cette date</button>}</p>
              {changing && <StartForm current={s.start_date} onDone={() => setChanging(false)} />}
            </div>
            <Loaded query={periods}>{(p) => <><Months periods={p} /><Section id="annee" title="Trimestres et années"><YearEnd periods={p} /></Section></>}</Loaded>
            <Section id="fiscal" title="Régime fiscal"><TaxForm settings={s} /></Section>
            <Section id="regles" title="Règles de saisie"><RulesForm settings={s} /></Section>
          </div>
        )}
      </Loaded>
    </AccountingPage>
  )
}
