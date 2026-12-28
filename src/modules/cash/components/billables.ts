import { formatDayTime } from '@/core/format/dates'
import type { CareSuppliesToBill } from '../services/careSuppliesService'
import type {
  BillSource, BillSourceKind, DeferredPayment, DeliveryToBill, DocumentToBill, DraftLine, EmergencyToBill, ImagingOrderToBill, LabOrderToBill, StayToBill, SurgeryToBill,
  VisitComplement, VisitToBill,
} from '../types'
import { babyCountText, deliveryProblem, deliveryTotal } from './deliveryBilling'
import { emergencyItemProblem, emergencyItemText, emergencyPayable, emergencyTotal } from './emergencyBilling'
import { isMinimumNight, payableParts, stayItemProblem, stayItemText, stayTotal } from './stayBilling'

/** Une prestation à facturer, quelle que soit sa provenance. Montants au tarif non assuré, taxe comprise. */
export interface Billable {
  /** Prestation telle que la base la nomme ; COMPLEMENT se facture toujours seul. */
  kind: BillSourceKind | 'COMPLEMENT'
  id: string
  patientId: string
  patientNumber: string
  patientName: string
  title: string
  /** Numéro de la demande, du séjour… */
  number: string
  /** Date et prescripteur. */
  about: string
  lines: string[]
  /** null : aucun prix au catalogue. */
  amount: number | null
  /** Une ligne au moins n'a pas de prix : le montant est incomplet. */
  priceMissing?: boolean
  /** Voir avec la direction avant de solliciter la famille. */
  deceased?: boolean
  urgent?: boolean
  /** À savoir avant d'encaisser (sortie décidée, patient décédé…). */
  warnings: string[]
  /** Pourquoi elle ne se facture pas (en partie ou du tout). */
  problems: string[]
  /** « Facturer » cette prestation seule ; vide : rien à facturer pour l'instant. */
  links: { label: string; to: string }[]
  /** Peut être cochée avec d'autres. */
  canGroup: boolean
  /** Le service attend le paiement : la caisse peut accepter d'encaisser plus tard. */
  canDefer: boolean
  /** Part ou est parti : à voir en premier. */
  leaving?: boolean
  deferred?: DeferredPayment
}

export interface PatientToBill {
  id: string
  number: string
  name: string
  items: Billable[]
  total: number
}

export interface BillableLists {
  visits: VisitToBill[]
  complements: VisitComplement[]
  emergencies: EmergencyToBill[]
  labOrders: LabOrderToBill[]
  imagingOrders: ImagingOrderToBill[]
  supplies: CareSuppliesToBill[]
  stays: StayToBill[]
  surgeries: SurgeryToBill[]
  deliveries: DeliveryToBill[]
  documents: DocumentToBill[]
  deferred: DeferredPayment[]
}

const CALL_FINANCE = 'prévenir le directeur financier'
const SURGERY_STATUS: Record<string, string> = { SCHEDULED: 'programmée', IN_PROGRESS: 'en cours', COMPLETED: 'réalisée', CLOSED: 'réalisée' }
const DELIVERY_MODES: Record<string, string> = {
  VAGINAL: 'voie basse',
  ASSISTED: 'voie basse assistée',
  CESAREAN: 'césarienne : complément pour plusieurs enfants (le forfait se paie au bloc)',
}

const withTax = (price: number, rate: number | null) => price + Math.round((price * (rate ?? 0)) / 100)
const patientOf = (t: { patient_id: string; patient_number: string; patient_name: string }) => ({
  patientId: t.patient_id, patientNumber: t.patient_number, patientName: t.patient_name,
})
const billPath = (patientId: string, param: string, id: string) => `/caisse/facturer?patient=${patientId}&${param}=${id}`

