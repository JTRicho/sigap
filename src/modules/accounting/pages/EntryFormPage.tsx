import { useId, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { EntryList } from '@/core/ui/EntryList'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { AUXILIARY_ONE, openDate } from '../components/accountingDisplay'
import {
  accountText, checkEntry, draftFromEntry, emptyLine, entryLineIssue, findAccount, isEmpty, linesFromTemplate, missing, postingAccounts, totals, type EntryDraft, type LineDraft,
} from '../components/entryChecks'
import { AccountInput, AccountOptions, CellInput, PartyInput } from '../components/Fields'
import { AccountingPage, Hint, Loaded } from '../components/Parts'
import { useAccounts, useEntry, useJournals, usePeriods, useRecordEntry, useSettings, useTemplates } from '../hooks/useAccounting'
import type { AccountRow, AuxiliaryType, Journal, PeriodRow, SettingsRow, Template } from '../types'

function LineFields({ line: l, rank, listId, accounts, onChange }: {
  line: LineDraft
  rank: number
  listId: string
  accounts: AccountRow[]
  onChange: (over: Partial<LineDraft>) => void
}) {
  const type = findAccount(l.account, accounts)?.auxiliary_type as AuxiliaryType | null | undefined
  return (
    <fieldset aria-label={`Ligne ${rank}`} className="space-y-3">
      <legend className="mb-2 text-sm font-semibold text-slate-800">Ligne {rank}</legend>
      <div className="grid gap-3 md:grid-cols-2">
        <AccountInput label="Compte" visibleLabel listId={listId} value={l.account} onChange={(account) => {
          // Un tiers ne suit pas un changement de sorte de compte.
          const same = findAccount(account, accounts)?.auxiliary_type === type
          onChange(same ? { account } : { account, party: null })
        }} />
        {type && (
          <div>
            <p className="mb-1 text-sm font-semibold text-(--mod)" aria-hidden="true">{AUXILIARY_ONE[type]}</p>
            <PartyInput key={type} label={AUXILIARY_ONE[type]} type={type} value={l.party} onChange={(party) => onChange({ party })} />
          </div>
        )}
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <CellInput visibleLabel label="Débit" numeric value={l.debit} onChange={(t) => onChange({ debit: numberInput(t) })} />
        <CellInput visibleLabel label="Crédit" numeric value={l.credit} onChange={(t) => onChange({ credit: numberInput(t) })} />
        <CellInput visibleLabel label="Libellé de la ligne (facultatif)" className="md:col-span-2" value={l.description} maxLength={200} onChange={(description) => onChange({ description })} />
      </div>
    </fieldset>
  )
}

function EntryForm({ initial, initialTemplate, accounts, journals, periods, settings, templates }: {
  initial: EntryDraft
  initialTemplate: string
  accounts: AccountRow[]
  journals: Journal[]
  periods: PeriodRow[]
  settings: SettingsRow
  templates: Template[]
}) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const listId = useId()
  const [draft, setDraft] = useState(initial)
  const [templateId, setTemplateId] = useState(initialTemplate)
  const [error, setError] = useState<string | null>(null)
  const [submissionId] = useState(() => crypto.randomUUID())
  const record = useRecordEntry()
  const inFlight = useRef(false)
  // Change quand des lignes sont posées d'office (modèle, équilibre) : la première à compléter s'ouvre de nouveau.
  const [batch, setBatch] = useState(0)
  // Lignes posées par un modèle et pas encore touchées : un autre modèle peut les remplacer.
  const [untouched, setUntouched] = useState(initialTemplate ? initial.lines : null)
  const usable = postingAccounts(accounts)
  const set = (over: Partial<EntryDraft>) => setDraft((d) => ({ ...d, ...over }))
  const setLine = (key: string, over: Partial<LineDraft>) => setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...over } : l)) }))
  const sum = totals(draft.lines)
  const gap = missing(draft.lines)
  const date = draft.documentDate ? openDate(periods, draft.documentDate) : null
  const message = error ?? record.error?.message

  function chooseTemplate(id: string) {
    // Un modèle remplace les lignes : on ne perd pas des montants déjà tapés.
    if (id && draft.lines !== untouched && draft.lines.some((l) => l.debit.trim() || l.credit.trim())) return setError('Vous avez déjà saisi des montants : effacez-les avant de choisir un autre modèle.')
    setError(null)
    setTemplateId(id)
    const t = templates.find((x) => x.id === id)
    if (!t) return
    const lines = linesFromTemplate(t, accounts)
    setUntouched(lines)
    setBatch((n) => n + 1)
    set({ journalCode: t.journal_code, description: t.description, lines })
  }

  /** Met la différence sur la dernière ligne sans montant, ou sur une nouvelle ligne. */
  function balance() {
    if (!gap) return
    const free = [...draft.lines].reverse().find((l) => !l.debit.trim() && !l.credit.trim())
    const value = { [gap.side]: String(gap.amount) }
    if (free) setLine(free.key, value)
    else {
      set({ lines: [...draft.lines, emptyLine(value)] })
      setBatch((n) => n + 1)
    }
  }

  function summary(l: LineDraft) {
    const account = findAccount(l.account, accounts)
    const debit = parseWhole(l.debit)
    const credit = parseWhole(l.credit)
    return {
      title: account ? accountText(account) : l.account.trim() || 'Compte à choisir',
      details: [l.party?.name, debit ? `débit ${formatFcfa(debit)}` : '', credit ? `crédit ${formatFcfa(credit)}` : '', l.description.trim() && `« ${l.description.trim()} »`].filter(Boolean).join(', '),
      missing: entryLineIssue(l, accounts) ?? undefined,
    }
  }

  async function submit() {
    if (inFlight.current) return
    // Les lignes vides disparaissent : le numéro d'une ligne en erreur est alors celui de l'écran.
    const filled = draft.lines.filter((l) => !isEmpty(l))
    if (filled.length >= 2) set({ lines: filled })
    const problem = checkEntry(draft, accounts, settings, todayIso())
    setError(problem)
    if (problem) return
    inFlight.current = true
    try {
      const saved = await record.mutateAsync({
        facilityId: user?.facilityId ?? '', journalCode: draft.journalCode, documentDate: draft.documentDate, reference: draft.reference, description: draft.description, submissionId,
        lines: draft.lines.filter((l) => !isEmpty(l)).map((l) => {
          const account = findAccount(l.account, accounts) as AccountRow
          return {
            accountId: account.id, auxiliaryId: account.auxiliary_type ? l.party?.id ?? null : null, description: l.description,
            debit: Number(l.debit.replace(/\s/g, '')), credit: Number(l.credit.replace(/\s/g, '')),
          }
        }),
      })
      await navigate(`/comptabilite/ecritures/${saved.id}`)
    } catch {
      // Le message de la base s'affiche au-dessus du bouton.
    } finally {
      inFlight.current = false
    }
  }

  return (
    <form noValidate aria-label="Nouvelle écriture" className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <AccountOptions id={listId} accounts={usable} />
      <div className="grid max-w-5xl gap-3 md:grid-cols-4">
        <SelectField label="Partir d’un modèle" className="md:col-span-2" value={templateId} placeholder="Sans modèle" onChange={(e) => chooseTemplate(e.target.value)}
          options={templates.filter((t) => t.is_active).map((t) => ({ value: t.id, label: t.name }))} />
        <SelectField label="Journal" className="md:col-span-2" value={draft.journalCode} placeholder="Choisir" onChange={(e) => set({ journalCode: e.target.value })}
          options={journals.filter((j) => j.accepts_manual).map((j) => ({ value: j.code, label: `${j.code} : ${j.name}` }))} />
        <TextField label="Date de la pièce" type="date" value={draft.documentDate} max={todayIso()} min={settings.start_date} onChange={(e) => set({ documentDate: e.target.value })} />
        <TextField label="Numéro de pièce" value={draft.reference} maxLength={60} placeholder="ex. relevé 12, reçu 45" onChange={(e) => set({ reference: e.target.value })} />
        <TextField label="Libellé" className="md:col-span-2" value={draft.description} maxLength={200} placeholder="ex. Loyer de décembre" onChange={(e) => set({ description: e.target.value })} />
      </div>
      {draft.journalCode === 'AN' && <Hint><p>Les soldes de départ se datent du premier jour de la comptabilité : le {formatDate(settings.start_date)}.</p></Hint>}
      {date && date !== draft.documentDate && <p className="text-sm text-amber-900">Le mois de cette pièce est clos : l’écriture sera datée du {formatDate(date)}.</p>}
      {(draft.journalCode === 'BQ' || draft.journalCode === 'CA') && (
        <Hint>
          <p>Une facture déjà saisie dans « Achats » est déjà comptée comme dépense : ne la ressaisissez pas ici.</p>
          {draft.journalCode === 'CA' && <p>Si l’argent a été pris dans une caisse ouverte, il apparaîtra comme un manque à sa clôture. Prévenez le directeur financier, pour que la sortie ne soit pas comptée deux fois.</p>}
        </Hint>
      )}
      <div role="group" aria-label="Lignes à saisir" className="max-w-5xl">
        <EntryList
          key={batch}
          entries={draft.lines}
          onChange={(lines) => set({ lines })}
          create={emptyLine}
          guided
          confirmOnEnter
          max={200}
          noun="ligne"
          feminine
          confirmLabel="Ajouter à l’écriture"
          canRemove={() => draft.lines.length > 2}
          problemOf={(l) => entryLineIssue(l, accounts)}
          summaryOf={summary}
          renderForm={(l, rank, change) => <LineFields line={l} rank={rank} listId={listId} accounts={accounts} onChange={(over) => change({ ...l, ...over })} />}
        />
      </div>
      <p className="text-sm font-semibold">Total : débit {formatFcfa(sum.debit)}, crédit {formatFcfa(sum.credit)}</p>
      <div className="flex min-h-9 flex-wrap items-center gap-3 text-sm">
        {gap ? (
          <>
            <span className="text-amber-900">Il manque {formatFcfa(gap.amount)} au {gap.side === 'debit' ? 'débit' : 'crédit'}.</span>
            <Button variant="outline" onClick={balance}>Équilibrer</Button>
          </>
        ) : sum.debit > 0 && <span className="text-emerald-900">Écriture équilibrée.</span>}
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="module" disabled={record.isPending}>{record.isPending ? 'Enregistrement…' : 'Envoyer à la validation'}</Button>
        <span className="text-sm text-slate-700">Le directeur financier la valide ; elle reçoit alors son numéro.</span>
      </div>
    </form>
  )
}

