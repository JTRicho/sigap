import qrcode from 'qrcode-generator'
import { Link } from 'react-router'
import { formatDate } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { useNormalizationsToDo, useNormalizeInvoice } from '../hooks/useNormalization'
import type { InvoiceNormalization, Normalization } from '../services/normalizationService'
import { formatFcfa } from './money'

function QrCode({ text }: { text: string }) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const size = qr.getModuleCount()
  let path = ''
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (qr.isDark(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`
  return (
    <svg role="img" aria-label="QR code de la facture normalisée" viewBox={`0 0 ${size + 8} ${size + 8}`} className="size-32 shrink-0 bg-white" shapeRendering="crispEdges">
      <path d={path} fill="#000" />
    </svg>
  )
}

/** Mentions de l'administration fiscale, imprimées sur la facture ou l'avoir. */
export function NormalizedMentions({ state, row, title }: { state: InvoiceNormalization; row: Normalization; title: string }) {
  return (
    <section aria-label={title} className="flex flex-wrap items-center gap-3 border border-slate-400 p-2">
      {row.dgi_qr && <QrCode text={row.dgi_qr} />}
      <div className="min-w-48 flex-1">
        <p className="font-semibold">{title}</p>
        {state.environment === 'TEST' && <p className="font-semibold text-red-800">ESSAI, SANS VALEUR FISCALE</p>}
        <dl className="text-xs">
          <dt className="text-slate-600">Code MECeF/DGI</dt><dd className="font-mono break-all">{row.dgi_code}</dd>
          {row.dgi_nim && <><dt className="text-slate-600">MECeF NIM</dt><dd className="font-mono">{row.dgi_nim}</dd></>}
          {row.dgi_counters && <><dt className="text-slate-600">MECeF compteurs</dt><dd className="font-mono">{row.dgi_counters}</dd></>}
          {row.dgi_datetime && <><dt className="text-slate-600">MECeF heure</dt><dd className="font-mono">{row.dgi_datetime}</dd></>}
        </dl>
      </div>
    </section>
  )
}

/** Sous le reçu : le bouton « Normaliser la facture », ou pourquoi il ne sert pas. */
export function NormalizeAction({ invoiceId, cancelled, state }: { invoiceId: string; cancelled: boolean; state: InvoiceNormalization }) {
  const normalize = useNormalizeInvoice()
  const row = cancelled ? state.credit_note : state.sale
  const what = cancelled ? 'l’avoir' : 'la facture'
  if (cancelled && state.sale?.status !== 'NORMALIZED') return null
  if (row?.status === 'NORMALIZED') {
    return <p role="status" className="text-sm text-emerald-900">{cancelled ? 'L’avoir est normalisé' : 'La facture est normalisée'} : imprimez-{cancelled ? 'le' : 'la'} pour le patient.</p>
  }
  if (!state.enabled) {
    return (
      <div className="space-y-1">
        <Button variant="module" disabled>Normaliser {what}</Button>
        <p className="text-sm text-slate-700">Ce bouton marchera dès que la clinique aura son accès à l’administration fiscale (e-MECeF).</p>
      </div>
    )
  }
  if (row?.status === 'TO_CHECK') {
    return <p role="alert" className="text-sm text-red-800">La réponse de l’administration s’est perdue. Le directeur financier doit vérifier dans Finances, Normalisation.</p>
  }
  const sending = normalize.isPending || row?.status === 'PENDING'
  const problem = normalize.error?.message ?? row?.problem
  return (
    <div className="space-y-2">
      {cancelled && <p className="text-sm text-slate-700">Cette facture était normalisée avant d’être annulée : son avoir doit l’être aussi.</p>}
      {!sending && problem && <p role="alert" className="text-sm text-red-800">{problem}</p>}
      <Button variant="module" disabled={sending} onClick={() => normalize.mutate(invoiceId)}>{sending ? 'Envoi à l’administration…' : `Normaliser ${what}`}</Button>
    </div>
  )
}

/** Caisse : factures réglées pas encore normalisées. Rien ne s'affiche s'il n'y en a pas. */
export function InvoicesToNormalize({ facilityId, backTo }: { facilityId: string; backTo: string }) {
  const { data, error } = useNormalizationsToDo(facilityId)
  if (error) return <p role="alert" className="text-red-800">Factures à normaliser : {error.message}</p>
  const rows = (data ?? []).filter((r) => r.status !== 'TO_CHECK')
  if (rows.length === 0) return null
  return (
    <section aria-labelledby="a-normaliser">
      <h2 id="a-normaliser" className="mb-2 font-semibold text-(--mod)">Factures à normaliser ({rows.length === 200 ? '200 ou plus' : rows.length})</h2>
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((r) => (
          <li key={r.invoice_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
            <span>{r.patient_name}</span>
            <span className="text-slate-700">{r.kind === 'FA' ? 'avoir de la facture' : 'facture'} {r.invoice_number} du {formatDate(r.issued_at.slice(0, 10))}</span>
            <span className="ml-auto font-mono">{formatFcfa(r.total_amount)}</span>
            <Link to={`/caisse/recu/${r.invoice_id}?retour=${backTo}`} className="font-medium text-(--mod) underline">Ouvrir<span className="sr-only"> la facture {r.invoice_number}</span></Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