/** Laboratoire et radiologie : une ligne par examen demandé. */
function orderToBillable(t: LabOrderToBill | ImagingOrderToBill, kind: 'LAB' | 'IMAGING', id: string): Billable {
  const inactive = t.items.some((i) => !i.service_active)
  const quantity = (i: LabOrderToBill['items'][number]) => ('quantity' in i ? Number(i.quantity) : 1)
  return {
    ...patientOf(t), kind, id, number: t.order_number,
    title: kind === 'LAB' ? 'Examens de laboratoire' : 'Examens de radiologie',
    about: `${formatDayTime(t.requested_at)}${t.prescriber_name ? ` · ${t.prescriber_name}` : ''}`,
    lines: t.items.map((i) => `${i.name}${quantity(i) > 1 ? ' (les deux côtés)' : ''}`),
    amount: t.items.reduce((sum, i) => sum + withTax(i.unit_price * quantity(i), i.tax_rate), 0),
    urgent: t.priority === 'URGENT',
    warnings: t.status === 'REQUESTED' ? [] : [kind === 'LAB' ? 'Déjà prélevé : reste à régler' : 'Déjà réalisé : reste à régler'],
    problems: inactive ? [`Examen désactivé au catalogue : ${CALL_FINANCE}`] : [],
    links: inactive ? [] : [{ label: 'Facturer', to: billPath(t.patient_id, kind === 'LAB' ? 'examens' : 'radiologie', id) }],
    canGroup: !inactive,
    canDefer: t.status !== 'COMPLETED' && t.priority !== 'URGENT',
  }
}

function stayToBillable(t: StayToBill): Billable {
  const problems = t.items.map(stayItemProblem).filter((p) => p !== null)
  const parts = payableParts(t)
  const base = billPath(t.patient_id, 'sejour', t.admission_id)
  return {
    ...patientOf(t), kind: 'STAY', id: t.admission_id, number: t.admission_number,
    title: 'Hospitalisation', about: `${t.service_name} · depuis le ${formatDayTime(t.admitted_at)}`,
    lines: [
      ...t.items.map((i) => `${stayItemText(i)}${i.kind === 'NIGHT' && isMinimumNight(t) ? ' (une nuit au minimum)' : ''}`),
      ...(t.remaining > 0 ? [`Et ${t.remaining} de plus, sur une facture suivante.`] : []),
    ],
    amount: stayTotal(t),
    priceMissing: problems.length > 0,
    warnings: [
      ...(t.status === 'DISCHARGE_ORDERED' ? ['Sortie décidée'] : []),
      ...(t.discharged_at ? [`Séjour terminé le ${formatDayTime(t.discharged_at)} · reste à encaisser`] : []),
    ],
    problems: [
      ...problems.map((p) => `${p} : ${CALL_FINANCE}`),
      ...(parts.length === 0 && problems.length > 0 ? ['Le patient peut partir : le séjour reste dans cette liste et se facturera quand le prix sera réglé.'] : []),
    ],
    links: parts.map((part) => part === 'all' ? { label: 'Facturer', to: base }
      : part === 'nights' ? { label: 'Seulement les nuits', to: `${base}&partie=nuits` } : { label: 'Seulement les soins', to: `${base}&partie=soins` }),
    canGroup: parts.includes('all'), canDefer: false,
    leaving: t.status === 'DISCHARGE_ORDERED' || t.discharged_at !== null,
  }
}

function emergencyToBillable(t: EmergencyToBill): Billable {
  const problems = t.items.map(emergencyItemProblem).filter((p) => p !== null)
  const payable = emergencyPayable(t)
  return {
    ...patientOf(t), kind: 'EMERGENCY', id: t.visit_id, number: t.visit_number,
    title: 'Passage aux urgences', about: `arrivé le ${formatDayTime(t.arrived_at)}`,
    lines: [...t.items.map(emergencyItemText), ...(t.remaining > 0 ? [`Et ${t.remaining} de plus, sur une facture suivante.`] : [])],
    amount: emergencyTotal(t),
    priceMissing: problems.length > 0,
    deceased: t.deceased,
    warnings: [
      t.departed_at ? `Sorti des urgences le ${formatDayTime(t.departed_at)} · reste à encaisser`
        : t.status === 'ORIENTED' ? 'Suite décidée : va quitter les urgences' : 'Encore soigné : d’autres soins peuvent s’ajouter',
      ...(t.deceased ? ['Patient décédé : voir avec la direction avant de solliciter la famille'] : []),
    ],
    problems: [
      ...problems.map((p) => `${p} : ${CALL_FINANCE}`),
      ...(problems.length > 0 ? ['Le patient peut partir : le passage reste dans cette liste et se facturera quand le prix sera réglé.'] : []),
    ],
    links: payable ? [{ label: 'Facturer', to: billPath(t.patient_id, 'urgence', t.visit_id) }] : [],
    canGroup: payable, canDefer: false,
    leaving: t.departed_at !== null || t.status === 'ORIENTED',
  }
}

