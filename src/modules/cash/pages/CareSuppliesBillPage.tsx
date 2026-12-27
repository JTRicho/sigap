import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '../components/money'
import { useBillCareSupplies, useCareSupplyLines, useCareSuppliesToBill } from '../hooks/useCareSupplies'
import { useInvoiceQuote, useMyOpenSession, usePaymentMethods } from '../hooks/useCash'

/**
 * Encaissement des articles de soins d'une demande à la pharmacie (registre n°102) : une facture à
 * part, une ligne par article chiffré, payée en une fois. Les articles sans prix ne sont pas facturés.
 */
export function CareSuppliesBillPage() {
  const { requestId = '' } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const session = useMyOpenSession(user?.userId ?? '')
  const facilityId = session.data?.facility_id ?? ''
  const toBill = useCareSuppliesToBill(facilityId)
  const row = toBill.data?.find((t) => t.request_id === requestId)
  const linesQuery = useCareSupplyLines(row ? requestId : '')
  const priced = useMemo(() => (linesQuery.data ?? []).filter((l) => l.service_id !== null), [linesQuery.data])
  const unpriced = (linesQuery.data ?? []).filter((l) => l.service_id === null)
  const draft = useMemo(() => priced.map((l) => ({ serviceId: l.service_id as string, quantity: l.quantity })), [priced])
  const quote = useInvoiceQuote(row?.patient_id ?? '', facilityId, draft)
  const methods = usePaymentMethods()
  const pay = useBillCareSupplies()
  const [methodId, setMethodId] = useState('')
  const [receivedText, setReceivedText] = useState('')
  const [reference, setReference] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  // Un double clic ou une coupure réseau rend la même facture.
  const [clientId] = useState(() => crypto.randomUUID())

  const methodList = methods.data ?? []
  const method = methodList.find((m) => m.id === (methodId || methodList[0]?.id))
  const isCash = method?.method_type === 'CASH'
  const quoteReady = quote.data !== undefined && !quote.isPlaceholderData && !quote.isFetching
  const total = quote.data?.total_amount ?? 0
  const toPay = quote.data?.patient_amount ?? 0
  const received = /^\d{1,9}$/.test(receivedText.replace(/[\s\u202f]/g, '')) ? Number(receivedText.replace(/[\s\u202f]/g, '')) : null

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!method || !row) return
    if (!quoteReady) return setLocalError('Calcul du montant en cours : réessayez dans un instant.')
    if (toPay > 0 && isCash && (received === null || received < toPay)) return setLocalError(`Le montant remis doit couvrir ${formatFcfa(toPay)}.`)
    if (toPay > 0 && method.requires_reference && !reference.trim()) return setLocalError(`Saisissez la référence de la transaction ${method.name}.`)
    setLocalError(null)
    pay.mutateAsync({
      pharmacyRequestId: row.request_id,
      paymentMethodId: method.id,
      amountReceived: isCash && toPay > 0 ? (received ?? undefined) : undefined,
      reference: method.requires_reference && toPay > 0 ? reference : undefined,
      expectedTotal: total,
      expectedPatientAmount: toPay,
      requestId: clientId,
    }).then((r) => navigate(`/caisse/recu/${r.invoice_id}?retour=${encodeURIComponent('/caisse')}`, { replace: true }), () => undefined)
  }

  const loading = session.isPending || (facilityId !== '' && toBill.isPending) || (row && linesQuery.isPending) || methods.isPending
  const loadError = session.error ?? toBill.error ?? linesQuery.error ?? methods.error ?? quote.error
  return (
    <ModulePage color="cash" title="Encaisser des articles de soins" icon="cash">
      {loading ? <p className="text-slate-600">Chargement…</p>
        : loadError ? <p role="alert" className="text-red-800">{loadError.message}</p>
          : !session.data ? (
            <p className="text-slate-700">Votre session de caisse n’est pas ouverte. <Link to="/caisse" className="font-medium text-(--mod) underline">Ouvrir ma session</Link></p>
          ) : !row || priced.length === 0 ? (
            <p className="text-slate-700">
              Ces articles ne sont pas (ou plus) à encaisser dans votre établissement. <Link to="/caisse" className="font-medium text-(--mod) underline">Revenir à la caisse</Link>
            </p>
          ) : (
            <form noValidate onSubmit={submit} className="max-w-3xl space-y-5" aria-label="Encaisser les articles de soins">
              <div>
                <h2 className="text-2xl font-light text-(--mod)">{row.patient_name}</h2>
                <p className="text-sm text-slate-700"><span className="font-mono">{row.patient_number}</span> · demande <span className="font-mono">{row.request_number}</span></p>
              </div>
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">Article</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Quantité</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Prix unitaire</th>
                    <th className="py-1.5 text-right font-medium">Part du patient</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {priced.map((l) => {
                    const q = quote.data?.lines.find((x) => x.service_id === l.service_id)
                    return (
                      <tr key={l.request_item_id}>
                        <td className="py-1.5 pr-3">{l.product_name}</td>
                        <td className="py-1.5 pr-3 text-right">{l.quantity}{l.dispensing_unit ? ` ${l.dispensing_unit}` : ''}</td>
                        <td className="py-1.5 pr-3 text-right font-mono">{formatFcfa(q?.unit_price ?? l.unit_price)}</td>
                        <td className="py-1.5 text-right font-mono">{q ? formatFcfa(q.patient_amount) : '…'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {unpriced.length > 0 && (
                <p className="text-sm text-slate-700">Sans prix, non facturé{unpriced.length > 1 ? 's' : ''} : {unpriced.map((l) => l.product_name).join(', ')}.</p>
              )}
              <p className="text-lg">
                Total {formatFcfa(total)}
                {quote.data?.insurance && <> · part de l’assureur ({quote.data.insurance.insurer_name}) {formatFcfa(quote.data.insurer_amount)}</>}
                {' '}· <strong>à payer : {formatFcfa(toPay)}</strong>
              </p>
              {toPay > 0 && (
                <>
                  <fieldset>
                    <legend className="mb-1 text-sm font-semibold text-(--mod)">Mode de paiement</legend>
                    <div className="space-y-1">
                      {methodList.map((m) => (
                        <label key={m.id} className="flex items-center gap-2 text-sm">
                          <input type="radio" name="method" value={m.id} checked={m.id === method?.id} onChange={() => setMethodId(m.id)} className="accent-(--mod)" />
                          {m.name}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  {isCash ? (
                    <div className="max-w-xs space-y-1">
                      <TextField label="Montant remis (FCFA)" inputMode="numeric" autoComplete="off" value={receivedText} onChange={(e) => setReceivedText(e.target.value)} />
                      <p aria-live="polite" className="min-h-5 text-sm font-semibold">
                        {received === null || !quoteReady ? '' : received >= toPay ? `Monnaie à rendre : ${formatFcfa(received - toPay)}` : `Il manque ${formatFcfa(toPay - received)}.`}
                      </p>
                    </div>
                  ) : method?.requires_reference ? (
                    <TextField label="Référence de la transaction" className="max-w-xs" autoComplete="off" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
                  ) : null}
                </>
              )}
              {(localError ?? pay.error?.message) && <p role="alert" className="text-sm text-red-800">{localError ?? pay.error?.message}</p>}
              <div className="flex gap-2">
                <Button type="submit" variant="module" disabled={pay.isPending || !quoteReady}>
                  {pay.isPending ? 'Encaissement en cours…' : toPay > 0 ? `Encaisser ${formatFcfa(toPay)}` : 'Enregistrer la facture (rien à payer)'}
                </Button>
                <Link to="/caisse" className="inline-flex min-h-10 items-center px-3 text-sm underline">Annuler</Link>
              </div>
            </form>
          )}
    </ModulePage>
  )
}
