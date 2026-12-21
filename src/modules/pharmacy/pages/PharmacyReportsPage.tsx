import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { BatchStatusBadge } from '../components/Parts'
import { PharmacyNav } from '../components/PharmacyNav'
import { BATCH_STATUS_LABELS, formatMoney, formatQty, formatSigned, formatUnitCost, MOVEMENT_LABELS, VARIANCE_LABELS } from '../components/pharmacyDisplay'
import { PeriodPicker, ReportTable } from '../components/reportParts'
import { csvDateOf, csvDateTimeOf, periodFromParams, type ReportColumn } from '../components/reportUtils'
import { useReport } from '../hooks/usePharmacy'
import {
  getActConsumptionReport, getBatchReport, getInventoryReport, getMovementReport, getPatientConsumptionReport, getReceiptReport,
  getServiceIssueReport,
} from '../services/pharmacyService'
import type {
  ActConsumptionRow, BatchReportRow, BatchStatus, InventoryReportRow, MovementReportRow, MovementType, PatientConsumptionRow,
  ReceiptReportRow, ReportPeriod, ServiceIssueRow,
} from '../types'

const ACT_LABELS: Record<string, string> = {
  SURGERY: 'Intervention au bloc', DELIVERY: 'Accouchement', ENCOUNTER: 'Consultation', NONE: 'Sans acte (soins du service)',
}

/** Montant (arrondi au franc) ; une valeur absente s'affiche « — ». */
const money = (v: number | null | undefined) => (v == null ? '—' : formatMoney(Number(v)))
const text = (v: string | null | undefined) => v ?? '—'

type ReportQuery<T> = { isPending: boolean; isError: boolean; error: Error | null; data: T | undefined; isPlaceholderData: boolean }

/** Pendant le chargement d'une autre période, l'ancien résultat reste visible mais grisé (et ni exporté ni imprimé). */
function Loading<T>({ query, children }: { query: ReportQuery<T>; children: (data: T, stale: boolean) => ReactNode }) {
  if (query.isPending) return <p className="text-slate-600">Chargement…</p>
  if (query.isError) return <p role="alert" className="text-red-800">{query.error?.message}</p>
  if (query.data === undefined) return null
  return (
    <div aria-busy={query.isPlaceholderData} className={query.isPlaceholderData ? 'opacity-50' : ''}>
      {query.isPlaceholderData && <p role="status" className="text-sm text-slate-700">Mise à jour…</p>}
      {children(query.data, query.isPlaceholderData)}
    </div>
  )
}

/** Libellé d'un total : précise quand la liste est coupée. */
function totalLabel(label: string, shown: number, total: number) {
  return total > shown ? `${label} (sur les ${shown} lignes affichées seulement)` : label
}

const totalOf = (rows: { total_count: number }[]) => (rows.length > 0 ? Number(rows[0].total_count) : 0)

// ---------------------------------------------------------------------------
// Lots en stock
// ---------------------------------------------------------------------------
const LOT_FILTERS = [
  { value: 'ALL', label: 'Tous les lots en stock' },
  { value: 'EXPIRING', label: 'Qui périment bientôt' },
  { value: 'EXPIRED', label: 'Périmés' },
  { value: 'BLOCKED', label: 'Bloqués (quarantaine, rappel…)' },
]

const BATCH_COLUMNS: ReportColumn<BatchReportRow>[] = [
  { label: 'Produit', show: (r) => <>{r.product_name}<div className="text-xs text-slate-600">{r.product_code}</div></>, csv: (r) => r.product_name },
  { label: 'Code', csvOnly: true, show: () => null, csv: (r) => r.product_code },
  { label: 'Lot', show: (r) => r.batch_number, csv: (r) => r.batch_number },
  { label: 'Péremption', show: (r) => <>{formatDate(r.expiry_date)}<div className="text-xs text-slate-600">{r.days_to_expiry < 0 ? `périmé depuis ${-r.days_to_expiry} j` : r.days_to_expiry === 0 ? 'périme aujourd’hui' : `dans ${r.days_to_expiry} j`}</div></>, csv: (r) => csvDateOf(r.expiry_date) },
  { label: 'État', show: (r) => <BatchStatusBadge status={r.status as BatchStatus} expired={r.days_to_expiry < 0} />, csv: (r) => (r.days_to_expiry < 0 ? 'Périmé' : BATCH_STATUS_LABELS[r.status as BatchStatus] ?? r.status) },
  { label: 'Quantité', right: true, show: (r) => formatQty(r.quantity, r.dispensing_unit), csv: (r) => r.quantity },
  { label: 'Valeur', right: true, show: (r) => (r.cost_missing ? 'coût inconnu' : money(r.stock_value)), csv: (r) => (r.cost_missing ? null : r.stock_value) },
  { label: 'Fournisseur', show: (r) => text(r.supplier_name), csv: (r) => r.supplier_name },
  { label: 'Réception', show: (r) => (r.receipt_number ? `${r.receipt_number} (${formatDate(r.received_on)})` : '—'), csv: (r) => r.receipt_number },
]

