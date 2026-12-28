import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQueries } from '@tanstack/react-query'
import { useAuth } from '@/core/auth/useAuth'
import { ModulePage } from '@/core/ui/ModulePage'
import { patientFullName, patientSexAge } from '@/modules/patients/components/patientDisplay'
import { usePatient } from '@/modules/patients/hooks/usePatients'
import { mergeLines, parseSources, type BillableLists } from '../components/billables'
import { DeceasedNotice } from '../components/DeceasedNotice'
import { deliveryToForfait } from '../components/deliveryBilling'
import { emergencyToForfait } from '../components/emergencyBilling'
import { InvoiceForm, type KeptEntry } from '../components/InvoiceForm'
import { stayToForfait } from '../components/stayBilling'
import { useBillables } from '../hooks/useBillables'
import { careSupplyLinesQuery } from '../hooks/useCareSupplies'
import { forfaitAdvanceQuery, useCatalog, useMyOpenSession, usePaymentMethods } from '../hooks/useCash'
import type { BillSource, DraftLine, ForfaitToBill } from '../types'

const ones = (ids: string[]): DraftLine[] => ids.map((serviceId) => ({ serviceId, quantity: 1 }))
const linesOf = (f: ForfaitToBill): DraftLine[] => f.serviceIds.map((id) => ({ serviceId: id, quantity: f.quantities?.[id] ?? 1 }))

/** Lignes d'une prestation cochée et son nom ; null : elle n'est plus à facturer. Articles : lignes lues à part. */
function readSource(lists: BillableLists, patientId: string, s: BillSource, supplyLines: DraftLine[]): { name: string; lines: DraftLine[]; left?: string | null } | null {
  const mine = <T extends { patient_id: string }>(rows: T[], id: (t: T) => string) => rows.find((t) => id(t) === s.id && t.patient_id === patientId)
  switch (s.kind) {
    case 'VISIT': {
      const t = mine(lists.visits, (v) => v.encounter_id)
      return t ? { name: `Venue ${t.encounter_number}`, lines: t.service_id ? ones([t.service_id]) : [] } : null
    }
    case 'STAY': {
      const t = mine(lists.stays, (v) => v.admission_id)
      const f = t && stayToForfait(t, 'all')
      return f ? { name: `Hospitalisation ${f.number}`, lines: linesOf(f), left: f.left } : null
    }
    case 'EMERGENCY': {
      const t = mine(lists.emergencies, (v) => v.visit_id)
      const f = t && emergencyToForfait(t)
      return f ? { name: `Passage aux urgences ${f.number}`, lines: linesOf(f), left: f.left } : null
    }
    case 'SURGERY': {
      const t = mine(lists.surgeries, (v) => v.surgery_id)
      return t ? { name: `Intervention ${t.surgery_number}`, lines: t.service_id ? ones([t.service_id]) : [] } : null
    }
    case 'DELIVERY': {
      const t = mine(lists.deliveries, (v) => v.delivery_id)
      return t ? { name: `Accouchement ${t.delivery_number}`, lines: linesOf(deliveryToForfait(t)) } : null
    }
    case 'LAB': {
      const t = mine(lists.labOrders, (v) => v.lab_order_id)
      return t ? { name: `Examens ${t.order_number}`, lines: ones(t.items.map((i) => i.service_id)) } : null
    }
    case 'IMAGING': {
      const t = mine(lists.imagingOrders, (v) => v.imaging_order_id)
      return t ? { name: `Radiologie ${t.order_number}`, lines: t.items.map((i) => ({ serviceId: i.service_id, quantity: i.quantity })) } : null
    }
    case 'DOCUMENT': {
      const t = mine(lists.documents, (v) => v.charge_id)
      return t ? { name: `Document ${t.document_number}`, lines: ones([t.service_id]) } : null
    }
    case 'SUPPLIES': {
      const t = mine(lists.supplies, (v) => v.request_id)
      return t ? { name: `Articles ${t.request_number}`, lines: supplyLines } : null
    }
  }
}