/** Toutes les prestations à facturer, regroupées par patient : ceux qui partent d'abord, puis par nom. */
export function patientsToBill(lists: BillableLists): PatientToBill[] {
  const items: Billable[] = [
    ...lists.visits.map((t): Billable => ({
      ...patientOf(t), kind: 'VISIT', id: t.encounter_id, number: t.encounter_number,
      title: t.service_name ?? t.visit_type_name ?? 'Consultation', about: `venue du ${formatDayTime(t.arrived_at)}`,
      lines: [], amount: t.unit_price === null ? null : withTax(t.unit_price, t.tax_rate),
      warnings: [t.seen ? 'Déjà vu en consultation : reste à régler' : 'Envoyé en consultation, pas encore vu'],
      problems: t.service_id === null ? ['Pas d’acte au catalogue pour cette venue : choisissez-le en facturant.'] : [],
      links: [{ label: 'Facturer', to: `${billPath(t.patient_id, 'venue', t.encounter_id)}&retour=caisse` }],
      canGroup: t.service_id !== null && (t.unit_price ?? 0) > 0, canDefer: false,
    })),
    ...lists.complements.map((t): Billable => ({
      ...patientOf(t), kind: 'COMPLEMENT', id: t.encounter_id, number: t.encounter_number,
      title: `Complément après réorientation : ${t.visit_type_name}`, about: formatDayTime(t.changed_at), lines: [], amount: t.amount,
      warnings: ['Se facture à part'], problems: [],
      links: [{ label: 'Facturer', to: billPath(t.patient_id, 'complement', t.encounter_id) }], canGroup: false, canDefer: false,
    })),
    ...lists.emergencies.map(emergencyToBillable),
    ...lists.labOrders.map((t) => orderToBillable(t, 'LAB', t.lab_order_id)),
    ...lists.imagingOrders.map((t) => orderToBillable(t, 'IMAGING', t.imaging_order_id)),
    ...lists.supplies.map((t): Billable => ({
      ...patientOf(t), kind: 'SUPPLIES', id: t.request_id, number: t.request_number,
      title: 'Articles de soins', about: formatDayTime(t.requested_at),
      lines: [
        `${t.item_count - t.unpriced_count} article${t.item_count - t.unpriced_count > 1 ? 's' : ''}`,
        ...(t.unpriced_count > 0 ? [`${t.unpriced_count} sans prix, non facturé${t.unpriced_count > 1 ? 's' : ''}`] : []),
      ],
      amount: t.priced_total, urgent: t.priority === 'URGENT', warnings: [], problems: [],
      links: [{ label: 'Facturer', to: `/caisse/articles/${t.request_id}` }], canGroup: t.priced_total > 0, canDefer: t.priority !== 'URGENT' && (t.status === 'APPROVED' || t.status === 'PARTIALLY_SERVED'),
    })),
    ...lists.stays.map(stayToBillable),
    ...lists.surgeries.map((t): Billable => {
      const ready = t.service_active === true && t.service_id !== null
      return {
        ...patientOf(t), kind: 'SURGERY', id: t.surgery_id, number: t.surgery_number,
        title: t.service_name ?? 'Intervention au bloc',
        about: `${t.interrupted ? 'interrompue' : (SURGERY_STATUS[t.status] ?? t.status)}${t.planned_start_at ? ` · prévue le ${formatDayTime(t.planned_start_at)}` : ''}`,
        lines: [], amount: t.unit_price === null ? null : withTax(t.unit_price, t.tax_rate), warnings: [],
        problems: ready ? [] : [`${t.service_id === null ? 'Forfait absent du catalogue' : 'Forfait désactivé au catalogue'} : ${CALL_FINANCE}`],
        links: ready ? [{ label: 'Facturer', to: billPath(t.patient_id, 'intervention', t.surgery_id) }] : [], canGroup: ready, canDefer: false,
      }
    }),
    ...lists.deliveries.map((t): Billable => {
      const problem = deliveryProblem(t)
      return {
        ...patientOf(t), kind: 'DELIVERY', id: t.delivery_id, number: t.delivery_number,
        title: t.service_name ?? 'Accouchement',
        about: `${DELIVERY_MODES[t.delivery_mode] ?? t.delivery_mode}${t.delivered_at ? ` · accouchée le ${formatDayTime(t.delivered_at)}` : ''}`,
        lines: [babyCountText(t.baby_count)], amount: deliveryTotal(t), deceased: t.discharge_destination === 'DECEASED',
        warnings: t.discharge_destination === 'DECEASED' ? ['Mère décédée : voir avec la direction avant de solliciter la famille']
          : t.discharged_at ? [`Sortie le ${formatDayTime(t.discharged_at)} sans avoir réglé`] : [],
        problems: problem ? [`${problem} : ${CALL_FINANCE}`] : [],
        links: problem ? [] : [{ label: 'Facturer', to: billPath(t.patient_id, 'accouchement', t.delivery_id) }],
        canGroup: problem === null, canDefer: false, leaving: t.discharged_at !== null,
      }
    }),
    ...lists.documents.map((t): Billable => ({
      ...patientOf(t), kind: 'DOCUMENT', id: t.charge_id, number: t.document_number,
      title: t.service_name, about: `${t.is_duplicate ? 'imprimé' : 'délivré'} le ${formatDayTime(t.issued_at)}`, lines: [],
      amount: withTax(t.unit_price, t.tax_rate), deceased: t.deceased,
      warnings: t.deceased ? ['Patient décédé : voir avec la direction avant de solliciter la famille'] : [],
      problems: t.service_active ? [] : [`Acte désactivé au catalogue : ${CALL_FINANCE}`],
      links: t.service_active ? [{ label: 'Facturer', to: billPath(t.patient_id, 'document', t.charge_id) }] : [],
      canGroup: t.service_active, canDefer: false,
    })),
  ]
  const deferred = new Map(lists.deferred.map((d) => [d.source_id, d]))
  const patients = new Map<string, PatientToBill>()
  for (const item of items) {
    const patient = patients.get(item.patientId) ?? { id: item.patientId, number: item.patientNumber, name: item.patientName, items: [], total: 0 }
    patient.items.push({ ...item, deferred: deferred.get(item.id) })
    patient.total += item.amount ?? 0
    patients.set(item.patientId, patient)
  }
  const leaving = (p: PatientToBill) => (p.items.some((i) => i.leaving) ? 0 : 1)
  return [...patients.values()].sort((a, b) => leaving(a) - leaving(b) || a.name.localeCompare(b.name, 'fr'))
}