function BatchReport({ facilityId, filter, setFilter }: { facilityId: string; filter: string; setFilter: (f: string) => void }) {
  const q = useReport('batches', [facilityId, filter], () => getBatchReport(facilityId, filter), facilityId !== '')
  const rows = q.data ?? []
  const total = rows.reduce((n, r) => n + Number(r.stock_value ?? 0), 0)
  return (
    <div className="space-y-3">
      <SelectField label="Lots" className="w-72" value={filter} placeholder="—" options={LOT_FILTERS} onChange={(e) => setFilter(e.target.value || 'ALL')} />
      <Loading query={q}>{(data, stale) => (
        <>
          {data.length > 0 && <p className="text-sm">{totalLabel('Valeur de ces lots, périmés et bloqués compris', data.length, totalOf(data))} : <strong>{formatMoney(total)}</strong> au coût d’achat.</p>}
          <ReportTable columns={BATCH_COLUMNS} rows={data} stale={stale} total={totalOf(data)}
            fileName={`pharmacie-lots-${filter.toLowerCase()}.csv`} empty="Aucun lot ne correspond." />
        </>
      )}</Loading>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Réceptions
// ---------------------------------------------------------------------------
const RECEIPT_COLUMNS: ReportColumn<ReceiptReportRow>[] = [
  { label: 'N°', show: (r) => r.receipt_number, csv: (r) => r.receipt_number },
  { label: 'Reçu le', show: (r) => formatDate(r.received_on), csv: (r) => csvDateOf(r.received_on) },
  { label: 'Fournisseur', show: (r) => text(r.supplier_name), csv: (r) => r.supplier_name },
  { label: 'Facture', show: (r) => text(r.invoice_number), csv: (r) => r.invoice_number },
  { label: 'Bon de livraison', show: (r) => text(r.delivery_note_number), csv: (r) => r.delivery_note_number },
  { label: 'Lots', right: true, show: (r) => r.batch_count, csv: (r) => r.batch_count },
  { label: 'Valeur', right: true, show: (r) => <>{money(r.receipt_value)}{r.lines_without_cost > 0 && <div className="text-xs text-slate-600">{r.lines_without_cost} sans coût</div>}</>, csv: (r) => (r.cancelled ? 0 : r.receipt_value) },
  { label: 'Reçu par', show: (r) => text(r.received_by_name), csv: (r) => r.received_by_name },
  { label: 'Annulée', show: (r) => (r.cancelled ? `Oui : ${r.cancel_reason ?? ''}` : ''), csv: (r) => (r.cancelled ? `Oui : ${r.cancel_reason ?? ''}` : '') },
]

function ReceiptReport({ facilityId, period }: { facilityId: string; period: ReportPeriod }) {
  const q = useReport('receipts', [facilityId, period.from, period.to], () => getReceiptReport(facilityId, period), facilityId !== '')
  return (
    <Loading query={q}>{(data, stale) => {
      const value = data.filter((r) => !r.cancelled).reduce((n, r) => n + Number(r.receipt_value ?? 0), 0)
      return (
        <>
          {data.length > 0 && <p className="mb-2 text-sm">{totalLabel('Valeur des réceptions non annulées', data.length, totalOf(data))} : <strong>{formatMoney(value)}</strong>.</p>}
          <ReportTable columns={RECEIPT_COLUMNS} rows={data} stale={stale} total={totalOf(data)} fileName={`pharmacie-receptions-${period.from}-${period.to}.csv`}
            empty="Aucune réception sur cette période." />
        </>
      )
    }}</Loading>
  )
}

// ---------------------------------------------------------------------------
// Journal des mouvements
// ---------------------------------------------------------------------------
const TYPE_GROUPS: Record<string, { label: string; types: MovementType[] }> = {
  tous: { label: 'Tous les mouvements', types: [] },
  pertes: { label: 'Pertes, casses, périmés, rappels', types: ['LOSS', 'DAMAGE', 'EXPIRY', 'RECALL'] },
  receptions: { label: 'Réceptions et annulations', types: ['RECEIPT', 'RECEIPT_CANCEL'] },
  sorties: { label: 'Remises aux services', types: ['ISSUE_SERVICE', 'ISSUE_PATIENT'] },
  retours: { label: 'Retours des services', types: ['SERVICE_RETURN'] },
  ajustements: { label: 'Ajustements d’inventaire', types: ['ADJUSTMENT'] },
}

/** Pièces liées au mouvement (réception, bon de sortie, retour, inventaire, demande). */
function documentsOf(r: MovementReportRow): string[] {
  return [r.receipt_number, r.handover_number, r.return_number, r.inventory_number, r.request_number, r.document_reference]
    .filter((d): d is string => !!d)
}

const MOVEMENT_COLUMNS: ReportColumn<MovementReportRow>[] = [
  { label: 'Date', show: (r) => formatDayTime(r.performed_at), csv: (r) => csvDateTimeOf(r.performed_at) },
  { label: 'Mouvement', show: (r) => MOVEMENT_LABELS[r.movement_type as MovementType] ?? r.movement_type, csv: (r) => MOVEMENT_LABELS[r.movement_type as MovementType] ?? r.movement_type },
  { label: 'Produit', show: (r) => <>{r.product_name}<div className="text-xs text-slate-600">lot {r.batch_number}</div></>, csv: (r) => r.product_name },
  { label: 'Lot', csvOnly: true, show: () => null, csv: (r) => r.batch_number },
  { label: 'Quantité', right: true, show: (r) => formatSigned(r.quantity), csv: (r) => r.quantity },
  { label: 'Valeur', right: true, show: (r) => (r.cost_missing ? 'coût inconnu' : money(r.movement_value)), csv: (r) => (r.cost_missing ? null : r.movement_value) },
  { label: 'Service ou fournisseur', show: (r) => text(r.service_name ?? r.supplier_name), csv: (r) => r.service_name ?? r.supplier_name },
  { label: 'Pièce', show: (r) => (documentsOf(r).length === 0 ? '—' : documentsOf(r).map((d) => <div key={d} className="whitespace-nowrap">{d}</div>)), csv: (r) => documentsOf(r).join(' · ') },
  { label: 'Motif', show: (r) => text(r.reason), csv: (r) => r.reason },
  { label: 'Par', show: (r) => text(r.performed_by_name), csv: (r) => r.performed_by_name },
]

function MovementReport({ facilityId, period, group, setGroup, nominal }: { facilityId: string; period: ReportPeriod; group: string; setGroup: (g: string) => void; nominal: boolean }) {
  const types = (TYPE_GROUPS[group] ?? TYPE_GROUPS.tous).types
  const q = useReport('movements', [facilityId, period.from, period.to, group], () => getMovementReport(facilityId, period, types), facilityId !== '')
  return (
    <div className="space-y-3">
      <SelectField label="Mouvements" className="w-72" value={group} placeholder="—"
        options={Object.entries(TYPE_GROUPS).map(([value, g]) => ({ value, label: g.label }))} onChange={(e) => setGroup(e.target.value || 'tous')} />
      <Loading query={q}>{(data, stale) => {
        const value = data.reduce((n, r) => n + Number(r.movement_value ?? 0), 0)
        return (
          <>
            {data.length > 0 && group !== 'tous' && <p className="text-sm">{totalLabel('Total', data.length, totalOf(data))} : <strong>{formatMoney(value)}</strong> (sorties en négatif).</p>}
            <ReportTable columns={MOVEMENT_COLUMNS} rows={data} stale={stale} total={totalOf(data)}
              fileName={`pharmacie-mouvements-${group}-${period.from}-${period.to}.csv`} empty="Aucun mouvement sur cette période." />
          </>
        )
      }}</Loading>
      {!nominal && <p className="text-xs text-slate-600">Le motif et la pièce des remises pour un patient sont masqués (données de santé, réservées au pharmacien).</p>}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sorties par service
// ---------------------------------------------------------------------------
const SERVICE_COLUMNS: ReportColumn<ServiceIssueRow>[] = [
  { label: 'Service', show: (r) => r.service_name, csv: (r) => r.service_name },
  { label: 'Produit', show: (r) => <>{r.product_name}<div className="text-xs text-slate-600">{r.product_code}</div></>, csv: (r) => r.product_name },
  { label: 'Remis', right: true, show: (r) => formatQty(r.quantity_issued, r.dispensing_unit), csv: (r) => r.quantity_issued },
  { label: 'Retourné', right: true, show: (r) => (r.quantity_returned ? formatQty(r.quantity_returned, r.dispensing_unit) : '—'), csv: (r) => r.quantity_returned },
  { label: 'Net', right: true, show: (r) => formatQty(r.quantity_net, r.dispensing_unit), csv: (r) => r.quantity_net },
  { label: 'Valeur nette', right: true, show: (r) => money(r.net_value), csv: (r) => r.net_value },
]

function ServiceReport({ facilityId, period }: { facilityId: string; period: ReportPeriod }) {
  const q = useReport('services', [facilityId, period.from, period.to], () => getServiceIssueReport(facilityId, period), facilityId !== '')
  return (
    <Loading query={q}>{(data, stale) => (
      <>
        {data.length > 0 && <p className="mb-2 text-sm">Valeur nette remise aux services : <strong>{formatMoney(data.reduce((n, r) => n + Number(r.net_value ?? 0), 0))}</strong>.</p>}
        <ReportTable columns={SERVICE_COLUMNS} rows={data} stale={stale} fileName={`pharmacie-sorties-services-${period.from}-${period.to}.csv`}
          empty="Aucune sortie vers les services sur cette période." />
      </>
    )}</Loading>
  )
}

// ---------------------------------------------------------------------------
// Consommations par acte
// ---------------------------------------------------------------------------
const ACT_COLUMNS: ReportColumn<ActConsumptionRow>[] = [
  { label: 'Acte', show: (r) => <>{ACT_LABELS[r.act_kind] ?? r.act_kind}{r.procedure_name && <div className="text-xs text-slate-600">{r.procedure_name}</div>}</>, csv: (r) => ACT_LABELS[r.act_kind] ?? r.act_kind },
  { label: 'Geste', csvOnly: true, show: () => null, csv: (r) => r.procedure_name },
  { label: 'Produit', show: (r) => r.product_name, csv: (r) => r.product_name },
  { label: 'Nombre d’actes', right: true, show: (r) => (r.act_kind === 'NONE' ? '—' : r.act_count), csv: (r) => (r.act_kind === 'NONE' ? null : r.act_count) },
  { label: 'Quantité', right: true, show: (r) => formatQty(r.quantity, r.dispensing_unit), csv: (r) => r.quantity },
  { label: 'Valeur', right: true, show: (r) => money(r.consumption_value), csv: (r) => r.consumption_value },
]

function ActReport({ facilityId, period }: { facilityId: string; period: ReportPeriod }) {
  const q = useReport('acts', [facilityId, period.from, period.to], () => getActConsumptionReport(facilityId, period), facilityId !== '')
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-700">Produits administrés aux patients, regroupés par acte : utile pour vérifier ce que coûtent les forfaits.</p>
      <Loading query={q}>{(data, stale) => (
        <ReportTable columns={ACT_COLUMNS} rows={data} stale={stale} fileName={`pharmacie-consommations-actes-${period.from}-${period.to}.csv`}
          empty="Aucune administration enregistrée sur cette période." />
      )}</Loading>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Consommations par patient (données de santé : pharmacien seulement)
// ---------------------------------------------------------------------------
const PATIENT_COLUMNS: ReportColumn<PatientConsumptionRow>[] = [
  { label: 'Patient', show: (r) => <>{r.patient_name}<div className="text-xs text-slate-600">{r.patient_number}</div></>, csv: (r) => r.patient_name },
  { label: 'N° patient', csvOnly: true, show: () => null, csv: (r) => r.patient_number },
  { label: 'Date', show: (r) => formatDayTime(r.administered_at), csv: (r) => csvDateTimeOf(r.administered_at) },
  { label: 'Produit', show: (r) => <>{r.product_name}<div className="text-xs text-slate-600">lot {r.batch_number}</div></>, csv: (r) => r.product_name },
  { label: 'Quantité', right: true, show: (r) => formatQty(r.quantity, r.dispensing_unit), csv: (r) => r.quantity },
  { label: 'Valeur', right: true, show: (r) => money(r.consumption_value), csv: (r) => r.consumption_value },
  { label: 'Acte', show: (r) => <>{ACT_LABELS[r.act_kind] ?? r.act_kind}{r.act_number && <div className="text-xs text-slate-600">{r.act_number}</div>}</>, csv: (r) => [ACT_LABELS[r.act_kind] ?? r.act_kind, r.act_number].filter(Boolean).join(' ') },
  { label: 'Service', show: (r) => r.service_name, csv: (r) => r.service_name },
  { label: 'Administré par', show: (r) => text(r.administered_by_name), csv: (r) => r.administered_by_name },
]

function PatientReport({ facilityId, period }: { facilityId: string; period: ReportPeriod }) {
  const q = useReport('patients', [facilityId, period.from, period.to], () => getPatientConsumptionReport(facilityId, period), facilityId !== '')
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-700">Données de santé nominatives : ne les imprimez ou ne les exportez que pour le besoin du service.</p>
      <Loading query={q}>{(data, stale) => (
        <ReportTable columns={PATIENT_COLUMNS} rows={data} stale={stale} total={totalOf(data)}
          fileName={`pharmacie-consommations-patients-${period.from}-${period.to}.csv`} empty="Aucune administration enregistrée sur cette période." />
      )}</Loading>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Inventaires validés
// ---------------------------------------------------------------------------
const INVENTORY_COLUMNS: ReportColumn<InventoryReportRow>[] = [
  { label: 'Inventaire', show: (r) => <>{r.inventory_number}<div className="text-xs text-slate-600">validé par {r.approved_by_name ?? '—'}, {formatDayTime(r.approved_at)}</div></>, csv: (r) => r.inventory_number },
  { label: 'Validé le', csvOnly: true, show: () => null, csv: (r) => csvDateTimeOf(r.approved_at) },
  { label: 'Produit', show: (r) => <>{r.product_name}<div className="text-xs text-slate-600">lot {r.batch_number}</div></>, csv: (r) => r.product_name },
  { label: 'Lot', csvOnly: true, show: () => null, csv: (r) => r.batch_number },
  { label: 'Théorique', right: true, show: (r) => r.theoretical_quantity, csv: (r) => r.theoretical_quantity },
  { label: 'Compté', right: true, show: (r) => r.counted_quantity, csv: (r) => r.counted_quantity },
  { label: 'Écart', right: true, show: (r) => (r.difference ? formatSigned(r.difference) : '0'), csv: (r) => r.difference },
  { label: 'Coût unitaire', right: true, show: (r) => (r.unit_cost == null ? '—' : formatUnitCost(Number(r.unit_cost))), csv: (r) => r.unit_cost },
  { label: 'Valeur', right: true, show: (r) => (r.difference ? money(r.difference_value) : ''), csv: (r) => r.difference_value },
  { label: 'Justification', show: (r) => <>{r.variance_category ? VARIANCE_LABELS[r.variance_category] ?? r.variance_category : ''}{r.reason && <div className="text-xs text-slate-700">{r.reason}</div>}</>, csv: (r) => [r.variance_category ? VARIANCE_LABELS[r.variance_category] : '', r.reason].filter(Boolean).join(' : ') },
  { label: 'Compté par', show: (r) => text(r.counted_by_name), csv: (r) => r.counted_by_name },
]

function InventoryReport({ facilityId, period }: { facilityId: string; period: ReportPeriod }) {
  const [onlyGaps, setOnlyGaps] = useState(true)
  const q = useReport('inventories', [facilityId, period.from, period.to, onlyGaps], () => getInventoryReport(facilityId, period, onlyGaps), facilityId !== '')
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={onlyGaps} onChange={(e) => setOnlyGaps(e.target.checked)} /> Seulement les écarts
      </label>
      <Loading query={q}>{(data, stale) => (
        <>
          {data.length > 0 && <p className="text-sm">{totalLabel('Valeur nette des écarts', data.length, totalOf(data))} : <strong>{formatMoney(data.reduce((n, r) => n + Number(r.difference_value ?? 0), 0))}</strong>.</p>}
          <ReportTable columns={INVENTORY_COLUMNS} rows={data} stale={stale} total={totalOf(data)}
            fileName={`pharmacie-inventaires-${period.from}-${period.to}.csv`} empty="Aucun inventaire validé sur cette période." />
        </>
      )}</Loading>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
const REPORTS = [
  { value: 'lots', label: 'Lots en stock et péremptions' },
  { value: 'receptions', label: 'Réceptions de livraisons' },
  { value: 'mouvements', label: 'Journal des mouvements' },
  { value: 'services', label: 'Sorties par service' },
  { value: 'actes', label: 'Consommations par acte' },
  { value: 'patients', label: 'Consommations par patient' },
  { value: 'inventaires', label: 'Inventaires validés' },
]

/** États de la pharmacie, en lecture seule, exportables pour le tableur. */
export function PharmacyReportsPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const canPatientReports = useCan('pharmacy.patient_reports')
  const canViewPatients = useCan('patient.view')
  const canNominal = canPatientReports && canViewPatients
  const [params, setParams] = useSearchParams()
  const reports = REPORTS.filter((r) => r.value !== 'patients' || canNominal)
  const current = reports.some((r) => r.value === params.get('etat')) ? params.get('etat') ?? 'lots' : 'lots'
  // La période est dans l'adresse : un lien du tableau de bord ouvre l'état sur la même période.
  const period = periodFromParams(params)
  const setMany = (values: Record<string, string>) => setParams((p) => {
    const next = new URLSearchParams(p)
    for (const [k, v] of Object.entries(values)) next.set(k, v)
    return next
  }, { replace: true })
  const set = (key: string, value: string) => setMany({ [key]: value })
  const setPeriod = (p: ReportPeriod) => setMany({ du: p.from, au: p.to })
  const lotFilter = LOT_FILTERS.some((f) => f.value === params.get('lots')) ? params.get('lots') ?? 'ALL' : 'ALL'
  const group = params.get('types') && TYPE_GROUPS[params.get('types') ?? ''] ? params.get('types') ?? 'tous' : 'tous'

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : états">
      <PharmacyNav />
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3 print:hidden">
          <SelectField label="État" className="w-72" value={current} placeholder="—" options={reports}
            onChange={(e) => setParams(new URLSearchParams({ etat: e.target.value || 'lots', du: period.from, au: period.to }), { replace: true })} />
          {current !== 'lots' && <PeriodPicker value={period} onChange={setPeriod} />}
        </div>
        <h2 className="text-lg font-semibold">
          {reports.find((r) => r.value === current)?.label}
          {current !== 'lots' && <span className="font-normal text-slate-700"> du {formatDate(period.from)} au {formatDate(period.to)}</span>}
        </h2>
        {current === 'lots' && <BatchReport facilityId={facilityId} filter={lotFilter} setFilter={(f) => set('lots', f)} />}
        {current === 'receptions' && <ReceiptReport facilityId={facilityId} period={period} />}
        {current === 'mouvements' && <MovementReport facilityId={facilityId} period={period} group={group} setGroup={(g) => set('types', g)} nominal={canNominal} />}
        {current === 'services' && <ServiceReport facilityId={facilityId} period={period} />}
        {current === 'actes' && <ActReport facilityId={facilityId} period={period} />}
        {current === 'patients' && canNominal && <PatientReport facilityId={facilityId} period={period} />}
        {current === 'inventaires' && <InventoryReport facilityId={facilityId} period={period} />}
        <p className="text-xs text-slate-600">
          Valeurs au coût d’achat des lots, en francs CFA. La période porte sur la date d’enregistrement dans le logiciel.
        </p>
      </div>
    </ModulePage>
  )
}
