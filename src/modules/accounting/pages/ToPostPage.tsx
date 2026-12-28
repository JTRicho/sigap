import { useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { EntryList } from '@/core/ui/EntryList'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { previousMonthEnd } from '@/modules/assets/components/assetChecks'
import { useRegister } from '@/modules/assets/hooks/useAssets'
import { sourceLabel, sourceLink, toPostKey } from '../components/accountingDisplay'
import { accountText, findAccount, invoiceAccounts } from '../components/entryChecks'
import { AccountInput, AccountOptions, CellInput } from '../components/Fields'
import { AccountingPage, Hint, Loaded } from '../components/Parts'
import {
  useAccounts, useDecideShortage, useHasAutomaticEntries, useOpeningDocuments, usePostPending, usePostSupplierInvoice, useSettings, useSettleOpening, useToPost, useUnsettleOpening,
} from '../hooks/useAccounting'
import { TO_POST_LIMIT } from '../services/accountingService'
import type { AccountRow, ToPost } from '../types'

function DocumentTitle({ d }: { d: ToPost }) {
  const link = sourceLink(d, { invoices: useCan('purchasing.view'), treasury: useCan('treasury.view') })
  return (
    <p className="flex flex-wrap items-baseline gap-x-3 text-sm">
      {link
        ? <Link className="font-semibold text-(--mod) underline" to={link}>{d.reference}</Link> : <span className="font-semibold">{d.reference}</span>}
      <span>{sourceLabel(d)}</span>
      <span>{formatDate(d.operation_date)}</span>
      {d.party && <span>{d.party}</span>}
      <span className="font-medium whitespace-nowrap">{formatFcfa(d.amount)}</span>
      {d.detail && <span>« {d.detail} »</span>}
    </p>
  )
}

/** Dire qu'un document d'avant le départ est déjà compté dans les soldes de départ (directeur financier). */
function SettleButton({ d }: { d: ToPost }) {
  const [open, setOpen] = useState(false)
  const settle = useSettleOpening()
  if (!open) return <Button variant="outline" onClick={() => setOpen(true)}>Déjà compté dans les soldes de départ</Button>
  return (
    <ReasonForm title={`Soldes de départ : ${d.reference}`} label="Comment est-il compté ?" placeholder="ex. compris dans la dette au 1er janvier" submitLabel="Confirmer"
      missing="Indiquez comment ce document est compté." warning="Ce document ne donnera aucune écriture. Vérifiez qu’il figure bien dans les soldes de départ." onDone={() => setOpen(false)}
      action={{ mutateAsync: (reason) => settle.mutateAsync({ type: d.source_type, id: d.source_id, event: d.source_event, reason }), isPending: settle.isPending, error: settle.error }} />
  )
}

interface ChargeLine { key: string; account: string; amount: string; description: string }

/** Répartit une facture de fournisseur entre les comptes. */
function ChooseAccounts({ d, accounts, startDate }: { d: ToPost; accounts: AccountRow[]; startDate: string }) {
  const listId = useId()
  const total = Math.abs(d.cost_amount ?? 0)
  // La facture d'avant le départ peut aller au report à nouveau (12) : la base vérifie la date de la facture.
  const usable = invoiceAccounts(accounts, d.operation_date <= startDate)
  const suggested = usable.find((a) => a.id === d.suggested_account_id)
  const nextKey = useRef(1)
  const [lines, setLines] = useState<ChargeLine[]>([{ key: '0', account: suggested ? accountText(suggested) : '', amount: String(total), description: '' }])
  const [error, setError] = useState<string | null>(null)
  const post = usePostSupplierInvoice()
  const inFlight = useRef(false)
  const issueOf = (l: ChargeLine) => (!findAccount(l.account, usable) ? 'choisissez un compte de la liste (charge, immobilisation, acompte ou charge d’avance).'
    : !parseWhole(l.amount) ? 'indiquez un montant en FCFA entiers.' : null)
  const left = total - lines.reduce((sum, l) => sum + (parseWhole(l.amount) ?? 0), 0)
  const message = error ?? post.error?.message

  function submit() {
    if (inFlight.current) return
    const chosen: { accountId: string; amount: number; description: string }[] = []
    for (const [i, l] of (total === 0 ? [] : lines).entries()) {
      const account = findAccount(l.account, usable)
      const issue = issueOf(l)
      if (issue || !account) return setError(`Ligne ${i + 1} : ${issue}`)
      chosen.push({ accountId: account.id, amount: parseWhole(l.amount) ?? 0, description: l.description })
    }
    if (total !== 0 && left !== 0) return setError(left > 0 ? `Il reste ${formatFcfa(left)} à répartir.` : `Les lignes dépassent la facture de ${formatFcfa(-left)}.`)
    setError(null)
    inFlight.current = true
    post.mutateAsync({ invoiceId: d.source_id, lines: chosen }).catch(() => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <form noValidate aria-label={`Comptes de ${d.reference}`} className="max-w-4xl space-y-2" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <AccountOptions id={listId} accounts={usable} />
      {total === 0 ? <p className="text-sm">Cette facture ne laisse aucune charge : il n’y a pas de compte à choisir.</p> : (
        <EntryList
          entries={lines}
          onChange={setLines}
          create={(): ChargeLine => ({ key: String(nextKey.current++), account: '', amount: left > 0 ? String(left) : '', description: '' })}
          guided
          confirmOnEnter
          max={50}
          noun="ligne"
          feminine
          confirmLabel="Ajouter ce compte"
          addLabel="Partager sur un autre compte"
          canRemove={() => lines.length > 1}
          problemOf={issueOf}
          summaryOf={(l) => {
            const account = findAccount(l.account, usable)
            const amount = parseWhole(l.amount)
            return {
              title: account ? accountText(account) : l.account.trim() || 'Compte à choisir',
              details: [amount ? formatFcfa(amount) : '', l.description.trim() && `« ${l.description.trim()} »`].filter(Boolean).join(', '),
              missing: issueOf(l) ?? undefined,
            }
          }}
          renderForm={(l, rank, change) => (
            <div role="group" aria-label={`Ligne ${rank}`} className="grid gap-3 md:grid-cols-[1fr_1fr_9rem]">
              <AccountInput label="Compte" visibleLabel listId={listId} value={l.account} onChange={(account) => change({ ...l, account })} />
              <CellInput visibleLabel label="Libellé (facultatif)" value={l.description} maxLength={200} onChange={(description) => change({ ...l, description })} />
              <CellInput visibleLabel label="Montant" numeric value={l.amount} onChange={(t) => change({ ...l, amount: numberInput(t) })} />
            </div>
          )}
        />
      )}
      {suggested && total !== 0 && (lines[0].account.trim() ? <p className="text-xs text-slate-600">Dernier compte utilisé pour ce fournisseur : {accountText(suggested)}.</p>
        : <button type="button" className="text-xs text-(--mod) underline" onClick={() => setLines((all) => all.map((l, i) => (i === 0 ? { ...l, account: accountText(suggested) } : l)))}>Utiliser {accountText(suggested)}, comme la dernière fois</button>)}
      {total !== d.amount && total !== 0 && <p className="text-xs text-slate-600">À répartir : {formatFcfa(total)}. Le reste de la facture (TVA récupérée, AIB) va seul dans ses comptes.</p>}
      {(d.cost_amount ?? 0) < 0 && <p className="text-xs text-slate-600">Les déductions dépassent la facture : ce montant viendra en moins des charges.</p>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" aria-label={`Comptabiliser ${d.reference}`} disabled={post.isPending}>{post.isPending ? 'Envoi…' : 'Comptabiliser'}</Button>
      </div>
    </form>
  )
}

/** Manque de caisse : la clinique le supporte, ou le caissier le doit. */
function ShortageForm({ d }: { d: ToPost }) {
  const [charged, setCharged] = useState<boolean | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const decide = useDecideShortage()
  const inFlight = useRef(false)
  const message = error ?? decide.error?.message
  return (
    <form noValidate aria-label={`Décision sur ${d.reference}`} className="max-w-xl space-y-2" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      if (charged === null) return setError('Dites qui supporte ce manque.')
      if (!reason.trim()) return setError('Indiquez la raison de votre décision.')
      setError(null)
      inFlight.current = true
      decide.mutateAsync({ sessionId: d.source_id, chargedToCashier: charged, reason }).catch(() => undefined).finally(() => { inFlight.current = false })
    }}>
      <fieldset className="space-y-1 text-sm">
        <legend className="font-semibold text-(--mod)">Qui supporte ce manque ?</legend>
        <label className="flex gap-2"><input type="radio" name={`manque-${d.source_id}`} checked={charged === false} onChange={() => setCharged(false)} /> La clinique : c’est une perte</label>
        <label className="flex gap-2"><input type="radio" name={`manque-${d.source_id}`} checked={charged === true} onChange={() => setCharged(true)} /> {d.party ?? 'Le caissier'} : cette somme devra être rendue à la clinique</label>
      </fieldset>
      <TextField label="Raison" value={reason} maxLength={300} placeholder="ex. erreur de rendu de monnaie reconnue" onChange={(e) => setReason(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <Button type="submit" variant="module" disabled={decide.isPending}>{decide.isPending ? 'Envoi…' : 'Enregistrer la décision'}</Button>
    </form>
  )
}

function Section({ id, title, text, children }: { id: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="font-semibold text-(--mod)">{title}</h2>
      <p className="max-w-4xl text-sm text-slate-700">{text}</p>
      {children}
    </section>
  )
}

/** Bouton qui passe en comptabilité tout ce qui est prêt. */
function PostReady({ facilityId, ready, errors, onlyDepreciation }: { facilityId: string; ready: number; errors: number; onlyDepreciation: boolean }) {
  const canRecord = useCan('accounting.record')
  const automatic = useHasAutomaticEntries()
  const post = usePostPending()
  const first = automatic.data === false
  if (!canRecord && ready === 0 && onlyDepreciation) return <p className="text-sm">Des amortissements attendent : le comptable lance le premier passage.</p>
  if (!canRecord) return ready > 0 ? <p className="text-sm">{ready > 1 ? `${ready} documents sont prêts` : 'Un document est prêt'} : {first ? 'le comptable lance le premier passage.' : 'ils passent seuls, dans le quart d’heure.'}</p> : null
  return (
    <div className="space-y-2">
      {first && (ready > 0 || onlyDepreciation) && (
        <Hint>
          <p className="font-semibold">Premier passage en comptabilité</p>
          <p>SIGAP va transformer en écritures les factures, encaissements et dispenses enregistrés depuis le départ de la comptabilité, et passer les amortissements des biens au registre.</p>
          <p>Avant de cliquer, vérifiez avec le directeur financier : la date de départ, le régime fiscal, et les comptes utilisés (« Plan comptable », puis « Comptes utilisés par SIGAP »). Une écriture passée ne s’efface pas.</p>
          <p>Ensuite, tout passe seul, toutes les quinze minutes.</p>
        </Hint>
      )}
      {(ready + errors > 0 || onlyDepreciation) && (
        <Button variant="module" disabled={post.isPending} onClick={() => post.mutate(facilityId)}>
          {post.isPending ? 'Passage en cours…' : ready === 0 && errors > 0 ? 'Réessayer les documents en erreur' : first ? 'Lancer le premier passage' : 'Comptabiliser maintenant'}
        </Button>
      )}
      {post.isError && <ErrorText>{post.error.message}</ErrorText>}
      {post.data && (
        <p role="status" className="text-sm">
          {post.data.posted === 0 ? 'Aucune écriture passée.' : post.data.posted === 1 ? 'Une écriture passée.' : `${post.data.posted} écritures passées.`}
          {post.data.errors > 0 && ` ${post.data.errors} en erreur : voyez ci-dessous.`}
          {ready > 0 && post.data.posted > 0 && ' Il en reste : cliquez de nouveau.'}
        </p>
      )}
    </div>
  )
}

/** Documents rattachés aux soldes de départ, que le directeur financier peut remettre dans la liste. */
function OpeningDocuments({ facilityId }: { facilityId: string }) {
  const canValidate = useCan('accounting.validate')
  const list = useOpeningDocuments(facilityId)
  const unsettle = useUnsettleOpening()
  if (list.isError) return <ErrorText>Soldes de départ : {list.error.message}</ErrorText>
  if (!list.data?.length) return null
  return (
    <details className="max-w-4xl text-sm">
      <summary className="cursor-pointer font-semibold text-(--mod)">Documents comptés dans les soldes de départ ({list.data.length})</summary>
      <ul className="mt-2 space-y-1">
        {list.data.map((x) => (
          <li key={x.id} className="flex flex-wrap items-baseline gap-x-3">
            <span className="font-medium">{x.reference ?? 'Document'}</span>
            <span>{sourceLabel(x)} : « {x.reason} », {x.settled_by_name ?? 'un collègue'}, le {formatFullDayTime(x.created_at)}</span>
            {canValidate && <button type="button" className="text-(--mod) underline" disabled={unsettle.isPending} onClick={() => unsettle.mutate(x.id)}>Remettre dans la liste</button>}
          </li>
        ))}
      </ul>
      {unsettle.isError && <ErrorText>{unsettle.error.message}</ErrorText>}
    </details>
  )
}

/** Ce qui n'est pas encore en comptabilité : ce qui attend une décision d'abord, puis ce qui passera seul. */
export function ToPostPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const canRecord = useCan('accounting.record')
  const canValidate = useCan('accounting.validate')
  const settings = useSettings()
  const accounts = useAccounts()
  const list = useToPost(facilityId)
  // Un amortissement n'existe qu'une fois calculé, au passage : avant le tout premier, rien ne le montre dans la liste.
  const automatic = useHasAutomaticEntries()
  const register = useRegister(useCan('asset.view') && automatic.data === false ? facilityId : '')
  const monthEnd = previousMonthEnd(todayIso())
  // Seuls les mois finis depuis le départ de la comptabilité s'amortissent.
  const onlyDepreciation = (settings.data?.start_date ?? '9999-12-31') <= monthEnd && register.data?.some((a) => a.status === 'ACTIVE' && a.method !== 'NONE' && a.in_service_date !== null && a.in_service_date <= monthEnd && a.net_value > 0) === true
  const both = {
    data: settings.data !== undefined && accounts.data && list.data ? { settings: settings.data, accounts: accounts.data, list: list.data } : undefined,
    isError: [settings, accounts, list].some((q) => q.isError && q.data === undefined), error: settings.error ?? accounts.error ?? list.error,
  }
  return (
    <AccountingPage title="à comptabiliser">
      <Loaded query={both}>
        {(all) => {
          if (!all.settings) return <p>La comptabilité n’est pas encore démarrée. Le directeur financier la démarre dans <Link className="text-(--mod) underline" to="/comptabilite/mois">Mois et réglages</Link>.</p>
          const startDate = all.settings.start_date
          const by = (reason: ToPost['reason']) => all.list.filter((d) => d.reason === reason)
          const choose = by('CHOOSE_ACCOUNT')
          const shortages = by('DECIDE_SHORTAGE')
          const opening = by('OPENING_BALANCE')
          const errors = by('ERROR')
          const closed = by('NO_OPEN_PERIOD')
          const ready = by('READY')
          return (
            <div className="space-y-6">
              <p className="max-w-4xl text-sm text-slate-700">Les factures, les encaissements et les dispenses deviennent des écritures sans ressaisie. Cet écran montre ce qui n’y est pas encore, et pourquoi.</p>
              <PostReady facilityId={facilityId} ready={ready.length} errors={errors.length} onlyDepreciation={automatic.data === false && onlyDepreciation} />
              {all.list.length === 0 && !(automatic.data === false && onlyDepreciation) && <p className="text-emerald-900">Tout est en comptabilité. Rien n’attend.</p>}
              {shortages.length > 0 && (
                <Section id="manques" title="Manques de caisse à décider" text="Il manquait de l’argent à la clôture de ces caisses. Le directeur financier dit qui supporte ce manque.">
                  <ul className="space-y-4">{shortages.map((d) => (
                    <li key={toPostKey(d)} className="space-y-2 border-b border-slate-200 pb-3"><DocumentTitle d={d} />{canValidate && <ShortageForm d={d} />}</li>
                  ))}</ul>
                </Section>
              )}
              {choose.length > 0 && (
                <Section id="comptes" title="Factures de fournisseurs : choisir le compte" text="Ces factures ont leur bon à payer. Le comptable dit de quelle dépense il s’agit.">
                  <ul className="space-y-4">{choose.map((d) => (
                    <li key={toPostKey(d)} className="space-y-2 border-b border-slate-200 pb-3">
                      <DocumentTitle d={d} />
                      {canRecord && <ChooseAccounts d={d} accounts={all.accounts} startDate={startDate} />}
                      {canValidate && d.operation_date <= startDate && <SettleButton d={d} />}
                    </li>
                  ))}</ul>
                </Section>
              )}
              {opening.length > 0 && (
                <Section id="depart" title="Annulations de documents d’avant le départ" text="Le document annulé n’a pas d’écriture dans SIGAP : il est dans les soldes de départ. Le comptable corrige ces soldes par une écriture, puis le directeur financier le confirme ici.">
                  <ul className="space-y-3">{opening.map((d) => <li key={toPostKey(d)} className="space-y-2"><DocumentTitle d={d} />{canValidate && <SettleButton d={d} />}</li>)}</ul>
                </Section>
              )}
              {errors.length > 0 && (
                <Section id="erreurs" title="En erreur" text="Corrigez la cause indiquée, puis cliquez sur le bouton en haut de l’écran pour réessayer.">
                  <ul className="space-y-2">{errors.map((d) => <li key={toPostKey(d)}><DocumentTitle d={d} /><ErrorText>{d.message}</ErrorText></li>)}</ul>
                </Section>
              )}
              {closed.length > 0 && (
                <Section id="sans-mois" title="Aucun mois ouvert" text="Ces documents attendent l’ouverture du prochain exercice, dans « Mois et réglages ».">
                  <ul className="space-y-1">{closed.map((d) => <li key={toPostKey(d)}><DocumentTitle d={d} /></li>)}</ul>
                </Section>
              )}
              {ready.length > 0 && (
                <Section id="prets" title={`Prêts (${ready.length})`} text="Rien à faire pour ceux-ci : ils passent avec le bouton ci-dessus, ou seuls ensuite.">
                  <ul className="space-y-1">{ready.slice(0, 50).map((d) => <li key={toPostKey(d)}><DocumentTitle d={d} /></li>)}</ul>
                  {ready.length > 50 && <p className="text-xs text-slate-600">Et {ready.length - 50} autres.</p>}
                </Section>
              )}
              {all.list.length >= TO_POST_LIMIT && <p className="text-xs text-slate-600">Seuls les {TO_POST_LIMIT} premiers documents sont montrés.</p>}
              <OpeningDocuments facilityId={facilityId} />
            </div>
          )
        }}
      </Loaded>
    </AccountingPage>
  )
}