/** Plusieurs prestations d'un patient sur une seule facture : ?patient=…&choix=VISIT:…,LAB:…. */
export function InvoiceTogetherPage() {
  const [params] = useSearchParams()
  const patientId = params.get('patient') ?? ''
  const sources = parseSources(params.get('choix'))
  const { user } = useAuth()
  const session = useMyOpenSession(user?.userId ?? '')
  const facilityId = session.data?.facility_id ?? ''
  const billables = useBillables(facilityId)
  const supplies = useQueries({
    queries: sources.filter((s) => s.kind === 'SUPPLIES').map((s) => careSupplyLinesQuery(facilityId ? s.id : '')),
  })
  const supplyIds = sources.filter((s) => s.kind === 'SUPPLIES').map((s) => s.id)
  const patientQuery = usePatient(patientId)
  const patient = patientQuery.data?.patient
  const catalog = useCatalog()
  const methods = usePaymentMethods()
  // Lignes gardées une fois lues : la liste se rafraîchit pendant l'encaissement. « Relire » repart des listes à jour.
  const [kept, setKept] = useState<{ forfait: ForfaitToBill; missing: number } | null>(null)
  const [reread, setReread] = useState<{ count: number; entry: KeptEntry | null; pending: boolean }>({ count: 0, entry: null, pending: false })

  // Une avance déjà versée se déduit d'une facture faite pour elle seule.
  const advances = useQueries({
    queries: sources.flatMap((s) => (s.kind === 'SURGERY' ? [forfaitAdvanceQuery('surgery', s.id)] : s.kind === 'DELIVERY' ? [forfaitAdvanceQuery('delivery', s.id)] : [])),
  })

  // Seulement ce qui sert à cette facture, et jamais pendant un encaissement commencé.
  const error = kept ? null : (session.data === undefined ? session.error : null) ?? patientQuery.error ?? catalog.error ?? methods.error
    ?? supplies.find((q) => q.error)?.error ?? advances.find((q) => q.error)?.error
    ?? billables.unread.find((u) => sources.some((s) => s.kind === u.kind))?.error
  const loading = session.isPending || patientQuery.isPending || catalog.isPending || methods.isPending
    || (session.data !== null && (billables.isPending || supplies.some((q) => q.isPending) || advances.some((q) => q.isPending))) || reread.pending
  if (!kept && !loading && !error && session.data) {
    const found = sources.flatMap((s) => {
      const lines = (supplies[supplyIds.indexOf(s.id)]?.data ?? []).flatMap((l) => (l.service_id ? [{ serviceId: l.service_id, quantity: l.quantity }] : []))
      const read = readSource(billables.lists, patientId, s, lines)
      return read && read.lines.length > 0 ? [{ source: s, ...read }] : []
    })
    const lines = mergeLines(found.map((f) => f.lines))
    const names = (serviceId: string) => found.filter((f) => f.lines.some((l) => l.serviceId === serviceId)).map((f) => f.name).join(' + ')
    setKept({
      missing: sources.length - found.length,
      forfait: {
        kind: 'group', id: found.map((f) => f.source.id).join(','), number: String(found.length),
        serviceIds: lines.map((l) => l.serviceId),
        quantities: Object.fromEntries(lines.map((l) => [l.serviceId, l.quantity])),
        details: Object.fromEntries(lines.map((l) => [l.serviceId, names(l.serviceId)])),
        sources: found.map((f) => f.source),
        left: found.flatMap((f) => (f.left ? [f.left] : [])).join(' et ') || null,
      },
    })
  }

  function reload(entry: KeptEntry) {
    setReread((r) => ({ ...r, pending: true }))
    void Promise.all([billables.refetch(), catalog.refetch(), ...supplies.map((q) => q.refetch())]).then(() => {
      setKept(null)
      setReread((r) => ({ count: r.count + 1, entry, pending: false }))
    })
  }

  const back = <Link to="/caisse" className="font-medium text-(--mod) underline">Revenir à la caisse</Link>
  return (
    <ModulePage color="cash" title="Facturer et encaisser" icon="cash">
      {!user?.facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : error ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : loading ? (
        <p className="text-slate-600">Chargement…</p>
      ) : !patient ? (
        <p className="text-slate-700">Ce patient est introuvable. {back}</p>
      ) : !session.data ? (
        <p className="text-slate-700">Votre session de caisse n’est pas ouverte. <Link to="/caisse" className="font-medium text-(--mod) underline">Ouvrir ma session</Link></p>
      ) : !kept || kept.forfait.serviceIds.length === 0 ? (
        <p className="text-slate-700">Ces prestations ne sont plus à facturer (déjà facturées ou annulées). {back}</p>
      ) : advances.some((q) => (q.data ?? 0) > 0) ? (
        <p className="text-slate-700">Une avance a déjà été versée pour l’intervention ou l’accouchement : facturez cette prestation seule, l’avance sera déduite. {back}</p>
      ) : !kept.forfait.serviceIds.every((id) => catalog.data?.some((c) => c.id === id)) ? (
        <p className="text-slate-700">Un acte coché n’est plus au catalogue des prix : prévenez le directeur financier. {back}</p>
      ) : (
        <div className="space-y-5">
          <div>
            <h2 className="text-2xl font-light text-(--mod)">{patientFullName(patient)}</h2>
            <p className="text-sm text-slate-700"><span className="font-mono">{patient.patient_number}</span> · {patientSexAge(patient)}</p>
          </div>
          {patient.status === 'DECEASED' && <DeceasedNotice patientId={patientId} />}
          {kept.missing > 0 && (
            <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              {kept.missing > 1 ? `${kept.missing} prestations cochées ne sont` : 'Une prestation cochée n’est'} plus à facturer : la facture ne couvre que les autres.
            </p>
          )}
          <InvoiceForm
            key={reread.count}
            userId={user.userId}
            patientId={patientId}
            facilityId={session.data.facility_id}
            nextName={null}
            catalog={catalog.data ?? []}
            methods={methods.data ?? []}
            backTo="/caisse"
            forfait={kept.forfait}
            onReload={reload}
            kept={reread.entry}
          />
        </div>
      )}
    </ModulePage>
  )
}