const KINDS: BillSourceKind[] = ['VISIT', 'STAY', 'EMERGENCY', 'SURGERY', 'DELIVERY', 'LAB', 'IMAGING', 'SUPPLIES', 'DOCUMENT']

export const itemKey = (i: Pick<Billable, 'kind' | 'id'>) => `${i.kind}:${i.id}`

const ONE_PER_INVOICE = ['STAY', 'EMERGENCY', 'SURGERY', 'DELIVERY']

/** Une facture couvre au plus un séjour, un passage aux urgences, une intervention et un accouchement : les suivants se facturent à part. */
export function fitOneInvoice(items: Billable[]): Billable[] {
  return items.filter((item, i) => !ONE_PER_INVOICE.includes(item.kind) || items.findIndex((o) => o.kind === item.kind) === i)
}

/** Facturer les prestations cochées : seule, elle garde son écran (dispense, paiement en plusieurs fois). */
export function togetherPath(patientId: string, items: Billable[]): string {
  return items.length === 1 ? items[0].links[0].to
    : `/caisse/facturer-ensemble?patient=${patientId}&choix=${items.map(itemKey).join(',')}`
}

/** Lit « VISIT:…,LAB:… » de l'adresse. */
export function parseSources(text: string | null): BillSource[] {
  return (text ?? '').split(',').flatMap((part) => {
    const [kind, id] = part.split(':')
    return KINDS.includes(kind as BillSourceKind) && id ? [{ kind: kind as BillSourceKind, id }] : []
  })
}

/** Un même acte dans plusieurs prestations : une seule ligne, quantités additionnées (comme la base). */
export function mergeLines(parts: DraftLine[][]): DraftLine[] {
  const merged = new Map<string, number>()
  for (const l of parts.flat()) merged.set(l.serviceId, (merged.get(l.serviceId) ?? 0) + l.quantity)
  return [...merged].map(([serviceId, quantity]) => ({ serviceId, quantity }))
}
