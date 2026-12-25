import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { FORM, HrPage, Reveal } from '../components/Parts'
import { monthText } from '../components/payrollDisplay'
import { checkProviderInvoice, invoiceState, providerState, type ProviderDraft } from '../components/statementDisplay'
import { useSubmit } from '../components/useSubmit'
import { useProviderMonths, useRecordProviderInvoice } from '../hooks/useStaffPay'
import type { ProviderMonth } from '../types'

function InvoiceForm({ month: m, replacesId, onDone }: { month: ProviderMonth; replacesId: string | null; onDone: (saved: boolean) => void }) {
  const today = todayIso()
  const [d, setD] = useState<ProviderDraft>({ sessions: '', reference: '', invoiceDate: '', dueDate: '', total: '', aib: '', same: '' })
  // Un nouvel envoi du même contenu ne crée pas une seconde facture ; un autre contenu, si.
  const [submissionId, renew] = useState(() => crypto.randomUUID())
  const record = useRecordProviderInvoice()
  const { error, submit } = useSubmit()
  const set = (change: Partial<ProviderDraft>) => { setD((x) => ({ ...x, ...change })); renew(crypto.randomUUID()); record.reset() }
  const message = error ?? record.error?.message
  return (
    <form noValidate aria-label={`Facture de ${m.employee_name}`} className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(checkProviderInvoice(d, m, today), async () => {
        await record.mutateAsync({ employeeId: m.employee_id, month: m.month, sessions: parseWhole(d.sessions) as number, reference: d.reference, invoiceDate: d.invoiceDate, dueDate: d.dueDate, total: parseWhole(d.total) as number,
          aib: parseWhole(d.aib) ?? 0, sameSupplier: d.same === '' ? null : d.same === 'YES', replacesId, submissionId })
        onDone(true)
      })
    }}>
      <p>{m.employee_name}, vacations de {monthText(m.month)} : <strong>{m.sessions} pointée{m.sessions > 1 ? 's' : ''}, soit {formatFcfa(m.amount)}</strong> au tarif du contrat.</p>
      {replacesId && <p className="text-sm">Cette saisie corrige la facture refusée ou annulée. Donnez-lui les bons chiffres.</p>}
      <p className="text-sm text-slate-600">Recopiez ce qui est écrit sur la facture, même si c’est différent : le directeur financier verra l’écart avant de donner le bon à payer.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Numéro de la facture" maxLength={50} value={d.reference} onChange={(e) => set({ reference: e.target.value })} />
        <TextField label="Date de la facture" type="date" min={m.month} max={today} value={d.invoiceDate} onChange={(e) => set({ invoiceDate: e.target.value })} />
        <TextField label="À payer avant le" type="date" min={d.invoiceDate || undefined} value={d.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
        <TextField label="Vacations facturées" inputMode="numeric" autoComplete="off" value={d.sessions} onChange={(e) => set({ sessions: numberInput(e.target.value) })} />
        <TextField label="Total de la facture (FCFA)" inputMode="numeric" autoComplete="off" value={d.total} onChange={(e) => set({ total: numberInput(e.target.value) })} />
        <TextField label="Dont AIB ajouté (sinon vide)" inputMode="numeric" autoComplete="off" value={d.aib} onChange={(e) => set({ aib: numberInput(e.target.value) })} />
        {!m.has_supplier && m.same_name && <SelectField label="Un fournisseur porte déjà ce nom" placeholder="Choisir" value={d.same} options={[{ value: 'YES', label: 'C’est la même personne' }, { value: 'NO', label: 'C’est quelqu’un d’autre' }]} onChange={(e) => set({ same: e.target.value as ProviderDraft['same'] })} />}
      </div>
      {!m.has_tax_id && <p className="text-sm text-amber-900">Pas de numéro IFU au dossier : demandez-le aux ressources humaines, votre expert-comptable en a besoin pour l’AIB.</p>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2"><Button type="submit" variant="module" disabled={record.isPending}>{record.isPending ? 'Envoi…' : 'Enregistrer la facture'}</Button><Button variant="outline" disabled={record.isPending} onClick={() => onDone(false)}>Revenir</Button></div>
    </form>
  )
}

const keyOf = (m: ProviderMonth) => `${m.employee_id}/${m.month}`