/** Nouvelle écriture : vide, depuis un modèle (?modele=) ou depuis une autre écriture (?copie=). */
export function EntryFormPage() {
  const [params] = useSearchParams()
  const copyId = params.get('copie') ?? ''
  const templateId = params.get('modele') ?? ''
  const accounts = useAccounts()
  const journals = useJournals()
  const periods = usePeriods()
  const settings = useSettings()
  const templates = useTemplates()
  const copy = useEntry(copyId)
  const parts = [accounts, journals, periods, settings, templates, ...(copyId ? [copy] : [])]
  const failed = parts.find((q) => q.isError && q.data === undefined)
  const all = {
    data: accounts.data && journals.data && periods.data && settings.data !== undefined && templates.data && (!copyId || copy.data)
      ? { accounts: accounts.data, journals: journals.data, periods: periods.data, settings: settings.data, templates: templates.data } : undefined,
    isError: failed !== undefined, error: failed?.error ?? null,
  }
  return (
    <AccountingPage title="nouvelle écriture">
      <Loaded query={all}>
        {(d) => {
          if (!d.settings) return <p>La comptabilité n’est pas encore démarrée. Le directeur financier la démarre dans « Mois et réglages ».</p>
          const template = d.templates.find((t) => t.id === templateId && t.is_active)
          const initial: EntryDraft = copy.data ? draftFromEntry(copy.data) : {
            journalCode: template?.journal_code ?? '', documentDate: todayIso(), reference: '', description: template?.description ?? '',
            lines: template ? linesFromTemplate(template, d.accounts) : [emptyLine(), emptyLine()],
          }
          return <EntryForm key={`${copyId}/${templateId}`} initial={initial} initialTemplate={template?.id ?? ''} {...d} settings={d.settings} />
        }}
      </Loaded>
    </AccountingPage>
  )
}