/** Prestataires : leurs vacations pointées, mois par mois, et ce qu'ils ont facturé. */
export function ProvidersPage() {
  const { user } = useAuth()
  const records = [useCan('purchasing.record_invoice'), useCan('hr.pay_salaries')].every(Boolean)
  const seesInvoices = useCan('purchasing.view')
  const query = useProviderMonths(user?.facilityId ?? '')
  // Depuis une facture refusée : « Saisir de nouveau, corrigée ».
  const [params, setParams] = useSearchParams()
  const replacesId = params.get('corrige')
  const [open, setOpen] = useState<string | null>(replacesId ? params.get('mois') : null)
  const [saved, setSaved] = useState(false)
  const show = (key: string | null) => { setOpen(key); if (replacesId) setParams({}, { replace: true }) }
  return (
    <HrPage title="prestataires">
      <div className="space-y-4">
        <Hint>
          <p>Un prestataire n’a pas de bulletin de paie : il présente une facture pour ses vacations du mois. Imprimez son relevé, il s’en sert pour la préparer.</p>
          <p>Le comptable saisit la facture ici. Elle suit ensuite le chemin des autres factures : bon à payer dans « Achats », paiement dans « Trésorerie », écriture dans « Comptabilité ».</p>
          <p>Une vacation manque ou n’a pas de départ pointé ? Les ressources humaines la notent dans « Présences ».</p>
        </Hint>
        {saved && <p role="status" className="text-sm text-green-800">Facture enregistrée. Le directeur financier donne maintenant le bon à payer, dans « Achats », « Factures ».</p>}
        <Loaded query={query}>
          {(rows) => {
            const current = rows.find((m) => keyOf(m) === open)
            return rows.length === 0 ? <p className="text-slate-600">Aucun prestataire à payer : personne n’a de contrat de prestataire, ni de vacation pointée depuis un an.</p> : (
              <>
                {replacesId && open && !current && <p className="text-sm text-red-800">Ce mois date de plus d’un an : il ne se facture plus ici.</p>}
                {current && <Reveal on={open}><InvoiceForm key={open} month={current} replacesId={replacesId} onDone={(ok) => { show(null); setSaved(ok) }} /></Reveal>}
                <div className="overflow-x-auto">
                  <table aria-label="Vacations des prestataires" className="w-full max-w-6xl text-left text-sm">
                    <thead><tr className="border-b border-slate-200 text-slate-600">{['Mois', 'Prestataire'].map((h) => <th key={h} className="py-2 pr-3 font-medium">{h}</th>)}{['Vacations', 'Au tarif du contrat'].map((h) => <th key={h} className="py-2 pr-3 text-right font-medium">{h}</th>)}<th className="py-2 pr-3 font-medium">Factures</th><th className="py-2" /></tr></thead>
                    <tbody>
                      {rows.map((m) => {
                        const [tone, text] = providerState(m)
                        const what = `${m.employee_name}, ${monthText(m.month)}`
                        return (
                          <tr key={keyOf(m)} className="border-b border-slate-100 align-top">
                            <td className="py-2 pr-3 whitespace-nowrap">{monthText(m.month)}</td>
                            <td className="py-2 pr-3">{m.employee_name}<span className="ml-2 text-xs text-slate-600">{m.employee_number}</span></td>
                            <td className="py-2 pr-3 text-right">{m.sessions}{m.unfinished > 0 && <span className="block text-xs text-amber-900">{m.unfinished} sans départ pointé</span>}</td>
                            <td className="py-2 pr-3 text-right whitespace-nowrap">{formatFcfa(m.amount)}</td>
                            <td className="space-y-1 py-2 pr-3"><Badge tone={tone}>{text}</Badge>
                              {m.invoices.map((i) => <p key={i.id}>{seesInvoices ? <Link to={`/achats/factures/${i.id}`} className="text-(--mod) underline">{i.number}</Link> : i.number}, {i.sessions} vacation{i.sessions > 1 ? 's' : ''}, {formatFcfa(i.total)} : {invoiceState(i)}</p>)}
                            </td>
                            <td className="py-2"><div className="flex flex-wrap items-center gap-3">
                              {m.sessions > 0 && <Link to={`/personnel/prestataires/${keyOf(m)}`} aria-label={`Relevé de ${what}`} className="text-(--mod) underline">Relevé</Link>}
                              {records && <Button variant="outline" aria-label={`Saisir la facture de ${what}`} onClick={() => { setSaved(false); show(keyOf(m)) }}>Saisir la facture…</Button>}
                            </div></td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )
          }}
        </Loaded>
      </div>
    </HrPage>
  )
}
